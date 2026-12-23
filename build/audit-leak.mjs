import fs from 'node:fs';
import path from 'node:path';

const d = process.argv[2];
if (!d) {
  console.error('用法: node build/audit-leak.mjs <YorushikaPlayer-data 目录>');
  process.exit(2);
}
const ck = path.join(d, 'chromium', 'Network', 'Cookies');
if (!fs.existsSync(ck)) {
  console.log('无 Cookies 文件');
} else {
  const t = fs.readFileSync(ck).toString('latin1');
  for (const k of ['SESSDATA', 'DedeUserID', 'bili_jct', 'buvid3', '.bilibili.com']) {
    console.log(k, '=>', t.includes(k));
  }
  console.log('Cookies 大小', fs.statSync(ck).size);
}

const log = fs.readFileSync(path.join(d, 'electron.log'), 'utf8');
const paths = [...new Set([...log.matchAll(/[A-Za-z]:[\\/][^\s"']+/g)].map((m) => m[0]))];
console.log('日志中出现：', paths.join(' | '));

const lsDir = path.join(d, 'chromium', 'Local Storage', 'leveldb');
for (const f of fs.readdirSync(lsDir)) {
  if (!/\.log$/.test(f)) continue;
  const s = fs.readFileSync(path.join(lsDir, f)).toString('latin1');
  const words = [...new Set([...s.matchAll(/[\x20-\x7e]{5,}/g)].map((m) => m[0]))].slice(0, 12);
  console.log('LocalStorage', f, '=>', words.join(' | ').slice(0, 400));
}

// 是否存在浏览历史/登录数据库
for (const f of ['History', 'Login Data', 'Web Data', 'Cookies', 'Local State']) {
  console.log(f, '=>', fs.existsSync(path.join(d, 'chromium', f)));
}
