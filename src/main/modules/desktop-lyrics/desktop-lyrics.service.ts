import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { BrowserWindow, globalShortcut, screen } from 'electron';
import path from 'node:path';
import { AppLogger } from '../../core/logger.service';
import {
  sanitizeDesktopLyricsPayload,
  type DesktopLyricsPayload,
  type DesktopLyricsState,
} from '../../../common/desktop-lyrics';
import { WindowService } from '../window/window.service';

const LOCK_SHORTCUT = 'CommandOrControl+Alt+L';

/**
 * 桌面歌词：独立置顶无边框窗口，接收主渲染层推送的歌词/时间轴。
 * 锁定后调用 setIgnoreMouseEvents(true, { forward: true }) 让鼠标穿透；
 * 解锁通道：全局快捷键 Ctrl+Alt+L，或主窗口设置里的锁定开关。
 */
@Injectable()
export class DesktopLyricsService implements OnModuleDestroy {
  private win: BrowserWindow | null = null;
  private locked = false;
  private lastPayload: DesktopLyricsPayload | null = null;
  private mainCloseBound: BrowserWindow | null = null;
  private shortcutActive = false;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(WindowService) private readonly windows: WindowService,
  ) {}

  state(): DesktopLyricsState {
    return { visible: this.isVisible(), locked: this.isVisible() && this.locked };
  }

  isVisible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  getWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  setVisible(on: boolean): DesktopLyricsState {
    if (on) {
      const win = this.ensureWindow();
      if (!win) return this.state();
      this.locked = false;
      try {
        win.setIgnoreMouseEvents(false);
      } catch {
        /* 已销毁 */
      }
      if (!win.isVisible()) win.showInactive();
      this.registerShortcut();
      this.broadcastState();
      if (this.lastPayload) this.pushPayload(this.lastPayload);
    } else {
      this.hide();
    }
    return this.state();
  }

  setLocked(on: boolean): DesktopLyricsState {
    const win = this.getWindow();
    if (!win || !win.isVisible()) {
      this.locked = false;
      return this.state();
    }
    this.locked = !!on;
    try {
      if (this.locked) win.setIgnoreMouseEvents(true, { forward: true });
      else win.setIgnoreMouseEvents(false);
    } catch (e) {
      this.log.warn('桌面歌词锁定切换失败：' + (e as Error).message);
    }
    this.broadcastState();
    return this.state();
  }

  update(raw: unknown): { ok: boolean } {
    const payload = sanitizeDesktopLyricsPayload(raw);
    if (!payload) return { ok: false };
    this.lastPayload = payload;
    if (this.isVisible()) this.pushPayload(payload);
    return { ok: true };
  }

  destroy(): void {
    this.unregisterShortcut();
    this.locked = false;
    const w = this.win;
    this.win = null;
    if (w && !w.isDestroyed()) {
      try {
        w.destroy();
      } catch {
        /* 已销毁 */
      }
    }
    this.broadcastState();
  }

  onModuleDestroy(): void {
    this.destroy();
  }

  private hide(): void {
    this.unregisterShortcut();
    this.locked = false;
    const win = this.getWindow();
    if (win) {
      try {
        win.setIgnoreMouseEvents(false);
      } catch {
        /* ignore */
      }
      win.hide();
    }
    this.broadcastState();
  }

  private ensureWindow(): BrowserWindow | null {
    const existing = this.getWindow();
    if (existing) return existing;
    const main = this.windows.getWindow();
    if (!main) return null;
    if (this.mainCloseBound !== main) {
      this.mainCloseBound = main;
      main.once('closed', () => {
        this.mainCloseBound = null;
        this.destroy();
      });
    }
    let base = '';
    try {
      base = new URL(main.webContents.getURL()).origin;
    } catch {
      return null;
    }
    if (!base) return null;

    const { workArea } = screen.getPrimaryDisplay();
    const width = Math.min(980, Math.max(560, Math.round(workArea.width * 0.62)));
    const height = 170;
    const x = Math.round(workArea.x + (workArea.width - width) / 2);
    const y = Math.round(workArea.y + workArea.height - height - 54);
    const preload = path.join(__dirname, '..', 'preload', 'index.js');

    const win = new BrowserWindow({
      width,
      height,
      x,
      y,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: true,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      show: false,
      title: '桌面歌词',
      webPreferences: {
        preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        additionalArguments: [`--yoru-api=${base}`],
      },
    });
    win.setAlwaysOnTop(true, 'floating');
    win.setMenuBarVisibility(false);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (event, url) => {
      let ok = false;
      try {
        const u = new URL(url);
        ok = (u.protocol === 'http:' || u.protocol === 'https:') && u.origin === base && !u.username && !u.password;
      } catch {
        /* 非法地址拦截 */
      }
      if (!ok) event.preventDefault();
    });
    win.on('closed', () => {
      this.win = null;
      this.locked = false;
      this.unregisterShortcut();
      this.broadcastState();
    });
    win.webContents.once('did-finish-load', () => {
      if (this.lastPayload) this.pushPayload(this.lastPayload);
      this.broadcastState();
    });
    this.win = win;
    void win.loadURL(`${base}/desktop-lyrics.html`).catch((e) => {
      this.log.warn('桌面歌词页面加载失败：' + (e as Error).message);
    });
    return win;
  }

  private registerShortcut(): void {
    if (this.shortcutActive) return;
    try {
      const ok = globalShortcut.register(LOCK_SHORTCUT, () => {
        if (this.isVisible()) this.setLocked(!this.locked);
      });
      if (ok) this.shortcutActive = true;
      else this.log.warn(`桌面歌词解锁快捷键注册失败（可能被占用）：${LOCK_SHORTCUT}`);
    } catch (e) {
      this.log.warn(`桌面歌词解锁快捷键注册异常：${(e as Error).message}`);
    }
  }

  private unregisterShortcut(): void {
    if (!this.shortcutActive) return;
    this.shortcutActive = false;
    try {
      globalShortcut.unregister(LOCK_SHORTCUT);
    } catch {
      /* 忽略退出清理异常 */
    }
  }

  private pushPayload(payload: DesktopLyricsPayload): void {
    const win = this.getWindow();
    if (!win || win.webContents.isDestroyed() || win.webContents.isLoading()) return;
    win.webContents.send('yoru:desktop-lyrics', payload);
  }

  private broadcastState(): void {
    const state = this.state();
    const main = this.windows.getWindow();
    if (main && !main.isDestroyed() && !main.webContents.isDestroyed()) {
      main.webContents.send('yoru:desktop-lyrics-state', state);
    }
    const lyrics = this.getWindow();
    if (lyrics && !lyrics.webContents.isDestroyed()) {
      lyrics.webContents.send('yoru:desktop-lyrics-state', state);
    }
  }
}
