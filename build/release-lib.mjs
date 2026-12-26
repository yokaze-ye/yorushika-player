/**
 * 发布校验与 latest 别名准备的共享工具（只读校验 + 本地文件生成，不联网、不打印私钥）。
 * 供 release-gate.mjs、release-prepare.mjs 和 tests/release-tools.mjs 使用。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { verifyUpdateManifest } from './update-manifest.mjs';

export const LATEST_WIN = 'yorushika-player-windows-x64.zip';
export const LATEST_LINUX = 'yorushika-player-linux-x64.tar.gz';

export function winZipName(version) {
  return `yorushika-player-${version}-win-x64.zip`;
}
export function linuxTarName(version) {
  return `yorushika-player-${version}-linux-x64.tar.gz`;
}
export function bundleZipName(version) {
  return `Yorushika-${version}-win-linux-bundle.zip`;
}

/** 15 个发布资产里的 4 个固定名 latest 别名。 */
export function expectedAliasNames() {
  return [LATEST_WIN, `${LATEST_WIN}.sha256`, LATEST_LINUX, `${LATEST_LINUX}.sha256`];
}

/** 15 个发布资产里的 11 个版本化资产。 */
export function expectedVersionedAssetNames(version) {
  const win = winZipName(version);
  const linux = linuxTarName(version);
  const bundle = bundleZipName(version);
  return [
    win,
    `${win}.sha256`,
    `${win}.sig`,
    win.replace(/\.zip$/, '.release.json'),
    linux,
    `${linux}.sha256`,
    bundle,
    `${bundle}.sha256`,
    'update.json',
    'THIRD_PARTY_NOTICES.md',
    'sbom.cdx.json',
  ];
}

export function sha256File(file) {
  const hash = crypto.createHash('sha256');
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.allocUnsafe(1024 * 1024);
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      hash.update(buf.subarray(0, n));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest('hex');
}

export function publicKeyFingerprint(keyOrPem) {
  const key = typeof keyOrPem === 'string' ? crypto.createPublicKey(keyOrPem) : keyOrPem;
  return crypto.createHash('sha256').update(key.export({ type: 'spki', format: 'der' })).digest('hex');
}

/** 读取 `sha256sum` 格式的校验文件并返回小写哈希与文件名。 */
export function parseSha256File(sumPath) {
  if (!fs.existsSync(sumPath)) throw new Error(`缺少校验文件：${path.basename(sumPath)}`);
  const lines = fs.readFileSync(sumPath, 'utf8').trim().split(/\r?\n/);
  const m = /^([0-9a-fA-F]{64})\s+\*?(.+?)\s*$/.exec(lines[0] || '');
  if (!m) throw new Error(`校验文件格式无效：${path.basename(sumPath)}`);
  return { sha256: m[1].toLowerCase(), file: m[2] };
}

/**
 * 校验 dataPath 对应的 .sha256 文件：文件必须存在、第一行文件名必须等于预期文件名、哈希必须严格相等。
 * 返回 {sha256, file}。
 */
export function verifySha256File(dataPath, sumPath, expectedFileName) {
  if (!fs.existsSync(dataPath)) throw new Error(`缺少待校验文件：${path.basename(dataPath)}`);
  const sum = parseSha256File(sumPath);
  const expectedName = expectedFileName || path.basename(dataPath);
  if (sum.file !== expectedName) throw new Error(`校验文件中的文件名是 ${sum.file}，预期 ${expectedName}`);
  const actual = sha256File(dataPath);
  if (sum.sha256 !== actual) throw new Error(`SHA-256 与校验文件不一致：${path.basename(dataPath)}`);
  return { sha256: actual, file: expectedName };
}

