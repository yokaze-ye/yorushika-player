/**
 * Linux 构建配置（Windows 上先生成 tar.gz，方便后续在真机/CI 验证）。
 * 与 Windows 配置共用一个 app，仅改 electron 运行时和平台目标。
 * Windows 交叉构建默认使用 .cache 里的 Linux Electron；Linux/CI 可用
 * YORU_ELECTRON_LINUX_DIST 指向 node_modules/electron/dist。
 */
const path = require('node:path');
const base = require('./electron-builder.config.js');

module.exports = {
  ...base,
  // 使用从 npmmirror 下载的 Linux x64 Electron 45.6.2 运行时。
  electronDist: process.env.YORU_ELECTRON_LINUX_DIST || path.join(__dirname, '.cache', 'electron-linux-45.6.2', 'dist'),
  extraFiles: [
    { from: 'build/start-yorushika.sh', to: 'start-yorushika.sh' },
    { from: 'build/README-linux.txt', to: 'README-linux.txt' },
    { from: 'LICENSE', to: 'LICENSE' },
    { from: 'NOTICE.md', to: 'NOTICE.md' },
  ],
  linux: {
    target: [{ target: 'tar.gz', arch: ['x64'] }],
    icon: 'resources/icon.png',
    category: 'AudioVideo',
    executableName: 'yorushika-player',
    artifactName: 'yorushika-player-${version}-linux-${arch}.${ext}',
    synopsis: 'Yorushika desktop player',
    description: 'Local-first Yorushika music player with library, lyrics, Bilibili MV and CD support on Windows.',
  },
};
