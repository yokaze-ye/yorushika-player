/**
 * Android 版在 WebView 内实现的轻量本地 API（替代桌面 Electron 主进程的 NestJS 本地服务）。
 * 只复用现有渲染层会调用的 /api/*；不包含 CD、GitHub 更新下载或 B 站在线音源。
 * 所有数据落在 App 的 WebView localStorage 与原生插件复制的应用私有音乐目录里；没有遥测。
 */
import { CapacitorHttp } from '@capacitor/core';
import catalogJson from '../../src/render/data/catalog.json';
import livesJson from '../../resources/lives.json';
import sungJson from '../../resources/sung-readings.json';
import instrumentalTxt from '../../resources/instrumental.txt?raw';
import { DEFAULT_PREFERENCES } from '../../src/common/preferences';
import { defaultState, parsePersistedState } from '../../src/common/state';
import { durationMatches, isInstrumentalNotice, lyricTitleKey, parseLrc } from '../../src/common/lyrics';
import { Matcher, normKey } from './match';
import { annotateWithSung, type FuriganaSeg, type SungReadings } from './furigana';

export const MOBILE_VERSION = '0.1.0';
const MOBILE_BUILD_DATE = '2026-12-28';

const KEYS = {
  library: 'yorushika.mobile.library.v1',
  state: 'yorushika.mobile.state.v1',
  prefs: 'yorushika.mobile.prefs.v1',
  lyrics: 'yorushika.mobile.lyrics.v1',
  timing: 'yorushika.mobile.timing.v1',
} as const;

const AUDIO_RE = /\.(mp3|flac|m4a|wav|ogg|oga|opus|aac|wma)$/i;
const catalog = catalogJson as any;
const allSongs: string[] = Array.isArray(catalog.songs) ? catalog.songs.map((s: any) => String(s.title)) : [];
const albums = Array.isArray(catalog.albums)
  ? catalog.albums.map((a: any) => ({ title: String(a.title), tracks: (a.tracks ?? []).map((t: any) => String(t.title)) }))
  : [];
const allTitles = new Set<string>([
  ...allSongs,
  ...albums.flatMap((a) => a.tracks),
  ...(Array.isArray(catalog.singles) ? catalog.singles.map((s: any) => String(s.title)) : []),
]);
const matcher = new Matcher(allSongs, albums);

const instrumentalSet = new Set(
  String(instrumentalTxt)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !s.startsWith('#'))
    .map((s) => normKey(s)),
);
const sungSongs = ((sungJson as any).songs ?? {}) as SungReadings;

function readJson<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 本地存储满/不可用时不影响播放 */
  }
}

function basename(p: string): string {
  return String(p || '').split(/[\\/]/).filter(Boolean).pop() || '';
}

/* ---------------- 曲库映射 ---------------- */

interface ImportedFile {
  name: string;
  path: string;
}
interface MobileLibrary {
  map: Record<string, string>;
  files: string[];
  unmatched: string[];
  imported: ImportedFile[];
}

function sanitizeLibrary(value: unknown): MobileLibrary {
  const raw = value && typeof value === 'object' ? (value as Record<string, any>) : {};
  const map: Record<string, string> = {};
  if (raw.map && typeof raw.map === 'object') {
    for (const [k, v] of Object.entries(raw.map)) {
      if (typeof v === 'string' && v && allTitles.has(k)) map[k] = v;
    }
  }
  const imported = Array.isArray(raw.imported)
    ? raw.imported
        .filter((x: any) => x && typeof x.path === 'string' && typeof x.name === 'string')
        .map((x: any) => ({ name: x.name, path: x.path }))
    : [];
  return {
    map,
    files: Array.isArray(raw.files) ? raw.files.filter((x: any) => typeof x === 'string') : [],
    unmatched: Array.isArray(raw.unmatched) ? raw.unmatched.filter((x: any) => typeof x === 'string') : [],
    imported,
  };
}

let library = sanitizeLibrary(readJson(KEYS.library, null));