/** 校验 Windows release manifest：大小、SHA-256、固定公钥 Ed25519 签名；拒绝清单自带公钥替换。 */
export function verifyOfficialReleaseManifest({ zipPath, manifestPath, publicKeyPem, expectedVersion }) {
  if (!fs.existsSync(zipPath)) throw new Error(`缺少压缩包：${path.basename(zipPath)}`);
  if (!fs.existsSync(manifestPath)) throw new Error(`缺少 release manifest：${path.basename(manifestPath)}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const actualSha = sha256File(zipPath);
  const size = fs.statSync(zipPath).size;
  if (manifest.file !== path.basename(zipPath)) throw new Error('release manifest 的 file 字段与压缩包名不一致');
  if (manifest.version !== expectedVersion) throw new Error(`release manifest 版本 ${manifest.version} 与预期 ${expectedVersion} 不一致`);
  if (Number(manifest.size) !== size) throw new Error(`release manifest 大小 ${manifest.size} 与压缩包 ${size} 不一致`);
  if (String(manifest.sha256 || '').toLowerCase() !== actualSha) throw new Error('release manifest 的 sha256 与压缩包不一致');
  if (manifest.algorithm !== 'sha256+ed25519') throw new Error(`release manifest 算法不受支持：${manifest.algorithm}`);
  const trustedPem = String(publicKeyPem).trim();
  const trustedKey = crypto.createPublicKey(trustedPem);
  if (manifest.publicKey && String(manifest.publicKey).trim() !== trustedPem) {
    throw new Error('release manifest 内公钥与固定公钥不一致');
  }
  const signature = Buffer.from(String(manifest.signature || ''), 'base64');
  if (!signature.length || !crypto.verify(null, Buffer.from(actualSha, 'hex'), trustedKey, signature)) {
    throw new Error('release manifest 的 Ed25519 签名验证失败');
  }
  return { manifest, sha256: actualSha, size, fingerprint: publicKeyFingerprint(trustedKey) };
}

function isOfficialWinAssetUrl(rawUrl, version) {
  const fileName = winZipName(version);
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.port || u.username || u.password || u.search || u.hash) return false;
    const parts = u.pathname.split('/').filter(Boolean);
    return (
      parts.length === 6 &&
      parts[0].toLowerCase() === 'yokaze-ye' &&
      parts[1] === 'yorushika-player' &&
      parts[2] === 'releases' &&
      parts[3] === 'download' &&
      parts[4] === `v${version}` &&
      parts[5] === fileName
    );
  } catch {
    return false;
  }
}

/** 校验 update.json：固定公钥验签、stable 通道、官方资产 URL、sha256/size 对应本地 Windows zip。 */
export function verifyUpdateManifestForZip({ manifestPath, zipPath, publicKeyPem, expectedVersion }) {
  if (!fs.existsSync(manifestPath)) throw new Error('缺少 update.json');
  if (!fs.existsSync(zipPath)) throw new Error(`缺少压缩包：${path.basename(zipPath)}`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== expectedVersion) throw new Error(`update.json 版本 ${manifest.version} 与预期 ${expectedVersion} 不一致`);
  if (manifest.channel !== 'stable') throw new Error('update.json 的 channel 必须为 stable');
  if (!verifyUpdateManifest(manifest, publicKeyPem)) throw new Error('update.json 的 Ed25519 签名验证失败');
  if (!isOfficialWinAssetUrl(manifest.url, expectedVersion)) throw new Error('update.json 的 url 不是本仓库该版本的官方 Windows 资产地址');
  const actualSha = sha256File(zipPath);
  const size = fs.statSync(zipPath).size;
  if (String(manifest.sha256 || '').toLowerCase() !== actualSha) throw new Error('update.json 的 sha256 与压缩包不一致');
  if (Number(manifest.size) !== size) throw new Error('update.json 的 size 与压缩包不一致');
  return manifest;
}

/**
 * 完整校验本地 release/ 目录里的 11 个版本化资产（不校验 latest 别名）。
 * 返回各文件大小/哈希，供上传清单使用。
 */
export function validateReleaseDirectory({ releaseDir, version, publicKeyPem, versionInfo }) {
  const names = expectedVersionedAssetNames(version);
  const missing = names.filter((name) => !fs.existsSync(path.join(releaseDir, name)));
  if (missing.length) throw new Error('缺少版本化发布资产：' + missing.join(', '));
  for (const name of names) {
    if (fs.statSync(path.join(releaseDir, name)).size === 0) throw new Error(`发布资产为空：${name}`);
  }

  const win = winZipName(version);
  const winPath = path.join(releaseDir, win);
  const manifestPath = path.join(releaseDir, win.replace(/\.zip$/, '.release.json'));
  const verified = verifyOfficialReleaseManifest({ zipPath: winPath, manifestPath, publicKeyPem, expectedVersion: version });

  if (versionInfo) {
    if (versionInfo.version !== version) throw new Error(`resources/version.json 版本 ${versionInfo.version} 与 package.json ${version} 不一致`);
    if (verified.manifest.buildId !== versionInfo.buildId) {
      throw new Error(`release manifest 构建指纹 ${verified.manifest.buildId} 与 resources/version.json ${versionInfo.buildId} 不一致`);
    }
    if (verified.manifest.buildTime !== `${versionInfo.date} ${versionInfo.time}`) throw new Error('release manifest 构建时间与 resources/version.json 不一致');
  }

  verifySha256File(winPath, `${winPath}.sha256`, win);
  const sigPath = `${winPath}.sig`;
  if (!fs.existsSync(sigPath)) throw new Error(`缺少签名文件：${path.basename(sigPath)}`);
  if (fs.readFileSync(sigPath, 'utf8').trim() !== verified.manifest.signature) throw new Error('.zip.sig 与 release manifest 的 signature 不一致');

  const linux = linuxTarName(version);
  verifySha256File(path.join(releaseDir, linux), path.join(releaseDir, `${linux}.sha256`), linux);
  const bundle = bundleZipName(version);
  verifySha256File(path.join(releaseDir, bundle), path.join(releaseDir, `${bundle}.sha256`), bundle);

  verifyUpdateManifestForZip({
    manifestPath: path.join(releaseDir, 'update.json'),
    zipPath: winPath,
    publicKeyPem,
    expectedVersion: version,
  });

  const notices = fs.readFileSync(path.join(releaseDir, 'THIRD_PARTY_NOTICES.md'), 'utf8');
  if (!notices.includes(version)) throw new Error('THIRD_PARTY_NOTICES.md 未包含当前版本号');
  let sbom;
  try {
    sbom = JSON.parse(fs.readFileSync(path.join(releaseDir, 'sbom.cdx.json'), 'utf8'));
  } catch {
    throw new Error('sbom.cdx.json 不是合法 JSON');
  }
  if (sbom?.metadata?.component?.version !== version) throw new Error('sbom.cdx.json 的组件版本与当前版本不一致');

  return { verified, names };
}

function aliasPairs(version) {
  return [
    { alias: LATEST_WIN, source: winZipName(version) },
    { alias: LATEST_LINUX, source: linuxTarName(version) },
  ];
}

/** 从版本化 zip / tar.gz 生成本地 latest 别名（字节相同的副本 + 文件名改为别名自身的 .sha256）。 */
export function prepareLatestAliases({ releaseDir, version, aliasesDir }) {
  fs.mkdirSync(aliasesDir, { recursive: true });
  const created = [];
  for (const { alias, source } of aliasPairs(version)) {
    const src = path.join(releaseDir, source);
    if (!fs.existsSync(src)) throw new Error(`缺少源文件：${source}`);
    const sourceHash = sha256File(src);
    const dst = path.join(aliasesDir, alias);
    fs.copyFileSync(src, dst);
    if (sha256File(dst) !== sourceHash) throw new Error(`别名副本与源文件字节不一致：${alias}`);
    fs.writeFileSync(`${dst}.sha256`, `${sourceHash}  ${alias}\n`, 'utf8');
    created.push(`${alias}.sha256`);
  }
  return created;
}

/** 校验别名目录：副本与版本化源文件字节一致，.sha256 内容中的文件名是别名自身且哈希一致。 */
export function verifyLatestAliases({ releaseDir, version, aliasesDir }) {
  for (const { alias, source } of aliasPairs(version)) {
    const src = path.join(releaseDir, source);
    const dst = path.join(aliasesDir, alias);
    if (!fs.existsSync(src)) throw new Error(`缺少源文件：${source}`);
    if (!fs.existsSync(dst)) throw new Error(`缺少 latest 别名：${alias}`);
    if (fs.statSync(src).size !== fs.statSync(dst).size) throw new Error(`latest 别名大小与版本化文件不一致：${alias}`);
    if (sha256File(src) !== sha256File(dst)) throw new Error(`latest 别名与版本化文件字节不一致：${alias}`);
    verifySha256File(dst, `${dst}.sha256`, alias);
  }
}

/** 生成 15 个预期上传资产的清单（11 个版本化 + 4 个 latest 别名）。 */
export function buildUploadPlan({ releaseDir, version, aliasesDir }) {
  const rootDir = path.dirname(releaseDir);
  const plan = [];
  for (const name of expectedVersionedAssetNames(version)) {
    const full = path.join(releaseDir, name);
    if (!fs.existsSync(full)) throw new Error(`缺少发布资产：${name}`);
    plan.push({ group: 'versioned', name, size: fs.statSync(full).size, sha256: sha256File(full), localPath: path.relative(rootDir, full) });
  }
  for (const { alias, source } of aliasPairs(version)) {
    const full = path.join(aliasesDir, alias);
    if (!fs.existsSync(full)) throw new Error(`缺少 latest 别名：${alias}`);
    if (!fs.existsSync(path.join(aliasesDir, `${alias}.sha256`))) throw new Error(`缺少 latest 别名校验文件：${alias}.sha256`);
    plan.push({ group: 'latest-alias', name: alias, size: fs.statSync(full).size, sha256: sha256File(full), localPath: path.relative(rootDir, full), source });
    const sumName = `${alias}.sha256`;
    const sumFull = path.join(aliasesDir, sumName);
    plan.push({ group: 'latest-alias', name: sumName, size: fs.statSync(sumFull).size, sha256: sha256File(sumFull), localPath: path.relative(rootDir, sumFull), source: `${source}.sha256` });
  }
  return plan;
}

/** 生成发布上传清单文本（供人工按清单上传 GitHub Release，不包含任何 token）。 */
export function formatUploadPlan({ version, plan }) {
  const versioned = plan.filter((p) => p.group === 'versioned');
  const aliases = plan.filter((p) => p.group === 'latest-alias');
  const fmt = (p, i) => `${String(i).padStart(2, '0')}  ${p.name}  ${p.size}  ${p.sha256}  ${p.localPath.replace(/\\/g, '/')}`;
  return [
    `Yorushika Player ${version} — 发布资产上传清单（共 ${plan.length} 个）`,
    '',
    `第一步：把以下 ${versioned.length} 个版本化资产上传到 GitHub Release tag v${version}：`,
    ...versioned.map((p, i) => fmt(p, i + 1)),
    '',
    `第二步：把以下 ${aliases.length} 个 latest 别名上传到同一个 Release（文件名必须完全一致）：`,
    ...aliases.map((p, i) => fmt(p, versioned.length + i + 1)),
    '',
    '备注：latest 别名与版本化 zip/tar.gz 字节完全一致；其 .sha256 文件内容中的文件名已改为别名自身。',
    '不要上传 release/ 里的旧版本、beta 或测试包；发布完成后请重新下载并核对全部 15 个资产。',
    '',
  ].join('\n');
}
