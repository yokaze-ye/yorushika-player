import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';

const root = __dirname;

export default defineConfig(({ mode }) => ({
  root: path.join(root, 'src/render'),
  base: './',
  plugins: [vue()],
  // 生产构建完全移除调试钩子；开发服务器和显式 --mode test 的 E2E 构建才保留。
  define: { __YORU_DEBUG_HOOKS__: JSON.stringify(mode !== 'production') },
  resolve: {
    alias: {
      '@': path.join(root, 'src/render'),
      '@common': path.join(root, 'src/common'),
    },
  },
  build: {
    outDir: path.join(root, 'dist/render'),
    emptyOutDir: true,
    target: 'chrome130',
    sourcemap: true,
    rollupOptions: {
      input: {
        main: path.join(root, 'src/render/index.html'),
        desktopLyrics: path.join(root, 'src/render/desktop-lyrics.html'),
      },
    },
  },
  server: {
    port: 5173,
    strictPort: true,
  },
}));
