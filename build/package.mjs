/**
 * 正式打包脚本：
 *   1. 清掉开发/测试残留（Chromium 配置、旧数据目录），避免把本机数据打进包；
 *   2. 计算「构建指纹 buildId」（dist + resources 的内容哈希）并写入 resources/version.json；
 *   3. 调 electron-builder 出 zip。
 *
 * 用法：node build/package.mjs
 */
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const electronDist = path.join(root, 'node_modules', 'electron', 'dist');
const stray = ['YorushikaPlayer-data', 'chromium-profile', '.userdata', 'electron.log'];

for (const name of stray) {
  fs.rmSync(path.join(electronDist, name), { recursive: true, force: true });
}
fs.rmSync(path.join(root, 'release', 'win-unpacked'), { recursive: true, force: true });
console.log('[package] 已清理运行残留');

/* ---------------- 构建指纹 ---------------- */
function walkFiles(dir, { skip = [] } = {}) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (skip.some((s) => p === s || p.startsWith(s + path.sep))) continue;
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.userdata') continue;
      out.push(...walkFiles(p, { skip }));
    } else out.push(p);
  }
  return out;
}

function hashFolder(dir, { skip = [] } = {}) {
  const files = walkFiles(dir, { skip }).sort();
  const h = crypto.createHash('sha256');
  for (const f of files) {
    const rel = path.relative(root, f).replace(/\\/g, '/');
    h.update(rel + '\0');
    h.update(fs.readFileSync(f));
    h.update('\0');
  }
  return { hash: h.digest('hex'), count: files.length };
}

// version.json 本身不参与指纹（否则无法自洽）
const versionFile = path.join(root, 'resources', 'version.json');
const dist = hashFolder(path.join(root, 'dist'));
const res = hashFolder(path.join(root, 'resources'), { skip: [versionFile] });
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const readme = fs.readFileSync(path.join(root, 'build', 'README.txt'), 'utf8');
if (!readme.startsWith(`Yorushika Player ${pkg.version} `)) {
  console.error(`build/README.txt 首页版本不是 ${pkg.version}，请先同步再打包`);
  process.exit(1);
}
const h = crypto.createHash('sha256').update(String(pkg.version) + '\0' + dist.hash + res.hash);
// 打包配置与随包启动器/README 也影响产物，必须进指纹，避免只改文件名却复用旧 buildId。
for (const rel of [
  'package.json',
  'electron-builder.config.js',
  'electron-builder.linux.config.js',
  'build/start-yorushika.cmd',
  'build/run-yorushika.cmd',
  'build/start-yorushika.sh',
  'build/README.txt',
  'build/README-linux.txt',
  'build/README-win-linux-bundle.txt',
  'LICENSE',
  'NOTICE.md',
]) {
  const f = path.join(root, rel);
  if (fs.existsSync(f)) h.update(rel + '\0').update(fs.readFileSync(f)).update('\0');
}
const buildId = h.digest('hex').slice(0, 16);

const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const info = {
  version: pkg.version,
  date: `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
  time: `${pad(now.getHours())}:${pad(now.getMinutes())}`,
  buildId,
};
fs.writeFileSync(versionFile, JSON.stringify(info, null, 2) + '\n', 'utf8');
console.log(`[package] 构建指纹 ${buildId}（dist ${dist.count} 文件 / resources ${res.count} 文件）`);

/* ---------------- 打包 ---------------- */
execFileSync(process.execPath, [path.join(root, 'node_modules', 'electron-builder', 'cli.js'), '--config', 'electron-builder.config.js', '--win', 'zip'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    CSC_IDENTITY_AUTO_DISCOVERY: 'false',
    ELECTRON_BUILDER_BINARIES_MIRROR: 'https://npmmirror.com/mirrors/electron-builder-binaries/',
  },
});

const release = fs
  .readdirSync(path.join(root, 'release'))
  .filter((f) => f.endsWith('.zip'))
  .map((f) => ({ name: f, mb: (fs.statSync(path.join(root, 'release', f)).size / 1024 / 1024).toFixed(1) }));
console.log('[package] 产物:', release.map((r) => `${r.name} (${r.mb} MB)`).join(', '));
console.log('[package] 下一步签名：node build/sign-release.mjs');
