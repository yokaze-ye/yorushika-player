<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Cover from '../components/Cover.vue';
import { t } from '../lib/i18n';
import type { LyricLine } from '../lib/api';
import { useNowPlayingScene } from '../composables/useNowPlayingScene';
import {
  estimatePlaybackTime,
  findActiveLyricIndex,
  formatOffset,
  mapLyricTime,
} from '../lib/lyricTiming';
import {
  albumById,
  beginSeek,
  catalog,
  closeNowPlaying,
  currentPlaybackPosition,
  endSeek,
  fmt,
  player,
  setVolume,
  togglePlay,
} from '../lib/store';
import {
  lines,
  lyricsLoading,
  timing,
  study,
  furi,
  nudgeLyric,
  resetLyricTiming,
  toggleStudy,
} from '../lib/lyrics-state';
import { advanceDesktopLyricsClick, desktopLyrics } from '../lib/desktop-lyrics';
import { furiganaKaraokeWords, translationKaraokeWords, validKaraokeWords, type LyricWord } from '../../common/lyrics';
import { paintWordSpans } from '../lib/wordKaraoke';

const {
  sceneOn,
  skyOn,
  inkBleed,
  inkBaked,
  wrapFade,
  sakuraSky,
  inkStyle,
  washShow,
  washSettle,
  petals,
  checkTimedEgg,
  enter,
  leave,
  resetForTrackChange,
  replay,
} = useNowPlayingScene();

/* ---------------- 基本展示 ---------------- */
const album = computed(() => {
  if (player.albumId) return albumById(player.albumId);
  return catalog.albums.find((a) => a.tracks.some((t) => t.title === player.title));
});
const coverIndex = computed(() => (album.value ? catalog.albums.indexOf(album.value) : 0));
const sub = computed(() => (album.value ? album.value.title : t('player.single')));

/* ---------------- 歌词（状态来自全局 lyrics-state） ---------------- */
const activeLine = ref(-1);
const syncOpen = ref(false);

/** 当前句可用的真实词时间轴；时间不完整就为 null，回退为整行高亮。 */
const activeWords = computed<LyricWord[] | null>(() => {
  const i = activeLine.value;
  const line = i >= 0 ? lines.value[i] : undefined;
  if (!line) return null;
  return validKaraokeWords(line, lines.value[i + 1]?.t, player.online ? undefined : player.duration);
});

/** 中文翻译的逐字时间只从上面同一句的日语 words 派生，不另找一份翻译时间轴。 */
const activeTranslationWords = computed<LyricWord[] | null>(() => {
  const i = activeLine.value;
  const line = i >= 0 ? lines.value[i] : undefined;
  if (!line) return null;
  return translationKaraokeWords(line, lines.value[i + 1]?.t, player.online ? undefined : player.duration);
});

/** 学习模式也保留逐字：把当前句的注音分段映射到同一句真实词时间上。 */
const activeFuriganaWords = computed<LyricWord[] | null>(() => {
  const i = activeLine.value;
  if (!study.value || i < 0) return null;
  const line = lines.value[i];
  const segs = furi.value[i];
  if (!line || !segs?.length) return null;
  return furiganaKaraokeWords(line, segs, lines.value[i + 1]?.t, player.online ? undefined : player.duration);
});

const offsetLabel = computed(() => formatOffset(timing.value.offset));
const autoScaleLabel = computed(() => {
  const sc = timing.value.scale;
  return sc && Math.abs(sc - 1) >= 0.005 ? `×${sc.toFixed(4)}` : '';
});

watch(
  () => player.current,
  (t) => {
    // 彩蛋和歌词无关：没有歌词的歌（比如换一台机器）也必须能触发
    checkTimedEgg(t);
  },
);

function activeIndexAt(audioTime: number): number {
  // 歌词时间 → 当前音源时间（在线音源缩放/偏移、CD 分段锚点都在这里统一生效）
  return findActiveLyricIndex(lines.value, mapLyricTime(audioTime, timing.value));
}

function toggleDesktopLyrics(): void {
  advanceDesktopLyricsClick();
}

watch(
  () => [player.current, timing.value, lines.value] as const,
  () => {
    const idx = activeIndexAt(currentPlaybackPosition());
    if (idx !== activeLine.value) activeLine.value = idx;
  },
  { immediate: true },
);

