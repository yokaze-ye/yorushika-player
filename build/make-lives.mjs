/**
 * 生成 resources/lives.json：
 * 每场 LIVE 的歌单 + 每首歌对应的 B 站单曲投稿（点歌即播那一首）。
 *
 * 歌单来源：官方发行/官方特设页与粉丝全场投稿的简介（已人工核对顺序）。
 * 每首歌的视频：用 B 站搜索接口按「曲名 + ヨルシカ + 场次关键词」取第一条，
 * 要求标题里含曲名，否则标记 null（前端会回退到 B 站搜索）。
 */
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.join(import.meta.dirname, '..', 'resources', 'lives.json');

const LIVES = [
  {
    id: 'zense-2021',
    title: 'ヨルシカ LIVE 2021「前世」',
    date: '2021',
    venue: '前世',
    fullBvid: 'BV1tRuo6NET7',
    songs: [
      '藍二乗',
      'だから僕は音楽を辞めた',
      '雨とカプチーノ',
      'パレード',
      '言って。',
      'ただ君に晴れ',
      'ヒッチコック',
      '青年期、空き巣',
      '春ひさぎ',
      '思想犯',
      '花人局',
      '春泥棒',
      '海底、月明かり',
      'ノーチラス',
      'エルマ',
      'flashback',
      '冬眠',
    ],
  },
  {
    id: 'moon-2022',
    title: 'ヨルシカ LIVE TOUR 2022「月光 再演」',
    date: '2022',
    venue: '月光 再演',
    fullBvid: null,
    songs: [
      '夕凪、某、花惑い',
      '八月、某、月明かり',
      '藍二乗',
      '神様のダンス',
      '夜紛い',
      '六月は雨上がりの街を書く',
      '雨とカプチーノ',
      '踊ろうぜ',
      '歩く',
      '心に穴が空いた',
      'パレード',
      '憂一乗',
      'だから僕は音楽を辞めた',
    ],
  },
  {
    id: 'zense-2024',
    title: 'ヨルシカ LIVE TOUR 2024「前世」',
    date: '2024',
    venue: '前世 2024',
    fullBvid: 'BV1dtFbzdE5a',
    songs: [
      '負け犬にアンコールはいらない',
      '言って。',
      '靴の花火',
      'ヒッチコック',
      'ただ君に晴れ',
      '虫、花',
      'ルバート',
      '雨とカプチーノ',
      '花に亡霊',
      '詩書きとコーヒー',
      'パレード',
      'だから僕は音楽を辞めた',
      '春泥棒',
    ],
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function getJson(url) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://www.bilibili.com/' } }, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
          } catch (e) {
            reject(e);
          }
        });
      })
      .on('error', reject);
  });
}

const norm = (s) =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000]/g, '');

const clean = (s) => String(s || '').replace(/<[^>]+>/g, '');

async function search(keyword) {
  const url = `https://api.bilibili.com/x/web-interface/search/type?search_type=video&keyword=${encodeURIComponent(keyword)}&page=1`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const j = await getJson(url);
      if (j.code === 0) return (j.data?.result ?? []).map((v) => ({
        bvid: v.bvid,
        title: clean(v.title),
        author: v.author,
        duration: v.duration,
        pic: v.pic?.startsWith('//') ? 'https:' + v.pic : v.pic,
      }));
    } catch {
      /* 重试 */
    }
    await sleep(1200);
  }
  return [];
}

function pick(list, song, markers, must, exclude) {
  const target = norm(song);
  const boundary = new RegExp(`(^|[\\s「『【（(／/、,，\\-–—])${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([\\s」』】）)／/、,，\\-–—]|$)`);
  const banned = /ニコカラ|伴奏|off\s*vocal|翻唱|cover|歌ってみた|カラオケ|鼓谱|扒谱|教学/i;
  const scored = list
    .map((v) => {
      const t = norm(v.title);
      let score = 0;
      if (boundary.test(t)) score += 12;
      else if (t.includes(target)) score += 4;
      if (/ヨルシカ|yorushika|夜鹿/i.test(v.title)) score += 6;
      if (markers.some((m) => t.includes(norm(m)))) score += 5;
      if (/live|ライブ|演唱会|再演|前世|月光/i.test(v.title)) score += 3;
      if (/mv|official|官方/i.test(v.title) && !/live/i.test(v.title)) score -= 2;
      if (banned.test(v.title)) score -= 30;
      if (must && !must.test(v.title)) score -= 30;
      if (exclude && exclude.test(v.title)) score -= 40;
      // 单曲片段一般 2-8 分钟；超过 15 分钟当整场
      const dur = typeof v.duration === 'string' ? v.duration.split(':').reduce((a, b) => a * 60 + Number(b), 0) : Number(v.duration) || 0;
      if (dur > 900) score -= 8;
      return { ...v, score };
    })
    .filter((v) => v.score >= 12)
    .sort((a, b) => b.score - a.score);
  return scored[0] ?? null;
}

const out = [];
for (const live of LIVES) {
  const markers = [live.venue, live.date, 'live'];
  const must = live.id === 'zense-2021' ? /2021/ : live.id === 'zense-2024' ? /2024/ : /2022|月光/;
  const exclude = live.id === 'zense-2021' ? /2024/ : live.id === 'zense-2024' ? /2021/ : /2024/;
  const songs = [];
  for (const song of live.songs) {
    const list = await search(`${song} ヨルシカ ${live.venue}`);
    await sleep(900);
    const hit = pick(list, song, markers, must, exclude);
    songs.push({ title: song, bvid: hit?.bvid ?? null, video: hit?.title ?? null, author: hit?.author ?? null });
    console.log(`${live.id} | ${song} → ${hit ? hit.bvid + ' ' + hit.title.slice(0, 40) : '(未找到)'}`);
  }
  out.push({ ...live, songs });
}

fs.writeFileSync(OUT, JSON.stringify({ version: 1, lives: out }, null, 2) + '\n', 'utf8');
console.log('written', OUT);
