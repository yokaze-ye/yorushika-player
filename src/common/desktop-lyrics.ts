/** 桌面歌词窗口与主渲染层之间的最小共享类型（不含任何 Node/Electron 依赖）。 */

export interface DesktopLyricsWord {
  t: number;
  e: number;
  text: string;
}

export interface DesktopLyricsFuriganaSeg {
  s: string;
  r?: string;
}

export interface DesktopLyricsLine {
  t: number;
  text: string;
  tr?: string;
  words?: DesktopLyricsWord[];
}

export interface DesktopLyricsTiming {
  offset?: number;
  scale?: number;
  anchors?: Array<{ l: number; a: number }>;
  mode?: string;
}

export interface DesktopLyricsPayload {
  title: string;
  playing: boolean;
  currentTime: number;
  duration?: number;
  /** 当前播放顺序：0 顺序 / 1 随机 / 2 单曲循环。 */
  mode?: 0 | 1 | 2;
  /** 当前主音量（0..1），供桌面控制面板同步。 */
  volume?: number;
  /** 唱片页的学习模式（平假名标注）是否开启。 */
  study?: boolean;
  /** 与 lines 同下标的注音分段；仅在 study 开启时发送。 */
  furigana?: DesktopLyricsFuriganaSeg[][];
  lines: DesktopLyricsLine[];
  timing?: DesktopLyricsTiming;
  online?: boolean;
  sourceKey?: string;
  /** 歌词/时间轴内容的版本；播放进度刷新时保持不变，窗口据此避免每拍重建 DOM。 */
  revision: string;
  /** 当前界面语言，仅用于桌面歌词窗口自身的图标标签与空状态。 */
  lang?: 'zh' | 'en' | 'ja';
  updatedAt?: number;
}

export interface DesktopLyricsState {
  visible: boolean;
  locked: boolean;
  /** 当前已成功注册的锁定/解锁快捷键（人类可读）；不可用时省略。 */
  shortcut?: string;
}

/** 主播放页「词」按钮按累计点击次数对应的动作；不再要求快速连点。 */
export type DesktopLyricsClickAction = 'show' | 'lock' | 'hide';

export function desktopLyricsClickAction(sequence: number): DesktopLyricsClickAction | null {
  if (sequence === 1) return 'show';
  if (sequence === 2) return 'lock';
  if (sequence === 3) return 'hide';
  return null;
}

/** 桌面歌词控制面板发回主播放器的命令（只允许这些有限动作，不能调用任意原生能力）。 */
export type DesktopLyricsPlayerCommand =
  | { type: 'prev' | 'next' | 'togglePlay' | 'cycleMode' | 'toggleStudy' }
  | { type: 'setVolume'; value: number };

export function sanitizeDesktopLyricsCommand(raw: unknown): DesktopLyricsPlayerCommand | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const type = typeof p.type === 'string' ? p.type : '';
  if (
    type === 'prev' ||
    type === 'next' ||
    type === 'togglePlay' ||
    type === 'cycleMode' ||
    type === 'toggleStudy'
  ) {
    return { type };
  }
  if (type === 'setVolume') {
    const value = Number(p.value);
    if (!Number.isFinite(value)) return null;
    return { type, value: Math.max(0, Math.min(1, value)) };
  }
  return null;
}

export interface DesktopLyricsMove {
  dx: number;
  dy: number;
}

/** 桌面歌词拖动：只接受有限的小位移，主进程再把它应用到当前歌词窗口。 */
export function sanitizeDesktopLyricsMove(raw: unknown): DesktopLyricsMove | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const dx = Number(p.dx);
  const dy = Number(p.dy);
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
  const clamp = (n: number): number => Math.max(-500, Math.min(500, Math.round(n)));
  if (!dx && !dy) return null;
  return { dx: clamp(dx), dy: clamp(dy) };
}

