import { Inject, Injectable } from '@nestjs/common';
import { BrowserWindow, dialog, screen, shell, type Session } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { isAllowedExternalUrl } from '../../../common/external-url';

export interface CreateWindowOptions {
  /** 要加载的地址：开发模式是 Vite dev server，生产模式是本地服务 */
  url: string;
  /** 本地 API 基址，通过 additionalArguments 注入 preload */
  apiBase: string;
}

/**
 * 窗口管理。对齐 B 站 PC 客户端的做法：窗口由主进程统一创建，
 * 后续播放窗口 / 小窗可以在这里扩展；关闭只隐藏，方便快速再开（暂未启用）。
 */
@Injectable()
export class WindowService {
  private win: BrowserWindow | null = null;
  private readyResolve: (() => void) | null = null;
  /** 系统选择框正在打开：防止连点/重复请求叠出好几个对话框 */
  private picking = false;
  private biliCookieBridgeInstalled = false;
  private readonly readyPromise: Promise<void> = new Promise((resolve) => {
    this.readyResolve = resolve;
  });

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
  ) {}

  create(opts: CreateWindowOptions): BrowserWindow {
    const preload = path.join(__dirname, '..', 'preload', 'index.js');
    const icon = path.join(this.paths.resourcesDir, 'icon.png');
    // 按屏幕工作区自动校准：1080p 上大约 1200×860，2K/4K 上放大，小屏也不会顶出桌面
    const { workArea } = screen.getPrimaryDisplay();
    const width = Math.min(1600, Math.max(1120, Math.round(workArea.width * 0.84)));
    const height = Math.min(1000, Math.max(700, Math.round(workArea.height * 0.86)));
    const x = Math.round(workArea.x + (workArea.width - width) / 2);
    const y = Math.round(workArea.y + (workArea.height - height) / 2);
    this.log.info(`窗口尺寸 ${width}x${height} @${x},${y}（工作区 ${workArea.width}x${workArea.height}）`);
    // Windows/Linux 用 hidden + 透明窗口按钮 overlay；macOS 用自带交通灯的 hiddenInset（titleBarOverlay 是 Windows/Linux 的）。
    // Linux/WSLg 的窗口管理器不会给窗口加圆角，所以 Linux 用透明窗口 + 页面裁圆角。
    // Windows 的 Win11 DWM 会自己给圆角，不要开透明，避免改变原生窗口行为。
    const isLinux = process.platform === 'linux';
    const titleBarOptions =
      process.platform === 'darwin'
        ? { titleBarStyle: 'hiddenInset' as const }
        : {
            titleBarStyle: 'hidden' as const,
            titleBarOverlay: {
              color: '#00000000',
              symbolColor: '#1b1a17',
              height: 34,
            },
          };
    this.win = new BrowserWindow({
      width,
      height,
      x,
      y,
      minWidth: 980,
      minHeight: 640,
      backgroundColor: isLinux ? '#00000000' : '#E7E4DC',
      transparent: isLinux,
      title: 'ヨルシカ · YORUSHIKA',
      show: false,
      autoHideMenuBar: true,
      icon: fs.existsSync(icon) ? icon : undefined,
      // 标题栏和页面同色：隐藏原生标题栏，真正的颜色由渲染层的 .titlebar 负责。
      ...titleBarOptions,
      webPreferences: {
        preload,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
        // 播放器：点歌即播，不需要额外的用户手势（和旧版宿主一致）
        autoplayPolicy: 'no-user-gesture-required',
        additionalArguments: [`--yoru-api=${opts.apiBase}`],
      },
    });

    this.win.setMenuBarVisibility(false);
    this.installBiliCookieBridge(this.win.webContents.session);
    this.win.once('ready-to-show', () => {
      // 开屏还在播：先不显示主窗口，等 index.ts 调 showMain()
      this.readyResolve?.();
      this.readyResolve = null;
    });
    this.win.on('closed', () => {
      this.win = null;
    });

    this.win.webContents.setWindowOpenHandler(({ url }) => {
      if (isAllowedExternalUrl(url)) void shell.openExternal(url).catch(() => undefined);
      return { action: 'deny' };
    });

    const appOrigin = (() => {
      try {
        return new URL(opts.url).origin;
      } catch {
        return '';
      }
    })();
    this.win.webContents.on('will-navigate', (event, url) => {
      let ok = false;
      try {
        const next = new URL(url);
        ok = !!appOrigin && (next.protocol === 'http:' || next.protocol === 'https:') && next.origin === appOrigin && !next.username && !next.password;
      } catch {
        /* 非法 URL 一律拦截 */
      }
      if (!ok) event.preventDefault();
    });

    this.win.webContents.on('render-process-gone', (_e, details) => {
      this.log.error('渲染进程退出：' + JSON.stringify(details));
    });

    void this.win.loadURL(opts.url);
    if (process.env.YORU_DEVTOOLS === '1') this.win.webContents.openDevTools({ mode: 'detach' });
    this.log.info(`窗口创建：${opts.url}（apiBase=${opts.apiBase}）`);
    return this.win;
  }

  /**
   * 应用内 B 站登录窗口与主窗口共用 default session，但 MV/LIVE 的 iframe 是第三方上下文
   * （顶层是 127.0.0.1 的本地页面）。Chromium 可能因为 SameSite 等规则不把 bilibili.com 的
   * 登录 Cookie 带进 iframe 的 player/api 请求，导致画质菜单一直显示「登录即享」。
   * 这里在 default session 的发送请求阶段，把手动查询到的 B 站 Cookie 合并进目标请求头；
   * 只作用于 player.bilibili.com / api.bilibili.com 的请求，不会发给别的站点。
   */
  private installBiliCookieBridge(ses: Session): void {
    if (this.biliCookieBridgeInstalled) return;
    this.biliCookieBridgeInstalled = true;
    ses.webRequest.onBeforeSendHeaders(
      { urls: ['https://*.bilibili.com/*'] },
      (details, callback) => {
      const finish = (): void => callback({ requestHeaders: details.requestHeaders });
      if (!/^https:\/\/(player|api)\.bilibili\.com\//i.test(details.url)) {
        finish();
        return;
      }
      void (async () => {
        try {
          const cookies = await ses.cookies.get({ url: details.url });
          if (cookies.length) {
            const jar = new Map<string, string>();
            const raw = String(details.requestHeaders['Cookie'] || details.requestHeaders['cookie'] || '');
            for (const part of raw.split('; ')) {
              const i = part.indexOf('=');
              if (i > 0) jar.set(part.slice(0, i), part.slice(i + 1));
            }
            for (const c of cookies) jar.set(c.name, c.value || '');
            details.requestHeaders['Cookie'] = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
            delete details.requestHeaders['cookie'];
          }
        } catch {
          /* 读取 Cookie 失败就按原始请求继续 */
        }
        finish();
      })();
      },
    );
    this.log.info('B 站 iframe Cookie 桥已启用');
  }

  getWindow(): BrowserWindow | null {
    return this.win && !this.win.isDestroyed() ? this.win : null;
  }

  /** 主窗口首次 ready-to-show 的时机（用于和开屏动画收尾） */
  waitForMainReady(): Promise<void> {
    return this.readyPromise;
  }

  showMain(): void {
    const win = this.getWindow();
    if (!win) return;
    win.show();
    win.focus();
  }

  /* ---------------- 开屏动画 ---------------- */

  /**
   * 透明浮层开屏：460×340 无边框窗口，逐帧播 sprite（8 列 × 6 行，每格 460×340），
   * 播完眨眼序列后淡出，再显示主窗口。对齐旧版 C# 的 LayeredSplashForm。
   */
  createSplash(): BrowserWindow | null {
    const renderDir = this.paths.renderDir;
    if (!renderDir) return null;
    const file = path.join(renderDir, 'splash.html');
    if (!fs.existsSync(file)) {
      this.log.warn('开屏资源不存在，跳过：' + file);
      return null;
    }
    const splash = new BrowserWindow({
      width: 460,
      height: 340,
      frame: false,
      transparent: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      hasShadow: false,
      focusable: false,
      show: false,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    splash.setAlwaysOnTop(true, 'screen-saver');
    const { width, height } = screen.getPrimaryDisplay().bounds;
    splash.setBounds({
      x: Math.round(width / 2 - 230),
      y: Math.round(height / 2 - 170),
      width: 460,
      height: 340,
    });
    void splash.loadFile(file);
    splash.once('ready-to-show', () => splash.showInactive());
    splash.on('closed', () => this.log.info('开屏已关闭'));
    this.log.info('开屏已显示');
    return splash;
  }

  /** 等开屏播完 → 淡出 → 关掉它（最多等 4 秒，防止卡住） */
  async finishSplash(splash: BrowserWindow | null): Promise<void> {
    if (!splash || splash.isDestroyed()) return;
    try {
      await splash.webContents.executeJavaScript(
        `new Promise(function(resolve){
           if (window.__seqDone) return resolve(true);
           var t = setInterval(function(){ if (window.__seqDone) { clearInterval(t); resolve(true); } }, 50);
           setTimeout(function(){ clearInterval(t); resolve(false); }, 4000);
         })`,
        true,
      );
      await splash.webContents.executeJavaScript('window.__fadeOut && window.__fadeOut()', true);
    } catch (e) {
      this.log.warn('开屏收尾失败：' + (e as Error).message);
    }
    await new Promise((r) => setTimeout(r, 460));
    try {
      if (!splash.isDestroyed()) splash.close();
    } catch {
      /* 已关闭 */
    }
  }

  focus(): void {
    const win = this.getWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  async pickFiles(): Promise<string[] | null> {
    if (this.picking) return null;
    this.picking = true;
    this.log.info('pickFiles: 打开文件选择器');
    try {
      const win = this.getWindow() ?? undefined;
      const r = win
        ? await dialog.showOpenDialog(win, {
            title: '选择音频文件',
            properties: ['openFile', 'multiSelections'],
            filters: [{ name: '音频', extensions: ['mp3', 'flac', 'm4a', 'wav', 'ogg', 'oga', 'opus', 'aac', 'wma'] }],
          })
        : await dialog.showOpenDialog({
            title: '选择音频文件',
            properties: ['openFile', 'multiSelections'],
            filters: [{ name: '音频', extensions: ['mp3', 'flac', 'm4a', 'wav', 'ogg', 'oga', 'opus', 'aac', 'wma'] }],
          });
      this.log.info(`pickFiles: canceled=${r.canceled} n=${r.filePaths.length}`);
      return r.canceled || !r.filePaths.length ? null : r.filePaths;
    } catch (e) {
      this.log.warn('pickFiles 失败：' + (e as Error).message);
      return null;
    } finally {
      this.picking = false;
      this.getWindow()?.focus();
    }
  }

  async pickFolder(): Promise<string | null> {
    if (this.picking) return null;
    this.picking = true;
    try {
      const win = this.getWindow() ?? undefined;
      const r = win
        ? await dialog.showOpenDialog(win, { title: '选择曲库文件夹', properties: ['openDirectory'] })
        : await dialog.showOpenDialog({ title: '选择曲库文件夹', properties: ['openDirectory'] });
      return r.canceled ? null : r.filePaths[0] ?? null;
    } catch (e) {
      this.log.warn('pickFolder 失败：' + (e as Error).message);
      return null;
    } finally {
      this.picking = false;
      this.getWindow()?.focus();
    }
  }

  setFullscreen(on: boolean): boolean {
    const win = this.getWindow();
    if (!win) return false;
    win.setFullScreen(!!on);
    return win.isFullScreen();
  }

  isFullscreen(): boolean {
    return this.getWindow()?.isFullScreen() ?? false;
  }

  minimize(): void {
    this.getWindow()?.minimize();
  }

  toggleMaximize(): boolean {
    const win = this.getWindow();
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  }

  close(): void {
    this.getWindow()?.close();
  }

  /**
   * 标题栏染色。颜色由渲染层的自绘标题条负责（CSS 过渡），这里只把窗口按钮的
   * 前景色跟着深浅调一下，保证在天空蓝 / 樱花粉上也清晰。
   */
  setCaption(_color: string | null): void {
    const win = this.getWindow();
    if (!win) return;
    if (process.platform === 'darwin') return; // macOS 的交通灯由系统绘制，没有 titleBarOverlay
    try {
      // 标题栏底色始终透明：真实颜色画在页面里（.titlebar），这样彩蛋过渡能和页面同一缓动
      win.setTitleBarOverlay({ color: '#00000000', symbolColor: '#1b1a17', height: 34 });
    } catch (e) {
      this.log.warn('标题栏染色失败：' + (e as Error).message);
    }
  }

  /** 在系统资源管理器中打开某个本地路径；返回空串表示成功，否则是错误信息。 */
  async openPath(target: string): Promise<string> {
    try {
      return await shell.openPath(target);
    } catch (e) {
      return (e as Error).message;
    }
  }
}
