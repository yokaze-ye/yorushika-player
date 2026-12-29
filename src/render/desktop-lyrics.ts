/** 桌面歌词独立页面（由主进程的桌面歌词窗口加载）。播放控制走 preload 桥，字号偏好走本地服务持久化。 */
import './desktop-lyrics.css';
import { findActiveLyricIndex, mapLyricTime, type LyricTiming } from './lib/lyricTiming';
import { furiganaKaraokeWords, translationKaraokeWords, validKaraokeWords, type LyricWord } from '../common/lyrics';
import { paintWordSpans } from './lib/wordKaraoke';
import { loadPrefs, savePrefs } from './lib/prefs';
import {
  DESKTOP_LYRICS_FONT_DEFAULT,
  sanitizeDesktopLyricsFontSize,
} from '../common/preferences';
import type {
  DesktopLyricsPayload,
  DesktopLyricsPlayerCommand,
  DesktopLyricsState,
} from '../common/desktop-lyrics';

type Locale = 'zh' | 'en' | 'ja';

interface Labels {
  panel: string;
  prev: string;
  next: string;
  play: string;
  pause: string;
  modeTitle: string;
  modes: [string, string, string];
  lock: string;
  lockShort: string;
  hide: string;
  hideShort: string;
  fontSize: string;
  volume: string;
  study: string;
  idle: string;
  noLyrics: string;
}

const LABELS: Record<Locale, Labels> = {
  zh: {
    panel: '桌面歌词控制面板',
    prev: '上一首',
    next: '下一首',
    play: '播放',
    pause: '暂停',
    modeTitle: '播放顺序',
    modes: ['顺序播放', '随机播放', '单曲循环'],
    lock: '锁定桌面歌词（锁定后鼠标穿透）',
    lockShort: '锁定',
    hide: '隐藏桌面歌词',
    hideShort: '隐藏',
    fontSize: '歌词字号',
    volume: '音量',
    study: '平假名标注',
    idle: '播放音乐后显示歌词',
    noLyrics: '暂无歌词',
  },
  en: {
    panel: 'Desktop lyrics controls',
    prev: 'Previous track',
    next: 'Next track',
    play: 'Play',
    pause: 'Pause',
    modeTitle: 'Playback order',
    modes: ['Play in order', 'Shuffle', 'Repeat one'],
    lock: 'Lock desktop lyrics (clicks pass through when locked)',
    lockShort: 'Lock',
    hide: 'Hide desktop lyrics',
    hideShort: 'Hide',
    fontSize: 'Lyrics font size',
    volume: 'Volume',
    study: 'Furigana reading',
    idle: 'Play a song to show lyrics',
    noLyrics: 'No lyrics',
  },
  ja: {
    panel: 'デスクトップ歌詞の操作',
    prev: '前の曲',
    next: '次の曲',
    play: '再生',
    pause: '一時停止',
    modeTitle: '再生順',
    modes: ['順番に再生', 'シャッフル', '1曲リピート'],
    lock: 'デスクトップ歌詞をロック（ロック中はマウス透過）',
    lockShort: 'ロック',
    hide: 'デスクトップ歌詞を隠す',
    hideShort: '隠す',
    fontSize: '歌詞の文字サイズ',
    volume: '音量',
    study: 'ふりがな表示',
    idle: '曲を再生すると歌詞が表示されます',
    noLyrics: '歌詞はありません',
  },
};

const dl = document.getElementById('dl') as HTMLElement;
const currentEl = document.getElementById('dl-current') as HTMLElement;
const transEl = document.getElementById('dl-tr') as HTMLElement;
const nextEl = document.getElementById('dl-next-line') as HTMLElement;
const songEl = document.getElementById('dl-song-text') as HTMLElement;
const panelEl = document.getElementById('dl-panel') as HTMLElement;
const prevBtn = document.getElementById('dl-prev') as HTMLButtonElement;
const playBtn = document.getElementById('dl-play') as HTMLButtonElement;
const nextBtn = document.getElementById('dl-next') as HTMLButtonElement;
const modeBtn = document.getElementById('dl-mode') as HTMLButtonElement;
const modeLabel = document.getElementById('dl-mode-label') as HTMLElement;
const lockBtn = document.getElementById('dl-lock') as HTMLButtonElement;
const closeBtn = document.getElementById('dl-close') as HTMLButtonElement;
const studyBtn = document.getElementById('dl-study') as HTMLButtonElement;
const sizeLabel = document.getElementById('dl-size-label') as HTMLElement;
const sizeInput = document.getElementById('dl-size') as HTMLInputElement;
const sizeVal = document.getElementById('dl-size-val') as HTMLOutputElement;
const volumeInput = document.getElementById('dl-volume') as HTMLInputElement;
const volumeVal = document.getElementById('dl-volume-val') as HTMLOutputElement;
const headEl = document.querySelector('.dl-head') as HTMLElement;
const tuningEl = document.querySelector('.dl-tuning') as HTMLElement;

