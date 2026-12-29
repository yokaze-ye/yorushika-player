/**
 * electron-builder 配置：便携版 zip。
 *
 * - 主进程 / preload 在 asar 里（dist/main、dist/preload）
 * - 渲染层与随包资源走 extraResources（dist/render → resources/render）
 * - 不打包 sourcemap：减小体积，也避免源码路径出现在成品里
 * - 图标用 resources/icon.ico，让 exe 和旧版一样是那只眼睛（不做代码签名）
 */
module.exports = {
  appId: 'com.yorushika.player',
  productName: 'Yorushika',
  copyright: 'Fan project. All songs and MVs belong to their respective owners.',
  directories: {
    output: 'release',
    buildResources: 'build',
  },
  files: [
    'dist/main/**/*',
    'dist/preload/**/*',
    '!**/*.map',
    'package.json',
  ],
  extraResources: [
    { from: 'dist/render', to: 'render', filter: ['**/*', '!**/*.map'] },
    { from: 'resources', to: 'resources' },
  ],
  extraFiles: [
    { from: 'build/run-yorushika.cmd', to: 'run-yorushika.cmd' },
    { from: 'build/start-yorushika.cmd', to: '启动播放器（首次使用请双击）.cmd' },
    { from: 'build/README.txt', to: 'README.txt' },
    { from: 'LICENSE', to: 'LICENSE' },
    { from: 'NOTICE.md', to: 'NOTICE.md' },
  ],
  asar: true,
  // 没有原生模块（NestJS / kuromoji / rxjs 均为纯 JS），跳过 @electron/rebuild，
  // 既省时间，也能在 DSH 沙箱里正常打包
  npmRebuild: false,
  compression: 'normal',
  // 直接用 node_modules 里已装好的 Electron，避免打包时再走一次 GitHub 下载
  electronDist: 'node_modules/electron/dist',
  win: {
    target: [{ target: 'zip', arch: ['x64'] }],
    icon: 'resources/icon.ico',
    artifactName: 'yorushika-player-${version}-win-${arch}.${ext}',
  },
};
