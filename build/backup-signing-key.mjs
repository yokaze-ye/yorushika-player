/**
 * 签名私钥的加密备份、恢复演练与恢复工具（scrypt + AES-256-GCM，仅使用 Node 内置 crypto）。
 * 私钥只在内存中处理；备份文件不会包含私钥明文，脚本也不会打印私钥。
 *
 * 用法：
 *   node build/backup-signing-key.mjs create [--out <备份文件>] [--key <private.pem>] [--public-key <public.pem>] [--force]
 *   node build/backup-signing-key.mjs verify <备份文件> [--public-key <public.pem>]   # 解密到内存并核对固定公钥，不写文件
 *   node build/backup-signing-key.mjs restore <备份文件> [--out <private.pem>] [--public-key <public.pem>] [--force]
 *   node build/backup-signing-key.mjs rekey <备份文件> [--out <新备份文件>] [--public-key <public.pem>] [--force]  # 用新口令重新加密备份
 *
 * 口令在交互式终端中隐藏输入（create 需输入两次）；自动化场景可设置环境变量
 * YORU_KEY_BACKUP_PASSPHRASE（旧口令）与 YORU_KEY_BACKUP_NEW_PASSPHRASE（rekey 的新口令），
 * 不会写入磁盘；不要把它们写进仓库或 CI 日志。
 * 默认备份位置：仓库外 ../backups/signing/（不提交进 Git）。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { publicKeyFingerprint } from './release-lib.mjs';

export const BACKUP_FORMAT = 'yorushika-signing-key-backup';
export const BACKUP_VERSION = 1;
const SCRYPT = { N: 65536, r: 8, p: 1, maxmem: 256 * 1024 * 1024 };
const MIN_PASSPHRASE = 8;

function headerFor(backup) {
  return {
    format: backup.format,
    version: backup.version,
    createdAt: backup.createdAt,
    kdf: {
      name: backup.kdf?.name,
      N: backup.kdf?.N,
      r: backup.kdf?.r,
      p: backup.kdf?.p,
      salt: backup.kdf?.salt,
    },
    cipher: { name: backup.cipher?.name, iv: backup.cipher?.iv },
    publicKeyFingerprint: backup.publicKeyFingerprint,
  };
}

export function encryptPrivateKeyPem(privateKeyPem, passphrase, options = {}) {
  if (typeof passphrase !== 'string' || passphrase.length < MIN_PASSPHRASE) throw new Error(`备份口令至少 ${MIN_PASSPHRASE} 个字符`);
  const privateKey = crypto.createPrivateKey(privateKeyPem);
  const fingerprint = publicKeyFingerprint(crypto.createPublicKey(privateKey));
  const salt = options.salt || crypto.randomBytes(16);
  const iv = options.iv || crypto.randomBytes(12);
  const kdf = { name: 'scrypt', N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p, salt: salt.toString('base64') };
  const createdAt = options.createdAt || new Date().toISOString();
  const backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    createdAt,
    kdf,
    cipher: { name: 'aes-256-gcm', iv: iv.toString('base64') },
    publicKeyFingerprint: fingerprint,
  };
  const key = crypto.scryptSync(passphrase, salt, 32, { N: kdf.N, r: kdf.r, p: kdf.p, maxmem: SCRYPT.maxmem });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(JSON.stringify(headerFor(backup)), 'utf8'));
  const ciphertext = Buffer.concat([cipher.update(privateKeyPem, 'utf8'), cipher.final()]);
  return { ...backup, ciphertext: ciphertext.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
}

export function decryptPrivateKeyPem(backup, passphrase) {
  if (!backup || backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION) throw new Error('不是受支持的密钥备份格式');
  const kdf = backup.kdf || {};
  if (kdf.name !== 'scrypt') throw new Error('不支持的密钥派生算法');
  const { N, r, p } = kdf;
  const validKdf =
    Number.isInteger(N) && N >= 16384 && N <= 1 << 20 && (N & (N - 1)) === 0 &&
    Number.isInteger(r) && r >= 1 && r <= 16 &&
    Number.isInteger(p) && p >= 1 && p <= 4;
  if (!validKdf) throw new Error('备份文件的 scrypt 参数无效');
  if (backup.cipher?.name !== 'aes-256-gcm') throw new Error('不支持的加密算法');
  const salt = Buffer.from(String(kdf.salt || ''), 'base64');
  const iv = Buffer.from(String(backup.cipher.iv || ''), 'base64');
  const ciphertext = Buffer.from(String(backup.ciphertext || ''), 'base64');
  const tag = Buffer.from(String(backup.tag || ''), 'base64');
  if (salt.length < 16 || iv.length !== 12 || tag.length !== 16) throw new Error('备份文件字段无效');
  const key = crypto.scryptSync(String(passphrase), salt, 32, { N, r, p, maxmem: SCRYPT.maxmem });
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(Buffer.from(JSON.stringify(headerFor(backup)), 'utf8'));
  decipher.setAuthTag(tag);
  let plaintext;
  try {
    plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('口令错误或备份文件已损坏');
  }
  const privateKey = crypto.createPrivateKey(plaintext);
  const fingerprint = publicKeyFingerprint(crypto.createPublicKey(privateKey));
  if (fingerprint !== backup.publicKeyFingerprint) throw new Error('备份内的公钥指纹不一致');
  return plaintext;
}

/** 更换备份口令：先用旧口令解密，再用新口令与全新 salt/IV 重新加密；私钥本身不变。 */
export function rekeyBackup(backup, oldPassphrase, newPassphrase, options = {}) {
  if (newPassphrase === oldPassphrase) throw new Error('新口令不能与旧口令相同');
  const privateKeyPem = decryptPrivateKeyPem(backup, oldPassphrase);
  return encryptPrivateKeyPem(privateKeyPem, newPassphrase, options);
}

