/**
 * 发布门禁：构建后检查 dist 资源引用完整且没有旧资源残留，并核对 release manifest、
 * 固定公钥 Ed25519 签名、zip.sha256、zip.sig、update.json、以及存在的 Linux/合并包 SHA-256。
 *   node build/release-gate.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
  winZipName,
  linuxTarName,
  bundleZipName,
  verifySha256File,
  verifyOfficialReleaseManifest,
  verifyUpdateManifestForZip,
} from './release-lib.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = (msg) => console.log('✓ ' + msg);

const render = path.join(root, 'dist', 'render');
const pages = ['index.html', 'desktop-lyrics.html'];
const refs = [];
for (const page of pages) {
  const pagePath = path.join(render, page);
  if (!fs.existsSync(pagePath)) {
    fail(`缺少渲染页面：${page}`);
    continue;
  }
  const html = fs.readFileSync(pagePath, 'utf8');
  refs.push(...[...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map((m) => `${page}: ${m[1].replace(/^\.\//, '')}`));
}
const assetDir = path.join(render, 'assets');
const assets = fs.existsSync(assetDir) ? fs.readdirSync(assetDir).filter((f) => /\.(js|css)$/.test(f)) : [];
const missing = refs.filter((r) => !fs.existsSync(path.join(render, r.replace(/^[^:]+: /, ''))));
const unreferenced = assets.filter((a) => !refs.some((r) => r.includes('assets/' + a)));
if (missing.length) fail('页面引用了不存在的资源：' + missing.join(', '));
else if (fs.existsSync(path.join(render, 'index.html')) && fs.existsSync(path.join(render, 'desktop-lyrics.html'))) {
  ok('index.html 与 desktop-lyrics.html 引用的资源全部存在');
}
if (unreferenced.length) fail('assets 存在未被页面引用的旧资源：' + unreferenced.join(', '));
else ok('assets 没有未被页面引用的 JS/CSS');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.join(root, 'release');
const zip = path.join(releaseDir, winZipName(pkg.version));
const manifestPath = zip.replace(/\.zip$/, '.release.json');
const publicKeyPath = path.join(root, 'resources', 'update-public.pem');
const publicKeyPem = fs.existsSync(publicKeyPath) ? fs.readFileSync(publicKeyPath, 'utf8') : '';
if (!fs.existsSync(zip) || !fs.existsSync(manifestPath)) {
  fail('缺少 Windows zip 或 release manifest，请先运行 build/package.mjs 与 sign-release.mjs');
} else {
  let verified = null;
  try {
    if (!publicKeyPem) throw new Error('缺少资源公钥 resources/update-public.pem');
    verified = verifyOfficialReleaseManifest({ zipPath: zip, manifestPath, publicKeyPem, expectedVersion: pkg.version });
    ok('manifest 版本与 package 一致');
    ok('zip 的实际 SHA-256 与 manifest 一致');
    ok(`release manifest 的 Ed25519 签名通过（固定公钥指纹 ${verified.fingerprint.slice(0, 16)}…）`);
  } catch (error) {
    fail('Windows release manifest：' + (error?.message || error));
  }
  try {
    verifySha256File(zip, zip + '.sha256', path.basename(zip));
    ok('zip.sha256 校验文件存在且与 zip 一致');
  } catch (error) {
    fail('zip.sha256：' + (error?.message || error));
  }
  if (verified) {
    try {
      const sigPath = zip + '.sig';
      if (!fs.existsSync(sigPath)) throw new Error('缺少 ' + path.basename(sigPath));
      if (fs.readFileSync(sigPath, 'utf8').trim() !== verified.manifest.signature) throw new Error('.zip.sig 与 release manifest 的 signature 不一致');
      ok('zip.sig 与 release manifest 一致');
    } catch (error) {
      fail('zip.sig：' + (error?.message || error));
    }
    try {
      const versionInfo = JSON.parse(fs.readFileSync(path.join(root, 'resources', 'version.json'), 'utf8'));
      if (versionInfo.version !== pkg.version) throw new Error(`version.json 版本 ${versionInfo.version} 与 package ${pkg.version} 不一致`);
      if (versionInfo.buildId !== verified.manifest.buildId) throw new Error(`manifest 构建指纹 ${verified.manifest.buildId} 与 version.json ${versionInfo.buildId} 不一致`);
      if (`${versionInfo.date} ${versionInfo.time}` !== verified.manifest.buildTime) throw new Error('manifest 构建时间与 version.json 不一致');
      ok('manifest 的版本/构建指纹/构建时间与 resources/version.json 一致');
    } catch (error) {
      fail('version.json：' + (error?.message || error));
    }
  }
  try {
    verifyUpdateManifestForZip({
      manifestPath: path.join(releaseDir, 'update.json'),
      zipPath: zip,
      publicKeyPem,
      expectedVersion: pkg.version,
    });
    ok('update.json 固定公钥验签、官方资产 URL、sha256/size 均一致');
  } catch (error) {
    fail('update.json：' + (error?.message || error));
  }
  for (const [name, label] of [
    [linuxTarName(pkg.version), 'Linux tar.gz'],
    [bundleZipName(pkg.version), 'Windows+Linux 合并包'],
  ]) {
    const artifact = path.join(releaseDir, name);
    if (!fs.existsSync(artifact)) {
      console.log(`! 未找到 ${label}（本次不发布该包可忽略；完整发版请运行 release-prepare.mjs）`);
      continue;
    }
    try {
      verifySha256File(artifact, artifact + '.sha256', name);
      ok(`${label} 的 .sha256 校验文件一致`);
    } catch (error) {
      fail(`${label}：` + (error?.message || error));
    }
  }
}

const installedIdx = process.argv.indexOf('--installed');
if (installedIdx >= 0 && fs.existsSync(zip)) {
  const installed = path.resolve(process.argv[installedIdx + 1] || '');
  if (!fs.existsSync(installed)) fail('--installed 目录不存在：' + installed);
  else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'yoru-release-gate-'));
    try {
      execFileSync('tar.exe', ['-xf', zip, '-C', tmp]);
      const list = (dir) => {
        const out = [];
        const walk = (d) => {
          for (const ent of fs.readdirSync(d, { withFileTypes: true })) {
            const full = path.join(d, ent.name);
            if (ent.isDirectory()) walk(full);
            else out.push(path.relative(dir, full).replace(/\\/g, '/'));
          }
        };
        walk(dir);
        return out.sort();
      };
      const zipFiles = list(tmp);
      const instFiles = list(installed);
      const extra = instFiles.filter((f) => !zipFiles.includes(f));
      const missing = zipFiles.filter((f) => !instFiles.includes(f));
      const changed = zipFiles
        .filter((f) => instFiles.includes(f))
        .filter((f) => {
          const h = (p) => crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
          return h(path.join(tmp, f)) !== h(path.join(installed, f));
        });
      if (extra.length) fail(`安装目录多出归档外文件：${extra.slice(0, 8).join(', ')}${extra.length > 8 ? ' …' : ''}`);
      else ok('安装目录没有归档外文件');
      if (missing.length) fail(`安装目录缺少文件：${missing.slice(0, 8).join(', ')}`);
      else ok('安装目录与 zip 文件清单一致');
      if (changed.length) fail(`安装目录有 ${changed.length} 个文件与 zip 内容不一致`);
      else ok('所有文件 SHA-256 与 zip 内容一致');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
}

if (!process.exitCode) console.log(`\n发布门禁通过（${pkg.version}）。`);
