import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { BrowserWindow, globalShortcut, screen } from 'electron';
import path from 'node:path';
import { AppLogger } from '../../core/logger.service';
import {
  sanitizeDesktopLyricsCommand,
  sanitizeDesktopLyricsMove,
  sanitizeDesktopLyricsPayload,
  type DesktopLyricsPayload,
  type DesktopLyricsState,
} from '../../../common/desktop-lyrics';
import { WindowService } from '../window/window.service';

/** 优先常用的 Ctrl+Alt+L；被其他程序占用时依次尝试备选，避免锁定后无法用快捷键解开。 */
const LOCK_SHORTCUTS = ['CommandOrControl+Alt+L', 'CommandOrControl+Alt+Shift+L', 'CommandOrControl+Alt+Y'];

/**
 * 桌面歌词：独立置顶无边框窗口，接收主渲染层推送的歌词/时间轴。
 * 锁定后调用 setIgnoreMouseEvents(true, { forward: true }) 让鼠标穿透；
 * 解锁通道：全局快捷键 Ctrl+Alt+L，或主窗口设置里的锁定开关。
 */
@Injectable()
export class DesktopLyricsService implements OnModuleDestroy {
  private win: BrowserWindow | null = null;
  /** 创建时确定的逻辑宽高；拖动时原样带回，避免每次移动都被 DPI 取整放大。 */
  private lyricsSize: { width: number; height: number } | null = null;
  private locked = false;
  private lastPayload: DesktopLyricsPayload | null = null;
  private mainCloseBound: BrowserWindow | null = null;
  private shortcutActive = false;
  private activeShortcut: string | null = null;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(WindowService) private readonly windows: WindowService,
  ) {}

  state(): DesktopLyricsState {
    const visible = this.isVisible();
    const state: DesktopLyricsState = { visible, locked: visible && this.locked };
    if (visible && this.activeShortcut) state.shortcut = this.shortcutLabel(this.activeShortcut);
    return state;
  }

  isVisible(): boolean {
    return !!this.win && !this.win.isDestroyed() && this.win.isVisible();
  }

  getWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  setVisible(on: boolean): DesktopLyricsState {
    if (on) {
      const wasVisible = this.isVisible();
      const win = this.ensureWindow();
      if (!win) return this.state();
      if (!wasVisible) {
        this.locked = false;
        this.applyLock(win, false);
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
    this.applyLock(win, this.locked);
    this.broadcastState();
    return this.state();
  }

  /** 锁定 = 鼠标穿透 + 不抢焦点；解锁恢复可拖动、可点击的置顶小窗。 */
  private applyLock(win: BrowserWindow, locked: boolean): void {
    try {
      if (locked) {
        win.setIgnoreMouseEvents(true, { forward: true });
        win.setFocusable(false);
        win.blur();
      } else {
        win.setIgnoreMouseEvents(false);
        win.setFocusable(true);
      }
    } catch (e) {
      this.log.warn('桌面歌词锁定切换失败：' + (e as Error).message);
    }
  }

  update(raw: unknown): { ok: boolean } {
    const payload = sanitizeDesktopLyricsPayload(raw);
    if (!payload) return { ok: false };
    this.lastPayload = payload;
    if (this.isVisible()) this.pushPayload(payload);
    return { ok: true };
  }

  /**
   * 桌面歌词控制面板只负责把有限命令发给主窗口；真正的播放状态、队列和音量仍由主渲染层持有，
   * 因此不会产生第二个播放器状态源。
   */
  command(raw: unknown): { ok: boolean } {
    const command = sanitizeDesktopLyricsCommand(raw);
    if (!command) return { ok: false };
    const main = this.windows.getWindow();
    if (!main || main.isDestroyed() || main.webContents.isDestroyed()) return { ok: false };
    main.webContents.send('yoru:desktop-lyrics-command', command);
    return { ok: true };
  }

  /** 顶层面板自定义拖动：不需要把整块窗口设为 Chromium 拖动区，鼠标事件仍然可用。 */
  moveBy(raw: unknown): { ok: boolean } {
    const move = sanitizeDesktopLyricsMove(raw);
    if (!move || this.locked) return { ok: false };
    const win = this.getWindow();
    if (!win || !win.isVisible()) return { ok: false };
    try {
      const [x, y] = win.getPosition();
      const size = this.lyricsSize;
      if (size) {
        // Windows 高 DPI（如 125%）下只调 setPosition 会反复把实际边框换算成更大的 DIP 尺寸，
        // 表现为桌面歌词每拖一下就变宽一点。这里显式使用创建时的固定宽高只移动位置。
        win.setBounds(
          { x: x + move.dx, y: y + move.dy, width: size.width, height: size.height },
          false,
        );
      } else {
        win.setPosition(x + move.dx, y + move.dy, false);
      }
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  destroy(): void {
    this.unregisterShortcut();
    this.locked = false;
    const w = this.win;
    this.win = null;
    this.lyricsSize = null;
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
      this.applyLock(win, false);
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

    const { workArea } = screen.getDisplayMatching(main.getBounds());
    const width = Math.min(1000, Math.max(640, Math.round(workArea.width * 0.62)));
    // 悬停时在歌词下方展开控制面板；面板平时透明隐藏，锁定后整个窗口鼠标穿透。
    const height = 200;
    this.lyricsSize = { width, height };
    const x = Math.round(workArea.x + (workArea.width - width) / 2);
    const y = Math.round(workArea.y + workArea.height - height - 44);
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
      this.lyricsSize = null;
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
    for (const shortcut of LOCK_SHORTCUTS) {
      try {
        const ok = globalShortcut.register(shortcut, () => {
          if (this.isVisible()) this.setLocked(!this.locked);
        });
        if (!ok) continue;
        this.shortcutActive = true;
        this.activeShortcut = shortcut;
        this.log.info(`桌面歌词锁定快捷键：${this.shortcutLabel(shortcut)}`);
        return;
      } catch (e) {
        this.log.warn(`桌面歌词解锁快捷键注册异常：${(e as Error).message}`);
      }
    }
    this.log.warn(`桌面歌词解锁快捷键注册失败（可能被占用）：${LOCK_SHORTCUTS.join(' / ')}`);
  }

  private shortcutLabel(accelerator: string): string {
    return accelerator.replace('CommandOrControl', process.platform === 'darwin' ? 'Cmd' : 'Ctrl');
  }

  private unregisterShortcut(): void {
    if (!this.shortcutActive) {
      this.activeShortcut = null;
      return;
    }
    this.shortcutActive = false;
    const shortcut = this.activeShortcut;
    this.activeShortcut = null;
    if (!shortcut) return;
    try {
      globalShortcut.unregister(shortcut);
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