const FONT_DEFAULT = DESKTOP_LYRICS_FONT_DEFAULT;

let payload: DesktopLyricsPayload | null = null;
let locale: Locale = 'zh';
let wordEls: HTMLElement[] = [];
let wordData: LyricWord[] | null = null;
let transEls: HTMLElement[] = [];
let transData: LyricWord[] | null = null;
let lastIdx = -2;
let lastRevision = '\u0000';
let lastTitle = '\u0000';
let currentFontSize = FONT_DEFAULT;
let fontSizeSaveTimer = 0;
let fontSizeTouched = false;
let volumeDragging = false;
let volumeTimer = 0;
let pendingVolume = -1;
let dragging = false;
let dragLastX = 0;
let dragLastY = 0;
let dragDx = 0;
let dragDy = 0;
let dragFrame = 0;

/* 本地平滑时钟：每条 IPC 进度只作锚点，两次进度之间按真实经过时间外推，页面不依赖 250ms 的刷新粒度。 */
let anchorPosition = 0;
let anchorAt = 0;
let anchorPlaying = false;
let anchorDuration = 0;

function fitCurrent(): void {
  currentEl.style.fontSize = '';
  if (!currentEl.clientWidth) return;
  let size = currentFontSize;
  for (
    let guard = 0;
    guard < 6 && currentEl.scrollWidth > currentEl.clientWidth + 0.5 && size > 13;
    guard++
  ) {
    const ratio = currentEl.clientWidth / Math.max(1, currentEl.scrollWidth);
    size = Math.max(13, Math.floor(size * Math.max(0.5, ratio) * 10) / 10);
    currentEl.style.fontSize = `${size}px`;
  }
}

function flushFontSize(): void {
  if (!fontSizeTouched) return;
  if (fontSizeSaveTimer) {
    window.clearTimeout(fontSizeSaveTimer);
    fontSizeSaveTimer = 0;
  }
  void savePrefs({ desktopLyricsFontSize: currentFontSize });
}

function applyFontSize(next: number, save = false): void {
  currentFontSize = sanitizeDesktopLyricsFontSize(next);
  dl.style.setProperty('--dl-font', `${currentFontSize}px`);
  sizeInput.value = String(currentFontSize);
  sizeVal.textContent = String(currentFontSize);
  if (save) {
    if (fontSizeSaveTimer) window.clearTimeout(fontSizeSaveTimer);
    fontSizeSaveTimer = window.setTimeout(flushFontSize, 120);
  }
  fitCurrent();
}

async function loadFontSize(): Promise<void> {
  try {
    const prefs = await loadPrefs();
    // 窗口刚打开时用户可能已经先拖了滑杆，迟到的初始读取不能覆盖这次操作。
    if (!fontSizeTouched && typeof prefs.desktopLyricsFontSize === 'number') applyFontSize(prefs.desktopLyricsFontSize);
  } catch {
    /* 本地服务暂未就绪时保持初始字号 */
  }
}

function updateControls(): void {
  const labels = LABELS[locale];
  const playing = !!payload?.playing;
  playBtn.classList.toggle('is-playing', playing);
  playBtn.title = playing ? labels.pause : labels.play;
  playBtn.setAttribute('aria-label', playedLabel(playing));
  const mode = payload?.mode === 1 || payload?.mode === 2 ? payload.mode : 0;
  modeLabel.textContent = labels.modes[mode];
  modeBtn.title = labels.modeTitle;
  modeBtn.setAttribute('aria-label', `${labels.modeTitle}: ${labels.modes[mode]}`);
  if (!volumeDragging && payload && Number.isFinite(payload.volume)) {
    const volume = Math.round(Math.max(0, Math.min(1, Number(payload.volume))) * 100);
    volumeInput.value = String(volume);
    volumeVal.textContent = `${volume}%`;
  }
  const studyOn = !!payload?.study;
  studyBtn.classList.toggle('is-active', studyOn);
  studyBtn.setAttribute('aria-pressed', String(studyOn));
  studyBtn.title = labels.study;
  studyBtn.setAttribute('aria-label', labels.study);
}

