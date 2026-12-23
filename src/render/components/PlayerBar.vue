<script setup lang="ts">
import { computed, ref } from 'vue';
import {
  activeList,
  albumById,
  beginSeek,
  catalog,
  cycleMode,
  endSeek,
  fmt,
  mvFor,
  nextTrack,
  player,
  prevTrack,
  setVolume,
  togglePlay,
} from '../lib/store';
import { t } from '../lib/i18n';
import Cover from './Cover.vue';

const emit = defineEmits<{ (e: 'open-mv'): void; (e: 'toggle-queue'): void; (e: 'open-nowplaying'): void }>();

const seekEl = ref<HTMLDivElement | null>(null);
const volEl = ref<HTMLDivElement | null>(null);
const seeking = ref(false);
const dragPct = ref(0);

const currentAlbum = computed(() => {
  const t = player.title;
  if (!t) return undefined;
  if (player.albumId) return albumById(player.albumId);
  return catalog.albums.find((a) => a.tracks.some((x) => x.title === t));
});
const coverIndex = computed(() => (currentAlbum.value ? catalog.albums.indexOf(currentAlbum.value) : 0));
const subText = computed(() =>
  currentAlbum.value ? currentAlbum.value.title : player.title ? t('player.single') : t('player.pick'),
);
const hasMv = computed(() => !!mvFor(player.title));
const modeTitle = computed(
  () => `${[t('mode.order'), t('mode.shuffle'), t('mode.one')][player.mode]} · ${activeList().length} ${t('unit.trackShort')}`,
);

function ratio(e: PointerEvent, el: HTMLElement | null): number {
  if (!el) return 0;
  const r = el.getBoundingClientRect();
  return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
}

function onSeekDown(e: PointerEvent): void {
  seeking.value = true;
  dragPct.value = ratio(e, seekEl.value) * 100;
  beginSeek();
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function onSeekMove(e: PointerEvent): void {
  if (!seeking.value) return;
  dragPct.value = ratio(e, seekEl.value) * 100;
}
function onSeekUp(): void {
  if (!seeking.value) return;
  seeking.value = false;
  endSeek(dragPct.value / 100);
}

function onVolDown(e: PointerEvent): void {
  setVolume(ratio(e, volEl.value));
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
}
function onVolMove(e: PointerEvent): void {
  if (e.buttons) setVolume(ratio(e, volEl.value));
}

const pct = computed(() => {
  if (seeking.value) return dragPct.value;
  return player.duration ? (player.current / player.duration) * 100 : 0;
});
</script>

<template>
  <div class="player">
    <div class="p-left" @click="emit('open-nowplaying')">
      <div class="p-cover">
        <Cover v-if="currentAlbum" :album="currentAlbum" size="sm" :index="coverIndex" />
      </div>
      <div class="p-meta">
        <div class="p-title">
          {{ player.title || '未在播放' }}
          <span
            v-if="player.online"
            class="online-tag"
            :title="t('player.onlineTitle')"
            :aria-label="t('player.onlineTitle')"
          >
            <span>{{ t('player.onlineBadge') }}</span>
          </span>
        </div>
        <div class="p-sub">{{ subText }}</div>
      </div>
    </div>

    <div class="p-center">
      <div class="p-controls">
        <button
          id="btn-mode"
          class="ctl mode-ctl"
          :class="{ shuffle: player.mode === 1, one: player.mode === 2 }"
          :title="modeTitle"
          :aria-label="modeTitle"
          @click="cycleMode"
        >
          <svg class="ico ico-order"><use href="#i-order" /></svg>
          <svg class="ico ico-shuffle"><use href="#i-shuffle" /></svg>
          <svg class="ico ico-one"><use href="#i-repeat-one" /></svg>
        </button>
        <button class="ctl" title="上一首" @click="prevTrack"><svg><use href="#i-prev" /></svg></button>
        <button class="ctl main-ctl" title="播放 / 暂停" @click="togglePlay">
          <svg><use :href="player.playing ? '#i-pause' : '#i-play'" /></svg>
        </button>
        <button class="ctl" title="下一首" @click="nextTrack(false)"><svg><use href="#i-next" /></svg></button>
      </div>
      <div class="p-seek">
        <span>{{ fmt(player.current) }}</span>
        <div
          ref="seekEl"
          class="bar"
          @pointerdown="onSeekDown"
          @pointermove="onSeekMove"
          @pointerup="onSeekUp"
          @pointercancel="onSeekUp"
        >
          <div class="bar-fill" :style="{ width: pct + '%' }"></div>
          <div class="bar-dot" :style="{ left: pct + '%' }"></div>
        </div>
        <span>{{ fmt(player.duration) }}</span>
      </div>
    </div>

    <div class="p-right">
      <button v-if="hasMv" class="pill" @click="emit('open-mv')"><svg><use href="#i-film" /></svg><span>MV</span></button>
      <div class="vol">
        <button class="ctl" title="音量"><svg><use href="#i-vol" /></svg></button>
        <div ref="volEl" class="vol-bar" @pointerdown="onVolDown" @pointermove="onVolMove">
          <div class="vol-fill" :style="{ width: player.volume * 100 + '%' }"></div>
        </div>
      </div>
      <button id="btn-queue" class="ctl" title="播放队列" @click="emit('toggle-queue')"><svg><use href="#i-queue" /></svg></button>
    </div>
  </div>
</template>
