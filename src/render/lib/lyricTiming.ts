/**
 * 歌词时间轴适配（LYRIC TIMING）
 * Copyright (c) 2026 时雨丸子 · SPDX-License-Identifier: GPL-3.0-only
 *
 * 歌词的原始时间戳来自录音室版本（LRC）。同一个「歌词时间戳」在本地文件、
 * B 站在线音源、CD/现场录音上的真实播放位置并不相同。这里用一层纯函数把
 * 「歌词时间」映射成「当前音频时间」：
 *
 *   - 默认恒等：audio = lyric
 *   - 线性适配：audio = lyric * scale + offset
 *   - 分段锚点：anchors = [{ l: 歌词时间, a: 音频时间 }, ...] 按 l 升序，
 *     相邻锚点之间线性插值、两端外推。CD/现场录音的逐段对齐（DTW / 人声吸附 /
 *     人工微调）以后只要产出 anchors 就能直接复用整条歌词渲染链路。
 *
 * 这层不依赖 Vue/DOM，主进程或以后的 CD 匹配器同样可以使用（算法一致）。
 */
export interface LyricAnchor {
  /** 歌词原始时间（秒） */
  l: number;
  /** 当前音频里的时间（秒） */
  a: number;
}

export interface LyricTiming {
  /** 整体平移（秒）：正数表示歌词延后出现 / 音频提前 */
  offset?: number;
  /** 时间缩放（默认 1），audio = lyric * scale + offset */
  scale?: number;
  /** 分段锚点（优先于 scale/offset） */
  anchors?: LyricAnchor[];
  /** 来源：恒等 / 按时长自动适配 / 手动微调 / 分段对齐（CD） */
  mode?: 'identity' | 'duration' | 'manual' | 'anchors';
}

export const IDENTITY_TIMING: LyricTiming = { offset: 0, scale: 1, mode: 'identity' };

export function normalizeTiming(input?: LyricTiming | null): LyricTiming {
  if (!input || typeof input !== 'object') return { ...IDENTITY_TIMING };
  const out: LyricTiming = {};
  const off = Number(input.offset);
  if (Number.isFinite(off)) out.offset = off;
  const sc = Number(input.scale);
  if (Number.isFinite(sc) && sc > 0.1 && sc < 10) out.scale = sc;
  if (Array.isArray(input.anchors)) {
    out.anchors = input.anchors
      .map((x) => ({ l: Number(x?.l), a: Number(x?.a) }))
      .filter((x) => Number.isFinite(x.l) && Number.isFinite(x.a))
      .sort((x, y) => x.l - y.l)
      .slice(0, 500);
  }
  if (input.mode) out.mode = input.mode;
  if (out.offset === undefined && out.scale === undefined && !out.anchors?.length) {
    out.offset = 0;
    out.scale = 1;
  }
  return out;
}

/** 把歌词时间（秒）映射到当前音频时间（秒） */
export function mapLyricTime(lyricTime: number, timing?: LyricTiming | null): number {
  const t = Number(lyricTime) || 0;
  const offset = Number.isFinite(timing?.offset) ? (timing as LyricTiming).offset! : 0;
  const anchors = timing?.anchors;
  if (anchors && anchors.length >= 2) {
    const a0 = anchors[0];
    if (t <= a0.l) return a0.a + (t - a0.l) + offset;
    for (let i = 1; i < anchors.length; i++) {
      const a1 = anchors[i];
      if (t <= a1.l) {
        const p0 = anchors[i - 1];
        const span = a1.l - p0.l;
        if (span <= 0) return a1.a + offset;
        return p0.a + ((t - p0.l) * (a1.a - p0.a)) / span + offset;
      }
    }
    const last = anchors[anchors.length - 1];
    return last.a + (t - last.l) + offset;
  }
  const scale = Number.isFinite(timing?.scale) && (timing as LyricTiming).scale! > 0 ? timing!.scale! : 1;
  return t * scale + offset;
}

/**
 * 由「录音室参考时长」和「当前音频时长」给出初始适配：
 *  - 两者相差很小（< 0.5%）或超出合理比例时，保持恒等，不瞎缩放；
 *  - 否则按总时长比例线性缩放，作为在线音源/整段录音的起点，用户仍可手动微调。
 * 说明：整段线性缩放只能补偿「整体变速」或大致比例；带讲话/安可/剪辑的现场录音
 * 需要以后由 CD 匹配器提供 anchors。
 */
export function autoTimingForDuration(
  refDuration: number | undefined | null,
  audioDuration: number | undefined | null,
): LyricTiming {
  const ref = Number(refDuration) || 0;
  const cur = Number(audioDuration) || 0;
  if (ref < 30 || cur < 30) return { ...IDENTITY_TIMING };
  const ratio = cur / ref;
  if (!Number.isFinite(ratio) || ratio < 0.75 || ratio > 1.35) return { ...IDENTITY_TIMING };
  if (Math.abs(ratio - 1) < 0.005) return { ...IDENTITY_TIMING };
  return { offset: 0, scale: Math.round(ratio * 10000) / 10000, mode: 'duration' };
}

/** 给界面展示用的偏移文本 */
export function formatOffset(offset: number | undefined): string {
  const o = Number(offset) || 0;
  const r = Math.round(o * 10) / 10;
  return `${r >= 0 ? '+' : ''}${r.toFixed(1)}s`;
}

/**
 * 在两次真实音频 timeupdate 之间做短时外推，让高亮按帧推进而不是每 ~250ms 跳一下。
 * 每次 timeupdate/seek/暂停都会重置 anchor；最多外推 maxExtrapolationMs，避免后台节流后跑飞。
 */
export function estimatePlaybackTime(
  anchor: { position: number; at: number; playing: boolean; rate?: number; duration?: number },
  now: number,
  maxExtrapolationMs = 1200,
): number {
  const pos = Number.isFinite(anchor.position) ? Math.max(0, anchor.position) : 0;
  if (!anchor.playing) return pos;
  const elapsed = Math.max(0, Math.min(maxExtrapolationMs, Number(now) - Number(anchor.at)));
  const rate = Number.isFinite(anchor.rate) && anchor.rate! > 0 ? anchor.rate! : 1;
  let out = pos + (elapsed / 1000) * rate;
  if (Number.isFinite(anchor.duration) && anchor.duration! > 0) out = Math.min(out, anchor.duration!);
  return out;
}

/** 按 LRC 起点时间（秒）二分查找当前高亮行；越过最后一项仍返回最后一行。 */
export function findActiveLyricIndex(lines: ReadonlyArray<{ t: number }>, audioTime: number): number {
  let lo = 0;
  let hi = lines.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= audioTime) {
      idx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return idx;
}
