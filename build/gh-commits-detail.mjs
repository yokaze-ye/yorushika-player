import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';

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

// 1) 仓库里有没有提到用户的视频 / BV 号 / UP 名
const root = path.join(process.env.TEMP, 'gh-yoru-repo', 'yorushika-player-main');
const needles = ['BV1hpCizLEPq', '时雨丸子', '丸子', 'hpCiz', '专属播放器', 'AI 搓', 'ai搓'];
const found = [];
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else {
      const t = fs.readFileSync(p, 'utf8');
      for (const n of needles) if (t.includes(n)) found.push(`${path.relative(root, p)} :: ${n}`);
    }
  }
})(root);
console.log('仓库中提到用户视频/UP 的痕迹:', found.length ? found.join('\n') : '无');

// 2) 12/09 之后的提交详情（看更新内容）
const commits = JSON.parse((await get(`https://api.github.com/repos/${repo}/commits?per_page=100`)).d);
console.log('\n=== 12/08 之后的提交 ===');
for (const c of commits) {
  const t = new Date(c.commit.author.date).getTime();
  if (t < Date.parse('2026-12-08T00:00:00+08:00')) continue;
  const detail = JSON.parse((await get(`https://api.github.com/repos/${repo}/commits/${c.sha}`)).d);
  const files = (detail.files || []).length;
  const adds = (detail.stats || {}).additions;
  const dels = (detail.stats || {}).deletions;
  console.log(`${fmt(c.commit.author.date)}  ${c.commit.message.split('\n')[0].slice(0, 70)}  [${files} 文件 +${adds}/-${dels}]`);
  const names = (detail.files || []).map((f) => f.filename).slice(0, 8).join(', ');
  if (names) console.log('   ', names);
}
