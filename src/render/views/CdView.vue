<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { cdPrefs, fmt, playCdTrack, player, setCdEngine, toast } from '../lib/store';
import type { CdStatusResult, CdTrackInfo } from '../lib/types';

const status = ref<CdStatusResult | null>(null);
const loading = ref(false);
const busyTrack = ref(0);
const rippingAll = ref(false);
const progress = ref({ done: 0, total: 0 });

const disc = computed(() => status.value?.disc ?? null);
const drives = computed(() => status.value?.drives ?? []);

function trackTitle(tr: CdTrackInfo): string {
  return tr.title || t('cd.track').replace('{n}', String(tr.track).padStart(2, '0'));
}

async function refresh(): Promise<void> {
  loading.value = true;
  try {
    status.value = await api.cdStatus();
  } finally {
    loading.value = false;
  }
}

async function playOne(tr: CdTrackInfo): Promise<void> {
  if (busyTrack.value || rippingAll.value) return;
  const d = disc.value;
  if (!d) return;
  busyTrack.value = tr.track;
  try {
    const idx = d.tracks.findIndex((x) => x.track === tr.track);
    if (idx >= 0) {
      const albumName = d.recognition?.kind === 'album' ? d.recognition.title || '' : d.name || '';
      await playCdTrack(d.discId, d.tracks, idx, albumName);
    }
  } finally {
    busyTrack.value = 0;
  }
}

async function ripAll(): Promise<void> {
  const d = disc.value;
  if (!d || rippingAll.value || busyTrack.value) return;
  const list = d.tracks.slice();
  rippingAll.value = true;
  progress.value = { done: 0, total: list.length };
  try {
    for (const tr of list) {
      if (!tr.cached) {
        const r = await api.cdRip(tr.track);
        if (!r.ok) {
          toast(r.error ? `${t('cd.ripFail')}: ${r.error}` : t('cd.ripFail'));
          break;
        }
      }
      progress.value = { done: progress.value.done + 1, total: list.length };
      await refresh();
    }
    if (progress.value.done === list.length) toast(t('cd.done'));
  } finally {
    rippingAll.value = false;
  }
}

async function openWavDir(): Promise<void> {
  const r = await api.cdOpenRipDir(disc.value?.discId || '');
  if (!r.ok) toast(r.error ? `${t('cd.openWavDirFail')}: ${r.error}` : t('cd.openWavDirFail'));
}

onMounted(() => {
  void refresh();
});
</script>

