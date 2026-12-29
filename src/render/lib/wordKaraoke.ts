/**
 * 逐字歌词的 DOM 绘制：只改当前行每个词的 data-state 与一个 CSS 变量。
 * 不依赖 Vue/React 状态，可以在每帧调用，不会触发整页重渲染。
 */
import type { LyricWord } from '../../common/lyrics';

export type KaraokeWordState = 'pending' | 'now' | 'done';

/** 当前时刻在一个词里的填充比例（0..1）。仅用于绘制，不改变时间轴。 */
export function wordProgress(word: Pick<LyricWord, 't' | 'e'>, time: number): number {
  const span = word.e - word.t;
  if (!Number.isFinite(span) || span <= 0 || time <= word.t) return 0;
  if (time >= word.e) return 1;
  return Math.max(0, Math.min(1, (time - word.t) / span));
}

/** 直接绘制当前行的词：未唱、正在唱、已唱分别由 CSS 的 data-state 决定。 */
export function paintWordSpans(
  spans: ReadonlyArray<HTMLElement>,
  words: ReadonlyArray<LyricWord>,
  lyricTime: number,
): void {
  const count = Math.min(spans.length, words.length);
  for (let i = 0; i < count; i++) {
    const el = spans[i];
    const word = words[i];
    let state: KaraokeWordState;
    if (lyricTime >= word.e) state = 'done';
    else if (lyricTime <= word.t) state = 'pending';
    else state = 'now';
    if (el.dataset.state !== state) el.dataset.state = state;
    if (state === 'now') {
      el.style.setProperty('--p', `${(wordProgress(word, lyricTime) * 100).toFixed(1)}%`);
    } else if (el.style.getPropertyValue('--p')) {
      el.style.removeProperty('--p');
    }
  }
}
