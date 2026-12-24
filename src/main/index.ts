/**
 * Yorushika Player · 主进程入口
 * Copyright (c) 2026 时雨丸子
 * SPDX-License-Identifier: MIT
 */
import 'reflect-metadata';
import { app as electronApp, dialog, globalShortcut } from 'electron';
import path from 'node:path';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { AppLogger } from './core/logger.service';
import { APP_PATHS, resolvePaths } from './core/paths';
import type { AppPaths } from './core/paths';
import { unblockOnFirstRun } from './core/unblock';
import { ServerService } from './modules/server/server.service';
import { BiliService } from './modules/bili/bili.service';
import { WindowService } from './modules/window/window.service';

/**
 * 主进程入口。启动顺序（对齐 B 站客户端的「先起本地服务、再开窗口」）：
 *   1. 单实例锁
 *   2. 建立 Nest 上下文（DI 装配全部模块）
 *   3. 启动本地 HTTP 服务，拿到端口
 *   4. 创建窗口：开发模式加载 Vite dev server，生产模式加载本地服务的 Local 页面
 */
async function bootstrap(): Promise<void> {
  // 路径与 Chromium 目录必须最先确定：
  // 默认 userData（%APPDATA%\<产品名>）在本机会让 Chromium 在 ready 之前静默退出，
  // 单实例锁也绑定 userData，所以两件事都要在 requestSingleInstanceLock() 之前完成。
  const early = resolvePaths();
  electronApp.setPath('userData', early.chromiumDir);
  electronApp.setPath('sessionData', early.chromiumDir);

  // Linux/Wayland 的全局媒体键需要通过 XDG GlobalShortcuts portal 注册。
  if (process.platform === 'linux') electronApp.commandLine.appendSwitch('enable-features', 'GlobalShortcutsPortal');

  if (process.env.YORUSHIKA_ELECTRON_DEBUG_PORT) {
    electronApp.commandLine.appendSwitch('remote-debugging-port', String(process.env.YORUSHIKA_ELECTRON_DEBUG_PORT));
  }

  // 兼容性：老显卡 / 远程桌面 / 虚拟机里 Chromium 合成器可能起不来，
  // 允许用 --disable-gpu 或 YORU_DISABLE_GPU=1 关掉硬件加速
  if (process.env.YORU_DISABLE_GPU === '1' || process.argv.includes('--disable-gpu')) {
    electronApp.disableHardwareAcceleration();
  }

  const gotLock = electronApp.requestSingleInstanceLock();
  if (!gotLock) {
    electronApp.quit();
    return;
  }

  await electronApp.whenReady();
  if (process.platform === 'win32') electronApp.setAppUserModelId('com.yorushika.player');

  const context = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const log = context.get(AppLogger);
  const server = context.get(ServerService);
  const windows = context.get(WindowService);
  const appPaths = context.get(APP_PATHS) as AppPaths;
  log.info(`userData=${electronApp.getPath('userData')} resources=${appPaths.resourcesDir}`);
  // 首次启动（每份 exe 一次）异步清除程序目录 exe/cmd 的「来自 Internet」标记
  unblockOnFirstRun(appPaths, log);

  // 兼容性：GPU / 渲染进程挂掉时至少留下日志，方便用户把 electron.log 发回来排查
  electronApp.on('child-process-gone', (_event, details) => {
    log.warn(`子进程退出 type=${details.type} reason=${details.reason} exitCode=${details.exitCode}`);
  });
  electronApp.on('web-contents-created', (_event, contents) => {
    contents.on('render-process-gone', (_e, details) => {
      log.warn(`渲染进程退出 reason=${details.reason} exitCode=${details.exitCode}`);
    });
  });

  const apiBase = await server.start();
  const devServer = process.env.YORU_DEV_SERVER;
  const url = devServer || `${apiBase}/`;

  log.info(`启动完成：dev=${!!devServer} url=${url} data=${apiBase}`);

  // 开屏动画：先亮眼睛（透明浮层），主窗口在它下面悄悄加载，播完再淡出显示主窗口
  const splash = process.env.YORU_NO_SPLASH === '1' ? null : windows.createSplash();
  const mainWindow = windows.create({ url, apiBase });

  // 全局媒体键：窗口不在前台也能控制当前播放。注册失败只警告，不影响启动。
  const mediaKeyMap = [
    ['MediaPlayPause', 'playpause'],
    ['MediaNextTrack', 'next'],
    ['MediaPreviousTrack', 'prev'],
    ['MediaStop', 'stop'],
    ['VolumeUp', 'volumeup'],
    ['VolumeDown', 'volumedown'],
    ['VolumeMute', 'volumemute'],
  ] as const;
  for (const [accelerator, action] of mediaKeyMap) {
    try {
      const ok = globalShortcut.register(accelerator, () => {
        if (!mainWindow.isDestroyed()) mainWindow.webContents.send('yoru:media-key', action);
      });
      if (!ok) log.warn(`全局媒体键注册失败（可能被其他程序占用）：${accelerator}`);
    } catch (e) {
      log.warn(`全局媒体键注册异常 ${accelerator}：${(e as Error).message}`);
    }
  }

  await windows.waitForMainReady();
  await windows.finishSplash(splash);
  windows.showMain();
  log.info('主窗口已显示');

  electronApp.on('second-instance', () => windows.focus());
  electronApp.on('window-all-closed', () => {
    server.stop();
    log.info('窗口全部关闭，退出');
    electronApp.quit();
  });
  electronApp.on('before-quit', () => {
    server.stop();
  });
  electronApp.on('will-quit', () => {
    try {
      globalShortcut.unregisterAll();
    } catch {
      /* 忽略退出清理异常 */
    }
    // 退出时清掉在线音频缓存（歌曲下载缓存）和半截 .part；
    // 登录态（Chromium 配置/cookie）、歌词/时间轴缓存和 B 站视频映射（map.json）保留
    try {
      context.get(BiliService).clearCache();
      log.info('已清理在线音源缓存（退出）');
    } catch (e) {
      log.warn('退出清理在线音源缓存失败：' + (e as Error).message);
    }
  });
}

bootstrap().catch((e: unknown) => {
  const message = e instanceof Error ? (e.stack ?? e.message) : String(e);
  try {
    dialog.showErrorBox('Yorushika Player failed to start', message);
  } catch {
    /* 对话框不可用（例如无显示环境） */
  }
  // eslint-disable-next-line no-console
  console.error('[main] FATAL', message);
  electronApp.quit();
});
