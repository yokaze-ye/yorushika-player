/** 主渲染层与桌面歌词窗口之间的同步：状态订阅 + 定时推送当前歌词/进度。 */
import { reactive, watch } from 'vue';
import {
  desktopLyricsClickAction,
  sanitizeDesktopLyricsCommand,
  type DesktopLyricsPayload,
  type DesktopLyricsState,
} from '../../common/desktop-lyrics';
import { currentPlaybackPosition, cycleMode, nextTrack, player, prevTrack, setVolume, togglePlay } from './store';
import { furi, lines, study, timing, toggleStudy } from './lyrics-state';
import { lang } from './i18n';

export const desktopLyrics = reactive<DesktopLyricsState & { supported: boolean }>({
  visible: false,
  locked: false,
  shortcut: '',
  supported: false,
});

let started = false;
let revisionSeq = 0;
let revision = '';
let clickSequence = 0;
let pendingClicks = 0;
let clickQueue: Promise<void> = Promise.resolve();

/** 只有歌词/时间轴/曲目变化才刷新版本；播放进度不改变它，避免窗口每拍重建 DOM。 */
function markRevision(): void {
  const list = lines.value;
  revisionSeq++;
  revision = `${revisionSeq}:${player.title}:${list.length}:${list[0]?.t ?? '-'}:${list[list.length - 1]?.t ?? '-'}:${study.value ? 'study' : 'plain'}:${furi.value.length}`;
}

watch([lines, timing, () => player.title, () => player.sourceKey, study, furi], markRevision, { immediate: true });

function applyState(state: DesktopLyricsState): void {
  desktopLyrics.visible = !!state.visible;
  desktopLyrics.locked = !!state.locked;
  desktopLyrics.shortcut = state.shortcut || '';
  if (pendingClicks === 0) {
    clickSequence = desktopLyrics.visible ? (desktopLyrics.locked ? 2 : 1) : 0;
  }
}

export function sendDesktopLyricsNow(): void {
  if (!desktopLyrics.visible || !window.yoru) return;
  // Vue 的 ref 里是响应式 Proxy，contextBridge 无法把它当普通对象跨进程发送；
  // 这里必须转成纯 JSON 数据，否则窗口会一直收不到歌词（而 Promise 失败又很容易被静默吞掉）。
  const plainLines = JSON.parse(JSON.stringify(lines.value)) as DesktopLyricsPayload['lines'];
  const plainTiming = JSON.parse(JSON.stringify(timing.value)) as DesktopLyricsPayload['timing'];
  const plainFurigana = JSON.parse(JSON.stringify(furi.value)) as DesktopLyricsPayload['furigana'];
  const payload: DesktopLyricsPayload = {
    title: player.title,
    playing: player.playing,
    currentTime: currentPlaybackPosition(),
    duration: player.duration,
    mode: player.mode,
    volume: player.volume,
    study: study.value,
    ...(study.value ? { furigana: plainFurigana } : {}),
    lines: plainLines,
    timing: plainTiming,
    online: player.online,
    sourceKey: player.sourceKey,
    revision,
    lang: lang.value,
    updatedAt: Date.now(),
  };
  void window.yoru.call('desktopLyrics.update', payload).catch(() => {});
}

export async function refreshDesktopLyricsState(): Promise<void> {
  if (!desktopLyrics.supported) return;
  try {
    const r = await window.yoru?.call<DesktopLyricsState>('desktopLyrics.state');
    if (r?.ok && r.data) applyState(r.data);
  } catch {
    /* 忽略 */
  }
}

export async function setDesktopLyricsVisible(on: boolean): Promise<void> {
  try {
    const r = await window.yoru?.call<DesktopLyricsState>('desktopLyrics.setVisible', !!on);
    if (r?.ok && r.data) {
      applyState(r.data);
      if (on) window.setTimeout(sendDesktopLyricsNow, 0);
    }
  } catch {
    /* 忽略 */
  }
}

export async function setDesktopLyricsLocked(on: boolean): Promise<void> {
  try {
    const r = await window.yoru?.call<DesktopLyricsState>('desktopLyrics.setLocked', !!on);
    if (r?.ok && r.data) applyState(r.data);
  } catch {
    /* 忽略 */
  }
}

function syncClickSequence(): void {
  clickSequence = desktopLyrics.visible ? (desktopLyrics.locked ? 2 : 1) : 0;
}

/**
 * 「词」按钮累计点击：
 *   1 次打开 / 2 次锁定 / 3 次关闭，三次后从 0 重新开始；没有快速连点超时。
 * 外部状态（面板锁定、面板隐藏、快捷键解锁）在队列空闲时把次数同步到当前状态。
 */
export function advanceDesktopLyricsClick(): void {
  const sequence = clickSequence >= 3 ? 1 : clickSequence + 1;
  const action = desktopLyricsClickAction(sequence);
  clickSequence = sequence >= 3 ? 0 : sequence;
  const run =
    action === 'show'
      ? () => setDesktopLyricsVisible(true)
      : action === 'lock'
        ? () => setDesktopLyricsLocked(true)
        : () => setDesktopLyricsVisible(false);
  pendingClicks++;
  clickQueue = clickQueue
    .then(run)
    .catch(() => {})
    .finally(() => {
      pendingClicks--;
      if (pendingClicks === 0) syncClickSequence();
    });
}

export function initDesktopLyricsSync(): void {
  if (started) return;
  started = true;
  desktopLyrics.supported = typeof window.yoru?.onDesktopLyricsState === 'function';
  if (!desktopLyrics.supported) return;
  window.yoru?.onDesktopLyricsState?.((state) => applyState(state));
  window.yoru?.onDesktopLyricsCommand?.((raw) => {
    const command = sanitizeDesktopLyricsCommand(raw);
    if (!command) return;
    switch (command.type) {
      case 'prev':
        prevTrack();
        break;
      case 'next':
        nextTrack();
        break;
      case 'togglePlay':
        togglePlay();
        break;
      case 'cycleMode':
        cycleMode();
        break;
      case 'toggleStudy':
        toggleStudy();
        break;
      case 'setVolume':
        setVolume(command.value);
        break;
    }
  });
  void refreshDesktopLyricsState();
  window.setInterval(() => {
    if (desktopLyrics.visible) sendDesktopLyricsNow();
  }, 250);
}

watch(
  () => desktopLyrics.visible,
  (visible) => {
    if (visible) sendDesktopLyricsNow();
  },
);
