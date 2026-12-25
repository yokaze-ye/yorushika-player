export function normKey(value: string): string {
  return String(value).normalize('NFKC').toLowerCase().replace(/[\s\u3000]/g, '');
}

/** 歌词搜索用标题键：在 normKey 基础上忽略标点/符号，避免标点差异导致找不到同名歌。 */
export function lyricTitleKey(value: string): string {
  return normKey(value).replace(/[\p{P}\p{S}]/gu, '');
}

/** 本地文件时长与网易云参考时长是否属于同一版本。允许几秒误差（静音、编码延迟），但拒绝同名错歌。 */
export function durationMatches(durationSec: number, refSec: number): boolean {
  const d = Number(durationSec);
  const r = Number(refSec);
  if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(r) || r <= 0) return false;
  const tolerance = Math.max(5, Math.min(20, r * 0.05));
  return Math.abs(d - r) <= tolerance;
}

/** 网易云对无歌词纯音乐/伴奏偶尔返回一行占位文字，不应把它当歌词显示。 */
export function isInstrumentalNotice(lines: Array<{ text: string }>): boolean {
  if (!lines.length || lines.length > 3) return false;
  return /没有填词|没有歌词|暂无歌词|純音樂|纯音乐|instrumental|no lyrics/i.test(lines.map((l) => l.text).join(' '));
}

export function isCredit(text: string): boolean {
  return /^(作词|作曲|编曲|制作人|混音|母带|录音|和声|吉他|贝斯|鼓|弦乐|Lyricist|Composer|Arranger|Producer|Mixed|Mastered)\s*[:：]/i.test(
    text,
  );
}

/** 解析 LRC：[mm:ss.xx]歌词，一行多个时间戳会拆成多行 */
export function parseLrc(lrc: string): Array<{ t: number; text: string }> {
  const out: Array<{ t: number; text: string }> = [];
  for (const raw of lrc.split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line) continue;
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const text = line.replace(/\[[^\]]*\]/g, '').trim();
    if (!text || isCredit(text) || /^[.…・。\s]+$/.test(text)) continue;
    for (const m of stamps) {
      const t = parseInt(m[1], 10) * 60 + parseFloat(m[2]);
      out.push({ t, text });
    }
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}

export interface TimedWord {
  t: number;
  /** 结束时间（秒）；来源没有提供结尾时缺失，不按字数均摊 */
  end?: number;
  text: string;
}

/**
 * 解析 Enhanced LRC（A2）的行内字/词时间：
 *   [00:12.00]<00:12.00>あ<00:12.30>い<00:12.60>う
 * 最后一个字没有结束标记时保持 undefined（由播放器末尾高亮），不伪造结尾。
 * 没有行内时间标签的行直接忽略，交给普通 parseLrc 做行级回退。
 */
export function parseEnhancedLrc(lrc: string): Array<{ t: number; text: string; words: TimedWord[] }> {
  const out: Array<{ t: number; text: string; words: TimedWord[] }> = [];
  for (const raw of String(lrc || '').split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line) continue;
    const lineTag = /^\[(\d{1,3}):(\d{1,2}(?:\.\d+)?)\]/.exec(line);
    if (!lineTag) continue;
    const lineT = parseInt(lineTag[1], 10) * 60 + parseFloat(lineTag[2]);
    const rest = line.slice(lineTag[0].length);
    const tags = [...rest.matchAll(/<(\d{1,3}):(\d{1,2}(?:\.\d+)?)>/g)];
    if (!tags.length) continue;
    const words: TimedWord[] = [];
    const prefix = rest.slice(0, tags[0].index).trim();
    if (prefix) words.push({ t: lineT, text: prefix });
    for (let i = 0; i < tags.length; i++) {
      const m = tags[i];
      const start = parseInt(m[1], 10) * 60 + parseFloat(m[2]);
      const text = rest.slice((m.index ?? 0) + m[0].length, tags[i + 1]?.index ?? rest.length);
      if (!text.trim()) continue;
      const next = tags[i + 1];
      const end = next ? parseInt(next[1], 10) * 60 + parseFloat(next[2]) : undefined;
      words.push({ t: start, ...(end !== undefined && end > start ? { end } : {}), text });
    }
    const text = words.map((w) => w.text).join('').replace(/\s+/g, ' ').trim();
    if (!text || isCredit(text) || /^[.…・。\s]+$/.test(text)) continue;
    if (words.filter((w) => w.text.trim()).length < 2) continue;
    out.push({ t: lineT, text, words });
  }
  return out.sort((a, b) => a.t - b.t);
}
