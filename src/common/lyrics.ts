export interface LyricWord {
  /** 开始时间（秒） */
  t: number;
  /** 结束时间（秒） */
  e: number;
  text: string;
}

export interface LyricLineData {
  t: number;
  text: string;
  tr?: string;
  /** 逐字/逐词时间轴；没有时按行高亮 */
  words?: LyricWord[];
}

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

function isOnlyDecor(text: string): boolean {
  return /^[.…・。\s]+$/.test(text);
}

function lineSeconds(min: string, sec: string): number {
  return parseInt(min, 10) * 60 + parseFloat(sec);
}

/** 清理逐字时间轴：保证每个词有合法的结束时间。 */
function fixWordEnds(line: LyricLineData, nextLineT?: number, fallbackEnd?: number): void {
  if (!line.words?.length) return;
  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i];
    const next = line.words[i + 1]?.t ?? nextLineT ?? fallbackEnd ?? w.t + 0.5;
    if (!(w.e > w.t)) w.e = next > w.t ? next : w.t + 0.5;
  }
}

function finalize(lines: LyricLineData[], endFallback: (line: LyricLineData) => number): LyricLineData[] {
  lines.sort((a, b) => a.t - b.t);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.words?.length) continue;
    const nextT = lines[i + 1]?.t;
    const fallback = endFallback(line);
    fixWordEnds(line, nextT, fallback);
    // 若下一行与当前行之间仍有词未结束，允许词尾落在下一行起点；但清掉不合法时间。
    line.words = line.words.filter((w) => w.text && Number.isFinite(w.t) && Number.isFinite(w.e) && w.e > w.t);
    if (!line.words.length) delete line.words;
  }
  return lines;
}

/**
 * 解析 LRC：
 * - 普通 `[mm:ss.xx]歌词` 行（一行多个时间戳会拆成多行）
 * - Enhanced LRC 行内逐字时间 `<mm:ss.xx>`，会额外生成 words
 */
export function parseLrc(lrc: string): LyricLineData[] {
  const out: LyricLineData[] = [];
  for (const raw of lrc.split('\n')) {
    const line = raw.replace(/\r$/, '').trim();
    if (!line) continue;
    const stamps = [...line.matchAll(/\[(\d{1,3}):(\d{1,2}(?:\.\d+)?)\]/g)];
    if (!stamps.length) continue;
    const textPart = line.replace(/\[[^\]]*\]/g, '');
    const inline = [...textPart.matchAll(/<(\d{1,3}):(\d{1,2}(?:\.\d+)?)>/g)];
    if (inline.length) {
      const words: LyricWord[] = [];
      let cursor = 0;
      let current = lineSeconds(stamps[0][1], stamps[0][2]);
      for (const m of inline) {
        const idx = m.index ?? 0;
        const chunk = textPart.slice(cursor, idx);
        const tagTime = lineSeconds(m[1], m[2]);
        if (chunk) words.push({ t: current, e: tagTime > current ? tagTime : current, text: chunk });
        current = tagTime;
        cursor = idx + m[0].length;
      }
      const tail = textPart.slice(cursor);
      if (tail) words.push({ t: current, e: 0, text: tail });
      if (words.length) {
        words[0].text = words[0].text.replace(/^\s+/, '');
        words[words.length - 1].text = words[words.length - 1].text.replace(/\s+$/, '');
      }
      const text = words.map((w) => w.text).join('').trim();
      if (!text || isCredit(text) || isOnlyDecor(text)) continue;
      const cleanWords = words.filter((w) => w.text);
      for (const s of stamps) {
        const t = lineSeconds(s[1], s[2]);
        const item: LyricLineData = { t, text };
        if (cleanWords.length) item.words = cleanWords.map((w) => ({ ...w }));
        out.push(item);
      }
      continue;
    }
    const text = textPart.trim();
    if (!text || isCredit(text) || isOnlyDecor(text)) continue;
    for (const m of stamps) {
      out.push({ t: lineSeconds(m[1], m[2]), text });
    }
  }
  return finalize(out, (line) => line.t + 0.5);
}

/**
 * 解析网易云 YRC 逐字歌词：
 *   [行开始毫秒,行时长毫秒](词开始毫秒,词时长毫秒,0)词...
 * 若某行没有词级标记，会退化为行级。
 */
export function parseYrc(text: string): LyricLineData[] {
  const out: LyricLineData[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const head = /^\[\s*(\d+)\s*,\s*(\d+)\s*\]\s*([\s\S]*)$/.exec(line);
    if (!head) continue;
    const lineStart = Number(head[1]) / 1000;
    const content = head[3];
    const words: LyricWord[] = [];
    let m: RegExpExecArray | null;
    const re = /\(\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*\d+\s*)?\)([^(]*)/g;
    let cursor = 0;
    while ((m = re.exec(content))) {
      if (m.index > cursor) {
        const extra = content.slice(cursor, m.index);
        if (extra) {
          if (words.length) words[words.length - 1].text += extra;
          else if (extra.trim()) words.push({ t: lineStart, e: 0, text: extra });
        }
      }
      const wt = Number(m[1]) / 1000;
      const dur = Number(m[2]) / 1000;
      if (m[3]) words.push({ t: wt, e: dur > 0 ? wt + dur : 0, text: m[3] });
      cursor = re.lastIndex;
    }
    if (cursor < content.length) {
      const extra = content.slice(cursor);
      if (extra) {
        if (words.length) words[words.length - 1].text += extra;
        else if (extra.trim()) words.push({ t: lineStart, e: 0, text: extra });
      }
    }
    if (words.length) {
      words[0].text = words[0].text.replace(/^\s+/, '');
      words[words.length - 1].text = words[words.length - 1].text.replace(/\s+$/, '');
    }
    const plain = words.length ? words.map((w) => w.text).join('') : content.replace(/\([^)]*\)/g, '');
    const textLine = plain.trim();
    if (!textLine || isCredit(textLine) || isOnlyDecor(textLine)) continue;
    const item: LyricLineData = { t: lineStart || words[0]?.t || 0, text: textLine };
    const clean = words.filter((w) => w.text);
    if (clean.length) item.words = clean;
    out.push(item);
  }
  return finalize(out, (line) => line.t + 0.5);
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function xmlAttr(attrs: string, name: string): string | undefined {
  const re = new RegExp(`(?:^|\\s)${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*=\\s*["']([^"']*)["']`);
  const m = re.exec(attrs);
  return m ? decodeXmlEntities(m[1]) : undefined;
}

