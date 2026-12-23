/**
 * 隐私/清洁度自检：检查打包产物里有没有个人信息、运行数据、源/测试文件。
 * 用法：node build/privacy-check.mjs
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const asar = require('@electron/asar');

const root = path.resolve(import.meta.dirname, '..');
const unpacked = path.join(root, 'release', 'win-unpacked');
const asarPath = path.join(unpacked, 'resources', 'app.asar');

const problems = [];
const list = asar.listPackage(asarPath);
const set = new Set(list);

const check = (label, bad) => {
  if (bad.length) problems.push(`${label}: ${bad.slice(0, 8).join(', ')}${bad.length > 8 ? ` (+${bad.length - 8})` : ''}`);
  else console.log(`OK  ${label}`);
};

check('asar 里没有 sourcemap', list.filter((f) => f.endsWith('.map')));
check('asar 里没有工程源码', list.filter((f) => /^\\src\\|^\\tests\\|^\\build\\/.test(f)));
check('asar 里没有测试 fixture', list.filter((f) => /fixture|\.tmp|YORUSHIKA_HOME/.test(f)));
check('asar 根目录只有预期文件', list.filter((f) => /^\\[^\\]+$/.test(f) && !/^\\(dist|node_modules|package\.json)$/.test(f)));
check('asar 里没有运行数据目录', list.filter((f) => /YorushikaPlayer-data|\.userdata|chromium-profile/i.test(f)));

// 扫描 asar / resources / 根目录文本里的个人痕迹
const HOME = os.homedir();
const patterns = [
  os.userInfo().username,
  HOME,
  HOME.replaceAll('\\', '/'),
  path.join(HOME, 'AppData', 'Local', 'YorushikaPlayer', 'data', 'library'),
  path.resolve(import.meta.dirname, '..'),
  'tests/.tmp',
].filter(Boolean);
const hits = [];
function scanFile(file, base) {
  let st;
  try {
    st = fs.statSync(file);
  } catch {
    return;
  }
  if (!st.isFile() || st.size > 40 * 1024 * 1024) return;
  const buf = fs.readFileSync(file);
  const text = buf.toString('latin1'); // 二进制里也能搜到 ASCII 路径
  const utf8 = buf.toString('utf8');
  for (const p of patterns) {
    if (text.includes(p) || utf8.includes(p)) hits.push(`${path.relative(base, file)} :: ${p}`);
  }
}
for (const f of [asarPath, ...walk(unpacked, 3), ...walk(path.join(unpacked, 'resources'), 6)]) scanFile(f, unpacked);
function walk(dir, depth) {
  const out = [];
  if (depth < 0) return out;
  let ents;
  try {
    ents = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of ents) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === 'locales') continue;
      out.push(...walk(p, depth - 1));
    } else out.push(p);
  }
  return out;
}
check('产物里没有个人路径/用户名', hits);

// 检查 exe manifest 执行级别
const exe = path.join(unpacked, 'Yorushika.exe');
const exeText = fs.readFileSync(exe).toString('latin1');
const admin = /requireAdministrator/.test(exeText);
console.log(admin ? 'FAIL exe 要求管理员权限' : 'OK  exe 不需要管理员权限（asInvoker）');
if (admin) problems.push('exe 要求管理员权限');

// resources 清单
const resDir = path.join(unpacked, 'resources', 'resources');
console.log('resources 顶级：', fs.readdirSync(resDir).join(', '));
const version = JSON.parse(fs.readFileSync(path.join(resDir, 'version.json'), 'utf8'));
console.log('version.json：', JSON.stringify(version));
const lives = JSON.parse(fs.readFileSync(path.join(resDir, 'lives.json'), 'utf8'));
console.log('lives.json：', lives.lives.length, '场 · uploader=', lives.uploader?.name ?? '(无)');
const sung = JSON.parse(fs.readFileSync(path.join(resDir, 'sung-readings.json'), 'utf8'));
console.log('sung-readings.json：', Object.keys(sung.songs).length, '首 · source=', sung.source ?? '(无)');

console.log(problems.length ? `\n${problems.length} 个问题：\n- ${problems.join('\n- ')}` : '\n全部通过');
process.exit(problems.length ? 1 : 0);