watch(
  () => player.title,
  (title, old) => {
    if (old && title && title !== old) resetForTrackChange();
    if (title) enter();
  },
);

/* ---------------- 进度条 / 音量 ---------------- */
const barEl = ref<HTMLDivElement | null>(null);
const volEl = ref<HTMLDivElement | null>(null);
const volOpen = ref(false);
const seeking = ref(false);
const dragPct = ref(0);
const lyricsEl = ref<HTMLDivElement | null>(null);

function ratio(e: PointerEvent, el: HTMLElement | null): number {
  if (!el) return 0;
  const r = el.getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
}
function onBarDown(e: PointerEvent): void {
  seeking.value = true;
  dragPct.value = ratio(e, barEl.value) * 100;
  beginSeek();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function onBarMove(e: PointerEvent): void {
  if (!seeking.value) return;
  dragPct.value = ratio(e, barEl.value) * 100;
}
function onBarUp(): void {
  if (!seeking.value) return;
  seeking.value = false;
  endSeek(dragPct.value / 100);
}
function onVol(e: PointerEvent): void {
  const el = volEl.value;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const v = 1 - Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
  setVolume(v);
}

const pct = computed(() => {
  if (seeking.value) return dragPct.value;
  return player.duration ? (player.current / player.duration) * 100 : 0;
});

/* 帧级歌词时钟：timeupdate 提供真实锚点，rAF 只做1.2秒以内的平滑外推，每次更新自动纠偏。 */
let lyricFrame = 0;
let lyricScrollFrame = 0;
let lyricCenterFallback = 0;
let anchorPosition = Number.NaN;
let anchorAt = 0;
let anchorPlaying = false;

/* 逐字绘制只改当前句的 DOM，不把 60fps 的时钟写进响应式状态。 */
let karaokeRoot: Element | null = null;
let karaokeLine = -2;
let karaokeLinesRef: LyricLine[] | null = null;
let karaokeWordEls: HTMLElement[] = [];
let karaokeWords: LyricWord[] | null = null;
let karaokeTransEls: HTMLElement[] = [];
let karaokeTransWords: LyricWord[] | null = null;
let karaokeStudy = false;
let karaokeFuriRef: unknown = null;

function paintKaraokeLine(lyricTime: number): void {
  const root = lyricsEl.value?.querySelector('.nline.on') ?? null;
  const studyNow = study.value;
  const furiRef = furi.value;
  const hasRuby = studyNow && !!furiRef[activeLine.value]?.length;
  const words = hasRuby ? activeFuriganaWords.value : activeWords.value;
  const transWords = activeTranslationWords.value;
  const detached =
    (karaokeWordEls.length > 0 && !karaokeWordEls[0].isConnected) ||
    (karaokeTransEls.length > 0 && !karaokeTransEls[0].isConnected);
  // 学习模式会用 ruby 替换逐字 span；退出后 DOM 要到下一拍才恢复。
  // 因此既检查节点是否已被替换，也在普通模式下发现 span 尚未就绪时持续重试，不能只跟响应式标志。
  const domPendingJp = !!root && !!words && !karaokeWords;
  const domPendingTr = !!root && !!transWords && !karaokeTransWords;
  if (
    root !== karaokeRoot ||
    activeLine.value !== karaokeLine ||
    lines.value !== karaokeLinesRef ||
    studyNow !== karaokeStudy ||
    furiRef !== karaokeFuriRef ||
    detached ||
    domPendingJp ||
    domPendingTr
  ) {
    karaokeRoot = root;
    karaokeLine = activeLine.value;
    karaokeLinesRef = lines.value;
    karaokeStudy = studyNow;
    karaokeFuriRef = furiRef;
    karaokeWordEls = root && words ? Array.from(root.querySelectorAll<HTMLElement>('.orig .kw')) : [];
    karaokeWords = root && words && karaokeWordEls.length === words.length ? words : null;
    karaokeTransEls = root && transWords ? Array.from(root.querySelectorAll<HTMLElement>('.tr .tw')) : [];
    karaokeTransWords =
      root && transWords && karaokeTransEls.length === transWords.length ? transWords : null;
  }
  if (karaokeWords) paintWordSpans(karaokeWordEls, karaokeWords, lyricTime);
  if (karaokeTransWords) paintWordSpans(karaokeTransEls, karaokeTransWords, lyricTime);
}

function lyricTick(now: number): void {
  const playing = player.playing && !seeking.value;
  const livePosition = currentPlaybackPosition();
  if (anchorPosition !== livePosition || anchorPlaying !== playing) {
    anchorPosition = livePosition;
    anchorAt = now;
    anchorPlaying = playing;
  }
  const estimated = estimatePlaybackTime(
    { position: anchorPosition, at: anchorAt, playing, rate: 1, duration: player.duration },
    now,
  );
  const idx = activeIndexAt(estimated);
  if (idx !== activeLine.value) {
    activeLine.value = idx;
    // rAF 里直接排一次居中，不把保底完全押在 Vue watcher 的调度时机上。
    if (idx >= 0) centerLineWhenReady(idx, centeredOnce ? 'smooth' : 'auto');
  } else if (idx >= 0) {
    // 当前句的 DOM 已就位时再逐字填色；换句的那一帧等 Vue 更新完成，下一帧自然补上。
    paintKaraokeLine(mapLyricTime(estimated, timing.value));
  }
  lyricFrame = window.requestAnimationFrame(lyricTick);
}
window.requestAnimationFrame(lyricTick);

onMounted(() => {
  enter();
  document.body.classList.add('is-nowplaying');
  // 进入歌词页时立即定位当前唱句；还没唱到第一句时由 activeLine 后续触发。
  void nextTick(() => centerActiveLine('auto'));
});

onBeforeUnmount(() => {
  window.cancelAnimationFrame(lyricFrame);
  window.cancelAnimationFrame(lyricScrollFrame);
  if (lyricCenterFallback) window.clearTimeout(lyricCenterFallback);
  leave();
  document.body.classList.remove('is-nowplaying');
});

/* 每一句正在播放的歌词都保持垂直居中：用实际布局位置计算，避开行缩放/字高变化带来的偏差。 */
let centeredOnce = false;
function scrollCurrentLine(idx: number, behavior: ScrollBehavior): void {
  const box = lyricsEl.value;
  if (idx < 0 || !box) return;
  const el = box.children[idx] as HTMLElement | undefined;
  if (!el) return;
  const boxRect = box.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const elCenter = elRect.top - boxRect.top + box.scrollTop + elRect.height / 2;
  const maxTop = Math.max(0, box.scrollHeight - box.clientHeight);
  const target = Math.max(0, Math.min(maxTop, elCenter - box.clientHeight / 2));
  if (lyricScrollFrame) window.cancelAnimationFrame(lyricScrollFrame);
  lyricScrollFrame = 0;
  if (behavior === 'auto') {
    box.scrollTop = target;
    return;
  }
  const from = box.scrollTop;
  const distance = target - from;
  if (Math.abs(distance) < 0.5) {
    box.scrollTop = target;
    return;
  }
  // 自管滚动动画，不依赖原生 smooth 是否被窗口/系统挂起；换句时直接从当前位置继续。
  const startedAt = performance.now();
  const duration = Math.min(460, Math.max(220, Math.abs(distance) * 0.9));
  const step = (now: number): void => {
    const p = Math.min(1, Math.max(0, (now - startedAt) / duration));
    const eased = 1 - Math.pow(1 - p, 3);
    box.scrollTop = from + distance * eased;
    lyricScrollFrame = p < 1 ? window.requestAnimationFrame(step) : 0;
  };
  lyricScrollFrame = window.requestAnimationFrame(step);
}
function centerActiveLine(behavior: ScrollBehavior): void {
  const idx = activeIndexAt(currentPlaybackPosition());
  if (idx < 0) return;
  scrollCurrentLine(idx, behavior);
  centeredOnce = true;
}
/** 等 DOM 换句完成后再居中；动画结束后复核一次，防止窗口挂起或重排把当前句留在偏心位置。 */
function centerLineWhenReady(idx: number, behavior: ScrollBehavior): void {
  void nextTick(() => {
    if (idx < 0 || !lyricsEl.value || activeLine.value !== idx) return;
    scrollCurrentLine(idx, behavior);
    centeredOnce = true;
    if (lyricCenterFallback) window.clearTimeout(lyricCenterFallback);
    lyricCenterFallback = window.setTimeout(() => {
      lyricCenterFallback = 0;
      const box = lyricsEl.value;
      const el = box?.children[idx] as HTMLElement | undefined;
      if (!box || !el || activeLine.value !== idx) return;
      const b = box.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const delta = Math.abs(r.top + r.height / 2 - (b.top + b.height / 2));
      if (delta > 1.5) scrollCurrentLine(idx, 'auto');
    }, 520);
  });
}
// 打开时先无动画定位一次；之后每次换句、歌词/时间轴异步就绪或歌词容器挂载完成，都重新居中。
watch([activeLine, lyricsEl, lines], ([idx]) => {
  if (idx < 0) return;
  centerLineWhenReady(idx, centeredOnce ? 'smooth' : 'auto');
});
watch([study, furi], () => {
  if (!centeredOnce) return;
  const idx = activeLine.value;
  if (idx >= 0) void nextTick(() => scrollCurrentLine(idx, 'smooth'));
});
</script>

<template>
  <div class="nowplay open" :class="{ playing: player.playing }">
    <div class="np-scene" :class="{ on: sceneOn }">
      <div class="np-sky" :class="{ show: skyOn }"></div>
      <div class="np-ink-wrap" :class="{ fade: wrapFade }">
        <div class="np-ink" :class="{ baked: inkBaked, bleed: inkBleed }" :style="inkBaked ? inkStyle : undefined"></div>
      </div>
      <div class="np-sakura-sky" :class="{ show: sakuraSky }"></div>
      <div class="np-sakura-wash" :class="{ show: washShow, settle: washSettle }"></div>
      <div class="np-petals">
        <i v-for="(p, i) in petals" :key="i" class="petal" :style="p"></i>
      </div>
    </div>

    <button class="np-back" :title="t('np.back')" :aria-label="t('np.back')" @click="closeNowPlaying">
      <svg><use href="#i-back" /></svg>
    </button>

    <div class="np-disc" @click="replay">
      <div v-if="player.cdMode" class="np-cd-disc">
        <div class="np-cd-hole"></div>
      </div>
      <div v-else class="np-vinyl">
        <div class="np-label">
          <Cover v-if="album" :album="album" size="sm" :index="coverIndex" />
        </div>
      </div>
    </div>

    <div class="np-head">
      <div class="np-title">{{ player.title || '—' }}</div>
      <div class="np-sub">{{ sub }}</div>
    </div>

    <div ref="lyricsEl" class="np-lyrics" :class="{ study, 'has-lines': lines.length > 0 }">
      <div
        v-for="(l, i) in lines"
        :key="i"
        class="nline"
        :class="{ on: i === activeLine, next: study && i === activeLine + 1 }"
      >
        <div
          class="orig"
          :class="{
            'karaoke-line':
              i === activeLine && (study && furi[i] ? activeFuriganaWords : activeWords),
          }"
        >
          <template v-if="study && furi[i]">
            <template v-if="i === activeLine && activeFuriganaWords">
              <template v-for="(seg, k) in furi[i]" :key="'k' + k">
                <ruby v-if="seg.r && seg.s">
                  <span class="kw" data-state="pending">{{ seg.s }}</span>
                  <rt>{{ seg.r }}</rt>
                </ruby>
                <span v-else-if="seg.s" class="kw" data-state="pending">{{ seg.s }}</span>
              </template>
            </template>
            <template v-else>
              <template v-for="(seg, k) in furi[i]" :key="'s' + k">
                <ruby v-if="seg.r && seg.s">{{ seg.s }}<rt>{{ seg.r }}</rt></ruby>
                <template v-else-if="seg.s">{{ seg.s }}</template>
              </template>
            </template>
          </template>
          <template v-else-if="i === activeLine && activeWords">
            <span v-for="(w, k) in activeWords" :key="k" class="kw" data-state="pending">{{ w.text }}</span>
          </template>
          <template v-else>{{ l.text }}</template>
        </div>
        <div v-if="l.tr" class="tr">
          <template v-if="i === activeLine && activeTranslationWords">
            <span v-for="(w, k) in activeTranslationWords" :key="k" class="tw" data-state="pending">{{ w.text }}</span>
          </template>
          <template v-else>{{ l.tr }}</template>
        </div>
      </div>
      <div v-if="!lines.length" class="np-empty">{{ lyricsLoading ? t('np.loading') : t('np.empty') }}</div>
    </div>
    <div class="np-foot">
      <button class="np-play" :title="t('player.play')" @click="togglePlay">
        <svg><use :href="player.playing ? '#i-pause' : '#i-play'" /></svg>
      </button>
      <span class="np-time">{{ fmt(player.current) }}</span>
      <div
        ref="barEl"
        class="np-bar"
        @pointerdown="onBarDown"
        @pointermove="onBarMove"
        @pointerup="onBarUp"
        @pointercancel="onBarUp"
      >
        <div class="np-fill" :style="{ width: pct + '%' }"></div>
        <div class="np-dot" :style="{ left: pct + '%' }"></div>
      </div>
      <span class="np-time">{{ fmt(player.duration) }}</span>
      <div class="np-sync" :class="{ open: syncOpen }">
        <button
          class="np-ctl np-sync-btn"
          :title="t('np.sync.title')"
          :aria-label="t('np.sync')"
          @click="syncOpen = !syncOpen"
        >
          <svg><use href="#i-sync" /></svg>
        </button>
        <div v-if="syncOpen" class="np-sync-pop">
          <div class="np-sync-title">
            {{ t('np.sync') }}
            <span v-if="player.online && autoScaleLabel" class="np-sync-tag">{{ t('np.sync.auto') }} {{ autoScaleLabel }}</span>
          </div>
          <div class="np-sync-time">{{ t('np.sync.offset') }} {{ offsetLabel }}</div>
          <div class="np-sync-row">
            <button class="np-sync-btn2" :title="t('np.sync.earlier')" @click="nudgeLyric(-0.5)">−0.5</button>
            <button class="np-sync-btn2" :title="t('np.sync.later')" @click="nudgeLyric(0.5)">+0.5</button>
            <button class="np-sync-btn2 np-sync-reset" :title="t('np.sync.resetTitle')" @click="resetLyricTiming">
              {{ t('np.sync.reset') }}
            </button>
          </div>
          <div class="np-sync-hint">
            {{ player.online ? t('np.sync.hintOnline') : t('np.sync.hintLocal') }}
          </div>
        </div>
      </div>
      <button
        class="np-ctl np-study"
        :class="{ on: study }"
          :title="t('np.study')"
          :aria-label="t('np.study')"
        @click="toggleStudy"
      >
        <svg><use href="#i-mic-note" /></svg>
      </button>
      <button
        v-if="desktopLyrics.supported"
        class="np-ctl np-word-btn"
        :class="{ on: desktopLyrics.visible, locked: desktopLyrics.locked }"
        :title="t('desktopLyrics.buttonTitle')"
        :aria-label="t('desktopLyrics.buttonTitle')"
        :aria-pressed="desktopLyrics.visible"
        @click="toggleDesktopLyrics"
      >
        <span class="np-word-mark" aria-hidden="true">词</span>
        <span v-if="desktopLyrics.locked" class="np-word-lock" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            <rect x="5.5" y="10" width="13" height="10" rx="2.5" />
            <path d="M8.3 10V7.4a3.7 3.7 0 0 1 7.4 0V10" />
          </svg>
        </span>
      </button>
      <div class="np-vol" :class="{ open: volOpen }">
        <button class="np-ctl" :title="t('player.volume')" @click="volOpen = !volOpen">
          <svg><use href="#i-vol" /></svg>
        </button>
        <div class="np-vol-pop">
          <div ref="volEl" class="np-vol-bar" @pointerdown="onVol" @pointermove="$event.buttons && onVol($event)">
            <div class="np-vol-fill" :style="{ height: player.volume * 100 + '%' }"></div>
          </div>
          <button class="np-vol-mute" :title="t('player.mute')" @click="setVolume(0)">
            <svg><use href="#i-vol" /></svg>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