function persistLibrary(): void {
  writeJson(KEYS.library, library);
}

export function getSnapshot(): Record<string, unknown> {
  return {
    folder: null,
    map: { ...library.map },
    files: [...library.files],
    unmatched: [...library.unmatched],
    imported: library.imported.map((x) => ({ ...x })),
    scan: { running: false, done: 0, total: 0, phase: '' },
  };
}

function importPaths(paths: string[]): number {
  let added = 0;
  for (const raw of paths) {
    const p = String(raw || '').trim();
    if (!p) continue;
    const name = basename(p);
    if (!AUDIO_RE.test(name)) continue;
    if (!library.files.includes(name)) library.files.push(name);
    const r = matcher.matchName(name, '');
    library.unmatched = library.unmatched.filter((x) => x !== name);
    if (r.title) {
      library.map[r.title] = p;
      library.imported = library.imported.filter((x) => x.path !== p && x.name !== name);
      added++;
    } else {
      if (!library.imported.some((x) => x.path === p)) library.imported.push({ name, path: p });
      if (!library.unmatched.includes(name)) library.unmatched.push(name);
    }
  }
  persistLibrary();
  return added;
}

function setMap(filePath: string, title: string): Record<string, unknown> {
  const p = String(filePath || '');
  const t = String(title || '').trim();
  const allowed =
    Object.values(library.map).includes(p) || library.imported.some((x) => x.path === p) || library.files.includes(basename(p));
  if (!allTitles.has(t)) return { ok: false, code: 'map_failed', message: '未知曲目' };
  if (!allowed) return { ok: false, code: 'map_path_not_allowed', message: '文件不在已导入的曲库内' };
  if (!AUDIO_RE.test(basename(p))) return { ok: false, code: 'map_not_audio', message: '不是支持的音频格式' };
  library.map[t] = p;
  library.imported = library.imported.filter((x) => x.path !== p && x.name !== basename(p));
  library.unmatched = library.unmatched.filter((x) => x !== basename(p));
  persistLibrary();
  return { ok: true, title: t, path: p };
}

export function getAudioPath(title: string): string {
  return library.map[title] || '';
}

/* ---------------- 偏好与状态 ---------------- */

let prefs: any = {
  ...DEFAULT_PREFERENCES,
  // Android 第一版不接 GitHub 更新检查，默认关闭启动自动检查。
  autoUpdateCheck: false,
  ...readJson(KEYS.prefs, {}),
};
if (typeof prefs.autoUpdateCheck !== 'boolean') prefs.autoUpdateCheck = false;

function patchPrefs(body: any): any {
  const p = body && typeof body === 'object' ? body : {};
  const next = { ...prefs };
  if (p.lang === 'zh' || p.lang === 'en' || p.lang === 'ja' || p.lang === '') next.lang = p.lang;
  if (typeof p.biliSource === 'boolean') next.biliSource = p.biliSource;
  if (p.biliMode === 'mix' || p.biliMode === 'bili') next.biliMode = p.biliMode;
  if (p.cdEngine === 'auto' || p.cdEngine === 'mci' || p.cdEngine === 'stream' || p.cdEngine === 'wav') {
    next.cdEngine = p.cdEngine;
  }
  if (typeof p.autoUpdateCheck === 'boolean') next.autoUpdateCheck = p.autoUpdateCheck;
  prefs = next;
  writeJson(KEYS.prefs, prefs);
  return prefs;
}

let state: any = parsePersistedState(readJson(KEYS.state, null)) ?? defaultState();

function patchState(body: any): any {
  const p = body && typeof body === 'object' ? body : {};
  const next = { ...state };
  if (typeof p.volume === 'number' && Number.isFinite(p.volume)) next.volume = Math.max(0, Math.min(1, p.volume));
  if (typeof p.lastTitle === 'string') next.lastTitle = p.lastTitle;
  if (typeof p.position === 'number' && Number.isFinite(p.position) && p.position >= 0) next.position = p.position;
  if (p.mode === 0 || p.mode === 1 || p.mode === 2) next.mode = p.mode;
  if (Array.isArray(p.queue)) next.queue = p.queue.filter((x: unknown) => typeof x === 'string').slice(0, 1000);
  state = parsePersistedState(next) ?? state;
  writeJson(KEYS.state, state);
  return state;
}

