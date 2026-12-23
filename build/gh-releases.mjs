import https from 'node:https';

const get = (u) =>
  new Promise((res, rej) => {
    const req = https.get(
      u,
      { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/vnd.github+json' }, timeout: 20000 },
      (r) => {
        let d = '';
        r.on('data', (c) => (d += c));
        r.on('end', () => res({ s: r.statusCode, d }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rej);
  });

const fmt = (iso) => {
  if (!iso) return '(无)';
  const d = new Date(iso);
  const bj = new Date(d.getTime() + 8 * 3600 * 1000);
  return `${bj.toISOString().replace('T', ' ').slice(0, 19)} 北京`;
};

const repo = await get('https://api.github.com/repos/Asuka-deer715/yorushika-player');
const rj = JSON.parse(repo.d);
console.log('仓库:', rj.full_name, '| 创建:', fmt(rj.created_at), '| 最后推送:', fmt(rj.pushed_at));
console.log('私有:', rj.private, '| star:', rj.stargazers_count, '| 默认分支:', rj.default_branch);

const rel = JSON.parse((await get('https://api.github.com/repos/Asuka-deer715/yorushika-player/releases?per_page=50')).d);
console.log(`\n共 ${rel.length} 个 release：\n`);
for (const r of rel) {
  console.log(`== ${r.tag_name}  ${r.name ? '| ' + r.name : ''} ${r.draft ? '[draft]' : ''}${r.prerelease ? '[pre]' : ''}`);
  console.log(`   发布: ${fmt(r.published_at)}   创建: ${fmt(r.created_at)}`);
  if (r.body) console.log('   说明:', r.body.replace(/\r/g, '').split('\n').filter(Boolean).slice(0, 3).join(' / ').slice(0, 160));
  for (const a of r.assets || []) {
    console.log(`   附件: ${a.name}  ${(a.size / 1024 / 1024).toFixed(1)} MB  下载 ${a.download_count} 次  上传 ${fmt(a.created_at)}`);
  }
  console.log();
}
