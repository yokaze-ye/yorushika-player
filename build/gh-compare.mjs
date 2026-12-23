import fs from 'node:fs';
import path from 'node:path';

const root = path.join(process.env.TEMP, 'gh-yoru-repo', 'yorushika-player-main');

// 用户旧版/现版里比较有辨识度的文案与命名
const needles = [
  '把夏天写进夜色里',
  '再唱一首不结束的歌',
  '由 n-buna 与 suis 组成的双人乐队',
  '只属于「夜鹿」的世界',
  'ヨルシカ · YORUSHIKA',
  'YORUSHIKA PLAYER',
  '作品目录',
  '我的曲库',
  '未在播放',
  '选一首开始',
  '墨迹',
  '墨流',
  '樱花',
  '春花',
  '纸张',
  '纸色',
  '天空蓝',
  '樱花粉',
  '彩蛋',
  '夜鹿',
  '蓝二乗',
  '藍二乗',
  '春泥棒',
  '夏草が邪魔をする',
  '花人局',
  '诗書き',
  '詩書き',
  '月光',
  '幻燈',
  '前世',
  '盗作',
  'LIVE 现场',
  '全场从头播',
  '学习模式',
  '平假名',
];

const hits = new Map();
const files = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) {
      if (e.name === 'node_modules' || e.name === '.git') continue;
      walk(p);
    } else files.push(p);
  }
})(root);

for (const f of files) {
  if (fs.statSync(f).size > 3 * 1024 * 1024) continue;
  const text = fs.readFileSync(f, 'utf8');
  for (const n of needles) {
    if (text.includes(n)) {
      const rel = path.relative(root, f);
      if (!hits.has(n)) hits.set(n, []);
      if (hits.get(n).length < 5) hits.get(n).push(rel);
    }
  }
}

console.log(`扫描 ${files.length} 个文件\n`);
for (const [n, where] of hits) console.log(`${n} → ${where.length} 个文件命中: ${where.join(', ')}`);
if (!hits.size) console.log('没有命中任何一条用户端的辨识文案');
