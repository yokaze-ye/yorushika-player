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
