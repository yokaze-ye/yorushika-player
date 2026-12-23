/**
 * B 站音源（在线试听）
 * Copyright (c) 2026 时雨丸子 · SPDX-License-Identifier: MIT
 *
 * 设计原则：
 *  - 本地文件永远优先；只有本机没有这首歌、且用户打开「使用 B 站作为音源」时才会用到；
 *  - 音频来自 B 站视频的音轨（有损、码率以接口返回为准），不下载视频画面；
 *  - 账号：应用内登录 B 站（默认 session，登录态与 LIVE/MV 内嵌页共享），
 *    登录后可拿到更高码率，也能用于后续所有需要 B 站账号的功能；
 *  - 高可靠：接口超时、失败会重试/降级；下载失败给明确错误，不破坏本地曲库；
 *    同一首歌的并发请求合并；缓存按歌保存，可在设置里清空。
 */
import { Inject, Injectable } from '@nestjs/common';
import { BrowserWindow, session } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { WindowService } from '../window/window.service';
import { rankBiliCandidates } from '../../../common/bili-rank';

export interface BiliAccount {
  loggedIn: boolean;
  uname?: string;
  mid?: number;
  face?: string;
  vip?: boolean;
}

export interface BiliCandidate {
  bvid: string;
  mid?: number;
  title: string;
  author: string;
  duration: number;
  play?: number;
  pic?: string;
}

export interface BiliResolveResult {
  ok: boolean;
  title?: string;
  bvid?: string;
  bitrate?: number;
  codec?: string;
  duration?: number;
  videoTitle?: string;
  author?: string;
  cached?: boolean;
  needPick?: boolean;
  candidates?: BiliCandidate[];
  error?: string;
}

interface CacheEntry {
  file: string;
  bvid: string;
  bitrate: number;
  codec: string;
  duration: number;
  videoTitle: string;
  author: string;
  mid?: number;
  createdAt: string;
}

interface HttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
const BILI_REFERER = 'https://www.bilibili.com/';
/** B 站音源唯一来源：lldazell（B 站 UID 1041772184） */
const BILI_SOURCE_MID = 1041772184;
const BILI_SOURCE_NAMES = ['lldazell'];
function isAllowedUploader(mid: unknown, author?: unknown): boolean {
  const id = Number(mid);
  if (Number.isFinite(id) && id > 0) return id === BILI_SOURCE_MID;
  // 兼容没有 mid 字段的旧缓存/旧数据：仅认已知昵称
  return BILI_SOURCE_NAMES.includes(String(author ?? '').trim().toLowerCase());
}
/** B 站 WBI 签名混淆表（官方 web 端同款） */
const WBI_MIXIN_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44,
  52,
];
const BANNED = /翻唱|cover|伴奏|off\s*vocal|纯音乐|钢琴|吉他|指弹|架子鼓|教学|乐谱|谱|卡拉ok|ktv|鬼畜|混剪|片段|试听|音源|提取|无损|扒带|remix|串烧|合集/i;

function cleanTitle(s: string): string {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

const norm = (s: string): string =>
  String(s || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000·・、,，。.!！?？「」『』【】()（）\-–—_/\\]/g, '');