/* ---------------- 歌词（网易云 Web 接口，经原生 HTTP 绕过 CORS） ---------------- */

const NETEASE_UA =
  'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';

async function neteaseGetJson<T>(url: string, timeout = 7000): Promise<T> {
  const res = await CapacitorHttp.get({
    url,
    headers: { 'User-Agent': NETEASE_UA, Referer: 'https://music.163.com/' },
    responseType: 'json',
    connectTimeout: timeout,
    readTimeout: timeout,
  });
  if (res.status < 200 || res.status >= 300) throw new Error('HTTP ' + res.status);
  let data: any = res.data;
  if (typeof data === 'string') data = JSON.parse(data);
  return data as T;
}

interface NeteaseSong {
  id?: number;
  name?: string;
  artists?: Array<{ name?: string }>;
  duration?: number;
}

interface LyricResult {
  ok: boolean;
  src?: string;
  refDuration?: number;
  audioDuration?: number;
  lines: Array<{ t: number; text: string; tr?: string }>;
}

const lyricCache: Record<string, any> = readJson(KEYS.lyrics, {});
const lyricInflight = new Map<string, Promise<LyricResult>>();

function saveLyricCache(): void {
  const keys = Object.keys(lyricCache);
  if (keys.length > 160) {
    keys.sort((a, b) => Number(lyricCache[a]?.at || 0) - Number(lyricCache[b]?.at || 0));
    for (const k of keys.slice(0, keys.length - 160)) delete lyricCache[k];
  }
  writeJson(KEYS.lyrics, lyricCache);
}

function isInstrumentalTitle(title: string): boolean {
  return instrumentalSet.has(normKey(title));
}

async function searchNeteaseSong(
  title: string,
  duration?: number,
  timeout = 7000,
  hintDuration?: number,
): Promise<NeteaseSong | null> {
  const q = encodeURIComponent(`${title} ヨルシカ`);
  const search = await neteaseGetJson<{ result?: { songs?: NeteaseSong[] } }>(
    `https://music.163.com/api/search/get/web?s=${q}&type=1&limit=10`,
    timeout,
  );
  const songs = search.result?.songs ?? [];
  if (!songs.length) return null;
  const want = lyricTitleKey(title);
  const isYorushika = (s: NeteaseSong): boolean => (s.artists ?? []).some((a) => String(a.name ?? '').includes('ヨルシカ'));
  const yoru = songs.filter(isYorushika);
  const exact = yoru.filter((s) => lyricTitleKey(String(s.name ?? '')) === want);
  const versions = yoru.filter((s) => {
    const k = lyricTitleKey(String(s.name ?? ''));
    if (!k.startsWith(want) || k === want) return false;
    const tail = k.slice(want.length);
    return /^(rerecording|remaster(ed)?|live|acoustic|instrumental|inst|version|edit|demo|movie|short|anime|再録|ライブ|弾き語り|リマスター|インスト|ショート|アコースティック)/.test(tail);
  });
  const pool = [...exact, ...versions];
  const localDuration = Number(duration);
  if (Number.isFinite(localDuration) && localDuration > 0) {
    return (
      pool
        .filter((s) => durationMatches(localDuration, Number(s.duration) / 1000))
        .sort((a, b) => Math.abs(Number(a.duration) / 1000 - localDuration) - Math.abs(Number(b.duration) / 1000 - localDuration))[0] ?? null
    );
  }
  const hint = Number(hintDuration);
  if (Number.isFinite(hint) && hint > 0) {
    return (
      pool.sort((a, b) => Math.abs(Number(a.duration) / 1000 - hint) - Math.abs(Number(b.duration) / 1000 - hint))[0] ?? null
    );
  }
  return exact[0] ?? versions[0] ?? null;
}