function readHidden(question) {
  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    let value = '';
    const finish = (error) => {
      stdin.off('data', onData);
      if (stdin.isTTY) stdin.setRawMode(false);
      stdin.pause();
      process.stdout.write('\n');
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk) => {
      for (const ch of String(chunk)) {
        if (ch === '\r' || ch === '\n') return finish();
        if (ch === '\u0003') return finish(new Error('已取消输入'));
        if (ch === '\u007f' || ch === '\b') {
          value = value.slice(0, -1);
          continue;
        }
        if (ch < ' ' || ch === '\u001b') continue;
        value += ch;
      }
    };
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    stdin.on('data', onData);
  });
}

async function getPassphrase({ confirm = false, envName = 'YORU_KEY_BACKUP_PASSPHRASE', label = '备份口令' } = {}) {
  const env = process.env[envName];
  if (env) {
    if (env.length < MIN_PASSPHRASE) throw new Error(`${label}至少 ${MIN_PASSPHRASE} 个字符`);
    return env;
  }
  if (!process.stdin.isTTY) throw new Error(`无法隐藏输入${label}：请在交互式终端运行，或设置 ${envName}`);
  const first = await readHidden(`${label}：`);
  if (first.length < MIN_PASSPHRASE) throw new Error(`${label}至少 ${MIN_PASSPHRASE} 个字符`);
  if (confirm) {
    const second = await readHidden(`再次输入${label}：`);
    if (second !== first) throw new Error('两次输入的口令不一致');
  }
  return first;
}

function parseArgs(argv) {
  const [command, ...args] = argv;
  const option = (name) => {
    const i = args.indexOf('--' + name);
    return i >= 0 && args[i + 1] ? args[i + 1] : '';
  };
  const positionals = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
  return { command, option, positionals, force: args.includes('--force') };
}

