/** 主渲染层与桌面歌词窗口之间的同步：状态订阅 + 定时推送当前歌词/进度。 */
import { reactive, watch } from 'vue';
import type { DesktopLyricsPayload, DesktopLyricsState } from '../../common/desktop-lyrics';
import { player } from './store';
import { lines, timing } from './lyrics-state';

export const desktopLyrics = reactive<DesktopLyricsState & { supported: boolean }>({
  visible: false,
  locked: false,
  supported: false,
});

let started = false;

function applyState(state: DesktopLyricsState): void {
  desktopLyrics.visible = !!state.visible;
  desktopLyrics.locked = !!state.locked;
}

export function sendDesktopLyricsNow(): void {
  if (!desktopLyrics.visible || !window.yoru) return;
  const payload: DesktopLyricsPayload = {
    title: player.title,
    playing: player.playing,
    currentTime: player.current,
    duration: player.duration,
    lines: lines.value,
    timing: timing.value,
    online: player.online,
    sourceKey: player.sourceKey,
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

export function initDesktopLyricsSync(): void {
  if (started) return;
  started = true;
  desktopLyrics.supported = typeof window.yoru?.onDesktopLyricsState === 'function';
  if (!desktopLyrics.supported) return;
  window.yoru?.onDesktopLyricsState?.((state) => applyState(state));
  void refreshDesktopLyricsState();
  window.setInterval(() => {
    if (desktopLyrics.visible) sendDesktopLyricsNow();
  }, 200);
}

watch(
  () => desktopLyrics.visible,
  (visible) => {
    if (visible) sendDesktopLyricsNow();
  },
);