function playedLabel(playing: boolean): string {
  const labels = LABELS[locale];
  return playing ? labels.pause : labels.play;
}

function applyLocale(next: Locale): void {
  locale = next;
  const labels = LABELS[locale];
  document.documentElement.lang = locale === 'zh' ? 'zh-CN' : locale;
  panelEl.setAttribute('aria-label', labels.panel);
  prevBtn.title = labels.prev;
  prevBtn.setAttribute('aria-label', labels.prev);
  nextBtn.title = labels.next;
  nextBtn.setAttribute('aria-label', labels.next);
  lockBtn.title = labels.lock;
  lockBtn.setAttribute('aria-label', labels.lock);
  closeBtn.title = labels.hide;
  closeBtn.setAttribute('aria-label', labels.hide);
  studyBtn.title = labels.study;
  studyBtn.setAttribute('aria-label', labels.study);
  sizeLabel.textContent = labels.fontSize;
  sizeInput.setAttribute('aria-label', labels.fontSize);
  volumeInput.setAttribute('aria-label', labels.volume);
  updateControls();
}

function applyState(state: DesktopLyricsState): void {
  const locked = !!state.locked;
  dl.classList.toggle('locked', locked);
  if (locked || !state.visible) {
    dl.classList.remove('panel-open');
    syncPanelInteractivity();
  }
  if (locked) {
    dl.classList.remove('locking');
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  }
}

function applyPayload(next: DesktopLyricsPayload): void {
  payload = next;
  songEl.textContent = next.title || '';
  document.title = next.title || '桌面歌词';
  anchorPosition = Math.max(0, Number(next.currentTime) || 0);
  anchorAt = performance.now();
  anchorPlaying = !!next.playing;
  anchorDuration = Number(next.duration) > 0 ? Number(next.duration) : 0;

  const nextLocale: Locale = next.lang === 'en' || next.lang === 'ja' ? next.lang : 'zh';
  const localeChanged = nextLocale !== locale;
  if (localeChanged) applyLocale(nextLocale);

  // 播放进度每 250ms 刷新一次，但歌词和时间轴只有在版本变化时才重建 DOM。
  if (next.revision !== lastRevision || next.title !== lastTitle || localeChanged) {
    lastRevision = next.revision;
    lastTitle = next.title;
    lastIdx = -2;
    wordEls = [];
    wordData = null;
    transEls = [];
    transData = null;
  }
  updateControls();
}

function sampleTime(now = performance.now()): number {
  let t = anchorPosition;
  // 进度锚点已经改成发送瞬间的 audio.currentTime；这里允许更长外推，防止主窗口偶发卡顿时染色倒退。
  if (anchorPlaying) t += Math.min(1.5, Math.max(0, (now - anchorAt) / 1000));
  if (anchorDuration > 0) t = Math.min(anchorDuration, t);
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
  transEl.textContent = '';
  nextEl.textContent = '';
  wordEls = [];
  wordData = null;
  transEls = [];
  transData = null;
}

function appendSpans(parent: HTMLElement, words: readonly LyricWord[], className: string): HTMLElement[] {
  const spans: HTMLElement[] = [];
  for (const word of words) {
    const span = document.createElement('span');
    span.className = className;
    span.dataset.state = 'pending';
    span.textContent = word.text;
    parent.appendChild(span);
    spans.push(span);
  }
  return spans;
}

function appendRuby(
  parent: HTMLElement,
  segs: ReadonlyArray<{ s: string; r?: string }>,
  karaoke: boolean,
): HTMLElement[] {
  const spans: HTMLElement[] = [];
  for (const seg of segs) {
    if (!seg.s) continue;
    if (karaoke) {
      const base = document.createElement('span');
      base.className = 'kw';
      base.dataset.state = 'pending';
      base.textContent = seg.s;
      spans.push(base);
      if (seg.r) {
        const ruby = document.createElement('ruby');
        ruby.className = 'furi-unit';
        ruby.appendChild(base);
        const rt = document.createElement('rt');
        rt.textContent = seg.r;
        ruby.appendChild(rt);
        parent.appendChild(ruby);
      } else {
        parent.appendChild(base);
      }
    } else if (seg.r) {
      const ruby = document.createElement('ruby');
      ruby.className = 'furi-unit';
      ruby.appendChild(document.createTextNode(seg.s));
      const rt = document.createElement('rt');
      rt.textContent = seg.r;
      ruby.appendChild(rt);
      parent.appendChild(ruby);
    } else {
      parent.appendChild(document.createTextNode(seg.s));
    }
  }
  return spans;
}

