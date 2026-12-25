/**
 * 生成并签名与当前发布包严格对应的 update.json。
 *   node build/make-update-json.mjs --min-version 1.2.0
 * 版本、文件哈希、大小和更新说明分别取 package.json、release manifest、CHANGELOG。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { signUpdateManifest, verifyUpdateManifest } from './update-manifest.mjs';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const option = (name) => {
  const index = args.indexOf('--' + name);
  return index >= 0 ? args[index + 1] || '' : '';
};

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = String(pkg.version);
const zipName = `yorushika-player-${version}-win-x64.zip`;
const zipPath = path.join(root, 'release', zipName);
const releasePath = zipPath.replace(/\.zip$/, '.release.json');
if (!fs.existsSync(zipPath) || !fs.existsSync(releasePath)) throw new Error('缺少发布 zip 或 release manifest，请先打包并签名');
const release = JSON.parse(fs.readFileSync(releasePath, 'utf8'));
if (release.version !== version || release.file !== zipName) throw new Error('release manifest 与当前版本不一致');

const zip = fs.readFileSync(zipPath);
const digest = crypto.createHash('sha256').update(zip).digest('hex');
if (release.sha256 !== digest || Number(release.size) !== zip.length) throw new Error('release manifest 与 zip 文件不一致');

const changelog = fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8');
const heading = `## ${version} — `;
const start = changelog.indexOf(heading);
if (start < 0) throw new Error(`CHANGELOG 缺少 ${version} 小节`);
const rest = changelog.slice(start);
const next = rest.indexOf('\n## ', 1);
const notes = rest.slice(rest.indexOf('\n') + 1, next < 0 ? undefined : next).trim();
if (!notes) throw new Error('CHANGELOG 当前版本小节为空');

const minVersion = option('min-version') || version;
const manifest = signUpdateManifest(
  {
    version,
    url: `https://github.com/Yokaze-ye/yorushika-player/releases/download/v${version}/${zipName}`,
    sha256: digest,
    size: zip.length,
    minVersion,
    notes,
    publishedAt: new Date().toISOString(),
    channel: 'stable',
  },
  fs.readFileSync(path.join(root, 'build', 'signing', 'private.pem'), 'utf8'),
);
const publicKey = fs.readFileSync(path.join(root, 'resources', 'update-public.pem'), 'utf8');
if (!verifyUpdateManifest(manifest, publicKey)) throw new Error('生成的 update.json 无法用随包公钥验签');

fs.writeFileSync(path.join(root, 'release', 'update.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
console.log(`update.json: v${version}, sha256=${digest.slice(0, 16)}…, size=${zip.length}, minVersion=${minVersion}`);
