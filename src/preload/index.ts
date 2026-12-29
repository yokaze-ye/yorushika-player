/**
 * Yorushika Player · preload 桥
 * Copyright (c) 2026 时雨丸子
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import { isMediaKeyAction, type JsbChannel, type JsbRequest, type JsbResponse, type MediaKeyAction, type YoruBridge } from '../common/jsb';
import { sanitizeDesktopLyricsCommand } from '../common/desktop-lyrics';

/**
 * preload：把主进程能力收敛成一个对象挂到 window.yoru。
 * 页面只能通过 `call(channel, payload)` 访问白名单里的通道，拿不到 ipcRenderer 本体。
 */
const apiArg = process.argv.find((a) => a.startsWith('--yoru-api='));
const loc = (globalThis as unknown as { location?: { protocol: string; origin: string } }).location;
const apiBase = apiArg
  ? apiArg.slice('--yoru-api='.length)
  : loc && /^https?:$/.test(loc.protocol)
    ? loc.origin
    : '';

const bridge: YoruBridge = {
  apiBase,
  platform: process.platform,
  versions: {
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
  },
  call<T = unknown>(channel: JsbChannel, payload?: unknown): Promise<JsbResponse<T>> {
    const req: JsbRequest = { channel, payload };
    return ipcRenderer.invoke('jsb:call', req) as Promise<JsbResponse<T>>;
  },
  /** 把拖进来的 File 换回真实磁盘路径（Electron 32+ 需要 webUtils） */
  pathForFile(file: unknown): string {
    try {
      return webUtils.getPathForFile(file as never) || '';
    } catch {
      return '';
    }
  },
  onMediaKey(handler: (action: MediaKeyAction) => void): () => void {
    const listener = (_event: Electron.IpcRendererEvent, action: unknown): void => {
      if (isMediaKeyAction(action)) handler(action);
    };
    ipcRenderer.on('yoru:media-key', listener);
    return () => ipcRenderer.removeListener('yoru:media-key', listener);
  },
  onDesktopLyrics(handler): () => void {
    const listener = (_event: Electron.IpcRendererEvent, payload: unknown): void => {
      if (payload && typeof payload === 'object') handler(payload as never);
    };
    ipcRenderer.on('yoru:desktop-lyrics', listener);
    return () => ipcRenderer.removeListener('yoru:desktop-lyrics', listener);
  },
  onDesktopLyricsState(handler): () => void {
    const listener = (_event: Electron.IpcRendererEvent, state: unknown): void => {
      if (state && typeof state === 'object') handler(state as never);
    };
    ipcRenderer.on('yoru:desktop-lyrics-state', listener);
    return () => ipcRenderer.removeListener('yoru:desktop-lyrics-state', listener);
  },
  onDesktopLyricsCommand(handler): () => void {
    const listener = (_event: Electron.IpcRendererEvent, command: unknown): void => {
      const clean = sanitizeDesktopLyricsCommand(command);
      if (clean) handler(clean);
    };
    ipcRenderer.on('yoru:desktop-lyrics-command', listener);
    return () => ipcRenderer.removeListener('yoru:desktop-lyrics-command', listener);
  },
};

contextBridge.exposeInMainWorld('yoru', bridge);
