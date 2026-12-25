/**
 * 给发布包做 SHA-256 + Ed25519 签名，产出三个文件：
 *   <zip>.sha256      哈希（sha256sum 格式）
 *   <zip>.sig         Base64 签名
 *   release.json      清单（版本、构建指纹、大小、哈希、签名、公钥）
 *
 * 用法：node build/sign-release.mjs [zip路径]
 * 未指定时自动选择 release/ 下最新的 zip。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const signingDir = path.join(root, 'build', 'signing');
const privPath = path.join(signingDir, 'private.pem');

if (!fs.existsSync(privPath)) {
  console.error('没有私钥，请先运行：node build/make-signing-key.mjs');
  process.exit(1);
}

let zip = process.argv[2];
if (!zip) {
  const zips = fs
    .readdirSync(path.join(root, 'release'))
    .filter((f) => f.endsWith('.zip'))
    .map((f) => path.join(root, 'release', f))
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  if (!zips.length) {
    console.error('release/ 下没有 zip');
    process.exit(1);
  }
  zip = zips[0];
}
zip = path.resolve(zip);
if (!fs.existsSync(zip)) {
  console.error('文件不存在：' + zip);
  process.exit(1);
}

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
let buildId = '';
let buildTime = '';
try {
  const v = JSON.parse(fs.readFileSync(path.join(root, 'resources', 'version.json'), 'utf8'));
  buildId = v.buildId || '';
  buildTime = `${v.date} ${v.time}`;
  if (v.version !== pkg.version) {
    console.error('version.json 版本与 package.json 不一致，请先重新执行 package.mjs');
    process.exit(1);
  }
} catch {
  console.error('读取 resources/version.json 失败，请先执行 package.mjs');
  process.exit(1);
}
if (!buildId) {
  console.error('构建指纹为空，请先执行 package.mjs');
  process.exit(1);
}

const buf = fs.readFileSync(zip);
const sha256 = crypto.createHash('sha256').update(buf).digest();
const privateKey = crypto.createPrivateKey(fs.readFileSync(privPath, 'utf8'));
const signature = crypto.sign(null, sha256, privateKey).toString('base64');
const publicKey = crypto.createPublicKey(privateKey).export({ type: 'spki', format: 'pem' }).toString().trim();
const packagedKeyPath = path.join(root, 'resources', 'update-public.pem');
if (!fs.existsSync(packagedKeyPath) || fs.readFileSync(packagedKeyPath, 'utf8').trim() !== publicKey) {
  console.error('签名私钥与随包 update-public.pem 不匹配，拒绝签名');
  process.exit(1);
}

const base = zip.replace(/\.zip$/i, '');
fs.writeFileSync(`${base}.zip.sha256`, `${sha256.toString('hex')}  ${path.basename(zip)}\n`, 'utf8');
fs.writeFileSync(`${base}.zip.sig`, signature + '\n', 'utf8');

const manifest = {
  app: 'Yorushika Player',
  author: '时雨丸子',
  version: pkg.version,
  buildId,
  buildTime,
  file: path.basename(zip),
  size: buf.length,
  algorithm: 'sha256+ed25519',
  sha256: sha256.toString('hex'),
  signature,
  publicKey,
  createdAt: new Date().toISOString(),
};
fs.writeFileSync(`${base}.release.json`, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

console.log('已签名：' + path.basename(zip));
console.log('  版本    : ' + manifest.version);
console.log('  构建指纹: ' + (buildId || '(无)'));
console.log('  SHA-256 : ' + manifest.sha256);
console.log('  签名    : ' + signature.slice(0, 32) + '…');
console.log('  清单    : ' + `${base}.release.json`);
