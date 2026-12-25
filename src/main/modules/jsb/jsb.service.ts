import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ipcMain, shell, type IpcMainInvokeEvent } from 'electron';
import { isJsbChannel, type HostInfo, type JsbRequest, type JsbResponse } from '../../../common/jsb';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { VersionService } from '../version/version.service';
import { WindowService } from '../window/window.service';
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
    @Inject(VersionService) private readonly version: VersionService,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
  ) {}

  onModuleInit(): void {
    ipcMain.removeHandler('jsb:call');
    ipcMain.handle('jsb:call', (event, req: JsbRequest): Promise<JsbResponse> => {
      if (!this.isTrustedSender(event)) {
        this.log.warn('JSB 拒绝非主窗口来源的调用');
        return Promise.resolve({ ok: false, error: 'untrusted sender' });
      }
      return this.dispatch(req);
    });
    this.log.info('JSB 通道已就绪');
  }

  /** 只接受主窗口主 frame、且来源同源的 JSB 调用。 */
  private isTrustedSender(event: IpcMainInvokeEvent): boolean {
    const win = this.window.getWindow();
    if (!win || win.isDestroyed() || event.sender !== win.webContents) return false;
    const frame = event.senderFrame;
    if (!frame || frame !== win.webContents.mainFrame) return false;
    try {
      const src = new URL(frame.url);
      const app = new URL(win.webContents.getURL());
      return (src.protocol === 'http:' || src.protocol === 'https:') && src.origin === app.origin && !src.username && !src.password;
    } catch {
      return false;
    }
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
        default:
          return { ok: false, error: 'unhandled channel' };
      }
    } catch (e) {
      this.log.error(`JSB ${channel} 失败：${(e as Error).stack ?? String(e)}`);
      return { ok: false, error: (e as Error).message };
    }
  }
}