function ttmlTime(value: string | undefined): number | null {
  if (!value) return null;
  const v = value.trim();
  if (!v) return null;
  let m: RegExpExecArray | null;
  m = /^(\d+(?:\.\d+)?)ms$/i.exec(v);
  if (m) return Number(m[1]) / 1000;
  m = /^(\d+(?:\.\d+)?)s$/i.exec(v);
  if (m) return Number(m[1]);
  if (v.includes(':')) {
    const parts = v.split(':').map(Number);
    if (parts.some((x) => !Number.isFinite(x))) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

interface TtmlSpan {
  role: string;
  lang: string;
  begin: number | null;
  end: number | null;
  text: string;
  noWord: boolean;
}

/**
 * 解析 AMLL / Apple 风格 TTML 逐字歌词。
 * 支持 <p begin/end>、<span begin/end>、ttm:role="x-translation" / x-roman / x-bg。
 * 只有行级时间的文件会退化为普通行；没有逐字 span 时不会生成 words。
 */
export function parseTtml(text: string): LyricLineData[] {
  const out: LyricLineData[] = [];
  const pRe = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let pm: RegExpExecArray | null;
  while ((pm = pRe.exec(text))) {
    const attrs = pm[1];
    const inner = pm[2];
    const pBegin = ttmlTime(xmlAttr(attrs, 'begin'));
    if (pBegin === null) continue;
    let translation = '';
    let translationLang = '';
    const stack: TtmlSpan[] = [];
    const parts: Array<{ t: number | null; e: number | null; text: string }> = [];
    let leading = '';
    const appendText = (raw: string): void => {
      if (!raw) return;
      const txt = decodeXmlEntities(raw);
      if (parts.length) parts[parts.length - 1].text += txt;
      else leading += txt;
    };
    const tokenRe = /<[^>]*>|[^<]+/g;
    let tm: RegExpExecArray | null;
    while ((tm = tokenRe.exec(inner))) {
      const token = tm[0];
      if (!token.startsWith('<')) {
        const top = stack[stack.length - 1];
        if (top) top.text += token;
        else appendText(token);
        continue;
      }
      if (/^<\s*\//.test(token)) {
        const tagName = /^<\s*\/\s*([a-zA-Z0-9:_-]+)/.exec(token)?.[1]?.toLowerCase();
        if (tagName !== 'span' || !stack.length) continue;
        const s = stack.pop()!;
        const txt = decodeXmlEntities(s.text);
        if (s.role === 'x-translation') {
          const isZh = /^zh/i.test(s.lang);
          if (!translation || (isZh && !/^zh/i.test(translationLang))) {
            translation = txt.trim();
            translationLang = s.lang;
          }
        } else if (s.role === 'x-roman' || s.role === 'x-bg' || s.noWord) {
          /* 不显示音译/背景人声 */
        } else if (s.begin !== null && s.end !== null && s.end > s.begin && txt) {
          parts.push({ t: s.begin, e: s.end, text: txt });
        } else if (txt) {
          if (stack.length) stack[stack.length - 1].text += txt;
          else appendText(txt);
        }
        continue;
      }
      const selfClosing = /\/\s*>$/.test(token);
      const tagName = /^<\s*([a-zA-Z0-9:_-]+)/.exec(token)?.[1]?.toLowerCase();
      if (tagName !== 'span' && tagName !== 'br') continue;
      if (tagName === 'br') {
        const top = stack[stack.length - 1];
        if (top) {
          if (!top.noWord) top.text += '\n';
        } else appendText('\n');
        continue;
      }
      const role = (xmlAttr(token, 'ttm:role') || xmlAttr(token, 'role') || '').trim();
      const lang = xmlAttr(token, 'xml:lang') || xmlAttr(token, 'lang') || '';
      const begin = ttmlTime(xmlAttr(token, 'begin'));
      const end = ttmlTime(xmlAttr(token, 'end'));
      const parentNo = stack.length ? stack[stack.length - 1].noWord : false;
      const noWord = parentNo || role === 'x-bg' || role === 'x-roman' || role === 'x-translation';
      if (selfClosing) {
        if (tagName === 'span' && begin !== null && end !== null && end > begin && !noWord) {
          parts.push({ t: begin, e: end, text: '' });
        }
        continue;
      }
      stack.push({ role, lang, begin, end, text: '', noWord });
    }
    const textLine = (leading + parts.map((p) => p.text).join('')).replace(/\s+/g, ' ').trim();
    if (!textLine || isCredit(textLine) || isOnlyDecor(textLine)) continue;
    const item: LyricLineData = { t: pBegin, text: textLine };
    if (translation) item.tr = translation;
    const words = parts
      .filter((p) => p.t !== null && p.e !== null && p.e > p.t && p.text)
      .map((p) => ({ t: p.t as number, e: p.e as number, text: p.text }));
    if (words.length) item.words = words;
    out.push(item);
  }
  return finalize(out, (line) => line.t + 0.5);
}
