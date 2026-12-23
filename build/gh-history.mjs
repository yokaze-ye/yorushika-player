import https from 'node:https';

const get = (u) =>
  new Promise((res, rej) => {
    const req = https.get(u, { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/vnd.github+json' }, timeout: 25000 }, (r) => {
      let d = '';
      r.on('data', (c) => (d += c));
      r.on('end', () => res({ s: r.statusCode, d }));
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rej);
  });

const fmt = (iso) => {
  if (!iso) return '(无)';
  const bj = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  return bj.toISOString().replace('T', ' ').slice(0, 16);
};

const repo = 'Asuka-deer715/yorushika-player';
const paths = [
  'src/desktop/playback/harudorobou-petal.ts',
  'src/desktop/playback/sakura-preview.ts',
  'src/desktop/playback/sakura-wind.ts',
  'src/desktop/playback/fire-451-scene.ts',
  'src/desktop/playback/window-train.ts',
  'src/desktop/playback/window-train-scenery.ts',
  'src/desktop/theme.css',
  'README.md',
];

for (const p of paths) {
  const j = JSON.parse((await get(`https://api.github.com/repos/${repo}/commits?path=${encodeURIComponent(p)}&per_page=100`)).d);
  if (!Array.isArray(j) || !j.length) {
    console.log(p, '→ 无提交记录');
    continue;
  }
  const first = j[j.length - 1];
  const last = j[0];
  console.log(`${p}\n  最早 ${fmt(first.commit.author.date)}  ${first.commit.message.split('\n')[0].slice(0, 50)}\n  最近 ${fmt(last.commit.author.date)}  ${last.commit.message.split('\n')[0].slice(0, 50)}`);
}

// 首个提交的仓库树（看看一开始就有哪些功能文件）
const firstCommit = '2bfbf324';
const tree = JSON.parse((await get(`https://api.github.com/repos/${repo}/git/trees/${firstCommit}?recursive=1`)).d);
if (tree.tree) {
  const files = tree.tree.filter((x) => x.type === 'blob');
  console.log(`\n第一个提交（${fmt('2026-10-30T12:04:06Z')}）包含 ${files.length} 个文件，前 40 个：`);
  console.log(files.slice(0, 40).map((f) => f.path).join('\n'));
}
