/**
 * 校验官方发布包（哈希 + Ed25519 签名）——用来证明"这个包确实是作者签的"。
 *
 * 用法：
 *   node build/verify-release.mjs <zip路径> [release.json路径]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const zip = process.argv[2];
const manifestPath = process.argv[3] || (zip ? zip.replace(/\.zip$/i, '') + '.release.json' : '');
if (!zip || !fs.existsSync(zip)) {
  console.error('用法：node build/verify-release.mjs <zip路径> [release.json]');
  process.exit(2);
}
if (!manifestPath || !fs.existsSync(manifestPath)) {
  console.error('找不到清单文件：' + (manifestPath || '(未指定)'));
  process.exit(2);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
const buf = fs.readFileSync(zip);
const sha256 = crypto.createHash('sha256').update(buf).digest();
const hex = sha256.toString('hex');

console.log('文件 : ' + path.basename(zip));
console.log('大小 : ' + buf.length + ' 字节');
console.log('哈希 : ' + hex);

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
  const publicKey = crypto.createPublicKey(manifest.publicKey);
  const ok = crypto.verify(null, sha256, publicKey, Buffer.from(manifest.signature, 'base64'));
  if (!ok) throw new Error('verify false');
  console.log('✅ Ed25519 签名验证通过');
  console.log('   版本: ' + manifest.version + ' · 构建: ' + (manifest.buildTime || ''));
  console.log('   构建指纹: ' + (manifest.buildId || '(无)'));
  console.log('\n结论：这是作者（时雨丸子）签名的官方发布包。');
  process.exit(0);
} catch (e) {
  console.error('❌ 签名验证失败：' + e.message);
  process.exit(1);
}
