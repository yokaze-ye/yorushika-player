<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import Cover from '../components/Cover.vue';
import { api, type FuriganaSeg, type LyricLine } from '../lib/api';
import { t } from '../lib/i18n';
import {
  autoTimingForDuration,
  estimatePlaybackTime,
  findActiveLyricIndex,
  formatOffset,
  IDENTITY_TIMING,
  mapLyricTime,
  normalizeTiming,
  type LyricTiming,
} from '../lib/lyricTiming';
import {
  albumById,
  beginSeek,
  catalog,
  closeNowPlaying,
  endSeek,
  fmt,
  player,
  setCaption,
  setCaptionColor,
  setVolume,
  toast,
  togglePlay,
} from '../lib/store';

/* ---------------- 基本展示 ---------------- */
const album = computed(() => {
  if (player.albumId) return albumById(player.albumId);
  return catalog.albums.find((a) => a.tracks.some((t) => t.title === player.title));
});
const coverIndex = computed(() => (album.value ? catalog.albums.indexOf(album.value) : 0));
const sub = computed(() => (album.value ? album.value.title : t('player.single')));

/* ---------------- 歌词 ---------------- */
const lines = ref<LyricLine[]>([]);
const activeLine = ref(-1);
const lyricNow = ref(0);
const lyricsLoading = ref(false);
/** 歌词对应的录音室版本时长（秒，来自网易云搜索结果） */
const refDuration = ref(0);
/** 歌词时间轴适配：恒等 / 按时长缩放 / 用户微调 / CD 分段锚点 */
const timing = ref<LyricTiming>({ ...IDENTITY_TIMING });
const syncOpen = ref(false);
let timingSeq = 0;
let lyricsSeq = 0;
let lyricsSignature = '';

function autoTiming(): LyricTiming {
  if (player.online) return autoTimingForDuration(refDuration.value, player.duration);
  return { ...IDENTITY_TIMING };
}

async function resolveTiming(): Promise<void> {
  const seq = ++timingSeq;
  timing.value = autoTiming();
  const key = player.sourceKey;
  if (!key) return;
  const saved = await api.lyricTiming(key);
  if (seq !== timingSeq) return;
  if (saved) timing.value = normalizeTiming(saved);
}

function nudgeLyric(delta: number): void {
  const base = timing.value;
  const offset = Math.round(((Number(base.offset) || 0) + delta) * 10) / 10;
  timing.value = { ...base, offset, mode: base.anchors?.length ? base.mode : 'manual' };
  void api.saveLyricTiming(player.sourceKey, timing.value);
  toast(`${t('np.sync.toastOffset')} ${formatOffset(offset)}`);
}

function resetLyricTiming(): void {
  void api.saveLyricTiming(player.sourceKey, null);
  timing.value = autoTiming();
  toast(player.online ? t('np.sync.toastResetOnline') : t('np.sync.toastResetLocal'));
}

const offsetLabel = computed(() => formatOffset(timing.value.offset));
const autoScaleLabel = computed(() => {
  const sc = timing.value.scale;
  return sc && Math.abs(sc - 1) >= 0.005 ? `×${sc.toFixed(4)}` : '';
});

/* 学习模式：歌词放大 + 汉字上方标平假名 */
const study = ref(false);
const furi = ref<FuriganaSeg[][]>([]);
const furiLoading = ref(false);

