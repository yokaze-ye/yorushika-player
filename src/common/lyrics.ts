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

export interface RubySegment {
  s: string;
  r?: string;
}

/**
 * 返回可用于逐字绘制的词时间轴。
 *
 * 只看已经给出的真实起止时间：词必须完整覆盖行文本、时间合法且不倒退、不重叠，
 * 不越过下一行（以及已知的音频结尾）。任何一项不满足就返回 null，由调用方回退到
 * 整行高亮——缺失的时间不补造，避免同一段歌词在慢歌里跟不上、快歌里提前亮完。
 */
export function validKaraokeWords(
  line: Pick<LyricLineData, 't' | 'text' | 'words'>,
  nextStart?: number,
  audioEnd?: number,
): LyricWord[] | null {
  const words = line.words;
  const text = typeof line.text === 'string' ? line.text : '';
  if (!words?.length || !text.trim()) return null;
  const lineStart = Number.isFinite(line.t) ? line.t : 0;
  let upper = Number.POSITIVE_INFINITY;
  if (Number.isFinite(nextStart) && (nextStart as number) > lineStart) upper = Math.min(upper, nextStart as number);
  if (Number.isFinite(audioEnd) && (audioEnd as number) > lineStart) upper = Math.min(upper, audioEnd as number);
  let previousEnd = Number.NEGATIVE_INFINITY;
  let joined = '';
  for (const word of words) {
    if (!word || typeof word.text !== 'string' || !word.text) return null;
    if (!Number.isFinite(word.t) || !Number.isFinite(word.e) || word.e <= word.t) return null;
    if (word.t < lineStart - 0.005 || word.t < previousEnd - 0.005) return null;
    if (word.e > upper + 0.005) return null;
    previousEnd = word.e;
    joined += word.text;
  }
  const flatten = (value: string): string => value.replace(/\s+/g, ' ').trim();
  if (flatten(joined) !== flatten(text)) return null;
  return words;
}

/** 把一个翻译字符分到的时长权重：空格、标点只占很小一段，实字均分。 */
function translationGraphemeWeight(grapheme: string): number {
  return /^[\s\p{P}\p{S}]$/u.test(grapheme) ? 0.25 : 1;
}

/**
 * 从日语原句已有的逐字时间轴派生中文（或其他翻译）的逐字高亮时间。
 *
 * 翻译不另取/另造独立时间源，也不把中日文字按顺序强行一一对应（语法顺序不同）；
 * 只沿用原句 words 的起止时刻：把原句每个词的“有效演唱时长”拼成时间轴，
 * 再按翻译的字符数和标点权重分配。原词之间的停顿不会被算作演唱时间，
 * 位于停顿边界的字符也不会被提前点亮。任一句没有完整日语时间轴时返回 null，
 * 调用方仍按整行显示翻译。
 */
export function translationKaraokeWords(
  line: Pick<LyricLineData, 't' | 'text' | 'tr' | 'words'>,
  nextStart?: number,
  audioEnd?: number,
): LyricWord[] | null {
  const source = validKaraokeWords(line, nextStart, audioEnd);
  const translation = typeof line.tr === 'string' ? line.tr : '';
  if (!source || !translation.trim()) return null;
  const graphemes = Array.from(translation);
  if (!graphemes.length) return null;

  const weights = graphemes.map(translationGraphemeWeight);
  const totalWeight = weights.reduce((sum, weight) => sum + weight, 0);
  const active = source.map((word) => ({ t: word.t, e: word.e, d: word.e - word.t }));
  const totalActive = active.reduce((sum, word) => sum + word.d, 0);
  if (!(totalWeight > 0) || !(totalActive > 0)) return null;

  // 有效演唱时间 → 实际歌曲时间。起点遇到词边界时取下一词的开头，
  // 终点遇到边界时取上一词的结尾，因此原句词间的停顿不会被翻译填满。
  const activeToWall = (offset: number, isEnd: boolean): number => {
    let passed = 0;
    for (let i = 0; i < active.length; i++) {
      const word = active[i];
      const end = passed + word.d;
      const inside = isEnd ? offset <= end + 1e-9 : offset < end - 1e-9;
      if (inside) return word.t + Math.max(0, Math.min(word.d, offset - passed));
      if (!isEnd && Math.abs(offset - end) <= 1e-9) {
        return active[i + 1]?.t ?? word.e;
      }
      passed = end;
    }
    return source[source.length - 1].e;
  };

  const words: LyricWord[] = [];
  let consumed = 0;
  for (let i = 0; i < graphemes.length; i++) {
    const start = (totalActive * consumed) / totalWeight;
    consumed += weights[i];
    const end = (totalActive * consumed) / totalWeight;
    const t = activeToWall(start, false);
    const e = activeToWall(end, true);
    if (!(e > t)) return null;
    words.push({ t, e, text: graphemes[i] });
  }
  return words;
}

