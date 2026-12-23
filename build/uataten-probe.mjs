const https = require('https');
const get = (u) =>
  new Promise((res, rej) => {
    https
      .get(u, { headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36' } }, (r) => {
        let d = '';
        r.on('data', (c) => (d += c));
        r.on('end', () => res({ s: r.statusCode, d }));
      })
      .on('error', rej);
  });

(async () => {
  const r = await get('https://utaten.com/lyric/mi19020141/');
  console.log('status', r.s, 'len', r.d.length);
  const i = r.d.indexOf('この詩');
  console.log('idx この詩:', i);
  if (i > 0) console.log(JSON.stringify(r.d.slice(i - 300, i + 300)));
  const ruby = [...r.d.matchAll(/<ruby[^>]*>([\s\S]{0,60}?)<\/ruby>/g)].slice(0, 5);
  console.log('ruby tags', ruby.length, ruby.map((x) => x[0]));
  const furi = [...r.d.matchAll(/class="[^"]*furi[^"]*"/g)].slice(0, 3).map((x) => x[0]);
  console.log('furi classes', furi);
  const hint = [...r.d.matchAll(/<span[^>]*class="[^"]*(?:ruby|kana|yomi)[^"]*"[^>]*>([\s\S]{0,40}?)<\/span>/g)].slice(0, 5);
  console.log('hints', hint.map((x) => x[0]));
})();