<template>
  <div class="section cd-page">
    <div class="section-head">
      <div>
        <h2>{{ t('cd.title') }}</h2>
        <div class="sub">CD AUDIO · OPTICAL DRIVE</div>
      </div>
      <button class="btn-ghost cd-refresh" :disabled="loading" @click="refresh">
        <svg viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3l2.2 2.1" /><path d="M19.5 4.5v4.3h-4.3" /><path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3l-2.2-2.1" /><path d="M4.5 19.5v-4.3h4.3" /></svg>
        {{ t('cd.refresh') }}
      </button>
    </div>

    <div class="cd-tools">
      <div class="cd-engine">
        <span class="cd-tools-label">{{ t('cd.engineLabel') }}</span>
        <div class="cd-engine-switch">
          <button
            type="button"
            class="cd-engine-btn"
            :class="{ active: cdPrefs.engine === 'auto' }"
            data-engine="auto"
            @click="setCdEngine('auto')"
          >{{ t('cd.engineAuto') }}<span class="cd-engine-rec">{{ t('cd.recommended') }}</span></button>
          <button
            type="button"
            class="cd-engine-btn"
            :class="{ active: cdPrefs.engine === 'mci' }"
            data-engine="mci"
            @click="setCdEngine('mci')"
          >{{ t('cd.engineMci') }}</button>
          <button
            type="button"
            class="cd-engine-btn"
            :class="{ active: cdPrefs.engine === 'stream' }"
            data-engine="stream"
            @click="setCdEngine('stream')"
          >{{ t('cd.engineStream') }}</button>
          <button
            type="button"
            class="cd-engine-btn"
            :class="{ active: cdPrefs.engine === 'wav' }"
            data-engine="wav"
            @click="setCdEngine('wav')"
          >{{ t('cd.engineWav') }}</button>
        </div>
      </div>
      <button class="btn-ghost cd-open-dir" @click="openWavDir">
        <svg><use href="#i-folder" /></svg>
        {{ t('cd.openWavDir') }}
      </button>
    </div>

    <div v-if="loading && !status" class="empty"><b>{{ t('cd.detecting') }}</b></div>

    <template v-else>
      <div v-if="!disc" class="empty cd-empty">
        <b>{{ drives.length ? t('cd.noDisc') : t('cd.noDrive') }}</b>
        <span>{{ t('cd.needDisc') }}</span>
        <div v-if="drives.length" class="cd-drives">
          <span v-for="d in drives" :key="d.letter">{{ d.letter }} · {{ d.name }}</span>
        </div>
      </div>

      <template v-else>
        <div class="cd-info">
          <div class="cd-info-main">
            <span class="tag">AUDIO CD</span>
            <h1>{{ disc.recognition?.kind === 'album' && disc.recognition.title ? disc.recognition.title : disc.name || t('cd.title') }}</h1>
            <div class="cd-meta">
              <span>{{ t('cd.drive') }} {{ disc.drive }}</span>
              <span>{{ t('cd.tracks').replace('{n}', String(disc.tracks.length)) }}</span>
              <span>{{ t('cd.total').replace('{t}', fmt(disc.totalDuration)) }}</span>
            </div>
            <div class="cd-rec" :class="disc.recognition?.kind || 'none'">
              <template v-if="disc.recognition?.kind === 'album'">
                {{ t('cd.albumRecognized').replace('{title}', disc.recognition.title || '') }}
              </template>
              <template v-else-if="disc.recognition?.kind === 'live'">
                {{ t('cd.liveRecognized').replace('{title}', disc.recognition.title || '') }}
                <span v-if="disc.recognition.ambiguous"> · {{ t('cd.ambiguous') }}</span>
              </template>
              <template v-else>{{ t('cd.unknownDisc') }}</template>
            </div>
          </div>
          <div class="cd-info-actions">
            <button class="btn-primary" :disabled="rippingAll || busyTrack > 0" @click="ripAll">
              <svg><use href="#i-play" /></svg>
              {{
                rippingAll
                  ? t('cd.ripAllProgress').replace('{done}', String(progress.done)).replace('{total}', String(progress.total))
                  : t('cd.ripAll')
              }}
            </button>
          </div>
        </div>
        <div class="cd-note">{{ t('cd.audioNote') }}</div>

        <div class="cd-tracks">
          <div
            v-for="tr in disc.tracks"
            :key="tr.track"
            class="cd-track"
            :data-track="tr.track"
            :class="{ cached: tr.cached, active: player.title === trackTitle(tr) }"
            @click="playOne(tr)"
          >
            <div class="cd-no">{{ String(tr.track).padStart(2, '0') }}</div>
            <div class="cd-name">
              <b>{{ trackTitle(tr) }}</b>
              <small>{{ fmt(tr.duration) }}</small>
            </div>
            <span class="cd-state">{{ tr.cached ? t('cd.cached') : t('cd.uncached') }}</span>
            <button class="cd-play" :disabled="busyTrack > 0 || rippingAll" @click.stop="playOne(tr)">
              <svg><use href="#i-play" /></svg>
              <span>{{ t('cd.play') }}</span>
            </button>
          </div>
        </div>
      </template>
    </template>
  </div>
</template>

