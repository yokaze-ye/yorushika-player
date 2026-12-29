/**
 * 预加载桥接口契约：主进程 ⇄ 渲染进程的统一桥接定义。
 *
 * 渲染层拿到的不是散落的 IPC 事件，而是一个统一的
 * `window.yoru.call(channel, payload)`。这里做了**白名单**：channel 必须
 * 在这个枚举里，主进程才会转发，避免页面调用任意原生能力。
 */

export const JSB_CHANNELS = [
  /** 宿主信息：版本、本地 API 地址、运行时版本 */
  'host.info',
  /** 打开系统文件选择器，返回音频路径数组 */
  'dialog.pickFiles',
  /** 打开系统目录选择器，返回目录路径 */
  'dialog.pickFolder',
  /** 设置窗口标题栏颜色（纸色 / 天空蓝 / 樱花粉），null 表示恢复 */
  'window.setCaption',
  /** 全屏切换 */
  'window.setFullscreen',
  /** 只读：当前是否全屏 */
  'window.isFullscreen',
  /** 最小化 */
  'window.minimize',
  /** 最大化 / 还原（Linux 自绘标题栏按钮用） */
  'window.toggleMaximize',
  /** 关闭窗口 */
  'window.close',
  /** 用系统默认浏览器打开外链 */
  'shell.openExternal',
  /** 退出应用 */
  'app.quit',
  /** 桌面歌词：显示/隐藏、锁定（锁定后鼠标穿透）、当前状态、歌词/时间轴更新、控制面板播放命令 */
  'desktopLyrics.setVisible',
  'desktopLyrics.setLocked',
  'desktopLyrics.state',
  'desktopLyrics.update',
  'desktopLyrics.command',
  'desktopLyrics.moveBy',
] as const;

export type JsbChannel = (typeof JSB_CHANNELS)[number];

export function isJsbChannel(value: unknown): value is JsbChannel {
  return typeof value === 'string' && (JSB_CHANNELS as readonly string[]).includes(value);
}

export interface JsbRequest {
  channel: JsbChannel;
  payload?: unknown;
}

export interface JsbResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export interface HostInfo {
  appVersion: string;
  apiBase: string;
  platform: string;
  electron: string;
  chrome: string;
  node: string;
  dev: boolean;
  productName: string;
}

export const MEDIA_KEY_ACTIONS = ['playpause', 'next', 'prev', 'stop'] as const;
export type MediaKeyAction = (typeof MEDIA_KEY_ACTIONS)[number];

export function isMediaKeyAction(value: unknown): value is MediaKeyAction {
  return typeof value === 'string' && (MEDIA_KEY_ACTIONS as readonly string[]).includes(value);
}

export interface YoruBridge {
  apiBase: string;
  platform: string;
  versions: { electron: string; chrome: string; node: string };
  call<T = unknown>(channel: JsbChannel, payload?: unknown): Promise<JsbResponse<T>>;
  /** 拖入的 File → 磁盘路径（空字符串表示拿不到） */
  pathForFile(file: unknown): string;
  /** 订阅主进程全局媒体键（耳机/键盘上的播放、上一首、下一首等）；返回取消订阅函数 */
  onMediaKey(handler: (action: MediaKeyAction) => void): () => void;
  /** Android 宿主：把曲名映射成应用内音频 URL；Electron 下不存在，走本地 HTTP 服务 */
  audioUrl?(title: string): string;
  /** 桌面歌词窗口：订阅主进程转发的歌词与播放进度 */
  onDesktopLyrics?(handler: (payload: import('./desktop-lyrics').DesktopLyricsPayload) => void): () => void;
  /** 桌面歌词窗口/主窗口：订阅显示与锁定状态 */
  onDesktopLyricsState?(handler: (state: import('./desktop-lyrics').DesktopLyricsState) => void): () => void;
  /** 主窗口：订阅桌面歌词控制面板发来的上一首/下一首/播放/顺序/音量命令 */
  onDesktopLyricsCommand?(handler: (command: import('./desktop-lyrics').DesktopLyricsPlayerCommand) => void): () => void;
}
