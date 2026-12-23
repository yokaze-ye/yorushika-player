import { Inject, Injectable } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';

export interface FuriganaSeg {
  /** 原文片段 */
  s: string;
  /** 汉字上方的平假名；没有就不显示 */
  r?: string;
}

interface KuromojiToken {
  surface_form: string;
  reading?: string;
  pos?: string;
}

interface Tokenizer {
  tokenize(text: string): KuromojiToken[];
}

function katakanaToHiragana(text: string): string {
  return text.replace(/[\u30a1-\u30f6]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0x60));
}

/**
 * 词典里查不到的汉字词（歌词里的古语/生僻用法）手工补读音。
 * word 是整词匹配，ruby 指定哪几个字上面标假名，reading 是那部分的读音。
 */
const WORD_READINGS: Array<{ word: string; ruby: string; reading: string }> = [
  { word: '疾うに', ruby: '疾', reading: 'とう' },
  { word: '揺蕩う', ruby: '揺蕩', reading: 'たゆた' },
  { word: '眺む', ruby: '眺', reading: 'なが' },
  { word: '騒めく', ruby: '騒', reading: 'ざわ' },
  { word: '口遊む', ruby: '遊', reading: 'ずさ' },
  { word: '噤', ruby: '噤', reading: 'つぐ' },
  { word: '凜', ruby: '凜', reading: 'りん' },
].sort((a, b) => b.word.length - a.word.length);

/**
 * 「唱音」和字典读音不一样的地方，按歌名单独记：
 * 例如《藍二乗》里「この詩はあと八十字」唱的是「このうたは…」。
 * 大多数歌的唱音由 resources/sung-readings.json 提供（UtaTen 生成），
 * 这里只放需要兜底/纠错的少量条目。
 */
const SONG_READINGS: Record<string, Array<{ word: string; ruby: string; reading: string }>> = {};

/**
 * 日语分词 → 假名注音。词典（kuromoji，约 17MB）随包放在 resources/kuromoji-dict，
 * 首次用到时加载一次，之后常驻内存。
 */
@Injectable()
export class FuriganaService {
  private tokenizer: Tokenizer | null = null;
  private loading: Promise<void> | null = null;
  private sungCache: Record<string, Array<{ word: string; reading: string }>> | null = null;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
  ) {}

  /**
   * 唱音表：resources/sung-readings.json，由 build/gen-sung-readings.mjs 从
   * UtaTen 的振假名歌词生成（「詩」在《藍二乗》里是「うた」这种）。
   */
  private sungFor(title: string): Array<{ word: string; ruby: string; reading: string }> {
    if (!this.sungCache) {
      try {
        const file = path.join(this.paths.resourcesDir, 'sung-readings.json');
        const j = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as {
          songs?: Record<string, Array<{ word: string; reading: string }>>;
        };
        this.sungCache = j.songs ?? {};
        this.log.info('唱音表已加载：' + Object.keys(this.sungCache).length + ' 首');
      } catch (e) {
        this.sungCache = {};
        this.log.warn('唱音表读取失败：' + (e as Error).message);
      }
    }
    return (this.sungCache[title] ?? []).map((p) => ({ word: p.word, ruby: p.word, reading: p.reading }));
  }

  private async ensure(): Promise<void> {
    if (this.tokenizer) return;
    if (!this.loading) {
      this.loading = new Promise<void>((resolve, reject) => {
        try {
          const dicPath = path.join(this.paths.resourcesDir, 'kuromoji-dict');
          // eslint-disable-next-line @typescript-eslint/no-var-requires
          const kuromoji = require('kuromoji') as {
            builder: (opts: { dicPath: string }) => { build: (cb: (err: Error | null, t: Tokenizer) => void) => void };
          };
          kuromoji.builder({ dicPath }).build((err, t) => {
            if (err) {
              reject(err);
              return;
            }
            this.tokenizer = t;
            this.log.info('日语词典已加载：' + dicPath);
            resolve();
          });
        } catch (e) {
          reject(e as Error);
        }
      });
    }
    await this.loading;
  }

  /** 给每一行歌词做「汉字 + 平假名」分段；title 用于匹配唱音特殊读法 */
  async annotate(lines: string[], title = ''): Promise<FuriganaSeg[][]> {
    await this.ensure();
    const tokenizer = this.tokenizer;
    if (!tokenizer) return lines.map((l) => [{ s: l }]);

    // 手工表优先，其次唱音表；同一个词只留最长的第一条
    const dedupe = new Map<string, { word: string; ruby: string; reading: string }>();
    for (const f of [...WORD_READINGS, ...(SONG_READINGS[title] ?? []), ...this.sungFor(title)]) {
      const old = dedupe.get(f.word);
      if (!old) dedupe.set(f.word, f);
    }
    const fixes = [...dedupe.values()].sort((a, b) => b.word.length - a.word.length);

    return lines.map((line) => {
      const out: FuriganaSeg[] = [];

      /** 词典查不到的词先按手工表切开，剩下的片段再交给分词器 */
      const chunkTokenize = (text: string): void => {
        if (!text) return;
        for (const tok of tokenizer.tokenize(text)) {
          const surface = tok.surface_form ?? '';
          if (!surface) continue;
          const reading = tok.reading && tok.reading !== '*' ? katakanaToHiragana(tok.reading) : '';
          const hasKanji = /[\u3400-\u9fff]/.test(surface);
          if (hasKanji && reading) {
            out.push({ s: surface, r: reading });
            continue;
          }
          const last = out[out.length - 1];
          if (last && !last.r) last.s += surface;
          else out.push({ s: surface });
        }
      };

      let buffer = '';
      let i = 0;
      while (i < line.length) {
        const fix = fixes.find((f) => line.startsWith(f.word, i));
        if (!fix) {
          buffer += line[i];
          i += 1;
          continue;
        }
        chunkTokenize(buffer);
        buffer = '';
        const rubyAt = fix.word.indexOf(fix.ruby);
        const before = fix.word.slice(0, rubyAt);
        const after = fix.word.slice(rubyAt + fix.ruby.length);
        if (before) out.push({ s: before });
        out.push({ s: fix.ruby, r: fix.reading });
        if (after) out.push({ s: after });
        i += fix.word.length;
      }
      chunkTokenize(buffer);
      return out;
    });
  }
}
