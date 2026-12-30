/**
 * GitHub Actions 发布流程辅助脚本（不联网、不打印任何密钥）：
 *   node build/release-ci.mjs guard                      # 校验 RELEASE_TAG 与 package.json 版本、HEAD、origin/main 一致
 *   node build/release-ci.mjs checksum <文件...>         # 写 sha256sum 风格的 <文件>.sha256（文件名取 basename）
 *   node build/release-ci.mjs notes <输出文件>           # 从 CHANGELOG 提取当前版本小节作为 Release 说明
 *   node build/release-ci.mjs asset-paths                # 输出待上传的 15 个资产绝对/相对路径（每行一个）
 *   node build/release-ci.mjs asset-names                # 输出待上传的 15 个资产文件名（每行一个）
 *   node build/release-ci.mjs verify-remote-assets <json>  # 核对 gh release view --json assets 的结果与本地文件
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  sha256File,
  expectedVersionedAssetNames,
  expectedAliasNames,
} from './release-lib.mjs';

const root = path.resolve(import.meta.dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.version);

export function expectedReleaseTag(pkgVersion) {
  return 'v' + pkgVersion;
}

export function extractChangelogNotes(changelog, pkgVersion) {
  const heading = '## ' + pkgVersion + ' — ';
  const start = changelog.indexOf(heading);
  if (start < 0) throw new Error('CHANGELOG 缺少 ' + pkgVersion + ' 小节');
  const rest = changelog.slice(start);
  const next = rest.indexOf('\n## ', 1);
  const notes = rest.slice(rest.indexOf('\n') + 1, next < 0 ? undefined : next).trim();
  if (!notes) throw new Error('CHANGELOG 当前版本小节为空');
  return notes;
}

export function assertReleaseTag({ tag, pkgVersion, head, tagCommit, mainCommit, isAncestor }) {
  const expected = expectedReleaseTag(pkgVersion);
  if (!tag) throw new Error('缺少 RELEASE_TAG');
  if (tag !== expected) throw new Error('发布标签 ' + tag + ' 与 package.json 版本不一致，应为 ' + expected);
  if (!tagCommit) throw new Error('找不到发布标签 ' + tag + '，请先推送标签');
  if (tagCommit !== head) throw new Error('发布标签 ' + tag + ' 指向 ' + tagCommit.slice(0, 12) + '，但当前检出 ' + head.slice(0, 12));
  if (!mainCommit) throw new Error('找不到 origin/main');
  if (!isAncestor) throw new Error('发布提交不在 origin/main 上，拒绝发布未合并的代码');
  return true;
}

function git(args) {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' });
  return { status: r.status, stdout: String(r.stdout || '').trim(), stderr: String(r.stderr || '').trim() };
}

function guard() {
  const tag = String(process.env.RELEASE_TAG || '').trim();
  const headR = git(['rev-parse', 'HEAD']);
  if (headR.status !== 0) throw new Error('git rev-parse HEAD 失败：' + headR.stderr);
  const tagR = git(['rev-parse', 'refs/tags/' + tag + '^{commit}']);
  const mainR = git(['rev-parse', '--verify', 'origin/main']);
  const ancestorR = headR.status === 0 && mainR.status === 0
    ? git(['merge-base', '--is-ancestor', headR.stdout, mainR.stdout])
    : { status: 1 };
  assertReleaseTag({
    tag,
    pkgVersion: version,
    head: headR.stdout,
    tagCommit: tagR.status === 0 ? tagR.stdout : '',
    mainCommit: mainR.status === 0 ? mainR.stdout : '',
    isAncestor: ancestorR.status === 0,
  });
  console.log('✓ 发布标签 ' + tag + ' 与 package.json ' + version + ' 一致，提交 ' + headR.stdout.slice(0, 7) + ' 已在 origin/main 上');
}

function checksum(files) {
  if (!files.length) throw new Error('用法：checksum <文件...>');
  for (const file of files) {
    const full = path.resolve(file);
    if (!fs.existsSync(full)) throw new Error('待校验文件不存在：' + full);
    const hash = sha256File(full);
    fs.writeFileSync(full + '.sha256', hash + '  ' + path.basename(full) + '\n', 'ascii');
    console.log('✓ ' + path.basename(full) + '.sha256  ' + hash.slice(0, 16) + '…');
  }
}

function writeNotes(outFile) {
  if (!outFile) throw new Error('用法：notes <输出文件>');
  const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
  const notes = extractChangelogNotes(changelog, version);
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, notes + '\n', 'utf8');
  console.log('✓ Release 说明已写入 ' + outFile);
}

function assetPaths() {
  const releaseDir = path.join(root, 'release');
  const aliasesDir = path.join(releaseDir, 'latest-aliases');
  return [
    ...expectedVersionedAssetNames(version).map((name) => path.join(releaseDir, name)),
    ...expectedAliasNames().map((name) => path.join(aliasesDir, name)),
  ];
}

function verifyRemoteAssets(jsonFile) {
  if (!jsonFile) throw new Error('用法：verify-remote-assets <gh release view --json assets 的输出文件>');
  const parsed = JSON.parse(fs.readFileSync(jsonFile, 'utf8'));
  const actualAssets = Array.isArray(parsed) ? parsed : parsed.assets;
  if (!Array.isArray(actualAssets)) throw new Error('无法从 JSON 中读取 assets 数组');
  const actual = new Map(actualAssets.map((a) => [a.name, a]));
  const expectedPaths = assetPaths();
  const expectedNames = new Set(expectedPaths.map((p) => path.basename(p)));
  const problems = [];
  for (const name of actual.keys()) {
    if (!expectedNames.has(name)) problems.push('远端多出资产：' + name);
  }
  for (const file of expectedPaths) {
    const name = path.basename(file);
    const remote = actual.get(name);
    if (!remote) {
      problems.push('远端缺少资产：' + name);
      continue;
    }
    const size = fs.statSync(file).size;
    if (Number(remote.size) !== size) problems.push('大小不一致：' + name + '（本地 ' + size + '，远端 ' + remote.size + '）');
    const hash = sha256File(file);
    if (remote.digest) {
      if (String(remote.digest).toLowerCase() !== 'sha256:' + hash) problems.push('SHA-256 摘要不一致：' + name);
    } else {
      console.warn('! gh 未返回 digest，仅核对大小：' + name);
    }
  }
  if (problems.length) throw new Error('远端 Release 资产核对失败：\n- ' + problems.join('\n- '));
  console.log('✓ 远端 Release 的 ' + expectedPaths.length + ' 个资产文件名、大小与 SHA-256 摘要均与本地一致');
}

function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'guard') guard();
  else if (command === 'checksum') checksum(args);
  else if (command === 'notes') writeNotes(args[0]);
  else if (command === 'asset-paths') process.stdout.write(assetPaths().join('\n') + '\n');
  else if (command === 'asset-names') {
    process.stdout.write([...expectedVersionedAssetNames(version), ...expectedAliasNames()].join('\n') + '\n');
  } else if (command === 'verify-remote-assets') verifyRemoteAssets(args[0]);
  else {
    console.error('用法：node build/release-ci.mjs guard | checksum <file...> | notes <out> | asset-paths | asset-names | verify-remote-assets <json>');
    process.exitCode = 2;
  }
}

try {
  if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
} catch (error) {
  console.error('✗ ' + (error?.message || error));
  process.exitCode = 1;
}