async function loadFurigana(title: string): Promise<void> {
  if (!title || (player.sourceKey.startsWith('cd:') && !player.cdRecognized)) {
    furi.value = [];
    return;
  }
  if (!player.online && player.duration <= 0) {
    // 等音频时长就绪再带时长请求，避免按错误版本取歌词/注音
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

function toggleStudy(): void {
  study.value = !study.value;
  if (study.value && !furi.value.length) void loadFurigana(player.title);
}

async function loadLyrics(title: string): Promise<void> {
  const seq = ++lyricsSeq;
  const duration = !player.online && player.duration > 0 ? player.duration : undefined;
  lyricsSignature = lyricsSignatureFor(title);
  lines.value = [];
  activeLine.value = -1;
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

function lyricsSignatureFor(title: string): string {
  return title + '|' + (player.online ? 'online' : Math.round(player.duration * 10) / 10);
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
      activeLine.value = -1;
      refDuration.value = 0;
      timing.value = { ...IDENTITY_TIMING };
      lyricsLoading.value = false;
      return;
    }
    if (!online && duration <= 0) {
      ++lyricsSeq;
      lyricsSignature = '';
      lines.value = [];
      activeLine.value = -1;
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
    lyricNow.value = current;
  },
  { immediate: true },
);

/* ---------------- 彩蛋注册表（与旧版一致：按曲名 NFKC 精确匹配） ---------------- */
type Egg = { kind: 'enter' } | { kind: 'timed'; at: number; duration: number };
const EGGS: Record<string, Egg> = {
  藍二乗: { kind: 'enter' },
  春泥棒: { kind: 'timed', at: 212, duration: 8 },
};
const eggKey = (t: string): string =>
  String(t || '')
    .normalize('NFKC')
    .replace(/\s+/g, '')
    .trim();
const EGG_BY_KEY: Record<string, Egg> = Object.fromEntries(Object.entries(EGGS).map(([k, v]) => [eggKey(k), v]));
const eggFor = (t?: string): Egg | null => (t ? EGG_BY_KEY[eggKey(t)] ?? null : null);
const npEgg = computed(() => eggFor(player.title));

/* ---------------- 场景状态 ---------------- */
const sceneOn = ref(false);
const skyOn = ref(false);
const inkBleed = ref(false);
const inkBaked = ref(false);
const wrapFade = ref(false);
const sakuraSky = ref(false);
const inkStyle = {
  backgroundImage: 'url(/ink.png)',
  backgroundSize: '100% 100%',
  backgroundPosition: '0 0',
  backgroundRepeat: 'no-repeat',
};
const washShow = ref(false);
const washSettle = ref(false);
const petals = ref<Array<Record<string, string>>>([]);

let timers: number[] = [];
function later(fn: () => void, ms: number): void {
  timers.push(window.setTimeout(fn, ms));
}
function clearTimers(): void {
  timers.forEach((t) => window.clearTimeout(t));
  timers = [];
}

function preloadImage(src: string): Promise<void> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = src;
  });
}

/* ---------------- 墨迹彩蛋（藍二乗） ---------------- */
function playInkEgg(): void {
  const egg = npEgg.value;
  if (!egg || egg.kind !== 'enter') return;
  clearTimers();
  sceneOn.value = true;
  inkBleed.value = false;
  wrapFade.value = false;
  skyOn.value = false;
  void nextTick(() => {
    // 重新触发 CSS 动画
    requestAnimationFrame(() => {
      inkBleed.value = true;
    });
  });
  later(() => {
    // 墨迹晕开的同时，天空渐变与标题栏一起变蓝：同缓动、同时长
    skyOn.value = true;
    setCaptionColor('#5cb3ef', 1900, 'sky');
    later(() => {
      wrapFade.value = true;
    }, 1900);
  }, 700);
}

/* ---------------- 春泥棒樱花彩蛋 ---------------- */
let timedFired = false;
let prewarmed = false;

function makePetals(n: number): Array<Record<string, string>> {
  const out: Array<Record<string, string>> = [];
  for (let i = 0; i < n; i++) {
    out.push({
      '--x': (Math.random() * 104 - 2).toFixed(1) + '%',
      '--s': (10 + Math.random() * 12).toFixed(1) + 'px',
      '--dur': (5.2 + Math.random() * 2).toFixed(2) + 's',
      '--delay': (Math.random() * 2.2).toFixed(2) + 's',
      '--sway': (Math.random() * 260 - 130).toFixed(0) + 'px',
      '--r0': (Math.random() * 140 - 70).toFixed(0) + 'deg',
      '--r1': (Math.random() * 460 - 140).toFixed(0) + 'deg',
      '--o': (0.7 + Math.random() * 0.28).toFixed(2),
    });
  }
  return out;
}

