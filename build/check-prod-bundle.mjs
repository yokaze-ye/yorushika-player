/** 生产渲染包不得包含仅用于 CDP 验收的 window.__yoru 调试钩子。 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const assetsDir = path.join(root, 'dist', 'render', 'assets');
if (!fs.existsSync(assetsDir)) {
  console.error('找不到渲染产物：请先执行生产构建 vite build');
  process.exit(1);
}
const scripts = fs.readdirSync(assetsDir).filter((name) => name.endsWith('.js'));
if (!scripts.length) {
  console.error('渲染产物里没有 JS 文件');
  process.exit(1);
}
const leaks = scripts.filter((name) => {
  const text = fs.readFileSync(path.join(assetsDir, name), 'utf8');
  return text.includes('__yoru') || text.includes('__YORU_DEBUG_HOOKS__');
});
if (leaks.length) {
  console.error('生产渲染包仍包含调试钩子：' + leaks.join(', '));
  process.exit(1);
}
console.log(`✓ 生产渲染包无调试钩子（检查 ${scripts.length} 个 JS 文件）`);
