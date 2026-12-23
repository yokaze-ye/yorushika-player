// 把彩蛋里写死的旧配色换成新的天空蓝 / 樱花粉，并带上主题参数
import fs from 'node:fs';
import path from 'node:path';

const file = path.resolve(import.meta.dirname, '../src/render/views/NowPlaying.vue');
let t = fs.readFileSync(file, 'utf8');

const patches = [
  ["setCaptionColor('#8fc9ef', 1900);", "setCaptionColor('#5cb3ef', 1900, 'sky');"],
  ["setCaptionColor('#f6c9d8', 1500);", "setCaptionColor('#f9c4d5', 1500, 'sakura');"],
  ["setCaptionColor('#f3bccf', 1900);", "setCaptionColor('#f7a6c4', 1900, 'sakura');"],
  ["setCaptionColor('#e7e4dc', 600);", "setCaptionColor('#e7e4dc', 600, 'paper');"],
];

for (const [from, to] of patches) {
  if (!t.includes(from)) {
    console.error('没匹配到：' + from);
    process.exit(1);
  }
  t = t.split(from).join(to);
}

fs.writeFileSync(file, t, 'utf8');
const check = fs.readFileSync(file, 'utf8');
console.log('sky:', check.includes("'#5cb3ef'"), 'pink:', check.includes("'#f7a6c4'"), 'paper-theme:', check.includes("'paper')"));
