/**
 * 更新清单 Ed25519 签名/验签工具（不下载、不安装，供更新服务器与客户端共用格式）。
 *   sign:   node build/update-manifest.mjs sign --version 1.1.17 --url https://.../app.zip --sha256 <hex> --out release/update.json
 *   verify: node build/update-manifest.mjs verify release/update.json --public-key public.pem
 * 签名覆盖除 signature 外所有字段的稳定 JSON，避免 URL/版本/哈希被替换。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FIELDS = ['version', 'url', 'sha256', 'size', 'minVersion', 'notes', 'publishedAt', 'channel'];
function stable(v) {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}';
  return JSON.stringify(v);
}
export function updatePayload(manifest) {
  const out = {};
  for (const k of FIELDS) if (manifest[k] !== undefined) out[k] = manifest[k];
  return Buffer.from(stable(out), 'utf8');
}
export function signUpdateManifest(manifest, privateKeyPem) {
  return { ...manifest, signature: crypto.sign(null, updatePayload(manifest), crypto.createPrivateKey(privateKeyPem)).toString('base64'), algorithm: 'ed25519' };
}
export function verifyUpdateManifest(manifest, publicKeyPem) {
  if (!manifest || typeof manifest.signature !== 'string' || manifest.algorithm !== 'ed25519') return false;
  if (!/^[0-9a-f]{64}$/i.test(String(manifest.sha256 || ''))) return false;
  try {
    return crypto.verify(null, updatePayload(manifest), crypto.createPublicKey(publicKeyPem), Buffer.from(manifest.signature, 'base64'));
  } catch {
    return false;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [cmd, ...args] = process.argv.slice(2);
  const get = (name) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : ''; };
  if (cmd === 'sign') {
    const key = fs.readFileSync(get('private') || path.join(import.meta.dirname, 'signing', 'private.pem'), 'utf8');
    const manifest = signUpdateManifest({ version: get('version'), url: get('url'), sha256: get('sha256').toLowerCase(), ...(get('size') ? { size: Number(get('size')) } : {}), minVersion: get('minVersion') || undefined, notes: get('notes') || undefined, publishedAt: new Date().toISOString(), channel: get('channel') || 'stable' }, key);
    if (!/^https:\/\//.test(manifest.url)) throw new Error('更新 URL 必须是 HTTPS');
    fs.writeFileSync(get('out'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');
    console.log('signed:', get('out'));
  } else if (cmd === 'verify') {
    const manifest = JSON.parse(fs.readFileSync(args[0], 'utf8'));
    console.log(verifyUpdateManifest(manifest, fs.readFileSync(get('public-key'), 'utf8')) ? 'update manifest signature OK' : 'update manifest signature BAD');
    if (!verifyUpdateManifest(manifest, fs.readFileSync(get('public-key'), 'utf8'))) process.exitCode = 1;
  } else {
    console.error('usage: update-manifest.mjs sign ... | verify manifest --public-key pub.pem');
    process.exitCode = 1;
  }
}
