import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';

const root = __dirname;

export default defineConfig({
  root: path.join(root, 'src/render'),
  base: './',
  plugins: [vue()],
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
  },
  server: {
    port: 5173,
    strictPort: true,
  },
});
