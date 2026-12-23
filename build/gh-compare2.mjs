import fs from 'node:fs';
import path from 'node:path';

const root = path.join(process.env.TEMP, 'gh-yoru-repo', 'yorushika-player-main');

const show = (rel, max = 3000) => {
  const p = path.join(root, rel);
  if (!fs.existsSync(p)) return console.log(`\n### ${rel} —— 不存在`);
  const t = fs.readFileSync(p, 'utf8');
  console.log(`\n### ${rel}（${t.length} 字符）`);
  console.log(t.slice(0, max));
};

show('src/desktop/playback/harudorobou-petal.ts', 3500);
show('src/desktop/playback/sakura-wind.ts', 1800);
show('src/desktop/playback/sakura-preview.ts', 1200);
show('src/desktop/playback/fire-451-scene.ts', 1500);

// 主题色
const css = path.join(root, 'src/desktop/theme.css');
if (fs.existsSync(css)) {
  const t = fs.readFileSync(css, 'utf8');
  console.log('\n### theme.css 中的十六进制颜色（唯一值）');
  console.log([...new Set([...t.matchAll(/#[0-9a-fA-F]{3,8}/g)].map((m) => m[0].toLowerCase()))].join(' '));
}
