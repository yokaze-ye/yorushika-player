import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(root, '..');

export default defineConfig({
  root,
  base: './',
  publicDir: path.join(appRoot, 'src/render/public'),
  plugins: [vue()],
  define: {
    __YORU_DEBUG_HOOKS__: 'false',
  },
  resolve: {
    alias: {
      '@': path.join(appRoot, 'src/render'),
      '@common': path.join(appRoot, 'src/common'),
    },
  },
  build: {
    outDir: path.join(root, 'dist'),
    emptyOutDir: true,
    target: 'chrome110',
    sourcemap: false,
  },
  server: {
    port: 5174,
    strictPort: true,
  },
});
