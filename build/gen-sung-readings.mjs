/**
 * 生成 resources/sung-readings.json：按「唱音」标注汉字读音。
 *
 * 来源：UtaTen（utaten.com）的振假名歌词——它的假名是按演唱标的，
 * 所以像《藍二乗》里的「詩」会标成「うた」而不是字典音「し」。
 *
 * 用法：node build/gen-sung-readings.mjs
 * 产物只保存「词 → 假名」的对照（不含歌词正文），供假名注音模块优先使用。
 */
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'resources/sung-readings.json');
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function get(url, depth = 0) {
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { 'User-Agent': UA } }, (r) => {
        if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location && depth < 4) {
          const next = new URL(r.headers.location, url).href;
          r.resume();
          return get(next, depth + 1).then(resolve, reject);
        }
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => resolve({ status: r.statusCode, body: Buffer.concat(chunks).toString('utf8'), url }));
      })
      .on('error', reject);
  });
}

const stripTags = (s) => s.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const norm = (s) =>
  String(s || '')
    .normalize('NFKC')
    .replace(/（[^）]*）|\([^)]*\)|【[^】]*】/g, '')
    .replace(/[\s・、,，。.!！?？「」『』\-–—~〜]/g, '')
    .toLowerCase();

/** 目录里的全部曲名（专辑曲 + 单曲），保序去重 */
function catalogTitles() {
  const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/render/data/catalog.json'), 'utf8'));
  const titles = [];
  const seen = new Set();
  const push = (t) => {
    const x = String(t || '').trim();
    if (!x || seen.has(x)) return;
    seen.add(x);
    titles.push(x);
  };
  for (const a of j.albums || []) for (const t of a.tracks || []) push(t.title);
  for (const s of j.singles || []) push(s.title);
  return titles;
}

/** 抓 UtaTen 上 ヨルシカ 的全部歌词页 */
async function listUtatenSongs() {
  const out = [];
  const seen = new Set();
  for (let page = 1; page <= 8; page++) {
    const url = `https://utaten.com/search?artist_name=${encodeURIComponent('ヨルシカ')}&page=${page}`;
    const r = await get(url);
    const items = [...r.body.matchAll(/href="(\/lyric\/[^"]+)"[^>]*>([^<]{1,120})</g)];
    let added = 0;
    for (const m of items) {
      const href = m[1];
      const title = stripTags(m[2]);
      if (!href || !title || seen.has(href)) continue;
      seen.add(href);
      out.push({ href, title });
      added++;
    }
    console.log(`搜索第 ${page} 页：+${added}（累计 ${out.length}）`);
    if (added === 0) break;
    await sleep(500);
  }
  return out;
}

const RUBY = /<span class="ruby"><span class="rb">([^<]+)<\/span><span class="rt"[^>]*>([^<]+)<\/span><\/span>/g;
const KANJI = /[\u3400-\u9fff]/;
const KANA = /^[ぁ-ゖァ-ヺー]+$/;

async function readingsFor(href) {
  const r = await get('https://utaten.com' + href);
  if (r.status !== 200) return [];
  const pairs = [];
  for (const m of r.body.matchAll(RUBY)) {
    const word = m[1].trim();
    const reading = m[2].trim();
    if (!KANJI.test(word) || !KANA.test(reading)) continue;
    pairs.push({ word, reading });
  }
  return pairs;
}

const titles = catalogTitles();
console.log('目录曲目', titles.length, '首');

const utaten = await listUtatenSongs();
const byNorm = new Map();
for (const u of utaten) byNorm.set(norm(u.title), u);

const matched = [];
const unmatched = [];
for (const title of titles) {
  const hit = byNorm.get(norm(title)) ?? utaten.find((u) => norm(u.title).startsWith(norm(title)) && norm(title).length >= 2);
  if (hit) matched.push({ title, href: hit.href, utaten: hit.title });
  else unmatched.push(title);
}
console.log('匹配到', matched.length, '/', titles.length, '；未匹配：', unmatched.join('、'));

const songs = {};
for (const m of matched) {
  try {
    const pairs = await readingsFor(m.href);
    if (pairs.length) songs[m.title] = pairs;
    console.log(`· ${m.title} → ${pairs.length} 条读音`);
  } catch (e) {
    console.log(`! ${m.title} 失败：${e.message}`);
  }
  await sleep(450);
}

// 同一首歌里同一个词只留一条（后面的覆盖前面的）
for (const title of Object.keys(songs)) {
  const seen = new Map();
  for (const p of songs[title]) seen.set(p.word, p.reading);
  songs[title] = [...seen].map(([word, reading]) => ({ word, reading }));
}

fs.writeFileSync(
  OUT,
  JSON.stringify(
    {
      version: 1,
      source: 'UtaTen (utaten.com) 振假名歌词',
      generatedAt: new Date().toISOString().slice(0, 10),
      songs,
    },
    null,
    2,
  ) + '\n',
  'utf8',
);
console.log('写出', OUT, '歌曲数', Object.keys(songs).length);
