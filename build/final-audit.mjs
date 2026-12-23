/**
 * 交付前隐私自检：扫描解压后的成品目录，确认没有个人信息 / 运行数据 / 测试残留。
 * 用法：node build/final-audit.mjs <解压后的目录>
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const target = process.argv[2];
if (!target || !fs.existsSync(target)) {
  console.error('用法: node build/final-audit.mjs <解压后的目录>');
  process.exit(2);
}

const HOME = os.homedir();
const PATTERNS = [
  os.userInfo().username,
  HOME,
  HOME.replaceAll('\\', '/'),
  path.join(HOME, 'AppData', 'Local', 'YorushikaPlayer', 'data', 'library'),
  path.resolve(import.meta.dirname, '..'),
  'tests/.tmp',
  'yoru-privacy',
].filter(Boolean);

const problems = [];
const files = [];
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else files.push(p);
  }
}
walk(target);

// 1) 不允许出现运行数据目录 / 本机配置
const dirs = [];
(function walkDirs(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (!e.isDirectory()) continue;
    if (/\.userdata|YorushikaPlayer-data|chromium-profile/i.test(e.name)) problems.push(`运行数据目录: ${path.relative(target, p)}`);
    dirs.push(p);
    walkDirs(p);
  }
})(target);

// 2) 扫描文本/二进制里的个人痕迹
for (const f of files) {
  let st;
  try {
    st = fs.statSync(f);
  } catch {
    continue;
  }
  if (st.size > 60 * 1024 * 1024) continue;
  const buf = fs.readFileSync(f);
  const utf8 = buf.toString('utf8');
  const latin1 = buf.toString('latin1');
  for (const p of PATTERNS) {
    if (utf8.includes(p) || latin1.includes(p)) problems.push(`${path.relative(target, f)} :: ${p}`);
  }
}

// 3) exe 不能要求管理员权限
const exe = files.find((f) => f.toLowerCase().endsWith('.exe') && /Yorushika\.exe$/i.test(f));
if (exe) {
  const txt = fs.readFileSync(exe).toString('latin1');
  if (/requireAdministrator/.test(txt)) problems.push('exe 要求管理员权限');
  if (/requestedExecutionLevel[^>]*asInvoker/.test(txt)) console.log('OK  exe manifest: asInvoker（无需 UAC）');
} else {
  problems.push('没有找到 Yorushika.exe');
}

// 4) 根目录不应有本机日志/数据库
for (const f of files) {
  const rel = path.relative(target, f);
  if (/electron\.log|\.furi\.json$|import\.hash\.tsv|library\.tsv|folder\.txt/i.test(rel)) problems.push(`疑似运行数据: ${rel}`);
}

console.log(`扫描文件 ${files.length} 个，目录 ${dirs.length} 个`);
console.log('顶层：', fs.readdirSync(target).join(', '));
if (problems.length) {
  console.log(`\n发现 ${problems.length} 个问题：\n- ${problems.join('\n- ')}`);
  process.exit(1);
}
console.log('\n隐私检查全部通过：无个人路径/用户名、无运行数据、无需管理员权限');