<style scoped>
.cd-page {
  margin-top: 26px;
}
.cd-refresh {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 16px;
}
.cd-refresh svg {
  width: 14px;
  height: 14px;
}
.cd-refresh:disabled {
  opacity: 0.5;
  cursor: default;
}
.cd-tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 16px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
}
.cd-engine {
  display: flex;
  align-items: center;
  gap: 12px;
}
.cd-tools-label {
  font-size: 10.5px;
  color: var(--dim);
  letter-spacing: 0.08em;
}
.cd-engine-switch {
  display: inline-flex;
  padding: 2px;
  border: 1px solid var(--line-2);
  border-radius: 999px;
  background: #fffefb;
}
.cd-engine-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 6px 13px;
  border-radius: 999px;
  font-size: 10.5px;
  color: var(--muted);
  transition: 0.18s;
}
.cd-engine-btn.active {
  background: var(--ink);
  color: var(--white);
}
.cd-engine-rec {
  padding: 1px 5px;
  border: 1px solid currentColor;
  border-radius: 999px;
  font-size: 8px;
  line-height: 1.45;
  letter-spacing: 0.04em;
  opacity: 0.78;
}
.cd-open-dir {
  padding: 8px 16px;
  font-size: 10.5px;
}
.cd-empty {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 40px 0;
}
.cd-drives {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
  font-size: 11px;
  color: var(--muted);
}
.cd-info {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 20px;
  padding: 0 0 22px;
  border-bottom: 1px solid var(--line);
}
.cd-info .tag {
  font-family: var(--mono);
  font-size: 9px;
  letter-spacing: 0.18em;
  color: var(--muted);
  border: 1px solid var(--line-2);
  border-radius: 999px;
  padding: 2px 8px;
}
.cd-info h1 {
  margin: 12px 0 8px;
  font-family: var(--serif);
  font-size: 25px;
  font-weight: 500;
  letter-spacing: 0.04em;
}
.cd-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 14px;
  font-size: 11px;
  color: var(--muted);
  font-family: var(--mono);
}
.cd-rec {
  margin-top: 10px;
  font-size: 10.5px;
  color: var(--dim);
}
.cd-rec.album {
  color: var(--ink);
}
.cd-info-actions .btn-primary {
  white-space: nowrap;
}
.cd-info-actions .btn-primary:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
}
.cd-note {
  font-size: 10.5px;
  color: var(--dim);
  line-height: 1.8;
  padding: 14px 0 18px;
}
.cd-tracks {
  border-top: 1px solid var(--line);
}
.cd-track {
  display: grid;
  grid-template-columns: 42px minmax(0, 1fr) 88px 150px;
  align-items: center;
  gap: 14px;
  padding: 12px 14px;
  border-bottom: 1px solid var(--line);
  border-radius: 12px;
  transition: background 0.16s;
}
.cd-track:hover {
  background: #eeebe1;
}
.cd-track {
  cursor: pointer;
}
.cd-track.active {
  background: var(--ink);
  color: var(--white);
}
.cd-track.active .cd-name b,
.cd-track.active .cd-no,
.cd-track.active .cd-name small,
.cd-track.active .cd-state {
  color: var(--white);
}
.cd-no {
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--dim);
  text-align: right;
}
.cd-name {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}
.cd-name b {
  font-weight: 400;
  font-size: 13.5px;
  letter-spacing: 0.01em;
}
.cd-name small {
  font-family: var(--mono);
  font-size: 10px;
  color: var(--dim);
}
.cd-state {
  font-size: 10px;
  color: var(--dim);
  text-align: right;
}
.cd-track.cached .cd-state {
  color: var(--ink);
}
.cd-play {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--line-2);
  border-radius: 999px;
  font-size: 10.5px;
  color: var(--ink);
  white-space: nowrap;
  transition: 0.18s;
}
.cd-play svg {
  width: 11px;
  height: 11px;
}
.cd-play:hover:not(:disabled) {
  background: var(--ink);
  border-color: var(--ink);
  color: var(--white);
}
.cd-play:disabled {
  opacity: 0.55;
  cursor: default;
}
.cd-track.active .cd-play {
  border-color: rgba(247, 245, 240, 0.45);
  color: var(--white);
}
.cd-track.active .cd-play:hover:not(:disabled) {
  background: var(--white);
  color: var(--ink);
}
</style>
