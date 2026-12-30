import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  winZipName,
  linuxTarName,
  bundleZipName,
  expectedVersionedAssetNames,
  expectedAliasNames,
  publicKeyFingerprint,
  parseSha256File,
  verifySha256File,
  verifyOfficialReleaseManifest,
  verifyUpdateManifestForZip,
  validateReleaseDirectory,
  prepareLatestAliases,
  verifyLatestAliases,
} from '../build/release-lib.mjs';
import { signUpdateManifest } from '../build/update-manifest.mjs';
import { encryptPrivateKeyPem, decryptPrivateKeyPem, rekeyBackup } from '../build/backup-signing-key.mjs';
import { expectedReleaseTag, extractChangelogNotes, assertReleaseTag } from '../build/release-ci.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sha256 = (data) => crypto.createHash('sha256').update(data).digest('hex');

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yoru-release-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function writeSha(dataPath, name = path.basename(dataPath)) {
  fs.writeFileSync(`${dataPath}.sha256`, `${sha256(fs.readFileSync(dataPath))}  ${name}\n`, 'utf8');
}

function makeKeypair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    pubPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}

test('release assets: 11 个版本化资产 + 4 个 latest 别名 = 15', () => {
  const versioned = expectedVersionedAssetNames('1.2.3');
  const aliases = expectedAliasNames();
  assert.equal(versioned.length, 11);
  assert.equal(aliases.length, 4);
  assert.equal(new Set([...versioned, ...aliases]).size, 15);
  assert.ok(versioned.includes(winZipName('1.2.3')));
  assert.ok(versioned.includes(linuxTarName('1.2.3')));
  assert.ok(versioned.includes(bundleZipName('1.2.3')));
  assert.ok(versioned.includes('update.json'));
  assert.ok(versioned.includes('THIRD_PARTY_NOTICES.md'));
  assert.ok(versioned.includes('sbom.cdx.json'));
});

test('sha256 校验：缺失文件必须失败，哈希/文件名严格匹配', (t) => {
  const dir = tempDir(t);
  const data = path.join(dir, 'app.zip');
  fs.writeFileSync(data, 'hello release');
  writeSha(data);
  assert.deepEqual(parseSha256File(`${data}.sha256`), { sha256: sha256('hello release'), file: 'app.zip' });
  assert.equal(verifySha256File(data, `${data}.sha256`, 'app.zip').sha256, sha256('hello release'));
  assert.throws(() => verifySha256File(data, path.join(dir, 'missing.sha256'), 'app.zip'), /缺少校验文件/);
  fs.writeFileSync(`${data}.sha256`, `${sha256('hello release')}  wrong-name.zip\n`);
  assert.throws(() => verifySha256File(data, `${data}.sha256`, 'app.zip'), /文件名/);
  fs.writeFileSync(`${data}.sha256`, `${'0'.repeat(64)}  app.zip\n`);
  assert.throws(() => verifySha256File(data, `${data}.sha256`, 'app.zip'), /SHA-256/);
});

