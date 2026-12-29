/** 桌面歌词独立页面（由主进程的桌面歌词窗口加载）。只通过 preload 桥接 IPC，不访问本地 HTTP API。 */
import './desktop-lyrics.css';
import { findActiveLyricIndex, mapLyricTime, type LyricTiming } from './lib/lyricTiming';
import type {
  DesktopLyricsPayload,
  DesktopLyricsState,
  DesktopLyricsWord,
} from '../common/desktop-lyrics';

const dl = document.getElementById('dl') as HTMLElement;
const currentEl = document.getElementById('dl-current') as HTMLElement;
const transEl = document.getElementById('dl-tr') as HTMLElement;
const nextEl = document.getElementById('dl-next') as HTMLElement;
const lockBtn = document.getElementById('dl-lock') as HTMLButtonElement;
const closeBtn = document.getElementById('dl-close') as HTMLButtonElement;

let payload: DesktopLyricsPayload | null = null;
let wordEls: Array<{ el: HTMLSpanElement; w: DesktopLyricsWord }> = [];
let lastIdx = -2;
let lastTitle = '';
let lastLinesRef: DesktopLyricsPayload['lines'] | null = null;

function applyState(state: DesktopLyricsState): void {
  dl.classList.toggle('locked', !!state.locked);
}

function applyPayload(next: DesktopLyricsPayload): void {
  payload = next;
  if (lastTitle !== next.title || lastLinesRef !== next.lines) {
    lastTitle = next.title;
    lastLinesRef = next.lines;
    lastIdx = -2;
  }
}

function estimatedTime(nowMs = Date.now()): number {
  if (!payload) return 0;
  const sentAt = Number(payload.updatedAt) || nowMs;
  let t = Number(payload.currentTime) || 0;
  if (payload.playing) t += Math.max(0, (nowMs - sentAt) / 1000);
  if (payload.duration && payload.duration > 0) t = Math.min(payload.duration, t);
  return Math.max(0, t);
}

function lyricTime(t: number): number {
  return mapLyricTime(t, (payload?.timing ?? { offset: 0, scale: 1 }) as unknown as LyricTiming);
}

function activeIndex(t: number): number {
  if (!payload || !payload.lines.length) return -1;
  return findActiveLyricIndex(payload.lines, lyricTime(t));
}

function setPlaceholder(text: string): void {
  currentEl.textContent = '';
  const span = document.createElement('span');
  span.className = 'dl-placeholder';
  span.textContent = text;
  currentEl.appendChild(span);
  wordEls = [];
}

function rebuildLine(idx: number): void {
  if (!payload) return;
  if (idx < 0) {
    setPlaceholder(payload.lines.length ? '♪' : payload.title ? '暂无歌词' : '桌面歌词');
    transEl.textContent = '';
    nextEl.textContent = payload.lines.length ? payload.lines[0]?.text ?? '' : '';
    return;
  }
  const line = payload.lines[idx];
  currentEl.textContent = '';
  wordEls = [];
  if (line.words && line.words.length) {
    for (const w of line.words) {
      const span = document.createElement('span');
      span.className = 'kw';
      span.textContent = w.text;
      currentEl.appendChild(span);
      wordEls.push({ el: span, w });
    }
  } else {
    currentEl.textContent = line.text;
  }
  transEl.textContent = line.tr || '';
  nextEl.textContent = payload.lines[idx + 1]?.text || '';
}

function paintWords(time: number): void {
  const lt = lyricTime(time);
  for (const { el, w } of wordEls) {
    if (lt >= w.e) {
      el.style.color = 'var(--ink)';
      el.style.backgroundImage = 'none';
      el.style.setProperty('-webkit-background-clip', '');
      el.style.setProperty('background-clip', '');
    } else if (lt <= w.t) {
      el.style.color = 'rgba(17,17,16,.3)';
      el.style.backgroundImage = 'none';
      el.style.setProperty('-webkit-background-clip', '');
      el.style.setProperty('background-clip', '');
    } else {
      const p = Math.max(0, Math.min(1, (lt - w.t) / Math.max(0.02, w.e - w.t))) * 100;
      el.style.color = 'transparent';
      el.style.backgroundImage = `linear-gradient(to right, var(--ink) ${p}%, rgba(17,17,16,.3) ${p}%)`;
      el.style.setProperty('-webkit-background-clip', 'text');
      el.style.setProperty('background-clip', 'text');
    }
  }
}

function frame(): void {
  if (payload) {
    const time = estimatedTime();
    const idx = activeIndex(time);
    if (idx !== lastIdx) {
      lastIdx = idx;
      rebuildLine(idx);
    }
    paintWords(time);
  }
  window.requestAnimationFrame(frame);
}

lockBtn.addEventListener('click', () => {
  void window.yoru?.call('desktopLyrics.setLocked', true);
});
closeBtn.addEventListener('click', () => {
  void window.yoru?.call('desktopLyrics.setVisible', false);
});

window.yoru?.onDesktopLyrics?.((next) => applyPayload(next));
window.yoru?.onDesktopLyricsState?.((state) => applyState(state));
void window.yoru
  ?.call<DesktopLyricsState>('desktopLyrics.state')
  .then((r) => {
    if (r?.ok && r.data) applyState(r.data);
  })
  .catch(() => {});

window.requestAnimationFrame(frame);
