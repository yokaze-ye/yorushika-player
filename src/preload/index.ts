/**
 * Yorushika Player · preload 桥
 * Copyright (c) 2026 时雨丸子
 * SPDX-License-Identifier: MIT
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type { JsbChannel, JsbRequest, JsbResponse, YoruBridge } from '../common/jsb';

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
};

contextBridge.exposeInMainWorld('yoru', bridge);
