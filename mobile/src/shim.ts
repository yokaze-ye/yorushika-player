/**
 * Android 宿主的 window.yoru 兼容桥：把桌面 preload 的有限通道映射到 Capacitor 原生插件。
 * 必须在现有渲染层模块执行前加载（由 mobile/src/main.ts 先 import）。
 */
import { Capacitor, registerPlugin } from '@capacitor/core';
import type { MediaKeyAction, YoruBridge } from '../../src/common/jsb';
import { getAudioPath, installMobileFetch } from './mobile-api';

interface YoruMobilePlugin {
  pickAudioFiles(): Promise<{ paths?: string[] }>;
  openExternal(options: { url: string }): Promise<void>;
}

const YoruMobile = registerPlugin<YoruMobilePlugin>('YoruMobile', {
  web: {
    async pickAudioFiles() {
      const hook = (window as any).__yoruWebPickAudioFiles;
      return typeof hook === 'function' ? hook() : { paths: [] };
    },
    async openExternal(options: { url: string }) {
      const hook = (window as any).__yoruWebOpenExternal;
      if (typeof hook === 'function') return hook(options);
      window.open(options.url, '_blank', 'noopener');
    },
  },
});

installMobileFetch();

document.documentElement.classList.add('platform-android');

const bridge: YoruBridge = {
  apiBase: '',
  platform: 'android',
  versions: { electron: '', chrome: '', node: '' },
  async call<T = unknown>(channel: string, payload?: unknown): Promise<{ ok: boolean; data?: T; error?: string }> {
    try {
      switch (channel) {
        case 'shell.openExternal': {
          await YoruMobile.openExternal({ url: String(payload ?? '') });
          return { ok: true };
        }
        case 'dialog.pickFiles': {
          const r = await YoruMobile.pickAudioFiles();
          return { ok: true, data: (r?.paths ?? []) as T };
        }
        case 'dialog.pickFolder':
          return { ok: false, error: 'Android 版第一版暂不支持整目录扫描，请选择音频文件' };
        case 'window.setFullscreen':
          return { ok: true, data: (typeof payload === 'boolean' ? payload : true) as T };
        case 'window.isFullscreen':
          return { ok: true, data: false as T };
        case 'window.setCaption':
        case 'window.minimize':
        case 'window.toggleMaximize':
        case 'window.close':
        case 'app.quit':
          return { ok: true };
        case 'host.info':
          return {
            ok: true,
            data: {
              appVersion: '0.1.0',
              apiBase: '',
              platform: 'android',
              electron: '',
              chrome: '',
              node: '',
              dev: false,
              productName: 'Yorushika',
            } as T,
          };
        default:
          return { ok: false, error: 'unknown channel: ' + channel };
      }
    } catch (e) {
      return { ok: false, error: String((e as Error)?.message || e) };
    }
  },
  pathForFile(): string {
    return '';
  },
  onMediaKey(_handler: (action: MediaKeyAction) => void): () => void {
    return () => {};
  },
  audioUrl(title: string): string {
    const path = getAudioPath(title);
    if (!path) return '';
    const hook = (window as any).__yoruWebConvertFileSrc;
    return typeof hook === 'function' ? hook(path) : Capacitor.convertFileSrc(path);
  },
};

(window as any).yoru = bridge;
