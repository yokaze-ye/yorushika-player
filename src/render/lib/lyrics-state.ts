/**
 * 全局歌词会话：标题/时长/音源变化时自动加载歌词、时间轴与（学习模式下的）注音。
 * 放在模块级而不是 NowPlaying 组件里，桌面歌词窗口在播放页未打开时也能拿到歌词。
 */
import { ref, watch } from 'vue';
import { api, type FuriganaSeg, type LyricLine } from './api';
import { player, toast } from './store';
import { t } from './i18n';
import {
  autoTimingForDuration,
  formatOffset,
  IDENTITY_TIMING,
  normalizeTiming,
  type LyricTiming,
} from './lyricTiming';

export const lines = ref<LyricLine[]>([]);
export const lyricsLoading = ref(false);
/** 歌词对应的录音室版本时长（秒，来自网易云搜索结果） */
export const refDuration = ref(0);
/** 歌词时间轴适配：恒等 / 按时长缩放 / 用户微调 / CD 分段锚点 */
export const timing = ref<LyricTiming>({ ...IDENTITY_TIMING });
export const study = ref(false);
export const furi = ref<FuriganaSeg[][]>([]);
export const furiLoading = ref(false);

let timingSeq = 0;
let lyricsSeq = 0;
let lyricsSignature = '';

function autoTiming(): LyricTiming {
  if (player.online) return autoTimingForDuration(refDuration.value, player.duration);
  return { ...IDENTITY_TIMING };
}

export async function resolveTiming(): Promise<void> {
  const seq = ++timingSeq;
  timing.value = autoTiming();
  const key = player.sourceKey;
  if (!key) return;
  const saved = await api.lyricTiming(key);
  if (seq !== timingSeq) return;
  if (saved) timing.value = normalizeTiming(saved);
}

export function nudgeLyric(delta: number): void {
  const base = timing.value;
  const offset = Math.round(((Number(base.offset) || 0) + delta) * 10) / 10;
  timing.value = { ...base, offset, mode: base.anchors?.length ? base.mode : 'manual' };
  void api.saveLyricTiming(player.sourceKey, timing.value);
  toast(`${t('np.sync.toastOffset')} ${formatOffset(offset)}`);
}

export function resetLyricTiming(): void {
  void api.saveLyricTiming(player.sourceKey, null);
  timing.value = autoTiming();
  toast(player.online ? t('np.sync.toastResetOnline') : t('np.sync.toastResetLocal'));
}

export async function loadFurigana(title: string): Promise<void> {
  if (!title || (player.sourceKey.startsWith('cd:') && !player.cdRecognized)) {
    furi.value = [];
    return;
  }
  if (!player.online && player.duration <= 0) {
    furi.value = [];
    return;
  }
  const duration = !player.online && player.duration > 0 ? player.duration : undefined;
  furiLoading.value = true;
  try {
    const r = await api.furigana(title, duration);
    if (player.title !== title) return;
    furi.value = r.ok ? r.lines : [];
  } finally {
    furiLoading.value = false;
  }
}

export function toggleStudy(): void {
  study.value = !study.value;
  if (study.value && !furi.value.length) void loadFurigana(player.title);
}

function lyricsSignatureFor(title: string): string {
  return title + '|' + (player.online ? 'online' : Math.round(player.duration * 10) / 10);
}

async function loadLyrics(title: string): Promise<void> {
  const seq = ++lyricsSeq;
  const duration = !player.online && player.duration > 0 ? player.duration : undefined;
  lyricsSignature = lyricsSignatureFor(title);
  lines.value = [];
  refDuration.value = 0;
  timing.value = { ...IDENTITY_TIMING };
  lyricsLoading.value = !!title;
  if (!title || (player.sourceKey.startsWith('cd:') && !player.cdRecognized)) {
    lyricsLoading.value = false;
    return;
  }
  try {
    const hint = player.online && player.duration > 0 ? player.duration : undefined;
    const r = await api.lyrics(title, duration, hint);
    if (seq !== lyricsSeq || player.title !== title) return;
    lines.value = r.lines ?? [];
    refDuration.value = Number(r.refDuration) || 0;
  } finally {
    if (seq === lyricsSeq) lyricsLoading.value = false;
  }
}

watch(
  () => player.title,
  () => {
    furi.value = [];
  },
);

// 本地文件要等 <audio> 的 duration 就绪后再带时长取歌词；
// 在线音源只用标题（其时长要和录音室 LRC 自动缩放适配，不能按时长拒绝同一首歌）。
watch(
  () => [player.title, player.online, player.duration] as const,
  ([title, online, duration]) => {
    if (!title) {
      ++lyricsSeq;
      lyricsSignature = '';
      lines.value = [];
      refDuration.value = 0;
      timing.value = { ...IDENTITY_TIMING };
      lyricsLoading.value = false;
      return;
    }
    if (!online && duration <= 0) {
      ++lyricsSeq;
      lyricsSignature = '';
      lines.value = [];
      refDuration.value = 0;
      timing.value = { ...IDENTITY_TIMING };
      lyricsLoading.value = true;
      return;
    }
    const sig = lyricsSignatureFor(title);
    if (sig === lyricsSignature) return;
    void loadLyrics(title);
    if (study.value) void loadFurigana(title);
  },
  { immediate: true },
);

// 换歌 / 换音源 / 时长已知后重新解析时间轴：在线音源按时长自动适配，再叠加该音源已保存的手动偏移
watch(
  () => [player.title, player.sourceKey, player.online, player.duration, refDuration.value] as const,
  () => {
    void resolveTiming();
  },
);
