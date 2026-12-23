// 从原始 styles.css 重建 player 的 app.css（UTF-8 安全），并打上 Electron 版需要的补丁
import fs from 'node:fs';
import path from 'node:path';

// 原始设计稿 styles.css 位于本仓库同级目录；产物写入本仓库
const SRC = path.resolve(import.meta.dirname, '../../app/styles.css');
const DST = path.resolve(import.meta.dirname, '../src/render/styles/app.css');

let css = fs.readFileSync(SRC, 'utf8');

const patches = [
  // public 目录里的彩蛋素材要按站点根路径引用（打包后 CSS 在 assets/ 下）
  ['url(sakura-wash.png)', 'url(/sakura-wash.png)'],
  ['url(sakura-petal.png)', 'url(/sakura-petal.png)'],
  // 天空蓝更接近真实天空，樱花粉更粉
  [
    'background:linear-gradient(180deg,#8fc9ef 0%,#b9dcf6 38%,#e6f4fe 74%,#f8fcff 100%)',
    'background:linear-gradient(180deg,#5cb3ef 0%,#8fd0f8 34%,#c9e9fd 66%,#f2fbff 100%)',
  ],
  [
    'background:linear-gradient(180deg,#f2b9cd 0%,#f7d2df 26%,#fbe7ee 52%,#fdf7f9 78%,#ffffff 100%)',
    'background:linear-gradient(180deg,#f79bbb 0%,#fbb6cd 26%,#fdd4e2 52%,#feeaf1 78%,#ffffff 100%)',
  ],
  // 歌词：当前句更突出（主流播放器那种「弹出来」）
  [
    '.nline{text-align:center;max-width:92%;opacity:.32;transform:scale(.96);',
    '.nline{text-align:center;max-width:92%;opacity:.26;transform:scale(.94);',
  ],
  ['.nline.on{opacity:1;transform:scale(1.06)}', '.nline.on{opacity:1;transform:scale(1.12)}'],
  ['.nline.on .orig{font-weight:600}', '.nline.on .orig{font-weight:700;letter-spacing:.02em}'],
];

for (const [from, to] of patches) {
  if (!css.includes(from)) {
    console.error('补丁没匹配到：' + from.slice(0, 60));
    process.exit(1);
  }
  css = css.split(from).join(to);
}

fs.writeFileSync(DST, css, 'utf8');

const check = fs.readFileSync(DST, 'utf8');
const checks = [
  ['中文完好', check.includes('蓝二乗彩蛋')],
  ['花瓣路径', check.includes('url(/sakura-petal.png)')],
  ['天空新色', check.includes('#5cb3ef')],
  ['樱花新色', check.includes('#f79bbb')],
  ['歌词加粗', check.includes('font-weight:700;letter-spacing:.02em')],
];
for (const [name, ok] of checks) console.log(`${ok ? '✓' : '✗'} ${name}`);
console.log('大小', check.length, '字符');