/**
 * 把一句的平假名注音分段映射到同一句已经校验过的逐字时间。
 * 每个源词内部的字均分该词时长；返回的每个分段沿用同样的起止时间，避免开注音后歌词不再逐字。
 * 注音正文与源词正文必须一致，否则返回 null，由调用方保留静态注音回退。
 */
export function furiganaKaraokeWords(
  line: Pick<LyricLineData, 't' | 'text' | 'words'>,
  segments: readonly RubySegment[],
  nextStart?: number,
  audioEnd?: number,
): LyricWord[] | null {
  const source = validKaraokeWords(line, nextStart, audioEnd);
  const visible = segments.filter((seg) => seg && typeof seg.s === 'string' && seg.s);
  const joined = visible.map((seg) => seg.s).join('');
  if (!source || !joined) return null;
  const chars: Array<{ ch: string; t: number; e: number }> = [];
  for (const word of source) {
    const parts = Array.from(word.text);
    const span = (word.e - word.t) / Math.max(1, parts.length);
    for (let i = 0; i < parts.length; i++) {
      chars.push({ ch: parts[i], t: word.t + span * i, e: word.t + span * (i + 1) });
    }
  }
  const trimmedSegs = joined.trim();
  if (!trimmedSegs) return null;
  let from = 0;
  let to = chars.length;
  while (from < to && /^\s$/u.test(chars[from].ch)) from++;
  while (to > from && /^\s$/u.test(chars[to - 1].ch)) to--;
  const timed = chars.slice(from, to);
  if (timed.map((c) => c.ch).join('') !== trimmedSegs) return null;
  const words: LyricWord[] = [];
  let pos = 0;
  for (const seg of visible) {
    const len = Array.from(seg.s).length;
    const first = timed[pos];
    const last = timed[pos + len - 1];
    if (!first || !last) return null;
    words.push({ t: first.t, e: last.e > first.t ? last.e : first.e, text: seg.s });
    pos += len;
  }
  return pos === timed.length ? words : null;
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
  return /^(作词|作曲|作詞|詞|词|曲|编曲|編曲|制作人|混音|母带|录音|和声|吉他|贝斯|鼓|弦乐|Lyricist|Composer|Arranger|Producer|Mixed|Mastered)\s*[:：]/i.test(
    text,
  );
}

function isOnlyDecor(text: string): boolean {
  return /^[.…・。\s]+$/.test(text);
}

function lineSeconds(min: string, sec: string): number {
  return parseInt(min, 10) * 60 + parseFloat(sec);
}

/** 清理逐字时间轴：缺结尾时最多借下一个词或下一行的起点，不凭空补一个时长。 */
function fixWordEnds(line: LyricLineData, nextLineT?: number): void {
  if (!line.words?.length) return;
  for (let i = 0; i < line.words.length; i++) {
    const w = line.words[i];
    if (w.e > w.t) continue;
    const next = line.words[i + 1]?.t ?? nextLineT;
    if (typeof next === 'number' && Number.isFinite(next) && next > w.t) w.e = next;
  }
}

function finalize(lines: LyricLineData[]): LyricLineData[] {
  lines.sort((a, b) => a.t - b.t);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line.words?.length) continue;
    const nextT = lines[i + 1]?.t;
    fixWordEnds(line, nextT);
    // 若下一行与当前行之间仍有词未结束，允许词尾落在下一行起点；但清掉不合法时间。
    const before = line.words.length;
    line.words = line.words.filter((w) => w.text && Number.isFinite(w.t) && Number.isFinite(w.e) && w.e > w.t);
    // 一个词的时间不完整时整行退回逐行高亮，绝不留下半截逐字时间轴。
    if (!line.words.length || line.words.length !== before) delete line.words;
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
  return finalize(out);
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
  return finalize(out);
}

/**
 * 解析酷狗 KRC 文本（调用方先完成 krc1 解包与解压）：
 *   [行开始毫秒,行时长毫秒]<词偏移毫秒,词时长毫秒,0>词...
 * 词时间是相对行首的偏移；没有合法词时间的行按普通行保留。
 */