async function main() {
  const root = path.resolve(import.meta.dirname, '..');
  const { command, option, positionals, force } = parseArgs(process.argv.slice(2));
  const defaultKey = path.join(root, 'build', 'signing', 'private.pem');
  const defaultPublic = path.join(root, 'resources', 'update-public.pem');
  const publicKeyPath = path.resolve(option('public-key') || defaultPublic);
  const publicKeyPem = fs.readFileSync(publicKeyPath, 'utf8');
  const trustedFingerprint = publicKeyFingerprint(publicKeyPem);

  if (command === 'create') {
    const keyPath = path.resolve(option('key') || defaultKey);
    if (!fs.existsSync(keyPath)) throw new Error('找不到私钥：' + keyPath);
    const privateKeyPem = fs.readFileSync(keyPath, 'utf8');
    const privateKey = crypto.createPrivateKey(privateKeyPem);
    const fingerprint = publicKeyFingerprint(crypto.createPublicKey(privateKey));
    if (fingerprint !== trustedFingerprint) throw new Error('私钥与固定公钥不匹配，拒绝备份');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
    const outPath = path.resolve(option('out') || path.join(root, '..', 'backups', 'signing', `yorushika-signing-key-${stamp}.keybackup.json`));
    if (fs.existsSync(outPath) && !force) throw new Error('备份文件已存在（如要覆盖请加 --force）：' + outPath);
    const passphrase = await getPassphrase(true);
    const backup = encryptPrivateKeyPem(privateKeyPem, passphrase);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(backup, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    console.log('✓ 已创建加密备份：' + outPath);
    console.log('  公钥指纹：' + fingerprint);
    console.log('  请把备份文件复制到两个离线位置，并把口令单独保存在密码管理器等安全位置（不要和备份放在一起）。');
    console.log('  恢复演练：node build/backup-signing-key.mjs verify <备份文件>');
  } else if (command === 'verify' || command === 'restore') {
    const backupPath = path.resolve(positionals[0] || option('in') || '');
    if (!backupPath || !fs.existsSync(backupPath)) throw new Error('用法：' + command + ' <备份文件> [--out <private.pem>]');
    const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    const passphrase = await getPassphrase(false);
    const privateKeyPem = decryptPrivateKeyPem(backup, passphrase);
    const fingerprint = publicKeyFingerprint(crypto.createPublicKey(crypto.createPrivateKey(privateKeyPem)));
    if (fingerprint !== trustedFingerprint) throw new Error('备份中的公钥与固定公钥不匹配');
    if (command === 'verify') {
      console.log('✓ 备份可解密，且与固定公钥匹配（未写出任何私钥文件）');
      console.log('  公钥指纹：' + fingerprint);
    } else {
      const outPath = path.resolve(option('out') || defaultKey);
      if (fs.existsSync(outPath) && !force) throw new Error('目标文件已存在（如要覆盖请加 --force）：' + outPath);
      fs.mkdirSync(path.dirname(outPath), { recursive: true });
      fs.writeFileSync(outPath, privateKeyPem, { encoding: 'utf8', mode: 0o600 });
      console.log('✓ 已恢复私钥到：' + outPath);
      console.log('  公钥指纹：' + fingerprint);
      console.log('  恢复后请运行 node build/verify-release.mjs 验证签名链，并不要把该文件复制进仓库。');
    }
  } else if (command === 'rekey') {
    const backupPath = path.resolve(positionals[0] || option('in') || '');
    if (!backupPath || !fs.existsSync(backupPath)) throw new Error('用法：rekey <备份文件> [--out <新备份文件>] [--public-key <public.pem>] [--force]');
    const backup = JSON.parse(fs.readFileSync(backupPath, 'utf8'));
    if (backup.publicKeyFingerprint !== trustedFingerprint) throw new Error('备份的公钥指纹与固定公钥不匹配');
    const oldPassphrase = await getPassphrase({ label: '旧备份口令' });
    const newPassphrase = await getPassphrase({ confirm: true, envName: 'YORU_KEY_BACKUP_NEW_PASSPHRASE', label: '新备份口令' });
    const rekeyed = rekeyBackup(backup, oldPassphrase, newPassphrase);
    // 写盘前先在内存里回解一次，确保新备份可用且仍是固定公钥对应的私钥。
    const checked = decryptPrivateKeyPem(rekeyed, newPassphrase);
    const fingerprint = publicKeyFingerprint(crypto.createPublicKey(crypto.createPrivateKey(checked)));
    if (fingerprint !== trustedFingerprint) throw new Error('新备份与固定公钥不匹配，拒绝写出');
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+$/, '').replace('T', '-');
    const outPath = path.resolve(option('out') || path.join(path.dirname(backupPath), `yorushika-signing-key-${stamp}.keybackup.json`));
    const samePath = outPath === backupPath;
    if (!samePath && fs.existsSync(outPath) && !force) throw new Error('新备份文件已存在（如要覆盖请加 --force）：' + outPath);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const tmpPath = outPath + '.tmp-' + process.pid;
    fs.writeFileSync(tmpPath, JSON.stringify(rekeyed, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmpPath, outPath);
    console.log('✓ 已用新口令重新加密备份：' + outPath);
    console.log('  公钥指纹：' + fingerprint);
    console.log('  请运行 verify 确认新备份可用，再把所有旧备份副本替换掉；旧副本仍可用旧口令解密。');
  } else {
    console.error('用法：');
    console.error('  node build/backup-signing-key.mjs create [--out <备份文件>] [--key <private.pem>] [--public-key <public.pem>] [--force]');
    console.error('  node build/backup-signing-key.mjs verify <备份文件> [--public-key <public.pem>]');
    console.error('  node build/backup-signing-key.mjs restore <备份文件> [--out <private.pem>] [--public-key <public.pem>] [--force]');
    console.error('  node build/backup-signing-key.mjs rekey <备份文件> [--out <新备份文件>] [--public-key <public.pem>] [--force]');
    process.exitCode = 2;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error('✗ 密钥备份/恢复失败：' + (error?.message || error));
    process.exit(1);
  });
}
