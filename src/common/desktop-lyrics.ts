/** 桌面歌词窗口与主渲染层之间的最小共享类型（不含任何 Node/Electron 依赖）。 */

export interface DesktopLyricsWord {
  t: number;
  e: number;
  text: string;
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
  lines: DesktopLyricsLine[];
  timing?: DesktopLyricsTiming;
  online?: boolean;
  sourceKey?: string;
  updatedAt?: number;
}

export interface DesktopLyricsState {
  visible: boolean;
  locked: boolean;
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
    updatedAt: finiteNumber(p.updatedAt, Date.now()),
  };
  const duration = Number(p.duration);
  if (Number.isFinite(duration) && duration > 0) payload.duration = duration;
  if (timing) payload.timing = timing;
  if (p.online) payload.online = true;
  if (typeof p.sourceKey === 'string') payload.sourceKey = clip(p.sourceKey, 500);
  return payload;
}
