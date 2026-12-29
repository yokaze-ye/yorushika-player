import type {
  AboutInfo,
  BiliCandidatesResult,
  BiliLoginResult,
  BiliResolveResult,
  BiliStatus,
  CdRipResult,
  CdMciStatus,
  CdStreamOpenResult,
  CdStreamStatus,
  CdStatusResult,
  LibrarySnapshot,
  Live,
} from './types';
import type { LyricTiming } from './lyricTiming';
import { t } from './i18n';
import type { UpdateCheckResult } from '../../common/update';
import type { LyricWord } from '../../common/lyrics';
import { apiBase, apiUrl as url, getJson, getText } from './http';

export { apiBase };

export interface LyricLine {
  t: number;
  text: string;
  tr?: string;
  /** 逐字/逐词时间轴；缺失时按行高亮 */
  words?: LyricWord[];
}

export interface FuriganaSeg {
  s: string;
  r?: string;
}

export const api = {
  library(): Promise<LibrarySnapshot> {
    return getJson<LibrarySnapshot>('/api/library');
  },

  async has(title: string): Promise<string | null> {
    try {
      const r = await getJson<{ exists: boolean; path?: string }>(`/api/has?title=${encodeURIComponent(title)}`);
      return r.exists ? (r.path ?? 'local') : null;
    } catch {
      return null;
    }
  },

  audioUrl(title: string): string {
    if (window.yoru?.audioUrl) return window.yoru.audioUrl(title);
    return url(`/api/audio?title=${encodeURIComponent(title)}`);
  },

  async about(): Promise<AboutInfo | null> {
    try {
      return await getJson<AboutInfo>('/api/about');
    } catch {
      return null;
    }
  },

  version(): Promise<string> {
    return getText('/api/version');
  },

  async lyrics(
    title: string,
    duration?: number,
    hintDuration?: number,
  ): Promise<{ ok: boolean; lines: LyricLine[]; refDuration?: number }> {
    try {
      const d = duration && duration > 0 ? `&duration=${encodeURIComponent(duration.toFixed(2))}` : '';
      const hint = hintDuration && hintDuration > 0 ? `&hint=${encodeURIComponent(hintDuration.toFixed(1))}` : '';
      return await getJson<{ ok: boolean; lines: LyricLine[]; refDuration?: number }>(
        `/api/lyrics?title=${encodeURIComponent(title)}${d}${hint}`,
      );
    } catch {
      return { ok: false, lines: [] };
    }
  },

  async lyricTiming(key: string): Promise<LyricTiming | null> {
    if (!key) return null;
    try {
      const r = await getJson<{ timing: LyricTiming | null }>(`/api/lyric-timing?key=${encodeURIComponent(key)}`);
      return r.timing ?? null;
    } catch {
      return null;
    }
  },

  async saveLyricTiming(key: string, timing: LyricTiming | null): Promise<void> {
    if (!key) return;
    try {
      await fetch(url('/api/lyric-timing'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key, timing }),
      });
    } catch {
      /* 保存失败不阻塞播放 */
    }
  },

  async cdStatus(): Promise<CdStatusResult> {
    try {
      return await getJson<CdStatusResult>('/api/cd/status');
    } catch {
      return { ok: false, drives: [], disc: null };
    }
  },

  async cdRip(track: number): Promise<CdRipResult> {
    try {
      const res = await fetch(url('/api/cd/rip'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ track }),
      });
      return (await res.json()) as CdRipResult;
    } catch {
      return { ok: false, error: t('cd.ripFail') };
    }
  },

  cdAudioUrl(discId: string, track: number): string {
    return url(`/api/cd-audio?disc=${encodeURIComponent(discId)}&track=${encodeURIComponent(String(track))}`);
  },

  async cdStreamOpen(discId: string, track: number): Promise<CdStreamOpenResult> {
    try {
      const res = await fetch(url('/api/cd/stream/open'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discId, track }),
      });
      return (await res.json()) as CdStreamOpenResult;
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
  },

  async cdStreamClose(): Promise<void> {
    try {
      await fetch(url('/api/cd/stream/close'), { method: 'POST' });
    } catch {
      /* 关闭失败不影响切歌 */
    }
  },

  async cdStreamStatus(): Promise<CdStreamStatus> {
    try {
      return (await (await fetch(url('/api/cd/stream/status'))).json()) as CdStreamStatus;
    } catch {
      return { ok: false, open: false };
    }
  },

  cdStreamUrl(id: string): string {
    return url(`/api/cd-stream?id=${encodeURIComponent(id)}`);
  },

  async cdMciStatus(): Promise<CdMciStatus> {
    try {
      return (await (await fetch(url('/api/cd/mci/status'))).json()) as CdMciStatus;
    } catch {
      return { ok: false, opened: false, playing: false, paused: false, ended: false, track: 0, positionMs: 0, durationMs: 0 };
    }
  },

  async cdMciPost(action: 'play' | 'pause' | 'resume' | 'seek' | 'stop', body: Record<string, number> = {}): Promise<CdMciStatus> {
    try {
      const res = await fetch(url('/api/cd/mci/' + action), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return (await res.json()) as CdMciStatus;
    } catch {
      return { ok: false, opened: false, playing: false, paused: false, ended: false, track: 0, positionMs: 0, durationMs: 0, error: t('api.networkError') };
    }
  },

  async cdOpenRipDir(discId = ''): Promise<{ ok: boolean; path?: string; error?: string }> {
    try {
      const res = await fetch(url('/api/cd/open-rip-dir'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ discId }),
      });
      return (await res.json()) as { ok: boolean; path?: string; error?: string };
    } catch {
      return { ok: false, error: t('api.networkError') };
    }
  },

  async furigana(title: string, duration?: number): Promise<{ ok: boolean; lines: FuriganaSeg[][] }> {
    try {
      const d = duration && duration > 0 ? `&duration=${encodeURIComponent(duration.toFixed(2))}` : '';
      return await getJson<{ ok: boolean; lines: FuriganaSeg[][] }>(
        `/api/furigana?title=${encodeURIComponent(title)}${d}`,
      );
    } catch {
      return { ok: false, lines: [] };
    }
  },

  async lives(): Promise<{ uploader?: { name: string; mid: number }; lives: Live[] }> {
    try {
      const r = await getJson<{ uploader?: { name: string; mid: number }; lives?: Live[] }>('/api/lives');
      return { uploader: r.uploader, lives: r.lives ?? [] };
    } catch {
      return { lives: [] };
    }
  },

  async saveState(partial: {
    volume?: number;
    lastTitle?: string;
    position?: number;
    mode?: 0 | 1 | 2;
    queue?: string[];
  }): Promise<void> {
    try {
      await fetch(url('/api/state'), { method: 'POST', body: JSON.stringify(partial) });
    } catch {
      /* 状态保存失败不影响播放 */
    }
  },

  async loadState(): Promise<{
    volume?: number;
    lastTitle?: string;
    position?: number;
    mode?: 0 | 1 | 2;
    queue?: string[];
  }> {
    try {
      return await getJson<{
        volume?: number;
        lastTitle?: string;
        position?: number;
        mode?: 0 | 1 | 2;
        queue?: string[];
      }>('/api/state');
    } catch {
      return {};
    }
  },

  async diagnostics(): Promise<Record<string, unknown> | null> {
    try {
      return await getJson<Record<string, unknown>>('/api/diagnostics');
    } catch {
      return null;
    }
  },

  async checkUpdate(): Promise<UpdateCheckResult> {
    try {
      return await getJson<UpdateCheckResult>('/api/update/check');
    } catch {
      return { ok: false, error: 'network-error' };
    }
  },

  async caption(color: string | null, ms = 0): Promise<void> {
    try {
      await fetch(url('/api/caption'), { method: 'POST', body: JSON.stringify({ color, ms }) });
    } catch {
      /* 忽略 */
    }
  },

  async scan(path: string): Promise<LibrarySnapshot> {
    const res = await fetch(url('/api/scan'), { method: 'POST', body: JSON.stringify({ path }) });
    if (!res.ok) throw new Error('scan failed');
    return (await res.json()) as LibrarySnapshot;
  },

  async match(name: string, relpath = ''): Promise<{ title: string | null; score: number; candidates: string[] }> {
    return getJson(`/api/match?name=${encodeURIComponent(name)}&relpath=${encodeURIComponent(relpath)}`);
  },

  /** 上传一个音频文件到曲库（拖入 / 选择文件） */
  async importFile(
    file: File,
    relpath = '',
  ): Promise<{ ok: boolean; matched?: boolean; title?: string; name?: string; path?: string; candidates?: string[] }> {
    const res = await fetch(
      url(`/api/import?name=${encodeURIComponent(file.name)}&relpath=${encodeURIComponent(relpath)}`),
      { method: 'POST', body: file },
    );
    return (await res.json()) as { ok: boolean; matched?: boolean; title?: string; name?: string; path?: string; candidates?: string[] };
  },

  /** 按真实磁盘路径导入（拖入 / 选择文件后走这条，只传路径不走大文件流） */
  async importPaths(paths: string[]): Promise<LibrarySnapshot | null> {
    try {
      const res = await fetch(url('/api/import-paths'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paths }),
      });
      if (!res.ok) return null;
      return (await res.json()) as LibrarySnapshot;
    } catch {
      return null;
    }
  },

  /** 打开系统文件选择器（走 preload 直连 IPC，比 HTTP 稳），选中后按路径导入 */
  async pickFiles(): Promise<LibrarySnapshot | null> {
    try {
      const r = await window.yoru?.call<string[]>('dialog.pickFiles');
      const paths = r?.ok && Array.isArray(r.data) ? r.data : [];
      if (!paths.length) return null;
      return await this.importPaths(paths);
    } catch {
      return null;
    }
  },

  /** 打开系统目录选择器，返回目录路径（同样走 preload 直连） */
  async pickFolder(): Promise<string | null> {
    try {
      const r = await window.yoru?.call<string>('dialog.pickFolder');
      return r?.ok && typeof r.data === 'string' ? r.data : null;
    } catch {
      return null;
    }
  },
  /* ---------------- B 站音源 / 账号 ---------------- */
  async biliStatus(): Promise<BiliStatus> {
    try {
      return await getJson<BiliStatus>('/api/bili/status');
    } catch {
      return { account: { loggedIn: false }, cache: { count: 0, bytes: 0 } };
    }
  },

  async biliLogin(): Promise<BiliLoginResult> {
    const res = await fetch('/api/bili/login', { method: 'POST' });
    if (!res.ok) return { ok: false, error: t('api.loginUnavailable') };
    return (await res.json()) as BiliLoginResult;
  },

  async biliLogout(): Promise<BiliStatus> {
    const res = await fetch('/api/bili/logout', { method: 'POST' });
    if (!res.ok) return { account: { loggedIn: false }, cache: { count: 0, bytes: 0 } };
    return (await res.json()) as BiliStatus;
  },

  async biliResolve(title: string, bvid?: string): Promise<BiliResolveResult> {
    try {
      const res = await fetch('/api/bili/resolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, bvid }),
      });
      if (!res.ok) return { ok: false, error: t('api.onlineServiceUnavailable') };
      return (await res.json()) as BiliResolveResult;
    } catch {
      return { ok: false, error: t('api.networkError') };
    }
  },

  async biliCandidates(title: string): Promise<BiliCandidatesResult> {
    try {
      return await getJson<BiliCandidatesResult>(`/api/bili/candidates?title=${encodeURIComponent(title)}`);
    } catch {
      return { ok: false, candidates: [], error: t('api.networkError') };
    }
  },

  async biliClearCache(): Promise<BiliStatus> {
    const res = await fetch('/api/bili/cache', { method: 'DELETE' });
    if (!res.ok) return { account: { loggedIn: false }, cache: { count: 0, bytes: 0 } };
    return (await res.json()) as BiliStatus;
  },

  biliAudioUrl(title: string, version = ''): string {
    // version 用 bvid 做缓存键：同一首歌换在线来源时 URL 变化，audio 元素才会重新加载新音频
    return url(`/api/bili-audio?title=${encodeURIComponent(title)}${version ? `&v=${encodeURIComponent(version)}` : ''}`);
  },
};
