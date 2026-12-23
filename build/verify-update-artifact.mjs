/**
 * 校验更新包：清单 Ed25519 签名、HTTPS URL、sha256/size 与下载到的文件。
 *   node build/verify-update-artifact.mjs update.json app.zip --public-key update-public.pem
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { verifyUpdateManifest } from './update-manifest.mjs';

const [manifestPath, artifactPath, ...rest] = process.argv.slice(2);
const keyIdx = rest.indexOf('--public-key');
const publicKeyPath = keyIdx >= 0 ? rest[keyIdx + 1] : '';
if (!manifestPath || !artifactPath || !publicKeyPath) {
  console.error('usage: verify-update-artifact.mjs <manifest.json> <artifact> --public-key <public.pem>');
  process.exit(1);
}
const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
if (!/^https:\/\//.test(manifest.url || '')) { console.error('✗ 更新 URL 不是 HTTPS'); process.exit(1); }
if (!verifyUpdateManifest(manifest, fs.readFileSync(publicKeyPath, 'utf8'))) { console.error('✗ manifest Ed25519 验签失败'); process.exit(1); }
const buf = fs.readFileSync(artifactPath);
const sha = crypto.createHash('sha256').update(buf).digest('hex');
if (sha !== manifest.sha256) { console.error('✗ 下载文件 SHA-256 与签名清单不一致'); process.exit(1); }
if (manifest.size && Number(manifest.size) !== buf.length) { console.error('✗ 下载文件大小与签名清单不一致'); process.exit(1); }
console.log(`✓ 更新包验签与哈希通过：${manifest.version} ${sha.slice(0, 16)}…`);
