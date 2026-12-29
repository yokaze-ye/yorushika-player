/**
 * Android 第一版的假名注音：使用随包的「唱音表」（UtaTen 整理的 word/reading 对）与少量手工读音。
 * 暂不打包 kuromoji 词典（约 17MB）；没有覆盖到的词保持原文，不强行注音。
 */
export interface FuriganaSeg {
  s: string;
  r?: string;
}

interface Fix {
  word: string;
  ruby: string;
  reading: string;
}

const WORD_READINGS: Fix[] = [
  { word: '疾うに', ruby: '疾', reading: 'とう' },
  { word: '揺蕩う', ruby: '揺蕩', reading: 'たゆた' },
  { word: '眺む', ruby: '眺', reading: 'なが' },
  { word: '騒めく', ruby: '騒', reading: 'ざわ' },
  { word: '口遊む', ruby: '遊', reading: 'ずさ' },
  { word: '噤', ruby: '噤', reading: 'つぐ' },
  { word: '凜', ruby: '凜', reading: 'りん' },
];

export type SungReadings = Record<string, Array<{ word: string; reading: string }>>;

function fixesFor(title: string, sung: SungReadings): Fix[] {
  const dedupe = new Map<string, Fix>();
  const add = (f: Fix): void => {
    if (!f.word || !f.reading || dedupe.has(f.word)) return;
    dedupe.set(f.word, f);
  };
  for (const f of WORD_READINGS) add(f);
  for (const s of sung[title] ?? []) add({ word: s.word, ruby: s.word, reading: s.reading });
  return [...dedupe.values()].sort((a, b) => b.word.length - a.word.length);
}

export function annotateWithSung(title: string, lines: string[], sung: SungReadings): FuriganaSeg[][] {
  const fixes = fixesFor(title, sung);
  return lines.map((line) => {
    const out: FuriganaSeg[] = [];
    let buffer = '';
    let i = 0;
    const flush = (): void => {
      if (!buffer) return;
      const last = out[out.length - 1];
      if (last && !last.r) last.s += buffer;
      else out.push({ s: buffer });
      buffer = '';
    };
    while (i < line.length) {
      const fix = fixes.find((f) => line.startsWith(f.word, i));
      if (!fix) {
        buffer += line[i];
        i += 1;
        continue;
      }
      flush();
      const rubyAt = fix.word.indexOf(fix.ruby);
      const before = fix.word.slice(0, rubyAt);
      const after = fix.word.slice(rubyAt + fix.ruby.length);
      if (before) out.push({ s: before });
      out.push({ s: fix.ruby, r: fix.reading });
      if (after) out.push({ s: after });
      i += fix.word.length;
    }
    flush();
    return out;
  });
}