export function parseKrc(text: string): LyricLineData[] {
  const out: LyricLineData[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/^\uFEFF/, '').trim();
    if (!line) continue;
    const head = /^\[\s*(\d+)\s*,\s*(\d+)\s*\]\s*([\s\S]*)$/.exec(line);
    if (!head) continue;
    const lineStart = Number(head[1]) / 1000;
    const content = head[3];
    const words: LyricWord[] = [];
    const re = /<\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*\d+\s*)?>([^<]*)/g;
    let m: RegExpExecArray | null;
    let cursor = 0;
    while ((m = re.exec(content))) {
      if (m.index > cursor) {
        const extra = content.slice(cursor, m.index);
        if (extra) {
          if (words.length) words[words.length - 1].text += extra;
          else if (extra.trim()) words.push({ t: lineStart, e: 0, text: extra });
        }
      }
      const start = lineStart + Number(m[1]) / 1000;
      const duration = Number(m[2]) / 1000;
      if (m[3]) words.push({ t: start, e: duration > 0 ? start + duration : 0, text: m[3] });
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
    const plain = words.length ? words.map((w) => w.text).join('') : content.replace(/<[^>]*>/g, '');
    const textLine = plain.trim();
    if (!textLine || isCredit(textLine) || isOnlyDecor(textLine)) continue;
    const item: LyricLineData = { t: lineStart || words[0]?.t || 0, text: textLine };
    const clean = words.filter((w) => w.text);
    if (clean.length) item.words = clean;
    out.push(item);
  }
  return finalize(out);
}

/** 解出 QQ QRC 的正文：在线响应是带 LyricContent 属性的 XML，本地嵌入时可能是裸正文。 */
function qrcContent(text: string): string {
  let value = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!value.startsWith('<')) return value;
  const key = 'LyricContent="';
  const at = value.indexOf(key);
  if (at < 0) return '';
  const start = at + key.length;
  const endings = [value.indexOf('"/>', start), value.indexOf('" />', start)].filter((i) => i >= 0);
  if (!endings.length) return '';
  value = value.slice(start, Math.min(...endings));
  return decodeXmlEntities(value);
}

/**
 * 解析 QQ 音乐 QRC：
 *   [行开始毫秒,行时长毫秒]词(词开始毫秒,词时长毫秒)词(...)
 * 行内时间是绝对毫秒，原格式为后缀；没有有效时长的段落并入相邻的词，不单独编造时间。
 */
export function parseQrc(text: string): LyricLineData[] {
  const content = qrcContent(text);
  if (!content.trim()) return [];
  const headers = [...content.matchAll(/\[(\d+)\s*,\s*(\d+)\]/g)];
  if (!headers.length) return [];
  const out: LyricLineData[] = [];
  for (let i = 0; i < headers.length; i++) {
    const header = headers[i];
    const start = Number(header[1]) / 1000;
    if (!Number.isFinite(start) || start < 0) continue;
    const from = (header.index ?? 0) + header[0].length;
    const to = headers[i + 1]?.index ?? content.length;
    let body = content.slice(from, to);
    // 裸 QRC 会夹带 [kana:…]、[offset:…] 这类头部信息，不属于歌词正文。
    body = body.replace(/\[[^\[\]]*:[^\[\]]*\]/g, '');
    const words: LyricWord[] = [];
    let pending = '';
    let cursor = 0;
    const marker = /\((\d+)\s*,\s*(\d+)(?:\s*,\s*[^)]*)?\)/g;
    let m: RegExpExecArray | null;
    while ((m = marker.exec(body))) {
      const chunk = body.slice(cursor, m.index);
      const wordStart = Number(m[1]) / 1000;
      const duration = Number(m[2]) / 1000;
      cursor = marker.lastIndex;
      if (Number.isFinite(wordStart) && duration > 0) {
        const combined = pending + chunk;
        if (!combined.trim()) {
          pending = combined;
          continue;
        }
        words.push({ t: wordStart, e: wordStart + duration, text: combined });
        pending = '';
      } else {
        pending += chunk;
      }
    }
    const tail = pending + body.slice(cursor);
    if (tail) {
      if (words.length) words[words.length - 1].text += tail;
      else pending = tail;
    }
    const plain = body.replace(/\(\d+\s*,\s*\d+(?:\s*,\s*[^)]*)?\)/g, '').trim();
    const textLine = (words.length ? words.map((w) => w.text).join('') : pending || plain).trim();
    if (!textLine || isCredit(textLine) || isOnlyDecor(textLine)) continue;
    const item: LyricLineData = { t: start, text: textLine };
    const clean = words.filter((w) => w.text && w.e > w.t);
    if (clean.length) item.words = clean;
    out.push(item);
  }
  return finalize(out);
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
  return finalize(out);
}
