/** 歌词时间轴的小型持久化仓库：按音源 key 保存偏移、缩放与锚点，按 mtime 缓存。 */
import fs from 'node:fs';
import path from 'node:path';

export interface LyricTimingData {
  offset?: number;
  scale?: number;
  anchors?: Array<{ l: number; a: number }>;
  mode?: string;
}

export function sanitizeTiming(value: unknown): LyricTimingData | null {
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

export class LyricTimingStore {
  private cache: { mtimeMs: number; data: Record<string, LyricTimingData> } | null = null;

  constructor(private readonly file: string) {}

  private readStore(): Record<string, LyricTimingData> {
    try {
      const st = fs.statSync(this.file);
      if (this.cache && this.cache.mtimeMs === st.mtimeMs) return this.cache.data;
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
      const data = j && typeof j === 'object' && !Array.isArray(j) ? (j as Record<string, LyricTimingData>) : {};
      this.cache = { mtimeMs: st.mtimeMs, data };
      return data;
    } catch {
      this.cache = null;
      return {};
    }
  }

  read(key: string): LyricTimingData | null {
    if (!key) return null;
    return this.readStore()[key] ?? null;
  }

  save(key: string, timing: unknown): { ok: boolean; timing?: LyricTimingData | null; error?: string } {
    if (!key || key.length > 400) return { ok: false, error: 'bad key' };
    const store = this.readStore();
    if (timing == null) {
      delete store[key];
      timing = null;
    } else {
      const clean = sanitizeTiming(timing);
      if (!clean) return { ok: false, error: 'bad timing' };
      store[key] = clean;
    }
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(store, null, 2), 'utf8');
      this.cache = null;
    } catch (e) {
      return { ok: false, error: (e as Error).message };
    }
    return { ok: true, timing: timing == null ? null : store[key] };
  }
}
