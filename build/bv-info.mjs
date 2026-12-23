import https from 'node:https';

const get = (u) =>
  new Promise((res, rej) => {
    const req = https.get(
      u,
      { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.bilibili.com/' }, timeout: 25000 },
      (r) => {
        let d = '';
        r.on('data', (c) => (d += c));
        r.on('end', () => res({ s: r.statusCode, d }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rej);
  });

const bv = 'BV1hpCizLEPq';
const j = JSON.parse((await get(`https://api.bilibili.com/x/web-interface/view?bvid=${bv}`)).d);
if (j.code !== 0) {
  console.log('接口返回', j.code, j.message);
  process.exit(1);
}
const v = j.data;
const bj = (ts) => new Date((ts + 8 * 3600) * 1000).toISOString().replace('T', ' ').slice(0, 16) + ' 北京';
console.log('标题:', v.title);
console.log('UP:', v.owner.name, '(mid', v.owner.mid + ')');
console.log('发布:', bj(v.pubdate), '| 投稿:', bj(v.ctime), '| 分区:', v.tname);
console.log('时长:', Math.floor(v.duration / 60) + '分' + (v.duration % 60) + '秒', '| 播放:', v.stat.view, '| 弹幕:', v.stat.danmaku, '| 点赞:', v.stat.like);
console.log('简介:', (v.desc || '').replace(/\n/g, ' / ').slice(0, 600));
console.log('标签:', (v.tags || []).map((t) => t.tag_name).join(', '));

// 该 UP 的其他投稿（看有没有更早的播放器视频）
const space = await get(`https://api.bilibili.com/x/space/arc/search?mid=${v.owner.mid}&ps=30&pn=1`);
const sj = JSON.parse(space.d);
if (sj.code === 0) {
  console.log(`\n该 UP 公开投稿 ${sj.data.page.count} 个，前 15 个：`);
  for (const x of sj.data.list.vlist.slice(0, 15)) {
    console.log('-', bj(x.created), x.bvid, x.title.slice(0, 50));
  }
}
