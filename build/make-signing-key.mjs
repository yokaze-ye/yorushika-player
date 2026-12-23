/**
 * 生成发布签名用的 Ed25519 密钥对。
 * 私钥只保存在本机 build/signing/private.pem，绝不随发布包分发。
 *
 * 用法：node build/make-signing-key.mjs [--force]
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const dir = path.join(root, 'build', 'signing');
const privPath = path.join(dir, 'private.pem');
const pubPath = path.join(dir, 'public.pem');
const force = process.argv.includes('--force');

if (fs.existsSync(privPath) && !force) {
  console.log('私钥已存在：' + privPath);
  console.log('如需重新生成（会让旧签名全部失效），加 --force');
  process.exit(0);
}

fs.mkdirSync(dir, { recursive: true });
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(privPath, privateKey.export({ type: 'pkcs8', format: 'pem' }), 'utf8');
fs.writeFileSync(pubPath, publicKey.export({ type: 'spki', format: 'pem' }), 'utf8');

console.log('已生成发布签名密钥：');
console.log('  私钥（保密）:', privPath);
console.log('  公钥（公开）:', pubPath);
console.log('\n公钥内容（可贴到发布页/仓库 README）：');
console.log(fs.readFileSync(pubPath, 'utf8').trim());