function durToSec(d: string | number): number {
  if (typeof d === 'number') return d;
  const parts = String(d || '').split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

@Injectable()
export class BiliService {
  private accountCache: { at: number; value: BiliAccount } | null = null;
  private loginPromise: Promise<{ ok: boolean; cancelled?: boolean; account?: BiliAccount; error?: string }> | null = null;
  private inflight = new Map<string, Promise<BiliResolveResult>>();
  private cacheDir: string;
  private indexFile: string;
  private mapFile: string;
  /** 最近使用过的在线音源（标题，旧 → 新）；最多保留 2 首，第 3 首开始清最早的一首 */
  private usage: string[] = [];
  private readonly hotCacheLimit = 2;
  /** B 站搜索接口匿名无 buvid cookie 会返回 412 风控页；这里主动领一对并缓存 */
  private bootCookie = '';
  private bootCookieAt = 0;
  private bootPending: Promise<string> | null = null;
  private lastSearchAt = 0;
  private wbiKeysCache: { img: string; sub: string; at: number } | null = null;
  private spaceCache: { at: number; list: BiliCandidate[] } | null = null;
  private spaceRefresh: Promise<void> | null = null;
  private lastSpaceRefreshAt = 0;
  private readonly spaceCacheFile: string;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
    @Inject(WindowService) private readonly window: WindowService,
  ) {
    this.cacheDir = path.join(paths.dataDir, 'bili-audio');
    this.indexFile = path.join(this.cacheDir, 'index.json');
    this.mapFile = path.join(this.cacheDir, 'map.json');
    this.spaceCacheFile = path.join(this.cacheDir, 'bili-lldazell-cache.json');
    // 上次异常退出可能留下多首缓存：按创建时间从旧到新，清到只剩最近 2 首
    try {
      const idx = this.index();
      this.usage = Object.entries(idx)
        .sort((a, b) => String(a[1].createdAt || '').localeCompare(String(b[1].createdAt || '')))
        .map(([title]) => title);
      this.enforceCacheLimit();
    } catch {
      this.usage = [];
    }
  }

  /* ---------------- 基础 IO ---------------- */
  private readJson<T>(file: string, fallback: T): T {
    try {
      if (fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
    } catch {
      /* 损坏则用默认 */
    }
    return fallback;
  }

  private writeJson(file: string, data: unknown): void {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
    } catch (e) {
      this.log.warn('写入 B 站缓存索引失败：' + (e as Error).message);
    }
  }

  private async cookieHeader(): Promise<string> {
    const map = new Map<string, string>();
    const boot = await this.bootstrapCookie();
    for (const part of boot.split('; ')) {
      const i = part.indexOf('=');
      if (i > 0) map.set(part.slice(0, i), part.slice(i + 1));
    }
    try {
      const all = await session.defaultSession.cookies.get({});
      for (const c of all) {
        // 登录态/页面 cookie 优先覆盖匿名 buvid
        if (/(^|\.)bilibili\.com$/i.test(c.domain || '')) map.set(c.name, c.value || '');
      }
    } catch {
      /* 读不到会话 cookie 时仍可用匿名 buvid */
    }
    return [...map.entries()]
      .filter(([, v]) => v !== '')
      .map(([k, v]) => `${k}=${v}`)
      .join('; ');
  }

  /** 取匿名 buvid3/buvid4（B 站 web 接口的匿名风控 cookie） */
  private async bootstrapCookie(force = false): Promise<string> {
    if (!force && this.bootCookie && Date.now() - this.bootCookieAt < 6 * 3600 * 1000) return this.bootCookie;
    if (this.bootPending) return this.bootPending;
    this.bootPending = (async () => {
      let cookie = '';
      try {
        const r = await this.request('https://api.bilibili.com/x/frontend/finger/spi', this.biliHeaders());
        if (r.status === 200) {
          const j = JSON.parse(r.body.toString('utf8')) as { code?: number; data?: { b_3?: string; b_4?: string } };
          if (j.code === 0 && j.data?.b_3) {
            cookie = `buvid3=${j.data.b_3}` + (j.data.b_4 ? `; buvid4=${j.data.b_4}` : '');
          }
        }
      } catch {
        /* 用首页 Set-Cookie 兜底 */
      }
      if (!cookie) {
        try {
          const r = await this.request('https://www.bilibili.com/', this.biliHeaders());
          const set = r.headers['set-cookie'];
          const lines = Array.isArray(set) ? set : set ? [set] : [];
          const parts: string[] = [];
          for (const line of lines) {
            const kv = String(line).split(';')[0].trim();
            const name = kv.split('=')[0];
            if (['buvid3', 'buvid4', 'b_nut', 'buvid_fp'].includes(name) && !parts.some((p) => p.startsWith(name + '='))) {
              parts.push(kv);
            }
          }
          cookie = parts.join('; ');
        } catch {
          /* 网络完全不可用时不强行报错，让上层给出正常提示 */
        }
      }
      this.bootCookie = cookie;
      this.bootCookieAt = Date.now();
      return cookie;
    })().finally(() => {
      this.bootPending = null;
    });
    return this.bootPending;
  }

  private biliHeaders(cookie = '', referer = BILI_REFERER): Record<string, string> {
    const h: Record<string, string> = {
      'User-Agent': UA,
      Referer: referer,
      Origin: 'https://www.bilibili.com',
      Accept: '*/*',
    };
    if (cookie) h.Cookie = cookie;
    return h;
  }

  /** 只往 B 站自己的域名带 Cookie；CDN/重定向目标即使收到 headers 也去不掉这里删。 */
  private headersForUrl(headers: Record<string, string>, url: string): Record<string, string> {
    const safe = { ...headers };
    let host = '';
    try {
      host = new URL(url).hostname.toLowerCase();
    } catch {
      /* 交给 https.get 报错 */
    }
    if (safe.Cookie && !(host === 'bilibili.com' || host.endsWith('.bilibili.com'))) delete safe.Cookie;
    return safe;
  }

  private request(url: string, headers: Record<string, string>, timeoutMs = 15000, redirects = 4): Promise<HttpResult> {
    return new Promise((resolve, reject) => {
      let done = false;
      const finish = (fn: () => void): void => {
        if (done) return;
        done = true;
        fn();
      };
      const req = https.get(url, { headers: this.headersForUrl(headers, url), timeout: timeoutMs }, (r) => {
        const status = r.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && r.headers.location && redirects > 0) {
          r.resume();
          let nextUrl: URL;
          try {
            nextUrl = new URL(r.headers.location, url);
          } catch {
            finish(() => reject(new Error('重定向地址无效')));
            return;
          }
          if (nextUrl.protocol !== 'https:') {
            finish(() => reject(new Error('拒绝非 HTTPS 重定向')));
            return;
          }
          const next = nextUrl.href;
          finish(() => {
            this.request(next, headers, timeoutMs, redirects - 1).then(resolve, reject);
          });
          return;
        }
        const chunks: Buffer[] = [];
        let bytes = 0;
        r.on('data', (c: Buffer) => {
          bytes += c.length;
          if (bytes > 8 * 1024 * 1024) {
            r.destroy(new Error('响应过大'));
            return;
          }
          chunks.push(c);
        });
        r.on('end', () => finish(() => resolve({ status, headers: r.headers, body: Buffer.concat(chunks) })));
        r.on('error', (e) => finish(() => reject(e)));
      });
      req.on('timeout', () => {
        req.destroy(new Error('timeout'));
      });
      req.on('error', (e) => finish(() => reject(e)));
    });
  }

  private async getJson(url: string, cookie = ''): Promise<Record<string, unknown>> {
    const r = await this.request(url, this.biliHeaders(cookie));
    if (r.status !== 200) throw new Error('HTTP ' + r.status);
    const text = r.body.toString('utf8');
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('B 站接口返回异常（可能是风控验证页，HTTP ' + r.status + '）');
    }
  }

  /* ---------------- 账号 ---------------- */
  async account(force = false): Promise<BiliAccount> {
    if (!force && this.accountCache && Date.now() - this.accountCache.at < 60000) return this.accountCache.value;
    let value: BiliAccount = { loggedIn: false };
    try {
      const cookie = await this.cookieHeader();
      if (cookie) {
        const j = await this.getJson('https://api.bilibili.com/x/web-interface/nav', cookie);
        const d = j.data as { isLogin?: boolean; uname?: string; mid?: number; face?: string; vipStatus?: number } | undefined;
        if (j.code === 0 && d?.isLogin) {
          value = { loggedIn: true, uname: d.uname, mid: d.mid, face: d.face, vip: d.vipStatus === 1 };
        }
      }
    } catch (e) {
      this.log.warn('读取 B 站账号失败：' + (e as Error).message);
    }
    this.accountCache = { at: Date.now(), value };
    return value;
  }

  async login(): Promise<{ ok: boolean; cancelled?: boolean; account?: BiliAccount; error?: string }> {
    if (this.loginPromise) return this.loginPromise;
    this.loginPromise = this.doLogin().finally(() => {
      this.loginPromise = null;
      this.accountCache = null;
    });
    return this.loginPromise;
  }

  private async doLogin(): Promise<{ ok: boolean; cancelled?: boolean; account?: BiliAccount; error?: string }> {
    const current = await this.account(true);
    const parent = this.window.getWindow() ?? undefined;
    const win = new BrowserWindow({
      parent,
      modal: !!parent,
      width: 480,
      height: 720,
      minWidth: 380,
      minHeight: 520,
      title: current.loggedIn ? 'B 站账号' : '登录 B 站',
      autoHideMenuBar: true,
      backgroundColor: '#ffffff',
      show: false,
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
    });
    // 用普通 Chrome UA 打开登录页，避免 B 站把 Electron 识别为不受支持的浏览器
    win.webContents.setUserAgent(UA);
    let shown = false;
    const showOnce = (): void => {
      if (shown || win.isDestroyed()) return;
      shown = true;
      win.show();
    };
    win.once('ready-to-show', showOnce);
    win.webContents.once('did-finish-load', showOnce);
    win.webContents.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) void win.loadURL(url);
      return { action: 'deny' };
    });

    return new Promise((resolve) => {
      let closedByUser = false;
      let finished = false;
      const finish = (res: { ok: boolean; cancelled?: boolean; account?: BiliAccount; error?: string }): void => {
        if (finished) return;
        finished = true;
        clearInterval(poll);
        clearTimeout(timer);
        if (!win.isDestroyed()) win.close();
        resolve(res);
      };
      win.on('closed', () => {
        closedByUser = true;
        if (!finished) finish({ ok: false, cancelled: true });
      });
      const timer = setTimeout(() => finish({ ok: false, error: '登录超时，请重试' }), 180000);
      let busy = false;
      const poll = setInterval(() => {
        if (busy || finished || closedByUser) return;
        busy = true;
        void (async () => {
          try {
            if (current.loggedIn) return; // 已登录：等用户在账号页操作完关窗即可
            const cookies = await session.defaultSession.cookies.get({});
            const has = cookies.some((c) => c.name === 'SESSDATA' && c.value) && cookies.some((c) => c.name === 'DedeUserID' && c.value);
            if (has) {
              await new Promise((r) => setTimeout(r, 500));
              const acc = await this.account(true);
              if (acc.loggedIn) {
                this.log.info('B 站登录成功：' + (acc.uname || ''));
                finish({ ok: true, account: acc });
              }
            }
          } catch {
            /* 继续等 */
          } finally {
            busy = false;
          }
        })();
      }, 700);

      void win.loadURL(current.loggedIn ? 'https://account.bilibili.com/account/home' : 'https://passport.bilibili.com/login').catch(() => {
        finish({ ok: false, error: '无法打开 B 站登录页，请检查网络' });
      });
    });
  }

  async logout(): Promise<{ account: BiliAccount; cache: { count: number; bytes: number } }> {
    try {
      const cookies = await session.defaultSession.cookies.get({});
      for (const c of cookies.filter((x) => /(^|\.)bilibili\.com$/i.test(x.domain || ''))) {
        const host = (c.domain || '').replace(/^\./, '');
        try {
          await session.defaultSession.cookies.remove(`https://${host}/`, c.name);
        } catch {
          /* 忽略单个 cookie */
        }
      }
    } catch (e) {
      this.log.warn('退出 B 站登录失败：' + (e as Error).message);
    }
    this.accountCache = null;
    return this.status();
  }

  /* ---------------- 缓存 ---------------- */
  private index(): Record<string, CacheEntry> {
    return this.readJson<Record<string, CacheEntry>>(this.indexFile, {});
  }

  private map(): Record<string, string> {
    return this.readJson<Record<string, string>>(this.mapFile, {});
  }

  private fileFor(title: string): string {
    const h = crypto.createHash('sha1').update(title).digest('hex').slice(0, 16);
    return path.join(this.cacheDir, h + '.m4a');
  }

  cachedFile(title: string): string | null {
    const e = this.index()[title];
    if (!e) return null;
    const f = path.join(this.cacheDir, e.file);
    try {
      if (fs.existsSync(f) && fs.statSync(f).size > 2048) return f;
    } catch {
      /* 忽略 */
    }
    return null;
  }

  cacheStats(): { count: number; bytes: number } {
    const idx = this.index();
    let count = 0;
    let bytes = 0;
    for (const e of Object.values(idx)) {
      try {
        const st = fs.statSync(path.join(this.cacheDir, e.file));
        if (st.size > 2048) {
          count++;
          bytes += st.size;
        }
      } catch {
        /* 文件丢失 */
      }
    }
    return { count, bytes };
  }

  /** 记录一首歌开始使用（在线播放）：超出上限就淘汰最久没用的那首音频文件 */
  private touchUsage(title: string): void {
    this.usage = this.usage.filter((t) => t !== title);
    this.usage.push(title);
    this.enforceCacheLimit();
  }

  private enforceCacheLimit(): void {
    while (this.usage.length > this.hotCacheLimit) {
      const oldest = this.usage.shift();
      if (oldest) this.evictTitle(oldest);
    }
  }

  private evictTitle(title: string): void {
    const idx = this.index();
    const e = idx[title];
    if (!e) return;
    try {
      fs.rmSync(path.join(this.cacheDir, e.file), { force: true });
    } catch {
      /* 文件被占用就留给下次清理 */
    }
    delete idx[title];
    this.writeJson(this.indexFile, idx);
  }

  clearCache(): void {
    try {
      if (fs.existsSync(this.cacheDir)) {
        for (const f of fs.readdirSync(this.cacheDir)) {
          if (f.endsWith('.m4a') || f.endsWith('.mp4') || f.endsWith('.part')) {
            fs.rmSync(path.join(this.cacheDir, f), { force: true });
          }
        }
      }
    } catch (e) {
      this.log.warn('清空在线缓存失败：' + (e as Error).message);
    }
    this.writeJson(this.indexFile, {});
    this.usage = [];
  }

  async status(): Promise<{ account: BiliAccount; cache: { count: number; bytes: number } }> {
    return { account: await this.account(), cache: this.cacheStats() };
  }

  /* ---------------- 搜索 ---------------- */
  private async searchCandidates(song: string): Promise<BiliCandidate[]> {
    // 音源只来自固定 UP 的投稿：不再走全站搜索，而是直接拉取他的投稿列表（含 WBI 签名）。
    const list = await this.spaceVideos();
    this.log.info(`B 站音源「${song}」：使用指定 UP 投稿列表（${list.length} 条）`);
    return list;
  }

  private async spaceVideos(force = false): Promise<BiliCandidate[]> {
    if (!force && this.spaceCache && Date.now() - this.spaceCache.at < 10 * 60 * 1000) return this.spaceCache.list;
    if (!force) {
      const snapshot = this.readSpaceSnapshot();
      if (snapshot.length) {
        this.spaceCache = { at: Date.now(), list: snapshot };
        // 快照先返回、不阻塞选源；后台尝试拉最新目录，成功替换、失败保留旧快照。
        this.refreshSpaceInBackground();
        return snapshot;
      }
    }
    return this.fetchSpaceOnline();
  }

  /** stale-while-revalidate：10 分钟内只发起一次后台刷新，失败不影响本地快照。 */
  private refreshSpaceInBackground(): void {
    if (this.spaceRefresh) return;
    const now = Date.now();
    if (now - this.lastSpaceRefreshAt < 10 * 60 * 1000) return;
    this.lastSpaceRefreshAt = now;
    this.spaceRefresh = this.fetchSpaceOnline()
      .then((list) => this.log.info(`B 站投稿目录已后台刷新：${list.length} 条`))
      .catch((e) => this.log.warn('B 站投稿目录后台刷新失败，继续使用本地快照：' + String((e as Error).message).slice(0, 220)))
      .finally(() => {
        this.spaceRefresh = null;
      });
  }

  private async fetchSpaceOnline(): Promise<BiliCandidate[]> {
    // 公开投稿列表不需要登录态；只带匿名 buvid，避免会话 Cookie 干扰 WBI 校验。
    const cookie = await this.bootstrapCookie();
    if (!this.wbiKeysCache || Date.now() - this.wbiKeysCache.at > 6 * 3600 * 1000) {
      const nav = await this.getJson('https://api.bilibili.com/x/web-interface/nav', cookie);
      const imgUrl = String((nav.data as { wbi_img?: { img_url?: string; sub_url?: string } } | undefined)?.wbi_img?.img_url || '');
      const subUrl = String((nav.data as { wbi_img?: { img_url?: string; sub_url?: string } } | undefined)?.wbi_img?.sub_url || '');
      const img = imgUrl.split('/').pop()?.split('.')[0] || '';
      const sub = subUrl.split('/').pop()?.split('.')[0] || '';
      if (!img || !sub) throw new Error('B 站 WBI 密钥获取失败');
      this.wbiKeysCache = { img, sub, at: Date.now() };
    }
    const wk = this.wbiKeysCache;
    const out: BiliCandidate[] = [];
    for (let pn = 1; pn <= 6; pn++) {
      const params: Record<string, string | number> = {
        mid: BILI_SOURCE_MID,
        ps: 50,
        pn,
        order: 'pubdate',
        platform: 'web',
        wts: Math.floor(Date.now() / 1000),
      };
      const mix = WBI_MIXIN_TABLE.map((i) => (wk.img + wk.sub)[i]).join('').slice(0, 32);
      const query = Object.keys(params)
        .sort()
        .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]).replace(/[!'()*]/g, ''))}`)
        .join('&');
      const w_rid = crypto.createHash('md5').update(query + mix).digest('hex');
      type SpacePage = {
        code?: number;
        message?: string;
        data?: { list?: { vlist?: Array<Record<string, unknown>> }; page?: { count?: number } };
      };
      let j: SpacePage | null = null;
      for (let attempt = 0; attempt < 4; attempt++) {
        const ck = attempt === 0 ? cookie : await this.bootstrapCookie();
        const r = await this.request(
          `https://api.bilibili.com/x/space/wbi/arc/search?${query}&w_rid=${w_rid}`,
          {
            'User-Agent': UA,
            Referer: `https://space.bilibili.com/${BILI_SOURCE_MID}/video`,
            Accept: '*/*',
            Cookie: ck,
          },
          15000,
        );
        if (r.status === 412 || r.status === 403) {
          if (attempt < 3) {
            this.log.warn(`B 站投稿列表 HTTP ${r.status}，刷新匿名凭据后重试`);
            await this.bootstrapCookie(true);
            await new Promise((res) => setTimeout(res, 900 * (attempt + 1)));
            continue;
          }
          throw new Error('B 站投稿列表 HTTP ' + r.status);
        }
        if (r.status !== 200) throw new Error('B 站投稿列表 HTTP ' + r.status);
        j = JSON.parse(r.body.toString('utf8')) as SpacePage;
        if (j.code === 0) break;
        if (attempt < 3) {
          this.log.warn('B 站投稿列表风控，刷新匿名凭据后重试：' + String(j.message || j.code));
          await this.bootstrapCookie(true);
          await new Promise((res) => setTimeout(res, 900 * (attempt + 1)));
          continue;
        }
        throw new Error('B 站投稿列表失败：' + String(j.message || j.code));
      }
      if (!j || j.code !== 0) throw new Error('B 站投稿列表失败');
      const vlist = j.data?.list?.vlist ?? [];
      for (const v of vlist) {
        const bvid = String(v.bvid || '');
        const author = String(v.author || '');
        const mid = Number(v.mid) || 0;
        if (!bvid || !isAllowedUploader(mid, author)) continue;
        out.push({
          bvid,
          mid,
          title: cleanTitle(String(v.title || '')),
          author,
          duration: durToSec(String(v.length || '') || 0),
          play: Number(v.play) || 0,
          pic: String(v.pic || ''),
        });
      }
      const total = Number(j.data?.page?.count) || 0;
      if (!vlist.length || (total && out.length >= total) || vlist.length < 50) break;
    }
    if (!out.length) throw new Error('没有获取到指定 UP 的投稿');
    this.spaceCache = { at: Date.now(), list: out };
    try {
      fs.mkdirSync(this.cacheDir, { recursive: true });
      fs.writeFileSync(this.spaceCacheFile, JSON.stringify({ mid: BILI_SOURCE_MID, author: 'lldazell', fetchedAt: new Date().toISOString(), items: out }), 'utf8');
    } catch (e) {
      this.log.warn('写入 B 站投稿快照失败：' + (e as Error).message);
    }
    return out;
  }

  /** 本地投稿快照：优先用户缓存，其次随包快照。两者都按 UID 复核。 */
  private readSpaceSnapshot(): BiliCandidate[] {
    for (const file of [this.spaceCacheFile, path.join(this.paths.resourcesDir, 'bili-lldazell.json')]) {
      try {
        if (!fs.existsSync(file)) continue;
        const raw = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as { items?: unknown };
        const items = Array.isArray(raw.items) ? raw.items : [];
        const list: BiliCandidate[] = [];
        for (const it of items) {
          const v = it as Record<string, unknown>;
          if (!isAllowedUploader(v.mid ?? BILI_SOURCE_MID, v.author ?? v.author)) continue;
          if (!String(v.bvid || '').startsWith('BV')) continue;
          list.push({
            bvid: String(v.bvid),
            mid: BILI_SOURCE_MID,
            title: cleanTitle(String(v.title || '')),
            author: String(v.author || 'lldazell'),
            duration: Number(v.duration) || 0,
            play: Number(v.play) || 0,
            pic: String(v.pic || ''),
          });
        }
        if (list.length) return list;
      } catch {
        /* 损坏的缓存跳过 */
      }
    }
    return [];
  }

  private rankCandidates(
    song: string,
    list: BiliCandidate[],
  ): { auto: BiliCandidate | null; candidates: BiliCandidate[]; all: BiliCandidate[] } {
    return rankBiliCandidates(song, list) as { auto: BiliCandidate | null; candidates: BiliCandidate[]; all: BiliCandidate[] };
  }

  /** 手动重新选择在线来源：只搜索候选，不下载 */
  async candidates(titleRaw: string): Promise<{
    ok: boolean;
    title?: string;
    currentBvid?: string;
    candidates: BiliCandidate[];
    error?: string;
  }> {
    const title = String(titleRaw || '').trim();
    if (!title) return { ok: false, candidates: [], error: '曲名为空' };
    const map = this.map();
    const idx = this.index();
    const currentBvid = map[title] || idx[title]?.bvid || '';
    try {
      const list = await this.searchCandidates(title);
      const ranked = this.rankCandidates(title, list);
      let out = ranked.all.length ? ranked.all : ranked.candidates;
      if (currentBvid && !out.some((c) => c.bvid === currentBvid)) {
        const e = idx[title];
        if (e && e.bvid === currentBvid) {
          out = [{ bvid: currentBvid, title: e.videoTitle, author: e.author, duration: e.duration }, ...out];
        } else {
          try {
            const v = await this.resolveBvid(currentBvid, title);
            out = [{ bvid: currentBvid, title: v.videoTitle, author: v.author, duration: v.duration }, ...out];
          } catch {
            /* 当前视频信息拿不到就不塞进去 */
          }
        }
      }
      return {
        ok: out.length > 0,
        title,
        currentBvid,
        candidates: out.slice(0, 12),
        ...(out.length ? {} : { error: '没有找到可选的在线音源' }),
      };
    } catch (e) {
      return { ok: false, title, currentBvid, candidates: [], error: '搜索在线音源失败：' + (e as Error).message };
    }
  }

  /* ---------------- 取流 ---------------- */
  private async resolveBvid(bvid: string, title: string): Promise<{ cid: number; duration: number; videoTitle: string; author: string; mid?: number }> {
    const cookie = await this.cookieHeader();
    const v = await this.getJson(`https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(bvid)}`, cookie);
    const d = v.data as { cid?: number; duration?: number; title?: string; owner?: { name?: string; mid?: number } } | undefined;
    if (v.code !== 0 || !d?.cid) throw new Error('视频信息读取失败：' + String(v.message || v.code));
    return { cid: d.cid, duration: d.duration || 0, videoTitle: d.title || title, author: d.owner?.name || '', mid: Number(d.owner?.mid) || undefined };
  }

  private async playurl(bvid: string, cid: number): Promise<{ url: string; bitrate: number; codec: string; ext: string }> {
    const cookie = await this.cookieHeader();
    const url = `https://api.bilibili.com/x/player/playurl?bvid=${encodeURIComponent(bvid)}&cid=${cid}&fnval=16&fourk=1&qn=80`;
    const j = await this.getJson(url, cookie);
    const data = j.data as {
      dash?: { audio?: Array<{ id?: number; bandwidth?: number; codecs?: string; baseUrl?: string; base_url?: string }> };
      durl?: Array<{ url?: string; size?: number }>;
    } | undefined;
    if (j.code === 0 && data) {
      const audios = (data.dash?.audio ?? []).filter((a) => a.baseUrl || a.base_url);
      if (audios.length) {
        audios.sort((a, b) => (b.bandwidth || 0) - (a.bandwidth || 0));
        const best = audios[0];
        return {
          url: best.baseUrl || best.base_url || '',
          bitrate: Math.round((best.bandwidth || 0) / 1000),
          codec: best.codecs || 'aac',
          ext: '.m4a',
        };
      }
      const durl = data.durl?.[0]?.url;
      if (durl) {
        this.log.info('B 站未返回 DASH 音频，降级使用混合流（仅取声音）');
        return { url: durl, bitrate: 0, codec: 'aac', ext: '.mp4' };
      }
    }
    throw new Error('无法获取音频流：' + String(j.message || j.code));
  }

  private async download(url: string, dest: string, referer = BILI_REFERER, redirects = 4): Promise<void> {
    const tmp = dest + '.part';
    try {
      await new Promise<void>((resolve, reject) => {
      // 音频直链通常在 CDN 上：只带 UA/Referer，绝不把 B 站会话 Cookie 发过去。
      const req = https.get(url, { headers: this.biliHeaders('', referer), timeout: 30000 }, (r) => {
        const status = r.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status) && r.headers.location) {
          r.resume();
          if (redirects <= 0) {
            reject(new Error('音频下载重定向过多'));
            return;
          }
          let nextUrl: URL;
          try {
            nextUrl = new URL(r.headers.location, url);
          } catch {
            reject(new Error('音频下载重定向地址无效'));
            return;
          }
          if (nextUrl.protocol !== 'https:') {
            reject(new Error('拒绝非 HTTPS 音频地址'));
            return;
          }
          const next = nextUrl.href;
          req.destroy();
          this.download(next, dest, referer, redirects - 1).then(resolve, reject);
          return;
        }
        if (status !== 200 && status !== 206) {
          r.resume();
          reject(new Error('音频下载失败 HTTP ' + status));
          return;
        }
        const out = fs.createWriteStream(tmp);
        let bytes = 0;
        r.on('data', (c: Buffer) => {
          bytes += c.length;
          if (bytes > 120 * 1024 * 1024) {
            r.destroy(new Error('音频文件过大'));
          }
        });
        r.pipe(out);
        out.on('finish', () => {
          out.close(() => {
            try {
              if (bytes < 4096) throw new Error('音频数据不完整');
              fs.renameSync(tmp, dest);
              resolve();
            } catch (e) {
              reject(e as Error);
            }
          });
        });
        out.on('error', (e) => reject(e));
        r.on('error', (e) => reject(e));
      });
      req.on('timeout', () => req.destroy(new Error('音频下载超时')));
      req.on('error', (e) => reject(e));
      });
    } catch (e) {
      try {
        fs.unlinkSync(tmp);
      } catch {
        /* 没生成临时文件也无妨 */
      }
      throw e;
    }
  }

  /* ---------------- 对外解析 ---------------- */
  async resolve(titleRaw: string, bvidHint?: string | null): Promise<BiliResolveResult> {
    const title = String(titleRaw || '').trim();
    if (!title) return { ok: false, error: '曲名为空' };
    const hint = String(bvidHint || '').trim();
    const cached = this.cachedFile(title);
    const idx = this.index();
    // 指定了不同的视频（用户重新选了来源）时不能拿旧缓存冒充
    if (cached && idx[title] && isAllowedUploader(idx[title].mid, idx[title].author) && (!hint || idx[title].bvid === hint)) {
      const e = idx[title];
      this.touchUsage(title);
      return { ok: true, title, bvid: e.bvid, bitrate: e.bitrate, codec: e.codec, duration: e.duration, videoTitle: e.videoTitle, author: e.author, cached: true };
    }
    const running = this.inflight.get(title);
    if (running) return running;
    const p = this.doResolve(title, bvidHint)
      .then((res) => {
        if (res.ok) this.touchUsage(title);
        return res;
      })
      .finally(() => this.inflight.delete(title));
    this.inflight.set(title, p);
    return p;
  }

  private async doResolve(title: string, bvidHint?: string | null): Promise<BiliResolveResult> {
    let bvid = String(bvidHint || '').trim();
    let prefetched: { cid: number; duration: number; videoTitle: string; author: string; mid?: number } | null = null;
    if (bvid) {
      try {
        prefetched = await this.resolveBvid(bvid, title);
        if (!isAllowedUploader(prefetched.mid, prefetched.author)) {
          this.log.warn(`忽略非指定 UP 的在线音源 ${bvid}（${prefetched.author}）`);
          bvid = '';
          prefetched = null;
        }
      } catch {
        bvid = '';
        prefetched = null;
      }
    }
    if (!bvid) {
      try {
        const list = await this.searchCandidates(title);
        const ranked = this.rankCandidates(title, list);
        if (ranked.auto) bvid = ranked.auto.bvid;
        else if (ranked.candidates.length) bvid = ranked.candidates[0].bvid;
        else return { ok: false, error: '没有找到合适的在线音源' };
      } catch (e) {
        return { ok: false, error: '搜索在线音源失败：' + (e as Error).message };
      }
    }

    try {
      const v = prefetched ?? (await this.resolveBvid(bvid, title));
      if (!isAllowedUploader(v.mid, v.author)) return { ok: false, error: '在线音源仅限指定 UP（lldazell）的稿件' };
      let stream: { url: string; bitrate: number; codec: string; ext: string };
      try {
        stream = await this.playurl(bvid, v.cid);
      } catch (e) {
        // 指定的视频取不到流（可能失效/版权受限）：尝试搜索兜底
        if (!bvidHint) throw e;
        this.log.warn(`B 站音源 ${bvid} 取流失败，改用搜索兜底：${(e as Error).message}`);
        const list = await this.searchCandidates(title);
        const ranked = this.rankCandidates(title, list);
        const next = ranked.auto ?? ranked.candidates[0];
        if (!next) return { ok: false, error: '该视频无法获取音频，且没有其他指定 UP 的在线音源' };
        bvid = next.bvid;
        const v2 = await this.resolveBvid(bvid, title);
        if (!isAllowedUploader(v2.mid, v2.author)) return { ok: false, error: '在线音源仅限指定 UP（lldazell）的稿件' };
        stream = await this.playurl(bvid, v2.cid);
        v.cid = v2.cid;
        v.duration = v2.duration;
      }

      fs.mkdirSync(this.cacheDir, { recursive: true });
      const base = path.basename(this.fileFor(title)).replace(/\.m4a$/, '');
      // 文件名带 bvid 后缀：切换来源时新旧文件互不占用，旧音频还在播放也不会冲突
      const file = `${base}-${bvid.replace(/[^A-Za-z0-9]/g, '').slice(-8)}${stream.ext}`;
      const dest = path.join(this.cacheDir, file);
      await this.download(stream.url, dest);
      const prev = this.index()[title];
      const entry: CacheEntry = {
        file,
        bvid,
        bitrate: stream.bitrate,
        codec: stream.codec,
        duration: v.duration,
        videoTitle: v.videoTitle,
        author: v.author,
        mid: v.mid,
        createdAt: new Date().toISOString(),
      };
      // 记住这首歌对应的视频，下次（或缓存被清后）直接复用，不再搜索
      const map = this.map();
      if (bvid && (!bvidHint || map[title] !== bvid)) {
        map[title] = bvid;
        this.writeJson(this.mapFile, map);
      }
      const next = this.index();
      next[title] = entry;
      this.writeJson(this.indexFile, next);
      if (prev && prev.file && prev.file !== file) {
        try {
          fs.rmSync(path.join(this.cacheDir, prev.file), { force: true });
        } catch {
          /* 被占用就留给退出清理 */
        }
      }
      this.log.info(`B 站音源就绪：${title} ← ${bvid}（${stream.bitrate || '?'}kbps）`);
      return {
        ok: true,
        title,
        bvid,
        bitrate: stream.bitrate,
        codec: stream.codec,
        duration: v.duration,
        videoTitle: v.videoTitle,
        author: v.author,
        cached: false,
      };
    } catch (e) {
      const msg = (e as Error).message || String(e);
      this.log.warn(`B 站音源解析失败（${title}）：${msg}`);
      return { ok: false, error: msg };
    }
  }
}
