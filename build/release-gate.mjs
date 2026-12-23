/**
 * 发布门禁：构建后检查 dist 资源引用完整且没有旧资源残留，并核对 zip 与 release manifest。
 *   node build/release-gate.mjs
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => { console.error('✗ ' + msg); process.exitCode = 1; };
const ok = (msg) => console.log('✓ ' + msg);

const render = path.join(root, 'dist', 'render');
const html = fs.readFileSync(path.join(render, 'index.html'), 'utf8');
const refs = [...html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)].map((m) => m[1].replace(/^\.\//, ''));
const assetDir = path.join(render, 'assets');
const assets = fs.existsSync(assetDir) ? fs.readdirSync(assetDir).filter((f) => /\.(js|css)$/.test(f)) : [];
const missing = refs.filter((r) => !fs.existsSync(path.join(render, r)));
const unreferenced = assets.filter((a) => !refs.some((r) => r.includes('assets/' + a)));
if (missing.length) fail('index.html 引用了不存在的资源：' + missing.join(', '));
else ok('index.html 引用的资源全部存在');
if (unreferenced.length) fail('assets 存在未引用的旧资源：' + unreferenced.join(', '));
else ok('assets 没有未引用的 JS/CSS');

const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const releaseDir = path.join(root, 'release');
const zip = path.join(releaseDir, `yorushika-player-${pkg.version}-win-x64.zip`);
const manifestPath = zip.replace(/\.zip$/, '.release.json');
if (!fs.existsSync(zip) || !fs.existsSync(manifestPath)) {
  fail('缺少 Windows zip 或 release manifest，请先运行 build/package.mjs 与 sign-release.mjs');
} else {
  const buf = fs.readFileSync(zip);
  const hash = crypto.createHash('sha256').update(buf).digest('hex');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  if (manifest.version !== pkg.version) fail(`manifest 版本 ${manifest.version} 与 package ${pkg.version} 不一致`);
  else ok('manifest 版本与 package 一致');
  if (manifest.sha256 !== hash) fail('zip 的实际 SHA-256 与 manifest 不一致');
  else ok('zip SHA-256 与 manifest 一致');
  const sumFile = zip + '.sha256';
  if (fs.existsSync(sumFile) && !fs.readFileSync(sumFile, 'utf8').trim().split(/\s+/)[0].toLowerCase().includes(hash)) fail('zip.sha256 与 zip 不一致');
  else ok('zip.sha256 校验文件一致');
}

if (!process.exitCode) console.log(`\n发布门禁通过（${pkg.version}）。`);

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
