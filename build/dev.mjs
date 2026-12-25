/** 开发启动器：主进程构建完成后再启动 Vite（热更新渲染层），最后打开 Electron。 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 直接定位可执行文件：Windows 上 electron 包的 path.txt 带 CRLF 时，import 'electron' 会误判为未安装并联网下载。
const electronPath = path.join(root, 'node_modules', 'electron', 'dist', process.platform === 'win32' ? 'electron.exe' : 'electron');
if (!fs.existsSync(electronPath)) {
  console.error('找不到 Electron 可执行文件，请先安装依赖：' + electronPath);
  process.exit(1);
}

const built = spawnSync(process.execPath, [path.join(root, 'build', 'build-main.mjs')], { cwd: root, stdio: 'inherit' });
if (built.error) {
  console.error('主进程构建失败：', built.error.message);
  process.exit(1);
}
if (built.status !== 0) process.exit(built.status ?? 1);

const vite = await createServer({ configFile: path.join(root, 'vite.config.ts') });
await vite.listen();
const url = vite.resolvedUrls?.local[0];
if (!url) {
  console.error('Vite 开发服务器没有返回本地地址');
  await vite.close();
  process.exit(1);
}

const env = { ...process.env, YORU_DEV_SERVER: url, YORU_NO_SPLASH: '1', YORU_DEVTOOLS: '1' };
delete env.ELECTRON_RUN_AS_NODE;
const child = spawn(electronPath, ['.'], { cwd: root, env, stdio: 'inherit' });

let closing = false;
async function close(code = 0) {
  if (closing) return;
  closing = true;
  await vite.close().catch(() => undefined);
  process.exit(code);
}

child.on('error', (error) => {
  console.error('Electron 启动失败：', error.message);
  void close(1);
});
child.on('exit', (code) => void close(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (!child.killed) child.kill();
  });
}
