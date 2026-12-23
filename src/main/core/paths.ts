import { app } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface AppPaths {
  /** 是否开发模式（未打包） */
  dev: boolean;
  /** 工程根：开发时是 electron/，打包后是 resources 目录 */
  root: string;
  /** 随包资源：songs.txt / albums.tsv / version 提示等 */
  resourcesDir: string;
  /** 渲染层构建产物目录（开发时用 dist/render，打包后在 resources/render） */
  renderDir: string | null;
  /** 用户数据目录（与原 C# 版共用 %LOCALAPPDATA%\\YorushikaPlayer\\data） */
  dataDir: string;
  /** 便携根：便携版解压目录，用于发现「音乐」文件夹 */
  portableRoot: string;
  /** 日志文件 */
  logFile: string;
  /**
   * Chromium 用户数据目录。单独放一份的原因：
   * 某些机器上把 user-data-dir 放在 C 盘会让 Chromium 在 ready 之前静默退出
   * （本机实测 C:\ 下必失败、其它盘正常），所以优先放到程序所在盘，失败再退回数据目录。
   */
  chromiumDir: string;
}

function canWrite(dir: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.write-probe');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
    return true;
  } catch {
    return false;
  }
}

/** Windows 本地 AppData 路径：优先用 Electron 给的 home（不受终端环境编码影响） */
function localAppData(): string {
  try {
    const home = app.getPath('home');
    if (home) return path.join(home, 'AppData', 'Local');
  } catch {
    /* 未就绪时回退环境变量 */
  }
  return process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
}

/** 各平台标准数据目录：Windows LocalAppData / macOS Application Support / Linux XDG_DATA_HOME */
function platformDataBase(): string {
  if (process.platform === 'win32') return localAppData();
  if (process.platform === 'darwin') return path.join(os.homedir(), 'Library', 'Application Support');
  const xdg = process.env.XDG_DATA_HOME;
  return xdg && path.isAbsolute(xdg) ? xdg : path.join(os.homedir(), '.local', 'share');
}

/** 数据目录可写探测：用户目录 → 临时目录 → exe 旁边，三级降级（对齐 v1.9.24 的修复） */
function resolveDataDir(exeDir: string): string {
  const forced = process.env.YORUSHIKA_HOME;
  if (forced) {
    // 显式目录必须可写才采用；被指向不可写位置（例如在沙箱里被设成用户目录）时，
    // 不要直接抛 EPERM 让整个应用起不来，继续走下面的可写候选。
    const forcedDir = path.join(forced, 'data');
    if (canWrite(forcedDir)) return forcedDir;
  }

  const base = platformDataBase();
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(base, 'YorushikaPlayer', 'data'),
          path.join(os.homedir(), 'AppData', 'Local', 'YorushikaPlayer', 'data'),
          path.join(os.tmpdir(), 'YorushikaPlayer', 'data'),
          path.join(exeDir, 'YorushikaPlayer-data'),
        ]
      : [
          path.join(base, 'YorushikaPlayer', 'data'),
          path.join(os.tmpdir(), 'YorushikaPlayer', 'data'),
          path.join(exeDir, 'YorushikaPlayer-data'),
        ];
  // 已有数据（folder.txt / library.tsv）优先复用，避免升级后曲库“丢映射”
  const existing = candidates.find((dir) => {
    try {
      return fs.existsSync(path.join(dir, 'folder.txt')) || fs.existsSync(path.join(dir, 'library.tsv'));
    } catch {
      return false;
    }
  });
  if (existing) return existing;
  for (const dir of candidates) {
    if (canWrite(dir)) return dir;
  }
  return candidates[0];
}

export function resolvePaths(): AppPaths {
  const dev = !app.isPackaged;
  const root = dev ? path.resolve(__dirname, '..', '..') : process.resourcesPath;
  const resourcesDir = dev ? path.join(root, 'resources') : path.join(process.resourcesPath, 'resources');
  const renderDir = dev ? path.join(root, 'dist', 'render') : path.join(process.resourcesPath, 'render');
  const exeDir = path.dirname(process.execPath);
  const dataDir = resolveDataDir(exeDir);

  // Chromium 用户数据目录：显式指定 > 程序根目录下的 .userdata（仅 Windows 的 ASCII 路径限制）
  // > 公共目录 > 数据目录 > 临时目录。
  // Windows 上 Chromium 对含中文/非 ASCII 的 user-data-dir 可能直接静默退出，所以优先纯英文目录；
  // macOS / Linux 没有这个问题，直接使用各自的数据目录。
  const forcedChromium = process.env.YORUSHIKA_CHROMIUM_DIR;
  const appRoot = dev ? root : exeDir;
  let chromiumCandidates: string[];
  if (process.platform === 'win32') {
    const asciiSafe = /^[\x20-\x7e]+$/.test(appRoot);
    const publicRoot = process.env.PUBLIC;
    chromiumCandidates = [
      ...(forcedChromium ? [forcedChromium] : []),
      ...(asciiSafe ? [path.join(appRoot, '.userdata', 'chromium')] : []),
      ...(publicRoot ? [path.join(publicRoot, 'YorushikaPlayer', 'chromium')] : []),
      path.join(dataDir, 'chromium'),
      path.join(os.tmpdir(), 'YorushikaPlayer', 'chromium'),
    ];
  } else {
    chromiumCandidates = [
      ...(forcedChromium ? [forcedChromium] : []),
      path.join(dataDir, 'chromium'),
      path.join(os.tmpdir(), 'YorushikaPlayer', 'chromium'),
    ];
  }
  const chromiumDir = chromiumCandidates.find((d) => canWrite(d)) ?? chromiumCandidates[chromiumCandidates.length - 1];

  return {
    dev,
    root,
    resourcesDir,
    renderDir,
    dataDir,
    portableRoot: dev ? path.resolve(__dirname, '..', '..') : exeDir,
    logFile: path.join(dataDir, 'electron.log'),
    chromiumDir,
  };
}

export const APP_PATHS = Symbol('APP_PATHS');