function rebuildLine(idx: number): void {
  if (!payload) return;
  if (idx < 0) {
    const labels = LABELS[locale];
    setPlaceholder(payload.lines.length ? '♪' : payload.title ? labels.noLyrics : labels.idle);
    fitCurrent();
    return;
  }
  const line = payload.lines[idx];
  const nextStart = payload.lines[idx + 1]?.t;
  nextEl.textContent = payload.lines[idx + 1]?.text || '';
  const words = validKaraokeWords(
    { t: line.t, text: line.text, words: line.words },
    nextStart,
  );
  currentEl.textContent = '';
  transEl.textContent = '';
  wordEls = [];
  wordData = null;
  transEls = [];
  transData = null;
  const ruby = payload.study ? payload.furigana?.[idx] : undefined;
  const rubyWords = ruby?.some((seg) => seg.s)
    ? furiganaKaraokeWords({ t: line.t, text: line.text, words: line.words }, ruby, nextStart)
    : null;
  if (ruby?.some((seg) => seg.s) && rubyWords) {
    // 开平假名模式仍保留逐字：每个注音分段内部用可填色的 .kw，rt 只负责显示读音。
    wordData = rubyWords;
    wordEls = appendRuby(currentEl, ruby, true);
  } else if (ruby?.some((seg) => seg.s)) {
    appendRuby(currentEl, ruby, false);
  } else if (words) {
    wordData = words;
    wordEls = appendSpans(currentEl, words, 'kw');
  } else {
    currentEl.textContent = line.text;
  }
  // 翻译逐字时间直接从上面同一份日语 words 派生，不再请求或保存第二份时间轴。
  const translated = translationKaraokeWords(line, nextStart);
  if (translated) {
    transData = translated;
    transEls = appendSpans(transEl, translated, 'tw');
  } else {
    transEl.textContent = line.tr || '';
  }
  fitCurrent();
}

function frame(now: number): void {
  if (payload) {
    const time = sampleTime(now);
    const idx = activeIndex(time);
    if (idx !== lastIdx) {
      lastIdx = idx;
      rebuildLine(idx);
    }
    if (wordData) paintWordSpans(wordEls, wordData, lyricTime(time));
    if (transData) paintWordSpans(transEls, transData, lyricTime(time));
  }
  window.requestAnimationFrame(frame);
}

function sendCommand(command: DesktopLyricsPlayerCommand): void {
  const bridge = window.yoru;
  if (!bridge) return;
  void bridge.call('desktopLyrics.command', command).catch(() => {});
}

function flushVolume(): void {
  volumeTimer = 0;
  if (pendingVolume < 0) return;
  const value = pendingVolume / 100;
  pendingVolume = -1;
  sendCommand({ type: 'setVolume', value });
}

prevBtn.addEventListener('click', () => sendCommand({ type: 'prev' }));
nextBtn.addEventListener('click', () => sendCommand({ type: 'next' }));
playBtn.addEventListener('click', () => sendCommand({ type: 'togglePlay' }));
modeBtn.addEventListener('click', () => sendCommand({ type: 'cycleMode' }));
studyBtn.addEventListener('click', () => sendCommand({ type: 'toggleStudy' }));
lockBtn.addEventListener('click', () => {
  if (dl.classList.contains('locked') || dl.classList.contains('locking')) return;
  // 先播放开锁→闭锁的小动画，再交给主进程应用穿透锁定。
  dl.classList.add('locking');
  window.setTimeout(() => {
    if (!dl.classList.contains('locked')) void window.yoru?.call('desktopLyrics.setLocked', true);
  }, 180);
  window.setTimeout(() => {
    if (!dl.classList.contains('locked')) dl.classList.remove('locking');
  }, 900);
});
closeBtn.addEventListener('click', () => {
  void window.yoru?.call('desktopLyrics.setVisible', false);
});

sizeInput.addEventListener('input', () => {
  fontSizeTouched = true;
  applyFontSize(Number(sizeInput.value), true);
});
sizeInput.addEventListener('change', flushFontSize);

