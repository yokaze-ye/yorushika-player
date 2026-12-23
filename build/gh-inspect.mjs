import https from 'node:https';

const get = (u) =>
  new Promise((res, rej) => {
    const req = https.get(
      u,
      { headers: { 'User-Agent': 'Mozilla/5.0', Accept: 'application/vnd.github+json' }, timeout: 25000 },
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
  const bj = new Date(new Date(iso).getTime() + 8 * 3600 * 1000);
  return bj.toISOString().replace('T', ' ').slice(0, 19) + ' 北京';
};

const repo = JSON.parse((await get('https://api.github.com/repos/Asuka-deer715/yorushika-player')).d);
console.log('=== 仓库 ===');
console.log('名称:', repo.full_name);
console.log('描述:', repo.description || '(无)');
console.log('主页:', repo.homepage || '(无)');
console.log('主题:', (repo.topics || []).join(', ') || '(无)');
console.log('语言:', repo.language, '| 大小:', repo.size, 'KB | License:', repo.license?.spdx_id || '无');
console.log('创建:', fmt(repo.created_at), '| 更新:', fmt(repo.updated_at), '| 推送:', fmt(repo.pushed_at));
console.log('star:', repo.stargazers_count, 'fork:', repo.forks_count, 'watch:', repo.subscribers_count);

const user = JSON.parse((await get('https://api.github.com/users/Asuka-deer715')).d);
console.log('\n=== 作者 ===');
console.log('登录名:', user.login, '| 名字:', user.name || '(无)', '| 公司:', user.company || '(无)');
console.log('账号创建:', fmt(user.created_at), '| 公开仓库:', user.public_repos, '| 粉丝:', user.followers);
console.log('bio:', user.bio || '(无)');

const commits = JSON.parse((await get('https://api.github.com/repos/Asuka-deer715/yorushika-player/commits?per_page=100')).d);
console.log('\n=== 提交历史（共返回', commits.length, '条）===');
if (Array.isArray(commits)) {
  for (const c of commits.slice(-5)) {
    console.log('最早:', c.sha.slice(0, 8), fmt(c.commit.author.date), '|', c.commit.author.name, '|', c.commit.message.split('\n')[0].slice(0, 60));
  }
  console.log('...');
  for (const c of commits.slice(0, 8)) {
    console.log('最新:', c.sha.slice(0, 8), fmt(c.commit.author.date), '|', c.commit.author.name, '|', c.commit.message.split('\n')[0].slice(0, 60));
  }
}

const readme = await get('https://api.github.com/repos/Asuka-deer715/yorushika-player/readme');
if (readme.s === 200) {
  const rj = JSON.parse(readme.d);
  const text = Buffer.from(rj.content || '', 'base64').toString('utf8');
  console.log('\n=== README（前 2500 字）===');
  console.log(text.slice(0, 2500));
}