async function fetchLyricsFromNetease(title: string, duration?: number, hintDuration?: number): Promise<LyricResult> {
  const chosen = await searchNeteaseSong(title, duration, 7000, hintDuration);
  if (!chosen || !chosen.id) return { ok: false, lines: [] };
  const id = chosen.id;
  const durationMs = Number(chosen.duration);
  const refDuration = Number.isFinite(durationMs) && durationMs > 0 ? Math.round(durationMs) / 1000 : undefined;
  const lyric = await neteaseGetJson<{ lrc?: { lyric?: string }; tlyric?: { lyric?: string } }>(
    `https://music.163.com/api/song/lyric?id=${id}&lv=1&kv=1&tv=-1`,
  );
  const lines = parseLrc(String(lyric.lrc?.lyric ?? ''));
  if (!lines.length || isInstrumentalNotice(lines)) return { ok: false, lines: [] };
  const trs = parseLrc(String(lyric.tlyric?.lyric ?? ''));
  const merged = lines.map((l) => {
    const tr = trs.find((x) => Math.abs(x.t - l.t) <= 0.6)?.text;
    return tr && tr !== l.text ? { t: l.t, text: l.text, tr } : { t: l.t, text: l.text };
  });
  return { ok: true, src: 'netease', lines: merged, ...(refDuration ? { refDuration } : {}) };
}

async function readLyrics(title: string, duration?: number, hintDuration?: number): Promise<LyricResult> {
  if (!title) return { ok: false, lines: [] };
  if (isInstrumentalTitle(title)) return { ok: false, lines: [] };
  const localDuration = Number(duration);
  const hasDuration = Number.isFinite(localDuration) && localDuration > 0;
  const key = hasDuration ? `${title}|duration:${Math.round(localDuration)}` : title;
  const cached = lyricCache[key];
  if (cached && Array.isArray(cached.lines) && cached.lines.length) {
    if (!isInstrumentalNotice(cached.lines)) {
      return {
        ok: true,
        src: cached.src,
        lines: cached.lines,
        ...(cached.refDuration ? { refDuration: cached.refDuration } : {}),
      };
    }
    delete lyricCache[key];
  }
  const pending = lyricInflight.get(key);
  if (pending) return pending;
  const task = (async (): Promise<LyricResult> => {
    try {
      const fetched = await fetchLyricsFromNetease(title, hasDuration ? localDuration : undefined, hintDuration);
      if (fetched.ok && fetched.lines.length) {
        lyricCache[key] = {
          ...fetched,
          ...(hasDuration ? { audioDuration: localDuration } : {}),
          at: Date.now(),
        };
        saveLyricCache();
        return {
          ok: true,
          src: fetched.src,
          lines: fetched.lines,
          ...(fetched.refDuration ? { refDuration: fetched.refDuration } : {}),
        };
      }
    } catch {
      /* 网络/接口异常按无歌词返回 */
    }
    return { ok: false, lines: [] };
  })().finally(() => lyricInflight.delete(key));
  lyricInflight.set(key, task);
  return task;
}

/* ---------------- 唱音注音 / 歌词偏移 ---------------- */

async function furiganaFor(title: string, duration?: number): Promise<{ ok: boolean; lines: FuriganaSeg[][] }> {
  const lyrics = await readLyrics(title, duration);
  if (!lyrics.lines.length) return { ok: false, lines: [] };
  return { ok: true, lines: annotateWithSung(title, lyrics.lines.map((l) => l.text), sungSongs) };
}

let timingStore: Record<string, any> = readJson(KEYS.timing, {});