volumeInput.addEventListener('pointerdown', () => {
  volumeDragging = true;
});
volumeInput.addEventListener('input', () => {
  const value = Number(volumeInput.value);
  volumeVal.textContent = `${value}%`;
  pendingVolume = value;
  if (!volumeTimer) volumeTimer = window.setTimeout(flushVolume, 80);
});
volumeInput.addEventListener('change', () => {
  if (volumeTimer) {
    window.clearTimeout(volumeTimer);
    volumeTimer = 0;
  }
  pendingVolume = Number(volumeInput.value);
  flushVolume();
});
window.addEventListener('pointerup', () => {
  volumeDragging = false;
});
window.addEventListener('pointercancel', () => {
  volumeDragging = false;
});

function flushDrag(): void {
  dragFrame = 0;
  const dx = dragDx;
  const dy = dragDy;
  dragDx = 0;
  dragDy = 0;
  if (!dx && !dy) return;
  const bridge = window.yoru;
  if (!bridge) return;
  void bridge.call('desktopLyrics.moveBy', { dx, dy }).catch(() => {});
}

function queueDrag(dx: number, dy: number): void {
  dragDx += dx;
  dragDy += dy;
  if (!dragFrame) dragFrame = window.requestAnimationFrame(flushDrag);
}

/** 整块面板（非按钮/滑杆区域）都能拖动窗口；不再依赖会吞鼠标事件的 -webkit-app-region。 */
dl.addEventListener('pointerdown', (event) => {
  if (dl.classList.contains('locked') || dl.classList.contains('locking') || event.button !== 0) return;
  const target = event.target instanceof Element ? event.target : null;
  if (target?.closest('button,input,label,a,select,textarea')) return;
  dragging = true;
  dragLastX = event.screenX;
  dragLastY = event.screenY;
  dl.classList.add('dragging');
  try {
    dl.setPointerCapture(event.pointerId);
  } catch {
    /* 部分合成事件不支持捕获 */
  }
});
dl.addEventListener('pointermove', (event) => {
  if (!dragging) return;
  const dx = event.screenX - dragLastX;
  const dy = event.screenY - dragLastY;
  if (!dx && !dy) return;
  dragLastX = event.screenX;
  dragLastY = event.screenY;
  queueDrag(dx, dy);
});
function finishDrag(): void {
  if (!dragging) return;
  dragging = false;
  dl.classList.remove('dragging');
}
dl.addEventListener('pointerup', finishDrag);
dl.addEventListener('pointercancel', finishDrag);
dl.addEventListener('lostpointercapture', finishDrag);

/** 鼠标移入任意位置展开控制条；离开、窗口失焦或锁定后收起。 */
function setPanelOpen(open: boolean): void {
  if (dl.classList.contains('locked')) open = false;
  if (dragging) open = true;
  dl.classList.toggle('panel-open', open);
  syncPanelInteractivity();
}

function syncPanelInteractivity(): void {
  const open = dl.classList.contains('panel-open') && !dl.classList.contains('locked');
  headEl.inert = !open;
  tuningEl.inert = !open;
}
dl.addEventListener('pointerenter', () => setPanelOpen(true));
dl.addEventListener('pointerleave', () => {
  if (!dragging) setPanelOpen(false);
});
document.addEventListener('mousemove', (event) => {
  if (dragging) {
    setPanelOpen(true);
    return;
  }
  const rect = dl.getBoundingClientRect();
  setPanelOpen(
    event.clientX >= rect.left &&
      event.clientX <= rect.right &&
      event.clientY >= rect.top &&
      event.clientY <= rect.bottom,
  );
});
document.documentElement.addEventListener('mouseleave', () => {
  if (!dragging) setPanelOpen(false);
});
window.addEventListener('blur', () => {
  if (!dragging) setPanelOpen(false);
});
window.addEventListener('beforeunload', flushFontSize);

applyLocale(locale);
applyFontSize(FONT_DEFAULT);
setPanelOpen(false);
void loadFontSize();
window.yoru?.onDesktopLyrics?.((next) => applyPayload(next));
window.yoru?.onDesktopLyricsState?.((state) => applyState(state));
void window.yoru
  ?.call<DesktopLyricsState>('desktopLyrics.state')
  .then((r) => {
    if (r?.ok && r.data) applyState(r.data);
  })
  .catch(() => {});

window.requestAnimationFrame(frame);