function finiteNumber(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function clip(value: unknown, max: number): string {
  return String(value == null ? '' : value).slice(0, max);
}

/** 主进程转发前的防御性清洗：限制体积/字段，避免异常 payload 影响桌面歌词窗口。 */
export function sanitizeDesktopLyricsPayload(raw: unknown): DesktopLyricsPayload | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const rawLines = Array.isArray(p.lines) ? p.lines.slice(0, 600) : [];
  const lines: DesktopLyricsLine[] = [];
  for (const item of rawLines) {
    if (!item || typeof item !== 'object') continue;
    const l = item as Record<string, unknown>;
    const text = clip(l.text, 2000);
    if (!text) continue;
    const line: DesktopLyricsLine = { t: finiteNumber(l.t), text };
    if (l.tr) line.tr = clip(l.tr, 2000);
    if (Array.isArray(l.words)) {
      const words: DesktopLyricsWord[] = [];
      for (const w of l.words.slice(0, 1200)) {
        if (!w || typeof w !== 'object') continue;
        const ww = w as Record<string, unknown>;
        const wtext = clip(ww.text, 500);
        if (!wtext) continue;
        const t = finiteNumber(ww.t);
        const e = finiteNumber(ww.e);
        words.push({ t, e: e > t ? e : t, text: wtext });
      }
      if (words.length) line.words = words;
    }
    lines.push(line);
  }
  let timing: DesktopLyricsTiming | undefined;
  if (p.timing && typeof p.timing === 'object') {
    const t = p.timing as Record<string, unknown>;
    timing = {};
    if (Number.isFinite(Number(t.offset))) timing.offset = Number(t.offset);
    if (Number.isFinite(Number(t.scale)) && Number(t.scale) > 0.1 && Number(t.scale) < 10) timing.scale = Number(t.scale);
    if (Array.isArray(t.anchors)) {
      timing.anchors = t.anchors
        .slice(0, 500)
        .map((x) => ({ l: finiteNumber((x as Record<string, unknown>)?.l), a: finiteNumber((x as Record<string, unknown>)?.a) }))
        .filter((x) => Number.isFinite(x.l) && Number.isFinite(x.a));
    }
    if (typeof t.mode === 'string') timing.mode = clip(t.mode, 20);
  }
  const payload: DesktopLyricsPayload = {
    title: clip(p.title, 300),
    playing: !!p.playing,
    currentTime: Math.max(0, finiteNumber(p.currentTime)),
    lines,
    revision: clip(p.revision, 120),
    updatedAt: finiteNumber(p.updatedAt, Date.now()),
  };
  const duration = Number(p.duration);
  if (Number.isFinite(duration) && duration > 0) payload.duration = duration;
  if (p.mode === 0 || p.mode === 1 || p.mode === 2) payload.mode = p.mode;
  const volume = Number(p.volume);
  if (Number.isFinite(volume)) payload.volume = Math.max(0, Math.min(1, volume));
  if (timing) payload.timing = timing;
  if (p.study) payload.study = true;
  if (Array.isArray(p.furigana)) {
    const furigana: DesktopLyricsFuriganaSeg[][] = [];
    for (const rawLine of p.furigana.slice(0, 600)) {
      if (!Array.isArray(rawLine)) {
        furigana.push([]);
        continue;
      }
      const segs: DesktopLyricsFuriganaSeg[] = [];
      for (const rawSeg of rawLine.slice(0, 2000)) {
        if (!rawSeg || typeof rawSeg !== 'object') continue;
        const seg = rawSeg as Record<string, unknown>;
        const s = clip(seg.s, 500);
        if (!s) continue;
        const item: DesktopLyricsFuriganaSeg = { s };
        if (typeof seg.r === 'string' && seg.r) item.r = clip(seg.r, 500);
        segs.push(item);
      }
      furigana.push(segs);
    }
    payload.furigana = furigana;
  }
  if (p.online) payload.online = true;
  if (typeof p.sourceKey === 'string') payload.sourceKey = clip(p.sourceKey, 500);
  if (p.lang === 'zh' || p.lang === 'en' || p.lang === 'ja') payload.lang = p.lang;
  return payload;
}