function sanitizeTiming(value: unknown): any {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const o = value as Record<string, unknown>;
  const out: any = {};
  const offset = Number(o.offset);
  if (Number.isFinite(offset)) out.offset = offset;
  const scale = Number(o.scale);
  if (Number.isFinite(scale) && scale > 0.1 && scale < 10) out.scale = scale;
  if (Array.isArray(o.anchors)) {
    out.anchors = o.anchors
      .map((x) => ({ l: Number((x as any)?.l), a: Number((x as any)?.a) }))
      .filter((x: any) => Number.isFinite(x.l) && Number.isFinite(x.a))
      .sort((x: any, y: any) => x.l - y.l)
      .slice(0, 500);
  }
  if (o.mode === 'identity' || o.mode === 'duration' || o.mode === 'manual' || o.mode === 'anchors') out.mode = o.mode;
  if (out.offset === undefined && out.scale === undefined && !out.anchors?.length) {
    out.offset = 0;
    out.scale = 1;
  }
  return out;
}

function readTiming(key: string): any {
  if (!key) return null;
  return timingStore[key] ?? null;
}

function saveTiming(key: string, timing: unknown): { ok: boolean; timing?: any; error?: string } {
  if (!key || key.length > 400) return { ok: false, error: 'bad key' };
  if (timing == null) {
    delete timingStore[key];
  } else {
    const clean = sanitizeTiming(timing);
    if (!clean) return { ok: false, error: 'bad timing' };
    timingStore[key] = clean;
  }
  writeJson(KEYS.timing, timingStore);
  return { ok: true, timing: timing == null ? null : timingStore[key] };
}

/* ---------------- 版本/诊断 ---------------- */

function aboutInfo(): Record<string, unknown> {
  return {
    product: 'Yorushika Player',
    author: '时雨丸子',
    license: 'GPL-3.0-only',
    version: MOBILE_VERSION,
    display: `v${MOBILE_VERSION} · Android`,
    buildDate: MOBILE_BUILD_DATE,
    buildTime: '',
    buildId: 'android-0.1.0',
    electron: '',
    platform: 'android',
  };
}

function versionText(): string {
  return `v${MOBILE_VERSION} · Android`;
}

function diagnostics(): Record<string, unknown> {
  return {
    generatedAt: new Date().toISOString(),
    platform: 'android',
    arch: 'arm64',
    app: aboutInfo(),
    library: {
      matched: Object.keys(library.map).length,
      files: library.files.length,
      unmatched: library.unmatched.length,
      imported: library.imported.length,
    },
    prefs,
    state: { schemaVersion: state.schemaVersion, volume: state.volume, mode: state.mode, position: state.position },
    logTail: [],
  };
}

/* ---------------- 路由 ---------------- */

interface ApiResult {
  status: number;
  kind: 'json' | 'text';
  data: unknown;
}

const json = (data: unknown, status = 200): ApiResult => ({ status, kind: 'json', data });
const text = (data: string, status = 200): ApiResult => ({ status, kind: 'text', data });

function bodyObject(body: unknown): Record<string, any> {
  if (body && typeof body === 'object' && !(body instanceof Blob) && !(body instanceof ArrayBuffer)) return body as Record<string, any>;
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return {};
}

const BILI_OFFLINE = 'Android 版第一版暂未支持 B 站在线音源/账号';

