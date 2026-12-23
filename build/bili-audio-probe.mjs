// 可行性测试：拿一首歌的官方 MV，看匿名能不能取到 B 站音频流、码率多少
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/render/data/catalog.json'), 'utf8'));
const mvs = catalog.mvs || {};
const pick = Object.entries(mvs).slice(0, 3).map(([t, m]) => ({ t, ...m }));
console.log('MV 映射样例:', JSON.stringify(pick));

const get = (u, headers = {}) =>
  new Promise((res, rej) => {
    const req = https.get(
      u,
      { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36', Referer: 'https://www.bilibili.com/', ...headers }, timeout: 25000 },
      (r) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => res({ status: r.statusCode, headers: r.headers, buf: Buffer.concat(chunks) }));
      },
    );
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', rej);
  });

const entry = pick.find((x) => x.bvid) || pick[0];
console.log('\n测试歌曲:', entry.t, 'bvid:', entry.bvid);
const v = JSON.parse((await get('https://api.bilibili.com/x/web-interface/view?bvid=' + entry.bvid)).buf.toString());
if (v.code !== 0) {
  console.log('view 失败', v.code, v.message);
  process.exit(1);
}
const cid = v.data.cid;
console.log('cid:', cid, '| 时长:', v.data.duration, '秒');

const urls = [
  ['普通(无wbi, fnval=16)', `https://api.bilibili.com/x/player/playurl?bvid=${entry.bvid}&cid=${cid}&fnval=16&fourk=1`],
  ['html5(无wbi, fnval=16)', `https://api.bilibili.com/x/player/playurl?bvid=${entry.bvid}&cid=${cid}&fnval=16&platform=html5&high_quality=1`],
  ['仅音频(fnval=16, qn=30280)', `https://api.bilibili.com/x/player/playurl?bvid=${entry.bvid}&cid=${cid}&fnval=16&qn=30280`],
];
for (const [name, url] of urls) {
  try {
    const r = await get(url);
    const j = JSON.parse(r.buf.toString());
    console.log(`\n== ${name}: code=${j.code} ${j.message || ''}`);
    if (j.code === 0 && j.data) {
      const dash = j.data.dash;
      if (dash && dash.audio) {
        for (const a of dash.audio) {
          console.log(`   audio id=${a.id} bandwidth=${Math.round(a.bandwidth / 1000)}kbps codecs=${a.codecs} baseUrl=${(a.baseUrl || a.base_url || '').slice(0, 80)}…`);
        }
        const first = dash.audio[0];
        const u = first.baseUrl || first.base_url;
        if (u) {
          const head = await get(u, { Range: 'bytes=0-65535', Referer: 'https://www.bilibili.com/' });
          console.log(`   试下载 64KB: HTTP ${head.status}，返回 ${head.buf.length} 字节，Content-Type=${head.headers['content-type']}`);
        }
      } else if (j.data.durl) {
        console.log('   durl(音视频混合):', j.data.durl.map((d) => `${d.size} 字节`).join(', '));
      } else {
        console.log('   返回字段:', Object.keys(j.data).join(','));
      }
    }
  } catch (e) {
    console.log(`\n== ${name}: ERR ${e.message}`);
  }
  await new Promise((r) => setTimeout(r, 600));
}
