import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import { isJsbChannel, type HostInfo, type JsbRequest, type JsbResponse } from '../../../common/jsb';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { VersionService } from '../version/version.service';
import { WindowService } from '../window/window.service';
import { DesktopLyricsService } from '../desktop-lyrics/desktop-lyrics.service';
import { isAllowedExternalUrl } from '../../../common/external-url';

/**
 * JSB 桥：渲染层统一走 `window.yoru.call(channel, payload)`。
 * 主进程按白名单转发，未登记的 channel 一律拒绝（不照抄 B 站那套通用 dispatcher）。
 */
@Injectable()
export class JsbService implements OnModuleInit {
  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(WindowService) private readonly window: WindowService,
    @Inject(DesktopLyricsService) private readonly desktopLyrics: DesktopLyricsService,
    @Inject(VersionService) private readonly version: VersionService,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
  ) {}

  onModuleInit(): void {
    ipcMain.removeHandler('jsb:call');
    ipcMain.handle('jsb:call', (event, req: JsbRequest): Promise<JsbResponse> => {
      const sender = this.senderKind(event);
      if (!sender) {
        this.log.warn('JSB 拒绝非主窗口来源的调用');
        return Promise.resolve({ ok: false, error: 'untrusted sender' });
      }
      if (
        sender === 'lyrics' &&
        ![
          'desktopLyrics.setLocked',
          'desktopLyrics.setVisible',
          'desktopLyrics.state',
          'desktopLyrics.command',
          'desktopLyrics.moveBy',
        ].includes(String(req?.channel))
      ) {
        return Promise.resolve({ ok: false, error: 'channel not allowed for lyrics window' });
      }
      return this.dispatch(req);
    });
    this.log.info('JSB 通道已就绪');
  }

  /** 只接受主窗口或桌面歌词窗口的主 frame、且来源与自身页面同源的 JSB 调用。 */
  private senderKind(event: IpcMainInvokeEvent): 'main' | 'lyrics' | null {
    const candidates: Array<['main' | 'lyrics', BrowserWindow | null]> = [
      ['main', this.window.getWindow()],
      ['lyrics', this.desktopLyrics.getWindow()],
    ];
    for (const [kind, win] of candidates) {
      if (!win || win.isDestroyed() || event.sender !== win.webContents) continue;
      const frame = event.senderFrame;
      if (!frame || frame !== win.webContents.mainFrame) return null;
      try {
        const src = new URL(frame.url);
        const app = new URL(win.webContents.getURL());
        const ok =
          (src.protocol === 'http:' || src.protocol === 'https:') &&
          src.origin === app.origin &&
          !src.username &&
          !src.password;
        return ok ? kind : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  private hostInfo(): HostInfo {
    const apiArg = process.argv.find((a) => a.startsWith('--yoru-api='));
    return {
      appVersion: this.version.version,
      apiBase: apiArg ? apiArg.slice('--yoru-api='.length) : '',
      platform: process.platform,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      dev: this.paths.dev,
      productName: 'ヨルシカ',
    };
  }

  private async dispatch(req: JsbRequest): Promise<JsbResponse> {
    const channel = req?.channel;
    if (!isJsbChannel(channel)) {
      this.log.warn('JSB 拒绝未登记通道：' + String(channel));
      return { ok: false, error: 'channel not allowed' };
    }
    try {
      switch (channel) {
        case 'host.info':
          return { ok: true, data: this.hostInfo() };
        case 'dialog.pickFiles':
          return { ok: true, data: await this.window.pickFiles() };
        case 'dialog.pickFolder':
          return { ok: true, data: await this.window.pickFolder() };
        case 'window.setCaption': {
          const p = req.payload as { color?: string | null; ms?: number } | string | null | undefined;
          const color = typeof p === 'string' ? p : p && typeof p === 'object' ? (p.color ?? null) : null;
          this.window.setCaption(color);
          return { ok: true };
        }
        case 'window.setFullscreen':
          return { ok: true, data: this.window.setFullscreen(!!req.payload) };
        case 'window.isFullscreen':
          return { ok: true, data: this.window.isFullscreen() };
        case 'window.minimize':
          this.window.minimize();
          return { ok: true };
        case 'window.toggleMaximize':
          return { ok: true, data: this.window.toggleMaximize() };
        case 'window.close':
          this.window.close();
          return { ok: true };
        case 'shell.openExternal': {
          const url = String(req.payload ?? '');
          if (!isAllowedExternalUrl(url)) {
            this.log.warn('JSB 拒绝非白名单外链');
            return { ok: false, error: 'external url not allowed' };
          }
          await shell.openExternal(url);
          return { ok: true };
        }
        case 'app.quit':
          this.window.close();
          return { ok: true };
        case 'desktopLyrics.setVisible':
          return { ok: true, data: this.desktopLyrics.setVisible(!!req.payload) };
        case 'desktopLyrics.setLocked':
          return { ok: true, data: this.desktopLyrics.setLocked(!!req.payload) };
        case 'desktopLyrics.state':
          return { ok: true, data: this.desktopLyrics.state() };
        case 'desktopLyrics.update':
          return this.desktopLyrics.update(req.payload);
        case 'desktopLyrics.command':
          return this.desktopLyrics.command(req.payload);
        case 'desktopLyrics.moveBy':
          return this.desktopLyrics.moveBy(req.payload);
        default:
          return { ok: false, error: 'unhandled channel' };
      }
    } catch (e) {
      this.log.error(`JSB ${channel} 失败：${(e as Error).stack ?? String(e)}`);
      return { ok: false, error: (e as Error).message };
    }
  }
}