export async function handleApi(method: string, rawUrl: string, rawBody: unknown): Promise<ApiResult> {
  const u = new URL(rawUrl, 'https://localhost');
  const p = u.pathname;
  const q = u.searchParams;
  const body = bodyObject(rawBody);
  const m = String(method || 'GET').toUpperCase();

  if (p === '/api/version') return text(versionText());
  if (p === '/api/about') return json(aboutInfo());
  if (p === '/api/library') return json(getSnapshot());
  if (p === '/api/state') {
    if (m === 'POST') return json(patchState(body));
    return json(state);
  }
  if (p === '/api/prefs') {
    if (m === 'POST') return json(patchPrefs(body));
    return json(prefs);
  }
  if (p === '/api/has') {
    const title = q.get('title') ?? '';
    const file = getAudioPath(title);
    return json(file ? { exists: true, path: file } : { exists: false });
  }
  if (p === '/api/match') {
    const r = matcher.matchName(q.get('name') ?? '', q.get('relpath') ?? '');
    return json({ ok: true, ...r });
  }
  if (p === '/api/map') {
    const r = setMap(q.get('path') ?? '', q.get('title') ?? '');
    return json(r, r.ok ? 200 : 400);
  }
  if (p === '/api/import-paths') {
    if (m !== 'POST') return text('method not allowed', 405);
    const paths = Array.isArray(body.paths) ? body.paths.filter((x: unknown): x is string => typeof x === 'string') : [];
    return json({ ...getSnapshot(), added: importPaths(paths) });
  }
  if (p === '/api/scan') return json(getSnapshot());
  if (p === '/api/import') return json({ ok: false, error: 'Android 版请使用系统文件选择器导入文件' }, 400);
  if (p === '/api/pick-files') return json({ cancelled: true });
  if (p === '/api/pick-folder') return json({});
  if (p === '/api/lyrics') {
    const title = q.get('title') ?? '';
    const duration = Number(q.get('duration') ?? '0');
    const hint = Number(q.get('hint') ?? '0');
    return json(await readLyrics(title, duration > 0 ? duration : undefined, hint > 0 ? hint : undefined));
  }
  if (p === '/api/furigana') {
    const title = q.get('title') ?? '';
    const duration = Number(q.get('duration') ?? '0');
    return json(await furiganaFor(title, duration > 0 ? duration : undefined));
  }
  if (p === '/api/lyric-timing') {
    if (m === 'POST') return json(saveTiming(String(body.key ?? ''), body.timing ?? null));
    return json({ timing: readTiming(q.get('key') ?? '') });
  }
  if (p === '/api/lives') return json(livesJson);
  if (p === '/api/diagnostics') return json(diagnostics());
  if (p === '/api/update/check') return json({ ok: false, currentVersion: MOBILE_VERSION, error: 'android-unsupported' });
  if (p === '/api/caption') return json({ ok: true });
  if (p === '/api/fullscreen') return json({ fullscreen: true, host: true });
  if (p === '/api/ping') return text('pong');
  if (p === '/api/ready') return text('ok');

  if (p === '/api/bili/status') return json({ account: { loggedIn: false }, cache: { count: 0, bytes: 0 } });
  if (p === '/api/bili/login') return json({ ok: false, error: BILI_OFFLINE });
  if (p === '/api/bili/logout' || p === '/api/bili/cache') return json({ account: { loggedIn: false }, cache: { count: 0, bytes: 0 } });
  if (p === '/api/bili/resolve') return json({ ok: false, error: BILI_OFFLINE });
  if (p === '/api/bili/candidates') return json({ ok: false, candidates: [], error: BILI_OFFLINE });
  if (p === '/api/bili-audio') return text('not found', 404);

  if (p === '/api/cd/status') return json({ ok: false, drives: [], disc: null, error: 'Android 版不支持 CD' });
  if (p.startsWith('/api/cd/')) return json({ ok: false, error: 'Android 版不支持 CD' });

  return json({ ok: false, error: 'not found' }, 404);
}

export function installMobileFetch(): void {
  const originalFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    try {
      const raw = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const target = new URL(raw, window.location.href);
      if (target.origin === window.location.origin && (target.pathname === '/api' || target.pathname.startsWith('/api/'))) {
        const requestMethod =
          init?.method || (typeof input === 'object' && 'method' in input ? (input as Request).method : 'GET');
        const result = await handleApi(requestMethod, target.pathname + target.search, init?.body);
        if (result.kind === 'text') {
          return new Response(String(result.data ?? ''), {
            status: result.status,
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
          });
        }
        return new Response(JSON.stringify(result.data ?? null), {
          status: result.status,
          headers: { 'Content-Type': 'application/json;charset=utf-8' },
        });
      }
    } catch {
      return new Response(JSON.stringify({ ok: false, error: 'mobile-api-error' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json;charset=utf-8' },
      });
    }
    return originalFetch(input as any, init);
  };
}
