<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Cover from '../components/Cover.vue';
import { t } from '../lib/i18n';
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
import type { LyricWord } from '../../common/lyrics';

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
const karaokeClock = ref(0);

const offsetLabel = computed(() => formatOffset(timing.value.offset));
const autoScaleLabel = computed(() => {
  const sc = timing.value.scale;
  return sc && Math.abs(sc - 1) >= 0.005 ? `×${sc.toFixed(4)}` : '';
});

function wordStyle(w: LyricWord): Record<string, string> {
  const now = karaokeClock.value;
  if (now >= w.e) return {};
  if (now <= w.t) return { color: 'rgba(17,17,16,.28)' };
  const p = Math.max(0, Math.min(1, (now - w.t) / Math.max(0.02, w.e - w.t))) * 100;
  return {
    color: 'transparent',
    backgroundImage: `linear-gradient(to right, var(--ink) ${p}%, rgba(17,17,16,.28) ${p}%)`,
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
  };
}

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

watch(
  () => [player.current, timing.value, lines.value] as const,
  ([current]) => {
    const idx = activeIndexAt(current);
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
let anchorPosition = Number.NaN;
let anchorAt = 0;
let anchorPlaying = false;
function lyricTick(now: number): void {
  const playing = player.playing && !seeking.value;
  if (anchorPosition !== player.current || anchorPlaying !== playing) {
    anchorPosition = player.current;
    anchorAt = now;
    anchorPlaying = playing;
  }
  const estimated = estimatePlaybackTime(
    { position: anchorPosition, at: anchorAt, playing, rate: 1, duration: player.duration },
    now,
  );
  karaokeClock.value = estimated;
  const idx = activeIndexAt(estimated);
  if (idx !== activeLine.value) activeLine.value = idx;
  lyricFrame = window.requestAnimationFrame(lyricTick);
}
window.requestAnimationFrame(lyricTick);

onMounted(() => {
  enter();
  document.body.classList.add('is-nowplaying');
  // 进入歌词页时只定位一次当前唱句（还没唱到第一句时不滚）。
  void nextTick(() => positionOnOpenOnce());
});

onBeforeUnmount(() => {
  window.cancelAnimationFrame(lyricFrame);
  leave();
  document.body.classList.remove('is-nowplaying');
});

/* 当前唱到哪句：本句快离开视区时才平滑滚到中间（最初版本的跟随行为）。 */
let initialPositionDone = false;
function scrollCurrentLine(idx: number, behavior: ScrollBehavior): void {
  const box = lyricsEl.value;
  if (idx < 0 || !box) return;
  const el = box.children[idx] as HTMLElement | undefined;
  if (!el) return;
  const maxTop = Math.max(0, box.scrollHeight - box.clientHeight);
  const target = Math.max(0, Math.min(maxTop, el.offsetTop - (box.clientHeight - el.offsetHeight) / 2));
  box.scrollTo({ top: target, behavior });
}
function positionOnOpenOnce(): void {
  if (initialPositionDone || !lines.value.length) return;
  initialPositionDone = true;
  const idx = activeIndexAt(player.current);
  if (idx >= 0) scrollCurrentLine(idx, 'auto');
}
// 歌词/时长异步就绪后补一次进入定位；若此时还没唱到第一句则放弃，之后不再自动定位。
watch(() => lines.value.length, (n) => { if (n) void nextTick(() => positionOnOpenOnce()); });
// 最初版本的跟随：当前句离开视区时才平滑滚动，不做手动滚动暂停/强制重定位。
watch(activeLine, (idx) => {
  if (idx < 0) return;
  const box = lyricsEl.value;
  if (!box) return;
  const el = box.children[idx] as HTMLElement | undefined;
  if (!el) return;
  const top = el.offsetTop;
  const bottom = top + el.offsetHeight;
  const viewTop = box.scrollTop;
  const viewBottom = viewTop + box.clientHeight;
  if (top < viewTop + 80 || bottom > viewBottom - 80) {
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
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

    <div ref="lyricsEl" class="np-lyrics" :class="{ study }">
      <div
        v-for="(l, i) in lines"
        :key="i"
        class="nline"
        :class="{ on: i === activeLine, next: study && i === activeLine + 1 }"
      >
        <div class="orig">
          <template v-if="study && furi[i]">
            <template v-for="(seg, k) in furi[i]" :key="k">
              <ruby v-if="seg.r">{{ seg.s }}<rt>{{ seg.r }}</rt></ruby>
              <template v-else>{{ seg.s }}</template>
            </template>
          </template>
          <template v-else-if="i === activeLine && l.words && l.words.length">
            <span v-for="(w, k) in l.words" :key="k" class="kw" :style="wordStyle(w)">{{ w.text }}</span>
          </template>
          <template v-else>{{ l.text }}</template>
        </div>
        <div v-if="l.tr" class="tr">{{ l.tr }}</div>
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
