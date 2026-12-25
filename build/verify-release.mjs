/**
 * 校验官方发布包（哈希 + Ed25519 签名）——用来证明"这个包确实是作者签的"。
 *
 * 用法：
 *   node build/verify-release.mjs <zip路径> [release.json路径] [--public-key 固定公钥]
 * 未指定公钥时使用仓库内 resources/update-public.pem；绝不信任清单自带的公钥。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const [zip, manifestArg, ...rest] = process.argv.slice(2);
const manifestPath = manifestArg || (zip ? zip.replace(/\.zip$/i, '') + '.release.json' : '');
const keyIdx = rest.indexOf('--public-key');
const publicKeyPath = keyIdx >= 0 ? rest[keyIdx + 1] : path.join(import.meta.dirname, '..', 'resources', 'update-public.pem');
if (!zip || !fs.existsSync(zip)) {
  console.error('用法：node build/verify-release.mjs <zip路径> [release.json]');
  process.exit(2);
}
if (!manifestPath || !fs.existsSync(manifestPath)) {
  console.error('找不到清单文件：' + (manifestPath || '(未指定)'));
  process.exit(2);
}
if (!publicKeyPath || !fs.existsSync(publicKeyPath)) {
  console.error('找不到可信公钥文件：' + (publicKeyPath || '(未指定)'));
  process.exit(2);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const buf = fs.readFileSync(zip);
const sha256 = crypto.createHash('sha256').update(buf).digest();
const hex = sha256.toString('hex');

console.log('文件 : ' + path.basename(zip));
console.log('大小 : ' + buf.length + ' 字节');
console.log('哈希 : ' + hex);
console.log('可信公钥: ' + path.resolve(publicKeyPath));

if (buf.length !== manifest.size) {
  console.error(`❌ 大小不符：清单 ${manifest.size} 字节，实际 ${buf.length} 字节`);
  process.exit(1);
}
if (hex !== manifest.sha256) {
  console.error('❌ SHA-256 不符 —— 这个包已被修改，不是官方发布包');
  process.exit(1);
}
console.log('✅ SHA-256 与清单一致');

try {
  const trustedPem = fs.readFileSync(publicKeyPath, 'utf8');
  if (manifest.publicKey && String(manifest.publicKey).trim() !== trustedPem.trim()) {
    throw new Error('清单内公钥与可信公钥不一致');
  }
  const publicKey = crypto.createPublicKey(trustedPem);
  const fingerprint = crypto.createHash('sha256').update(publicKey.export({ type: 'spki', format: 'der' })).digest('hex');
  const ok = crypto.verify(null, sha256, publicKey, Buffer.from(manifest.signature, 'base64'));
  if (!ok) throw new Error('verify false');
  console.log('✅ 固定公钥的 Ed25519 签名验证通过');
  console.log('   公钥指纹: ' + fingerprint);
  console.log('   版本: ' + manifest.version + ' · 构建: ' + (manifest.buildTime || ''));
  console.log('   构建指纹: ' + (manifest.buildId || '(无)'));
  console.log('\n结论：这是作者（时雨丸子）签名的官方发布包。');
  process.exit(0);
} catch (e) {
  console.error('❌ 签名验证失败：' + e.message);
  process.exit(1);
}
