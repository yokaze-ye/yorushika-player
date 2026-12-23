import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';

const url = 'https://codeload.github.com/Asuka-deer715/yorushika-player/zip/refs/heads/main';
const out = path.join(process.env.TEMP || '.', 'gh-yoru-repo.zip');

const file = fs.createWriteStream(out);
await new Promise((resolve, reject) => {
  https
    .get(url, { headers: { 'User-Agent': 'Mozilla/5.0' }, timeout: 60000 }, (r) => {
      if (r.statusCode !== 200) {
        reject(new Error('HTTP ' + r.statusCode));
        return;
      }
      r.pipe(file);
      file.on('finish', () => file.close(resolve));
    })
    .on('error', reject);
});
console.log('下载完成:', out, (fs.statSync(out).size / 1024 / 1024).toFixed(1), 'MB');
