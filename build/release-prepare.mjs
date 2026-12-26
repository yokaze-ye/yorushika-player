/**
 * 发版准备：校验当前版本的 11 个版本化资产 → 生成/校验 4 个 latest 别名 → 写出 15 个资产上传清单。
 * 只操作本地文件，不联网、不自动上传、不修改签名信任链。
 *
 * 用法：
 *   node build/release-prepare.mjs            # 校验并生成 release/latest-aliases/ 与 release/UPLOAD_MANIFEST.txt
 *   node build/release-prepare.mjs --check    # 只校验已生成的别名，不重写文件
 *   node build/release-prepare.mjs --out <目录>  # 指定别名输出目录（默认 release/latest-aliases）
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  validateReleaseDirectory,
  prepareLatestAliases,
  verifyLatestAliases,
  buildUploadPlan,
  formatUploadPlan,
} from './release-lib.mjs';

const root = path.resolve(import.meta.dirname, '..');
const releaseDir = path.join(root, 'release');
const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf('--' + name);
  return i >= 0 && args[i + 1] ? args[i + 1] : '';
};
const checkOnly = args.includes('--check');
const aliasesDir = path.resolve(option('out') || path.join(releaseDir, 'latest-aliases'));

function main() {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const version = String(pkg.version);
  const versionInfo = JSON.parse(fs.readFileSync(path.join(root, 'resources', 'version.json'), 'utf8'));
  const publicKeyPem = fs.readFileSync(path.join(root, 'resources', 'update-public.pem'), 'utf8');

  validateReleaseDirectory({ releaseDir, version, publicKeyPem, versionInfo });
  console.log(`✓ 11 个版本化资产校验通过（v${version}；Windows 固定公钥验签、update.json、Linux/合并包 SHA-256）`);

  if (checkOnly) {
    verifyLatestAliases({ releaseDir, version, aliasesDir });
    console.log(`✓ 4 个 latest 别名已存在且字节/校验文件一致：${path.relative(root, aliasesDir) || '.'}`);
  } else {
    prepareLatestAliases({ releaseDir, version, aliasesDir });
    verifyLatestAliases({ releaseDir, version, aliasesDir });
    console.log(`✓ 已生成并校验 4 个 latest 别名：${path.relative(root, aliasesDir) || '.'}`);
  }

  const plan = buildUploadPlan({ releaseDir, version, aliasesDir });
  const manifestPath = path.join(releaseDir, 'UPLOAD_MANIFEST.txt');
  const text = formatUploadPlan({ version, plan });
  if (!checkOnly) fs.writeFileSync(manifestPath, text, 'utf8');
  console.log(`✓ 上传清单共 ${plan.length} 个资产：${path.relative(root, manifestPath)}`);
  console.log('\n下一步：按清单手动上传 11 个版本化资产 + 4 个 latest 别名；发布后重新下载并核对全部资产。');
  console.log('本脚本不会自动上传，也不需要任何 GitHub token。');
}

try {
  main();
} catch (error) {
  console.error('✗ 发版准备失败：' + (error?.message || error));
  process.exit(1);
}
