import { Inject, Injectable } from '@nestjs/common';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { AppLogger } from '../../core/logger.service';
import { redactLog } from '../../../common/log-redact';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { LibraryService, type ImportResult } from '../library/library.service';
import { PreferencesService } from '../preferences/preferences.service';
import { UpdateService } from '../update/update.service';
import { durationMatches, isCredit, isInstrumentalNotice, lyricTitleKey, normKey, parseEnhancedLrc, parseLrc } from '../../../common/lyrics';
import { FuriganaService, type FuriganaSeg } from '../furigana/furigana.service';
import { BiliService } from '../bili/bili.service';
import { CdService } from '../cd/cd.service';
import { CdMciService } from '../cd/cd-mci.service';
import { VersionService } from '../version/version.service';
import { WindowService } from '../window/window.service';

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.tsv': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.mp3': 'audio/mpeg',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.aac': 'audio/aac',
  '.wma': 'audio/x-ms-wma',
};

function mimeOf(p: string): string {
  return MIME[path.extname(p).toLowerCase()] ?? 'application/octet-stream';
}

function readBody(req: http.IncomingMessage, limit = 300 * 1024 * 1024): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function sendJson(res: http.ServerResponse, obj: unknown, status = 200): void {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function sendText(res: http.ServerResponse, text: string, status = 200, type = 'text/plain; charset=utf-8'): void {
  const body = Buffer.from(String(text), 'utf8');
  res.writeHead(status, { 'Content-Type': type, 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}

function serveFile(req: http.IncomingMessage, res: http.ServerResponse, filePath: string): void {
  let st: fs.Stats;
  try {
    st = fs.statSync(filePath);
  } catch {
    sendText(res, 'not found', 404);
    return;
  }
  if (!st.isFile()) {
    sendText(res, 'not found', 404);
    return;
  }
  const type = mimeOf(filePath);
  const range = req.headers.range;
  if (range) {
    const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
    if (m) {
      let start = m[1] === '' ? NaN : parseInt(m[1], 10);
      let end = m[2] === '' ? NaN : parseInt(m[2], 10);
      if (!isFinite(start) && isFinite(end)) {
        start = Math.max(0, st.size - end);
        end = st.size - 1;
      }
      if (!isFinite(start)) start = 0;
      if (!isFinite(end) || end >= st.size) end = st.size - 1;
      if (start > end || start >= st.size) {
        res.writeHead(416, { 'Content-Range': 'bytes */' + st.size });
        res.end();
        return;
      }
      res.writeHead(206, {
        'Content-Type': type,
        'Content-Length': end - start + 1,
        'Content-Range': 'bytes ' + start + '-' + end + '/' + st.size,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
      });
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': st.size,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'no-store',
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  fs.createReadStream(filePath).pipe(res);
}

/**
 * 本地 HTTP 服务：页面（打包后）+ 曲库 API + Range 音频流。
 * 对齐 B 站客户端的「本地服务提供 Local 页面」思路，断网时设置/曲库仍可用。
 */
@Injectable()
export class ServerService {
  private server: http.Server | null = null;
  private port = 0;
  /** 每个应用实例随机的会话令牌；通过 HttpOnly/SameSite 同源 Cookie 发给本地页面。 */
  private readonly sessionToken = randomBytes(32).toString('base64url');

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
    @Inject(LibraryService) private readonly library: LibraryService,
    @Inject(PreferencesService) private readonly preferences: PreferencesService,
    @Inject(UpdateService) private readonly updates: UpdateService,
    @Inject(VersionService) private readonly version: VersionService,
    @Inject(WindowService) private readonly window: WindowService,
    @Inject(FuriganaService) private readonly furigana: FuriganaService,
    @Inject(BiliService) private readonly bili: BiliService,
    @Inject(CdService) private readonly cd: CdService,
    @Inject(CdMciService) private readonly cdMci: CdMciService,
  ) {}

  get apiBase(): string {
    return `http://127.0.0.1:${this.port}`;
  }

  async start(): Promise<string> {
    this.server = http.createServer((req, res) => {
      void this.handle(req, res);
    });
    this.port = await new Promise<number>((resolve, reject) => {
      this.server!.once('error', reject);
      this.server!.listen(0, '127.0.0.1', () => resolve((this.server!.address() as AddressInfo).port));
    });
    this.log.info('本地服务已启动：' + this.apiBase);
    return this.apiBase;
  }

  stop(): void {
    try {
      this.server?.close();
    } catch {
      /* 已关闭 */
    }
    this.server = null;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    try {
      const u = new URL(req.url ?? '/', 'http://127.0.0.1');
      const p = decodeURIComponent(u.pathname);
      const q = u.searchParams;
      const lib = this.library;

      if (p === '/api' || p.startsWith('/api/')) {
        if (!this.isApiAuthorized(req)) return sendJson(res, { ok: false, error: 'forbidden' }, 403);
      } else if (req.method === 'GET' || req.method === 'HEAD') {
        // 主窗口文档请求：发一次性会话 Cookie（随应用重启轮换）。跨站请求不会带上它。
        res.setHeader('Set-Cookie', `yoru_session=${this.sessionToken}; HttpOnly; SameSite=Strict; Path=/`);
        res.setHeader('Referrer-Policy', 'no-referrer');
      }

      if (p === '/api/ping') return sendText(res, 'pong');
      if (p === '/api/ready') return sendText(res, 'ok');
      if (p === '/api/pid') return sendText(res, String(process.pid));
      if (p === '/api/version') return sendText(res, this.version.display());

      if (p === '/api/about') return sendJson(res, this.version.about());

      /* ---------------- B 站音源 / 账号（默认 session，与内嵌 LIVE/MV 共用登录态） ---------------- */
      if (p === '/api/bili/status') return sendJson(res, await this.bili.status());

      if (p === '/api/bili/login') {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        return sendJson(res, await this.bili.login());
      }

      if (p === '/api/bili/logout') {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        return sendJson(res, await this.bili.logout());
      }

      if (p === '/api/bili/resolve') {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        const data = (await this.jsonBody(req)) as { title?: string; bvid?: string };
        return sendJson(res, await this.bili.resolve(String(data.title ?? ''), data.bvid ?? null));
      }

      if (p === '/api/bili/candidates') {
        return sendJson(res, await this.bili.candidates(q.get('title') ?? ''));
      }

      if (p === '/api/bili-audio') {
        const f = this.bili.cachedFile(q.get('title') ?? '');
        if (!f) return sendText(res, 'not found', 404);
        return serveFile(req, res, f);
      }

      if (p === '/api/bili/cache') {
        if (req.method === 'DELETE') this.bili.clearCache();
        return sendJson(res, await this.bili.status());
      }

      /* ---------------- CD / 光驱 ---------------- */
      if (p === '/api/cd/status') return sendJson(res, await this.cd.status());

      if (p === '/api/cd/rip') {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        const data = (await this.jsonBody(req)) as { track?: number };
        return sendJson(res, await this.cd.ripTrack(Number(data.track ?? 0)));
      }

      if (p === '/api/cd-audio') {
        const f = this.cd.audioFile(q.get('disc') ?? '', Number(q.get('track') ?? 0));
        if (!f) return sendText(res, 'not found', 404);
        return serveFile(req, res, f);
      }

      if (p === '/api/cd/open-rip-dir') {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        const d = (await this.jsonBody(req)) as { discId?: string };
        const dirPath = this.cd.ripDirectory(String(d.discId || ''));
        const err = await this.window.openPath(dirPath);
        return sendJson(res, { ok: !err, path: dirPath, ...(err ? { error: err } : {}) });
      }

      /* ---------------- CD / MCI 系统播放 ---------------- */
      if (p === '/api/cd/mci/status') return sendJson(res, await this.cdMci.status());

      if (p.startsWith('/api/cd/mci/')) {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        const d = (await this.jsonBody(req)) as { track?: number; seconds?: number };
        if (p === '/api/cd/mci/play') return sendJson(res, await this.cdMci.playTrack(Number(d.track ?? 0)));
        if (p === '/api/cd/mci/pause') return sendJson(res, await this.cdMci.pause());
        if (p === '/api/cd/mci/resume') return sendJson(res, await this.cdMci.resume());
        if (p === '/api/cd/mci/seek') return sendJson(res, await this.cdMci.seek(Number(d.seconds ?? 0)));
        if (p === '/api/cd/mci/stop') return sendJson(res, await this.cdMci.stop());
        return sendText(res, 'not found', 404);
      }

      if (p === '/api/state') {
        if (req.method === 'POST') {
          const data = await this.jsonBody(req);
          return sendJson(res, lib.setState(data as { volume?: number; lastTitle?: string }));
        }
        return sendJson(res, lib.state);
      }

      if (p === '/api/diagnostics') {
        let logs: string[] = [];
        try {
          const raw = fs.readFileSync(this.log.logPath, 'utf8');
          logs = raw.split(/\r?\n/).filter(Boolean).slice(-200).map((line) =>
            redactLog(line)
              .replace(/[A-Za-z]:\\[^\s"'<>|]+/g, '<path>')
              .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>'),
          );
        } catch { /* 日志不可读时也返回基础信息 */ }
        return sendJson(res, {
          generatedAt: new Date().toISOString(),
          platform: process.platform,
          arch: process.arch,
          app: this.version.about(),
          library: { matched: lib.map.size, files: lib.files.length, unmatched: lib.unmatched.length },
          prefs: this.preferences.get(),
          state: { schemaVersion: lib.state.schemaVersion, volume: lib.state.volume, mode: lib.state.mode, position: lib.state.position },
          logTail: logs,
        });
      }

      if (p === '/api/update/check') {
        if (req.method !== 'GET') return sendText(res, 'method not allowed', 405);
        return sendJson(res, await this.updates.check());
      }

      if (p === '/api/prefs') {
        if (req.method === 'POST') return sendJson(res, this.preferences.set(await this.jsonBody(req)));
        return sendJson(res, this.preferences.get());
      }

      if (p === '/api/caption') {
        const data = (await this.jsonBody(req)) as { color?: string | null; ms?: number };
        this.window.setCaption(data.color ?? null);
        return sendJson(res, { ok: true });
      }

      if (p === '/api/fullscreen') {
        if (req.method === 'POST') {
          const data = (await this.jsonBody(req)) as { on?: boolean };
          const on = this.window.setFullscreen(!!data.on);
          return sendJson(res, { fullscreen: on, host: true });
        }
        return sendJson(res, { fullscreen: this.window.isFullscreen(), host: true });
      }

      if (p === '/api/lyrics') {
        const title = q.get('title') ?? '';
        const duration = Number(q.get('duration') ?? '0');
        const hint = Number(q.get('hint') ?? '0');
        return sendJson(
          res,
          await this.readLyrics(title, duration > 0 ? duration : undefined, hint > 0 ? hint : undefined),
        );
      }

      if (p === '/api/furigana') {
        const title = q.get('title') ?? '';
        const duration = Number(q.get('duration') ?? '0');
        return sendJson(res, await this.furiganaFor(title, duration > 0 ? duration : undefined));
      }

      if (p === '/api/lyric-timing') {
        if (req.method === 'POST') {
          const data = (await this.jsonBody(req)) as { key?: string; timing?: unknown };
          return sendJson(res, this.saveLyricTiming(String(data.key ?? ''), data.timing));
        }
        return sendJson(res, { timing: this.readLyricTiming(q.get('key') ?? '') });
      }

      if (p === '/api/lives') return sendJson(res, this.readLives());

      if (p === '/api/library') return sendJson(res, lib.toJSON());
      if (p === '/api/has') {
        const title = q.get('title') ?? '';
        const file = lib.has(title);
        return sendJson(res, file ? { exists: true, path: file } : { exists: false });
      }
      if (p === '/api/audio') {
        const file = lib.has(q.get('title') ?? '');
        if (!file) return sendText(res, 'not found', 404);
        return serveFile(req, res, file);
      }
      if (p === '/api/match') return sendJson(res, lib.matchQuery(q.get('name') ?? '', q.get('relpath') ?? ''));
      if (p === '/api/map') return sendJson(res, lib.setMap(q.get('path') ?? '', q.get('title') ?? ''));

      if (p === '/api/import') {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        const body = await readBody(req);
        const r: ImportResult = lib.importBuffer({
          name: q.get('name') ?? '',
          relpath: q.get('relpath') ?? '',
          title: q.get('title') ?? '',
          body,
        });
        return sendJson(res, r, r.ok ? 200 : 400);
      }

      if (p === '/api/scan') {
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        const data = (await this.jsonBody(req)) as { path?: string };
        return sendJson(res, lib.startScan(data.path ?? ''));
      }

      if (p === '/api/pick-files') {
        this.log.info('HTTP /api/pick-files：请求文件选择器');
        const files = await this.window.pickFiles();
        if (!files || !files.length) return sendJson(res, { cancelled: true });
        lib.importPaths(files);
        return sendJson(res, lib.toJSON());
      }

      if (p === '/api/import-paths') {
        // 拖入 / 选择文件后按「真实路径」导入：只传路径，不再把整个文件塞进 HTTP 请求体
        if (req.method !== 'POST') return sendText(res, 'bad request', 400);
        const data = (await this.jsonBody(req)) as { paths?: unknown };
        const paths = Array.isArray(data.paths) ? data.paths.filter((x): x is string => typeof x === 'string') : [];
        this.log.info(`HTTP /api/import-paths：${paths.length} 个路径`);
        const added = lib.importPaths(paths);
        return sendJson(res, { ...lib.toJSON(), added });
      }

      if (p === '/api/pick-folder') {
        const dir = await this.window.pickFolder();
        return sendJson(res, dir ? { path: dir } : {});
      }

      if (p === '/api/open-folder') {
        // 由渲染层触发的系统文件夹选择不需要额外动作，这里留给以后「在资源管理器打开」
        return sendJson(res, { ok: true });
      }

      // ---- 静态资源（打包后由本地服务提供 Local 页面）----
      if (req.method !== 'GET' && req.method !== 'HEAD') return sendText(res, 'method not allowed', 405);
      const renderDir = this.paths.renderDir;
      if (!renderDir) return sendText(res, 'not found', 404);
      if (p.includes('..')) return sendText(res, 'forbidden', 403);
      const name = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
      const filePath = path.resolve(renderDir, name);
      if (!filePath.startsWith(path.resolve(renderDir) + path.sep) && filePath !== path.resolve(renderDir)) {
        return sendText(res, 'forbidden', 403);
      }
      return serveFile(req, res, filePath);
    } catch (e) {
      try {
        sendText(res, 'error: ' + (e as Error).message, 500);
      } catch {
        /* 连接已断开 */
      }
    }
  }

  private async jsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
    const body = await readBody(req, 1024 * 1024);
    try {
      return JSON.parse(body.toString('utf8') || '{}') as Record<string, unknown>;
    } catch {
      return {};
    }
  }

  /** /api/* 必须携带本次启动的 HttpOnly 会话 Cookie，且来源必须是本窗口。 */
  private isApiAuthorized(req: http.IncomingMessage): boolean {
    const host = String(req.headers.host ?? '');
    if (host !== `127.0.0.1:${this.port}`) return false;
    const site = String(req.headers['sec-fetch-site'] ?? '');
    if (site && site !== 'same-origin') return false;
    const origin = String(req.headers.origin ?? '');
    if (origin && origin !== this.apiBase) return false;
    const m = /(?:^|;\s*)yoru_session=([^;]+)/.exec(String(req.headers.cookie ?? ''));
    if (!m) return false;
    const got = Buffer.from(m[1]);
    const want = Buffer.from(this.sessionToken);
    return got.length === want.length && timingSafeEqual(got, want);
  }

  private lyricsMem = new Map<string, LyricsResult>();
  private lyricsPending = new Map<string, Promise<LyricsResult>>();
  private furiganaMem = new Map<string, { hash: number; lines: FuriganaSeg[][] }>();
  private timingStoreCache: { mtimeMs: number; data: Record<string, LyricTimingData> } | null = null;
  private livesCache: { mtime: number; data: unknown } | null = null;

  /* ---------------- 歌词时间轴（本地/在线/CD 通用，按音源 key 保存） ---------------- */

  private lyricTimingPath(): string {
    return path.join(this.paths.dataDir, 'lyric-timing.json');
  }

  private readTimingStore(): Record<string, LyricTimingData> {
    try {
      const f = this.lyricTimingPath();
      const st = fs.statSync(f);
      if (this.timingStoreCache && this.timingStoreCache.mtimeMs === st.mtimeMs) return this.timingStoreCache.data;
      const j = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '')) as unknown;
      const data = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, LyricTimingData>) : {};
      this.timingStoreCache = { mtimeMs: st.mtimeMs, data };
      return data;
    } catch {
      this.timingStoreCache = null;
      return {};
    }
  }

  readLyricTiming(key: string): LyricTimingData | null {
    if (!key) return null;
    return this.readTimingStore()[key] ?? null;
  }

  saveLyricTiming(key: string, timing: unknown): { ok: boolean; timing?: LyricTimingData | null; error?: string } {
    if (!key || key.length > 400) return { ok: false, error: 'bad key' };
    const store = this.readTimingStore();
    if (timing == null) {
      delete store[key];
      timing = null;
    } else {
      const clean = sanitizeTiming(timing);
      if (!clean) return { ok: false, error: 'bad timing' };
      store[key] = clean;
    }
    try {
      fs.mkdirSync(path.dirname(this.lyricTimingPath()), { recursive: true });
      fs.writeFileSync(this.lyricTimingPath(), JSON.stringify(store, null, 2), 'utf8');
      this.timingStoreCache = null;
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    return { ok: true, timing: timing == null ? null : store[key] };
  }

  /** LIVE 数据：resources/lives.json（改完不用重启，按 mtime 自动重读） */
  private readLives(): unknown {
    const file = path.join(this.paths.resourcesDir, 'lives.json');
    try {
      const st = fs.statSync(file);
      if (this.livesCache && this.livesCache.mtime === st.mtimeMs) return this.livesCache.data;
      const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
      this.livesCache = { mtime: st.mtimeMs, data };
      return data;
    } catch {
      return { version: 1, lives: [] };
    }
  }

  /** 假名注音：基于同一份歌词做分词，按歌词全文哈希缓存到磁盘 */
  private async furiganaFor(title: string, duration?: number): Promise<{ ok: boolean; lines: FuriganaSeg[][] }> {
    const lyrics = await this.readLyrics(title, duration);
    if (!lyrics.lines.length) return { ok: false, lines: [] };

    const texts = lyrics.lines.map((l) => l.text);
    // 注音规则改过就把版本放进 hash，旧缓存自动失效重算
    const hash = djb2(texts.join('\n') + '|furi-v4');
    const mem = this.furiganaMem.get(title);
    if (mem && mem.hash === hash) return { ok: true, lines: mem.lines };
    const safe = title.replace(/[\\/:*?"<>|]/g, '_');
    const file = path.join(this.paths.dataDir, 'lyrics', safe + '.furi.json');

    try {
      if (fs.existsSync(file)) {
        const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as {
          hash?: number;
          lines?: FuriganaSeg[][];
        };
        if (j.hash === hash && Array.isArray(j.lines) && j.lines.length === texts.length) {
          this.furiganaMem.set(title, { hash, lines: j.lines });
          return { ok: true, lines: j.lines };
        }
      }
    } catch {
      /* 缓存坏了就重算 */
    }

    const lines = await this.furigana.annotate(texts, title);
    this.furiganaMem.set(title, { hash, lines });
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify({ v: 1, hash, lines }), 'utf8');
    } catch (e) {
      this.log.warn('假名缓存写入失败：' + (e as Error).message);
    }
    return { ok: true, lines };
  }

  /**
   * 歌词：先读本地缓存（旧版 C# 下载的，带 BOM 也认），没有就上网易云抓一次并落盘。
   * 抓不到就返回空，页面显示「暂无歌词」，不会一直转。
   */
  private async readLyrics(title: string, duration?: number, hintDuration?: number): Promise<LyricsResult> {
    if (!title) return { ok: false, lines: [] };
    if (this.isInstrumentalTitle(title)) return { ok: false, lines: [] };
    const localDuration = Number(duration);
    const hasDuration = Number.isFinite(localDuration) && localDuration > 0;
    // 本地文件要按时长校验，避免「創作」这类同名/无同名歌曲误抓；在线音源传 0，保留按时长缩放歌词的行为。
    const key = hasDuration ? `${title}|duration:${Math.round(localDuration)}` : title;
    const mem = this.lyricsMem.get(key);
    if (mem) return mem;

    const pending = this.lyricsPending.get(key);
    if (pending) return pending;

    const task = (async (): Promise<LyricsResult> => {
      const safe = title.replace(/[\\/:*?"<>|]/g, '_');
      const file = path.join(this.paths.dataDir, 'lyrics', safe + '.json');
      try {
        if (fs.existsSync(file)) {
          // 老版本写出的文件带 UTF-8 BOM，JSON.parse 会直接失败，先剥掉
          const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
          const parsed = this.parseLyricsJson(raw);
          if (parsed.lines.length) {
            if (isInstrumentalNotice(parsed.lines)) {
              try {
                fs.unlinkSync(file);
              } catch {
                /* 删除失败不影响重新抓取 */
              }
            } else if (hasDuration) {
              const storedAudio = Number(parsed.audioDuration);
              const audioMatches =
                Number.isFinite(storedAudio) && storedAudio > 0
                  ? Math.abs(storedAudio - localDuration) <= 0.8
                  : parsed.refDuration
                    ? Math.abs(localDuration - parsed.refDuration) <= 1.0
                    : false;
              if (audioMatches) {
                // 旧缓存第一次读到时补记实际音频时长；以后同歌名换音频会自动失效。
                parsed.audioDuration = localDuration;
                try {
                  fs.writeFileSync(
                    file,
                    JSON.stringify({
                      ok: true,
                      src: parsed.src,
                      refDuration: parsed.refDuration,
                      audioDuration: localDuration,
                      lines: parsed.lines.map((l) => ({
                        t: l.t,
                        x: l.text,
                        ...(l.tr ? { tx: l.tr } : {}),
                        ...(l.words ? { words: l.words } : {}),
                      })),
                    }),
                    'utf8',
                  );
                } catch {
                  /* 写回失败不影响本次返回 */
                }
                this.lyricsMem.set(key, parsed);
                return parsed;
              }
              // 有参考时长/音频时长但对不上本地音频，说明缓存是同名错歌或别的录音版本，清掉它。
              if (parsed.refDuration || Number.isFinite(storedAudio)) {
                try {
                  fs.unlinkSync(file);
                } catch {
                  /* 删除失败也继续走重新抓取 */
                }
              }
            } else {
            // 老缓存没有录音室参考时长：补查一次并写回缓存，供在线音源按比例适配歌词
            if (!parsed.refDuration) {
              const rd = await this.fetchRefDuration(title);
              if (rd) {
                parsed.refDuration = rd;
                try {
                  fs.writeFileSync(
                    file,
                    JSON.stringify({
                      ok: true,
                      src: parsed.src,
                      refDuration: rd,
                      lines: parsed.lines.map((l) => ({ t: l.t, x: l.text, ...(l.tr ? { tx: l.tr } : {}) })),
                    }),
                    'utf8',
                  );
                } catch {
                  /* 写回失败不影响本次返回 */
                }
              }
            }
              this.lyricsMem.set(key, parsed);
            return parsed;
            }
          }
        }
      } catch {
        /* 缓存坏了就重新抓 */
      }

      try {
        const fetched = await this.fetchLyricsFromNetease(title, hasDuration ? localDuration : undefined, hintDuration);
        if (fetched.lines.length) {
          if (hasDuration) fetched.audioDuration = localDuration;
          try {
            fs.mkdirSync(path.dirname(file), { recursive: true });
            fs.writeFileSync(
              file,
              JSON.stringify({
                ok: true,
                src: fetched.src,
                refDuration: fetched.refDuration,
                ...(fetched.audioDuration ? { audioDuration: fetched.audioDuration } : {}),
                lines: fetched.lines,
              }),
              'utf8',
            );
          } catch (e) {
            this.log.warn('歌词缓存写入失败：' + (e as Error).message);
          }
          this.lyricsMem.set(key, fetched);
          return fetched;
        }
      } catch (e) {
        this.log.warn(`歌词抓取失败（${title}）：${(e as Error).message}`);
      }
      return { ok: false, lines: [] };
    })().finally(() => this.lyricsPending.delete(key));

    this.lyricsPending.set(key, task);
    return task;
  }

  /** resources/instrumental.txt：专辑里的纯音乐/间奏直接不取歌词。 */
  private isInstrumentalTitle(title: string): boolean {
    try {
      const file = path.join(this.paths.resourcesDir, 'instrumental.txt');
      const want = normKey(title);
      return fs
        .readFileSync(file, 'utf8')
        .replace(/^\uFEFF/, '')
        .split(/\r?\n/)
        .map((s) => s.trim())
        .filter((s) => s && !s.startsWith('#'))
        .some((s) => normKey(s) === want);
    } catch {
      return false;
    }
  }

  private parseLyricsJson(raw: string): LyricsResult {
    const j = JSON.parse(raw) as {
      src?: string;
      refDuration?: number;
      audioDuration?: number;
      lines?: Array<{
        t?: number;
        x?: string;
        tx?: string;
        text?: string;
        tr?: string;
        words?: Array<{ t?: number; end?: number; text?: string }>;
      }>;
    };
    const lines = (Array.isArray(j.lines) ? j.lines : [])
      .map((l) => {
        const line: LyricLine = { t: Number(l.t) || 0, text: String(l.x ?? l.text ?? '') };
        const tr = l.tx ?? l.tr;
        if (tr) line.tr = String(tr);
        if (Array.isArray(l.words)) {
          const words = l.words
            .map((w) => ({
              t: Number(w.t) || 0,
              ...(Number.isFinite(Number(w.end)) && Number(w.end) > Number(w.t) ? { end: Number(w.end) } : {}),
              text: String(w.text ?? ''),
            }))
            .filter((w) => w.text.trim().length > 0)
            .sort((a, b) => a.t - b.t);
          if (words.length) line.words = words;
        }
        return line;
      })
      .filter((l) => l.text);
    const rd = Number(j.refDuration);
    const ad = Number(j.audioDuration);
    return {
      ok: lines.length > 0,
      src: j.src,
      lines,
      ...(Number.isFinite(rd) && rd > 0 ? { refDuration: rd } : {}),
      ...(Number.isFinite(ad) && ad > 0 ? { audioDuration: ad } : {}),
    };
  }

  private httpGetJson<T>(url: string, timeout = 7000): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const req = https.get(
        url,
        {
          headers: {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
            Referer: 'https://music.163.com/',
          },
          timeout,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => {
            try {
              resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')) as T);
            } catch (e) {
              reject(e as Error);
            }
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('lyrics timeout')));
      req.on('error', reject);
    });
  }

  /**
   * 网易云搜「曲名 + ヨルシカ」并选候选，歌词抓取与参考时长查询共用。
   * 带 duration：只接受同名、同歌手且时长相近的结果，没有就返回 null（绝不回退到别的歌）。
   * 不带 duration：保留旧版回退顺序（同名 → ヨルシカ → 第一首）。
   */
  private async searchNeteaseSong(
    title: string,
    duration?: number,
    timeout = 7000,
    hintDuration?: number,
  ): Promise<NeteaseSearchSong | null> {
    const q = encodeURIComponent(`${title} ヨルシカ`);
    const search = await this.httpGetJson<{
      result?: { songs?: NeteaseSearchSong[] };
    }>(`https://music.163.com/api/search/get/web?s=${q}&type=1&limit=10`, timeout);
    const songs = search.result?.songs ?? [];
    if (!songs.length) return null;

    const want = lyricTitleKey(title);
    const isYorushika = (s: NeteaseSearchSong): boolean =>
      (s.artists ?? []).some((a) => String(a.name ?? '').includes('ヨルシカ'));
    const yoru = songs.filter(isYorushika);
    const exact = yoru.filter((s) => lyricTitleKey(String(s.name ?? '')) === want);
    // 同名但带版本后缀（Re-Recording / Live / Remaster 等）的 Yorushika 条目也是合法候选；
    // 只认版本后缀，不能把任何以歌名开头的无关歌都收进来。
    const versions = yoru.filter((s) => {
      const k = lyricTitleKey(String(s.name ?? ''));
      if (!k.startsWith(want) || k === want) return false;
      const tail = k.slice(want.length);
      return /^(rerecording|remaster(ed)?|live|acoustic|instrumental|inst|version|edit|demo|movie|short|anime|再録|ライブ|弾き語り|リマスター|インスト|ショート|アコースティック)/.test(tail);
    });
    // 只信 Yorushika 本人的条目：同名翻唱（例如搜索里出现的「爆弾魔 - 夜行鳥」）绝不采用。
    const pool = [...exact, ...versions];
    const localDuration = Number(duration);
    if (Number.isFinite(localDuration) && localDuration > 0) {
      return (
        pool
        .filter((s) => durationMatches(localDuration, Number(s.duration) / 1000))
        .sort(
          (a, b) =>
            Math.abs(Number(a.duration) / 1000 - localDuration) - Math.abs(Number(b.duration) / 1000 - localDuration),
        )[0] ?? null
      );
    }
    // 在线音源不硬拒绝不同时长：同名候选中优先 Yorushika，再选时长最接近视频的那条；
    // 绝不回退到「任意 Yorushika 歌」或「搜索第一首」，避免把别的歌词配过来。
    const hint = Number(hintDuration);
    if (Number.isFinite(hint) && hint > 0) {
      return (
        pool.sort(
          (a, b) =>
            Math.abs(Number(a.duration) / 1000 - hint) - Math.abs(Number(b.duration) / 1000 - hint),
        )[0] ?? null
      );
    }
    return exact[0] ?? versions[0] ?? null;
  }

  /** 对齐旧版 C# 的抓取逻辑：搜「曲名 + ヨルシカ」→ 取歌词 → 按时间合并中文翻译 */
  private async fetchLyricsFromNetease(title: string, duration?: number, hintDuration?: number): Promise<LyricsResult> {
    const chosen = await this.searchNeteaseSong(title, duration, 7000, hintDuration);
    if (!chosen) return { ok: false, lines: [] };
    const id = chosen.id;
    const durationMs = Number(chosen.duration);
    const refDuration = Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) / 1000 : undefined;

    const lyric = await this.httpGetJson<{
      lrc?: { lyric?: string };
      tlyric?: { lyric?: string };
    }>(`https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1`);

    const rawLrc = String(lyric.lrc?.lyric ?? '');
    const enhanced = parseEnhancedLrc(rawLrc);
    const lines: Array<{ t: number; text: string; words?: Array<{ t: number; end?: number; text: string }> }> =
      enhanced.length ? enhanced : parseLrc(rawLrc);
    if (!lines.length || isInstrumentalNotice(lines)) return { ok: false, lines: [] };
    const trs = parseLrc(String(lyric.tlyric?.lyric ?? ''));

    const merged: LyricLine[] = lines.map((l) => {
      const tr = trs.find((x) => Math.abs(x.t - l.t) <= 0.6)?.text;
      const base: LyricLine = { t: l.t, text: l.text, ...(l.words ? { words: l.words } : {}) };
      return tr && tr !== l.text ? { ...base, tr } : base;
    });
    return { ok: true, src: 'netease', lines: merged, ...(refDuration ? { refDuration } : {}) };
  }

  /** 只查录音室参考时长（网易云搜索结果的 duration 毫秒）；查不到返回 undefined */
  private async fetchRefDuration(title: string): Promise<number | undefined> {
    try {
      const chosen = await this.searchNeteaseSong(title, undefined, 4000);
      const ms = Number(chosen?.duration);
      return Number.isFinite(ms) && ms > 0 ? Math.round(ms) / 1000 : undefined;
    } catch {
      return undefined;
    }
  }
}

interface LyricLine {
  t: number;
  text: string;
  tr?: string;
  words?: Array<{ t: number; end?: number; text: string }>;
}

interface NeteaseSearchSong {
  id: number;
  name?: string;
  artists?: Array<{ name?: string }>;
  duration?: number;
}

interface LyricsResult {
  ok: boolean;
  src?: string;
  /** 录音室版本时长（秒），用于在线音源/CD 的歌词时间轴适配 */
  refDuration?: number;
  /** 这份本地歌词缓存对应的实际音频时长（秒） */
  audioDuration?: number;
  lines: LyricLine[];
}

interface LyricTimingData {
  offset?: number;
  scale?: number;
  anchors?: Array<{ l: number; a: number }>;
  mode?: string;
}

function sanitizeTiming(value: unknown): LyricTimingData | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const out: LyricTimingData = {};
  const offset = Number(o.offset);
  if (Number.isFinite(offset)) out.offset = offset;
  const scale = Number(o.scale);
  if (Number.isFinite(scale) && scale > 0.1 && scale < 10) out.scale = scale;
  if (Array.isArray(o.anchors)) {
    out.anchors = o.anchors
      .map((x) => ({ l: Number((x as Record<string, unknown>)?.l), a: Number((x as Record<string, unknown>)?.a) }))
      .filter((x) => Number.isFinite(x.l) && Number.isFinite(x.a))
      .sort((x, y) => x.l - y.l)
      .slice(0, 500);
  }
  if (o.mode === 'identity' || o.mode === 'duration' || o.mode === 'manual' || o.mode === 'anchors') {
    out.mode = o.mode;
  }
  if (out.offset === undefined && out.scale === undefined && !out.anchors?.length) {
    out.offset = 0;
    out.scale = 1;
  }
  return out;
}

/** 简单字符串哈希，用来判断歌词有没有换过 */
function djb2(text: string): number {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h;
}