test('release manifest：固定公钥签名通过，篡改字节或替换公钥被拒绝', (t) => {
  const dir = tempDir(t);
  const { pubPem, privPem } = makeKeypair();
  const other = makeKeypair();
  const version = '1.2.3';
  const zipPath = path.join(dir, winZipName(version));
  fs.writeFileSync(zipPath, 'fake zip bytes');
  const hash = sha256(fs.readFileSync(zipPath));
  const manifest = {
    app: 'Yorushika Player',
    version,
    file: path.basename(zipPath),
    size: fs.statSync(zipPath).size,
    algorithm: 'sha256+ed25519',
    sha256: hash,
    signature: crypto.sign(null, Buffer.from(hash, 'hex'), crypto.createPrivateKey(privPem)).toString('base64'),
    publicKey: pubPem,
  };
  const manifestPath = path.join(dir, 'app.release.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  const ok = verifyOfficialReleaseManifest({ zipPath, manifestPath, publicKeyPem: pubPem, expectedVersion: version });
  assert.equal(ok.sha256, hash);
  assert.equal(ok.fingerprint, publicKeyFingerprint(pubPem));
  assert.throws(() => verifyOfficialReleaseManifest({ zipPath, manifestPath, publicKeyPem: other.pubPem, expectedVersion: version }), /公钥|签名/);
  fs.writeFileSync(manifestPath, JSON.stringify({ ...manifest, publicKey: other.pubPem }));
  assert.throws(() => verifyOfficialReleaseManifest({ zipPath, manifestPath, publicKeyPem: pubPem, expectedVersion: version }), /公钥/);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  fs.writeFileSync(zipPath, 'tampered zip bytes');
  assert.throws(() => verifyOfficialReleaseManifest({ zipPath, manifestPath, publicKeyPem: pubPem, expectedVersion: version }), /大小|sha256/);
});

test('update.json：固定公钥验签、官方资产 URL、sha256/size 必须一致', (t) => {
  const dir = tempDir(t);
  const { pubPem, privPem } = makeKeypair();
  const version = '1.2.3';
  const zipPath = path.join(dir, winZipName(version));
  fs.writeFileSync(zipPath, 'app bytes');
  const hash = sha256(fs.readFileSync(zipPath));
  const base = {
    version,
    url: `https://github.com/Yokaze-ye/yorushika-player/releases/download/v${version}/${winZipName(version)}`,
    sha256: hash,
    size: fs.statSync(zipPath).size,
    minVersion: '1.2.0',
    notes: 'test',
    publishedAt: new Date().toISOString(),
    channel: 'stable',
  };
  const manifest = signUpdateManifest(base, privPem);
  const manifestPath = path.join(dir, 'update.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.equal(verifyUpdateManifestForZip({ manifestPath, zipPath, publicKeyPem: pubPem, expectedVersion: version }).version, version);
  for (const bad of [
    { ...manifest, url: 'https://evil.test/app.zip' },
    { ...manifest, channel: 'beta' },
    { ...manifest, version: '9.9.9' },
    { ...manifest, sha256: '0'.repeat(64) },
  ]) {
    fs.writeFileSync(manifestPath, JSON.stringify(bad));
    assert.throws(() => verifyUpdateManifestForZip({ manifestPath, zipPath, publicKeyPem: pubPem, expectedVersion: version }));
  }
  const other = makeKeypair();
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  assert.throws(() => verifyUpdateManifestForZip({ manifestPath, zipPath, publicKeyPem: other.pubPem, expectedVersion: version }), /签名/);
});

test('latest 别名：字节与源文件一致，.sha256 文件名改为别名，篡改后校验失败', (t) => {
  const dir = tempDir(t);
  const version = '1.2.3';
  const releaseDir = path.join(dir, 'release');
  const aliasesDir = path.join(releaseDir, 'latest-aliases');
  fs.mkdirSync(releaseDir, { recursive: true });
  fs.writeFileSync(path.join(releaseDir, winZipName(version)), 'windows zip bytes');
  fs.writeFileSync(path.join(releaseDir, linuxTarName(version)), 'linux tar bytes');
  prepareLatestAliases({ releaseDir, version, aliasesDir });
  verifyLatestAliases({ releaseDir, version, aliasesDir });
  const winAlias = path.join(aliasesDir, 'yorushika-player-windows-x64.zip');
  const linuxAlias = path.join(aliasesDir, 'yorushika-player-linux-x64.tar.gz');
  assert.equal(fs.readFileSync(winAlias, 'utf8'), 'windows zip bytes');
  assert.equal(fs.readFileSync(linuxAlias, 'utf8'), 'linux tar bytes');
  assert.equal(parseSha256File(`${winAlias}.sha256`).file, 'yorushika-player-windows-x64.zip');
  assert.equal(parseSha256File(`${linuxAlias}.sha256`).file, 'yorushika-player-linux-x64.tar.gz');
  fs.writeFileSync(winAlias, 'tampered alias');
  assert.throws(() => verifyLatestAliases({ releaseDir, version, aliasesDir }), /大小|字节不一致/);
  fs.rmSync(`${linuxAlias}.sha256`);
  prepareLatestAliases({ releaseDir, version, aliasesDir });
  fs.rmSync(`${linuxAlias}.sha256`);
  assert.throws(() => verifyLatestAliases({ releaseDir, version, aliasesDir }), /缺少校验文件/);
});

test('validateReleaseDirectory：完整发布目录通过，缺少 .sha256 不再误报通过', (t) => {
  const dir = tempDir(t);
  const { pubPem, privPem } = makeKeypair();
  const version = '1.2.3';
  const releaseDir = path.join(dir, 'release');
  fs.mkdirSync(releaseDir, { recursive: true });
  const winPath = path.join(releaseDir, winZipName(version));
  const linuxPath = path.join(releaseDir, linuxTarName(version));
  const bundlePath = path.join(releaseDir, bundleZipName(version));
  fs.writeFileSync(winPath, 'windows zip bytes');
  fs.writeFileSync(linuxPath, 'linux tar bytes');
  fs.writeFileSync(bundlePath, 'bundle bytes');
  writeSha(winPath);
  writeSha(linuxPath);
  writeSha(bundlePath);
  const hash = sha256(fs.readFileSync(winPath));
  const signature = crypto.sign(null, Buffer.from(hash, 'hex'), crypto.createPrivateKey(privPem)).toString('base64');
  const versionInfo = { version, date: '2026-12-26', time: '22:00', buildId: 'build1234' };
  const releaseManifest = {
    app: 'Yorushika Player',
    version,
    buildId: versionInfo.buildId,
    buildTime: `${versionInfo.date} ${versionInfo.time}`,
    file: path.basename(winPath),
    size: fs.statSync(winPath).size,
    algorithm: 'sha256+ed25519',
    sha256: hash,
    signature,
    publicKey: pubPem,
  };
  fs.writeFileSync(path.join(releaseDir, winZipName(version).replace(/\.zip$/, '.release.json')), JSON.stringify(releaseManifest));
  fs.writeFileSync(`${winPath}.sig`, signature + '\n');
  const update = signUpdateManifest({
    version,
    url: `https://github.com/yokaze-ye/yorushika-player/releases/download/v${version}/${winZipName(version)}`,
    sha256: hash,
    size: fs.statSync(winPath).size,
    minVersion: '1.2.0',
    notes: 'test',
    publishedAt: new Date().toISOString(),
    channel: 'stable',
  }, privPem);
  fs.writeFileSync(path.join(releaseDir, 'update.json'), JSON.stringify(update));
  fs.writeFileSync(path.join(releaseDir, 'THIRD_PARTY_NOTICES.md'), `Generated for yorushika-player ${version}.\n`);
  fs.writeFileSync(path.join(releaseDir, 'sbom.cdx.json'), JSON.stringify({ metadata: { component: { version } } }));
  validateReleaseDirectory({ releaseDir, version, publicKeyPem: pubPem, versionInfo });
  fs.rmSync(`${winPath}.sha256`);
  assert.throws(
    () => validateReleaseDirectory({ releaseDir, version, publicKeyPem: pubPem, versionInfo }),
    /缺少(校验文件|版本化发布资产)/,
  );
});

test('密钥备份：密文不含私钥明文，错误口令/篡改密文被拒绝', (t) => {
  const { privPem, pubPem } = makeKeypair();
  const backup = encryptPrivateKeyPem(privPem, 'correct horse battery staple', { createdAt: '2026-12-26T00:00:00.000Z' });
  const serialized = JSON.stringify(backup);
  assert.ok(!serialized.includes('PRIVATE KEY'));
  assert.ok(!serialized.includes('MC4CAQAwBQYDK2Vw'));
  assert.equal(backup.publicKeyFingerprint, publicKeyFingerprint(pubPem));
  assert.equal(decryptPrivateKeyPem(backup, 'correct horse battery staple'), privPem);
  assert.throws(() => decryptPrivateKeyPem(backup, 'wrong passphrase'), /口令错误|损坏/);
  const tampered = { ...backup, ciphertext: Buffer.from('x'.repeat(32)).toString('base64') };
  assert.throws(() => decryptPrivateKeyPem(tampered, 'correct horse battery staple'), /口令错误|损坏/);
});

test('密钥备份 CLI：create/verify/restore 全流程与错口令退出码', (t) => {
  const dir = tempDir(t);
  const { privPem, pubPem } = makeKeypair();
  const keyPath = path.join(dir, 'private.pem');
  const pubPath = path.join(dir, 'public.pem');
  const backupPath = path.join(dir, 'key.backup.json');
  const restoredPath = path.join(dir, 'restored.pem');
  fs.writeFileSync(keyPath, privPem);
  fs.writeFileSync(pubPath, pubPem);
  const script = path.join(ROOT, 'build', 'backup-signing-key.mjs');
  const env = { ...process.env, YORU_KEY_BACKUP_PASSPHRASE: 'cli-test-passphrase-123' };
  // stdio 使用 ignore，避免在受限沙箱里因管道权限导致 spawn EPERM（CI 上同样适用）。
  const create = spawnSync(process.execPath, [script, 'create', '--key', keyPath, '--public-key', pubPath, '--out', backupPath], { env, stdio: 'ignore' });
  assert.equal(create.status, 0);
  assert.ok(fs.existsSync(backupPath));
  assert.ok(!fs.readFileSync(backupPath, 'utf8').includes('PRIVATE KEY'));
  const verify = spawnSync(process.execPath, [script, 'verify', backupPath, '--public-key', pubPath], { env, stdio: 'ignore' });
  assert.equal(verify.status, 0);
  const restore = spawnSync(process.execPath, [script, 'restore', backupPath, '--public-key', pubPath, '--out', restoredPath], { env, stdio: 'ignore' });
  assert.equal(restore.status, 0);
  assert.equal(fs.readFileSync(restoredPath, 'utf8'), privPem);
  const wrong = spawnSync(process.execPath, [script, 'verify', backupPath, '--public-key', pubPath], { env: { ...env, YORU_KEY_BACKUP_PASSPHRASE: 'wrong-passphrase-000' }, stdio: 'ignore' });
  assert.notEqual(wrong.status, 0);
});

test('密钥备份：更换口令后旧口令失效、新口令恢复同一私钥', (t) => {
  const { privPem } = makeKeypair();
  const oldBackup = encryptPrivateKeyPem(privPem, 'old-passphrase-123', { createdAt: '2026-12-26T00:00:00.000Z' });
  const newBackup = rekeyBackup(oldBackup, 'old-passphrase-123', 'new-passphrase-456', { createdAt: '2026-12-30T00:00:00.000Z' });
  assert.equal(newBackup.publicKeyFingerprint, oldBackup.publicKeyFingerprint);
  assert.notEqual(newBackup.kdf.salt, oldBackup.kdf.salt);
  assert.notEqual(newBackup.cipher.iv, oldBackup.cipher.iv);
  assert.notEqual(newBackup.ciphertext, oldBackup.ciphertext);
  assert.ok(!JSON.stringify(newBackup).includes('PRIVATE KEY'));
  assert.equal(decryptPrivateKeyPem(newBackup, 'new-passphrase-456'), privPem);
  assert.equal(decryptPrivateKeyPem(oldBackup, 'old-passphrase-123'), privPem);
  assert.throws(() => decryptPrivateKeyPem(newBackup, 'old-passphrase-123'), /口令错误|损坏/);
  assert.throws(() => rekeyBackup(oldBackup, 'old-passphrase-123', 'old-passphrase-123'), /不能与旧口令相同/);
  assert.throws(() => rekeyBackup(oldBackup, 'wrong-old-passphrase', 'new-passphrase-456'), /口令错误|损坏/);
  assert.throws(() => rekeyBackup(oldBackup, 'old-passphrase-123', 'short'), /至少 8 个字符/);
});

test('密钥备份 CLI：rekey 更换口令，旧口令打不开新备份', (t) => {
  const dir = tempDir(t);
  const { privPem, pubPem } = makeKeypair();
  const keyPath = path.join(dir, 'private.pem');
  const pubPath = path.join(dir, 'public.pem');
  const backupPath = path.join(dir, 'key.backup.json');
  const rekeyedPath = path.join(dir, 'key.rekeyed.json');
  const restoredPath = path.join(dir, 'restored.pem');
  fs.writeFileSync(keyPath, privPem);
  fs.writeFileSync(pubPath, pubPem);
  const script = path.join(ROOT, 'build', 'backup-signing-key.mjs');
  const oldEnv = { ...process.env, YORU_KEY_BACKUP_PASSPHRASE: 'cli-old-passphrase-123' };
  const create = spawnSync(process.execPath, [script, 'create', '--key', keyPath, '--public-key', pubPath, '--out', backupPath], { env: oldEnv, stdio: 'ignore' });
  assert.equal(create.status, 0);
  const before = fs.readFileSync(backupPath, 'utf8');
  const rekey = spawnSync(process.execPath, [script, 'rekey', backupPath, '--public-key', pubPath, '--out', rekeyedPath], { env: { ...oldEnv, YORU_KEY_BACKUP_NEW_PASSPHRASE: 'cli-new-passphrase-456' }, stdio: 'ignore' });
  assert.equal(rekey.status, 0);
  assert.equal(fs.readFileSync(backupPath, 'utf8'), before);
  assert.ok(!fs.readFileSync(rekeyedPath, 'utf8').includes('PRIVATE KEY'));
  const newEnv = { ...process.env, YORU_KEY_BACKUP_PASSPHRASE: 'cli-new-passphrase-456' };
  const verifyNew = spawnSync(process.execPath, [script, 'verify', rekeyedPath, '--public-key', pubPath], { env: newEnv, stdio: 'ignore' });
  assert.equal(verifyNew.status, 0);
  const verifyOldOnNew = spawnSync(process.execPath, [script, 'verify', rekeyedPath, '--public-key', pubPath], { env: oldEnv, stdio: 'ignore' });
  assert.notEqual(verifyOldOnNew.status, 0);
  const restore = spawnSync(process.execPath, [script, 'restore', rekeyedPath, '--public-key', pubPath, '--out', restoredPath], { env: newEnv, stdio: 'ignore' });
  assert.equal(restore.status, 0);
  assert.equal(fs.readFileSync(restoredPath, 'utf8'), privPem);
});

test('发布工作流：标签守卫、CHANGELOG 说明提取与校验文件生成', (t) => {
  assert.equal(expectedReleaseTag('1.3.3'), 'v1.3.3');
  const changelog = '# Changelog\n\n## 1.3.3 — 2026-12-30（测试）\n\n- 修复甲\n- 修复乙\n\n## 1.3.2 — 2026-12-29（旧版）\n\n- 旧内容\n';
  assert.equal(extractChangelogNotes(changelog, '1.3.3'), '- 修复甲\n- 修复乙');
  assert.throws(() => extractChangelogNotes(changelog, '9.9.9'), /缺少 9\.9\.9 小节/);
  const ok = { tag: 'v1.3.3', pkgVersion: '1.3.3', head: 'a'.repeat(40), tagCommit: 'a'.repeat(40), mainCommit: 'b'.repeat(40), isAncestor: true };
  assert.equal(assertReleaseTag(ok), true);
  assert.throws(() => assertReleaseTag({ ...ok, tag: 'v1.3.4' }), /与 package\.json 版本不一致/);
  assert.throws(() => assertReleaseTag({ ...ok, tagCommit: 'c'.repeat(40) }), /指向/);
  assert.throws(() => assertReleaseTag({ ...ok, isAncestor: false }), /不在 origin\/main/);
  assert.throws(() => assertReleaseTag({ ...ok, tagCommit: '' }), /找不到发布标签/);

  const dir = tempDir(t);
  const data = path.join(dir, 'sample.tar.gz');
  fs.writeFileSync(data, 'release-bytes');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'build', 'release-ci.mjs'), 'checksum', data], { stdio: 'ignore' });
  assert.equal(r.status, 0);
  assert.deepEqual(parseSha256File(data + '.sha256'), { sha256: sha256('release-bytes'), file: 'sample.tar.gz' });
});
