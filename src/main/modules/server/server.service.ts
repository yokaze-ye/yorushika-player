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
import { durationMatches, isInstrumentalNotice, lyricTitleKey, normKey, parseLrc, parseTtml, parseYrc, type LyricWord } from '../../../common/lyrics';
import { FuriganaService, type FuriganaSeg } from '../furigana/furigana.service';
import { BiliService } from '../bili/bili.service';
import { CdService } from '../cd/cd.service';
import { CdMciService } from '../cd/cd-mci.service';
import { VersionService } from '../version/version.service';
import { WindowService } from '../window/window.service';
import { readBody, sendJson, sendText, serveFile } from './server-http';
import { LyricTimingStore } from './lyric-timing-store';

/**
 * 本地 HTTP 服务：页面（打包后）+ 曲库 API + Range 音频流。
 * 对齐 B 站客户端的「本地服务提供 Local 页面」思路，断网时设置/曲库仍可用。
 */
@Injectable()
export class ServerService {
  private server: http.Server | null = null;
  private port = 0;
  private readonly lyricTiming: LyricTimingStore;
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
  ) {
    this.lyricTiming = new LyricTimingStore(path.join(paths.dataDir, 'lyric-timing.json'));
  }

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
    return sendJson(res, this.lyricTiming.save(String(data.key ?? ''), data.timing));
        }
    return sendJson(res, { timing: this.lyricTiming.read(q.get('key') ?? '') });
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
  private livesCache: { mtime: number; data: unknown } | null = null;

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
                this.writeLyricsCache(file, parsed);
                const upgraded = await this.upgradeCachedWithWords(parsed, title, localDuration, hintDuration, file);
                this.lyricsMem.set(key, upgraded);
                return upgraded;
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
                if (rd) parsed.refDuration = rd;
              }
              const upgraded = await this.upgradeCachedWithWords(parsed, title, undefined, hintDuration, file);
              this.lyricsMem.set(key, upgraded);
              return upgraded;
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
          this.writeLyricsCache(file, fetched);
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

  /** 旧版逐行歌词缓存升级：尝试再取一次逐字（yrc/AMLL）；失败继续使用原逐行缓存。 */
  private async upgradeCachedWithWords(
    parsed: LyricsResult,
    title: string,
    duration: number | undefined,
    hintDuration: number | undefined,
    file: string,
  ): Promise<LyricsResult> {
    if (this.hasWords(parsed.lines)) return parsed;
    if (parsed.wordsCheckedAt && Date.now() - parsed.wordsCheckedAt < 7 * 24 * 3600 * 1000) return parsed;
    try {
      const fresh = await this.fetchLyricsFromNetease(title, duration, hintDuration, 3000);
      if (fresh.ok && fresh.lines.length) {
        const merged: LyricsResult = {
          ...fresh,
          ...(fresh.refDuration ? {} : parsed.refDuration ? { refDuration: parsed.refDuration } : {}),
          ...(duration && duration > 0 ? { audioDuration: parsed.audioDuration ?? duration } : {}),
          wordsCheckedAt: fresh.wordsCheckedAt ?? Date.now(),
        };
        this.writeLyricsCache(file, merged);
        return merged;
      }
    } catch {
      /* 离线或源不可用时保留旧缓存 */
    }
    return parsed;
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
      wordsCheckedAt?: number;
      lines?: Array<{
        t?: number;
        x?: string;
        tx?: string;
        text?: string;
        tr?: string;
        words?: Array<{ t?: number; e?: number; text?: string }>;
      }>;
    };
    const lines = (Array.isArray(j.lines) ? j.lines : [])
      .map((l) => {
        const line: LyricLine = { t: Number(l.t) || 0, text: String(l.x ?? l.text ?? '') };
        const tr = l.tx ?? l.tr;
        if (tr) line.tr = String(tr);
        if (Array.isArray(l.words)) {
          const words = l.words
            .map((w) => ({ t: Number(w.t) || 0, e: Number(w.e) || 0, text: String(w.text ?? '') }))
            .filter((w) => w.text && Number.isFinite(w.t) && Number.isFinite(w.e) && w.e > w.t);
          if (words.length) line.words = words;
        }
        return line;
      })
      .filter((l) => l.text);
    const rd = Number(j.refDuration);
    const ad = Number(j.audioDuration);
    const checked = Number(j.wordsCheckedAt);
    return {
      ok: lines.length > 0,
      src: j.src,
      lines,
      ...(Number.isFinite(rd) && rd > 0 ? { refDuration: rd } : {}),
      ...(Number.isFinite(ad) && ad > 0 ? { audioDuration: ad } : {}),
      ...(Number.isFinite(checked) && checked > 0 ? { wordsCheckedAt: checked } : {}),
    };
  }

  private writeLyricsCache(file: string, result: LyricsResult): void {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(
        file,
        JSON.stringify({
          ok: true,
          src: result.src,
          refDuration: result.refDuration,
          ...(result.audioDuration ? { audioDuration: result.audioDuration } : {}),
          ...(result.wordsCheckedAt ? { wordsCheckedAt: result.wordsCheckedAt } : {}),
          lines: result.lines.map((l) => ({
            t: l.t,
            x: l.text,
            ...(l.tr ? { tx: l.tr } : {}),
            ...(l.words?.length ? { words: l.words.map((w) => ({ t: w.t, e: w.e, text: w.text })) } : {}),
          })),
        }),
        'utf8',
      );
    } catch (e) {
      this.log.warn('歌词缓存写入失败：' + (e as Error).message);
    }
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

  /** 只取公开 TTML 文本（逐字歌词社区库），限制体积与超时；不携带 Cookie。 */
  private httpGetText(url: string, timeout = 4000, headers: Record<string, string> = {}): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const req = https.get(
        url,
        {
          headers: {
            'User-Agent': 'YorushikaPlayer/1.2.1',
            Accept: 'application/xml,text/xml,text/plain,*/*',
            ...headers,
          },
          timeout,
        },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error('HTTP ' + res.statusCode));
            return;
          }
          const chunks: Buffer[] = [];
          let bytes = 0;
          res.on('data', (c: Buffer) => {
            bytes += c.length;
            if (bytes > 512 * 1024) {
              res.destroy(new Error('ttml too large'));
              return;
            }
            chunks.push(c);
          });
          res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('ttml timeout')));
      req.on('error', reject);
    });
  }

  private hasWords(lines: LyricLine[]): boolean {
    return lines.some((l) => Array.isArray(l.words) && l.words.length > 0);
  }

  private mergeTranslations(lines: LyricLine[], trs: LyricLine[]): LyricLine[] {
    if (!trs.length) return lines;
    return lines.map((l) => {
      if (l.tr) return l;
      const tr = trs.find((x) => Math.abs(x.t - l.t) <= 0.8)?.text;
      return tr && tr !== l.text ? { ...l, tr } : l;
    });
  }

  /**
   * AMLL TTML DB 按网易云曲目 ID 提供社区逐字时间轴（CC0 词级时间部分；歌词文本版权归原作者）。
   * 只请求公开 ID；镜像优先、raw GitHub 兜底，任一失败或没有逐字都返回 null 回落逐行歌词。
   */
  private async fetchAmllTtml(neteaseId: number, timeout = 3500): Promise<LyricLine[] | null> {
    const id = String(Math.trunc(Number(neteaseId)));
    if (!/^\d+$/.test(id)) return null;
    const urls = [
      `https://amll-ttml-db.stevexmh.net/ncm/${id}`,
      `https://raw.githubusercontent.com/amll-dev/amll-ttml-db/refs/heads/main/ncm-lyrics/${id}.ttml`,
      `https://cdn.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/ncm-lyrics/${id}.ttml`,
    ];
    const deadline = Date.now() + Math.max(1500, timeout + 1200);
    for (const url of urls) {
      const remain = deadline - Date.now();
      if (remain <= 250) break;
      try {
        const text = await this.httpGetText(url, Math.min(timeout, remain));
        if (!/<tt[\s>]/i.test(text) || !/<p[\s>]/i.test(text)) continue;
        const lines = parseTtml(text);
        if (lines.length && this.hasWords(lines)) return lines;
      } catch {
        /* 换下一个源 */
      }
    }
    return null;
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

  /**
   * 搜「曲名 + ヨルシカ」→ 取歌词：优先网易云逐字 yrc / AMLL TTML 逐字（按同一网易云 ID），
   * 失败则回退到网易云逐行 LRC，并按时间合并中文翻译。
   */
  private async fetchLyricsFromNetease(
    title: string,
    duration?: number,
    hintDuration?: number,
    timeout = 7000,
  ): Promise<LyricsResult> {
    const chosen = await this.searchNeteaseSong(title, duration, timeout, hintDuration);
    if (!chosen) return { ok: false, lines: [] };
    const id = chosen.id;
    const durationMs = Number(chosen.duration);
    const refDuration = Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) / 1000 : undefined;
    const checkedAt = Date.now();

    const lyric = await this.httpGetJson<{
      lrc?: { lyric?: string };
      tlyric?: { lyric?: string };
      yrc?: { lyric?: string };
    }>(`https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1&yv=1&ytv=1&ytl=1&yrom=1`);

    const trs = parseLrc(String(lyric.tlyric?.lyric ?? ''));
    const lrcLines = parseLrc(String(lyric.lrc?.lyric ?? ''));
    const lrcUsable = lrcLines.length > 0 && !isInstrumentalNotice(lrcLines);
    const baseMerged = lrcUsable ? this.mergeTranslations(lrcLines, trs) : [];

    // 1) 如果网易云直接返回了 yrc 逐字歌词，优先使用
    const yrcText = String(lyric.yrc?.lyric ?? '');
    if (yrcText) {
      const yrcLines = parseYrc(yrcText);
      if (yrcLines.length && this.hasWords(yrcLines) && !isInstrumentalNotice(yrcLines)) {
        const merged = this.mergeTranslations(yrcLines, trs);
        return {
          ok: true,
          src: 'netease+yrc',
          lines: merged,
          ...(refDuration ? { refDuration } : {}),
          wordsCheckedAt: checkedAt,
        };
      }
    }

    // 2) 同一网易云曲目 ID 的 AMLL TTML DB 社区逐字歌词
    const amll = await this.fetchAmllTtml(id);
    if (amll && amll.length && this.hasWords(amll) && !isInstrumentalNotice(amll)) {
      const merged = this.mergeTranslations(amll, trs);
      return {
        ok: true,
        src: 'netease+amll',
        lines: merged,
        ...(refDuration ? { refDuration } : {}),
        wordsCheckedAt: checkedAt,
      };
    }

    // 3) 普通逐行 LRC
    if (!baseMerged.length) return { ok: false, lines: [] };
    return {
      ok: true,
      src: 'netease',
      lines: baseMerged,
      ...(refDuration ? { refDuration } : {}),
      wordsCheckedAt: checkedAt,
    };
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
  words?: LyricWord[];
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
  /** 最近一次确认逐字歌词（已查询过 AMLL/网易云）的时间戳 */
  wordsCheckedAt?: number;
  lines: LyricLine[];
}

/** 简单字符串哈希，用来判断歌词有没有换过 */
function djb2(text: string): number {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h;
}