/** 每片花瓣「起飞时间 + 下落时长」，用来算出整批飘完的时刻 */
function petalEndMs(p: Record<string, string>): number {
  return (parseFloat(p['--delay'] || '0') + parseFloat(p['--dur'] || '0')) * 1000;
}

function playSakuraEgg(egg: Egg & { kind: 'timed' }): void {
  clearTimers();
  const total = egg.duration || 8;
  const dur = Math.max(2, Math.min(total, egg.at + total - (player.current || 0)));
  sceneOn.value = true;
  washSettle.value = false;
  washShow.value = true;
  sakuraSky.value = false;
  setCaptionColor('#f9c4d5', 1500, 'sakura');

  const spawned = makePetals(38);
  petals.value = spawned;
  const lastFall = Math.max(...spawned.map(petalEndMs));

  // 晕染完成后整页过渡成「上粉下白」，雾层再慢慢化掉
  later(() => {
    sakuraSky.value = true;
    setCaptionColor('#f7a6c4', 1900, 'sakura');
    later(() => {
      washSettle.value = true;
    }, 1500);
  }, 820);

  // 花瓣不硬切：等每一片都自然落完（动画里已经淡出）再清空节点，粉色背景保留
  later(() => {
    petals.value = [];
    washShow.value = false;
    washSettle.value = false;
  }, Math.max(lastFall, dur * 1000) + 400);
}

function checkTimedEgg(t: number): void {
  const egg = npEgg.value;
  if (!egg || egg.kind !== 'timed') return;
  if (!timedFired && t >= egg.at && t <= egg.at + (egg.duration || 12)) {
    timedFired = true;
    playSakuraEgg(egg);
  }
  if (!prewarmed && t >= egg.at - 12) {
    prewarmed = true;
    void preloadImage('/sakura-wash.png');
    void preloadImage('/sakura-petal.png');
  }
}

/* ---------------- 进场 / 离场 / 换歌 ---------------- */
function resetScene(): void {
  clearTimers();
  sceneOn.value = false;
  skyOn.value = false;
  inkBleed.value = false;
  wrapFade.value = false;
  sakuraSky.value = false;
  washShow.value = false;
  washSettle.value = false;
  petals.value = [];
}

function enter(): void {
  const egg = npEgg.value;
  if (egg?.kind === 'enter') {
    void preloadImage('/ink.png').then(() => {
      inkBaked.value = true;
    });
    later(() => {
      if (npEgg.value === egg && !sceneOn.value) playInkEgg();
    }, 900);
  } else if (egg?.kind === 'timed') {
    void preloadImage('/sakura-wash.png');
    void preloadImage('/sakura-petal.png');
  }
}

function leave(): void {
  resetScene();
  timedFired = false;
  prewarmed = false;
  setCaptionColor('#e7e4dc', 600, 'paper');
}

watch(
  () => player.title,
  (t, old) => {
    if (old && t && t !== old) {
      timedFired = false;
      prewarmed = false;
      resetScene();
      setCaptionColor('#e7e4dc', 600, 'paper');
    }
    if (t) enter();
  },
);

function replay(): void {
  if (npEgg.value?.kind === 'enter') {
    playInkEgg();
  }
}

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
  const idx = activeIndexAt(estimated);
  if (idx !== activeLine.value) activeLine.value = idx;
  lyricNow.value = estimated;
  lyricFrame = window.requestAnimationFrame(lyricTick);
}
window.requestAnimationFrame(lyricTick);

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
          <template v-else-if="l.words?.length">
            <span
              v-for="(w, k) in l.words"
              :key="k"
              class="wseg"
              :class="{ sung: i === activeLine && lyricNow >= mapLyricTime(w.t, timing) }"
            >{{ w.text }}</span>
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
