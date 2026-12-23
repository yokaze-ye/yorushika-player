<script setup lang="ts">
import { computed } from 'vue';
import Cover from '../components/Cover.vue';
import { albumById, beginTrackDrag, catalog, go, hasLocal, mvFor, playAlbum, player, playTrack, ui, addToQueue } from '../lib/store';

const album = computed(() => albumById(ui.albumId));
const index = computed(() => (album.value ? catalog.albums.indexOf(album.value) : 0));
const trackTitles = computed(() => album.value?.tracks.map((t) => t.title) ?? []);

function playOne(title: string): void {
  void playTrack(title, trackTitles.value);
}

function openMv(title: string): void {
  window.dispatchEvent(new CustomEvent('yoru:open-mv', { detail: title }));
}

/** 专辑 MV：打开这张专辑里第一首有 MV 的曲子 */
function openAlbumMv(): void {
  const track = album.value?.tracks.find((x) => mvFor(x.title));
  if (track) openMv(track.title);
}
</script>

<template>
  <button class="back" @click="go('albums')"><svg><use href="#i-back" /></svg>返回专辑</button>

  <div v-if="!album" class="empty"><b>没有找到这张专辑</b></div>

  <template v-else>
    <div class="album-hero">
      <Cover :album="album" size="lg" :index="index" />
      <div class="album-info">
        <span class="tag">{{ album.type }} · {{ album.date.replace(/-/g, '.') }}</span>
        <h1>{{ album.title }}</h1>
        <div class="zh">{{ album.titleZh }}</div>
        <p class="desc">{{ album.desc }}</p>
        <div class="album-meta">
          <span>{{ album.tracks.length }} 首</span><span>{{ album.tag }}</span><span>{{ catalog.artist.name }}</span>
        </div>
        <div class="album-actions">
          <button class="btn-primary" @click="playAlbum(album.id)"><svg><use href="#i-play" /></svg>播放全部</button>
          <button class="btn-ghost" @click="openAlbumMv"><svg><use href="#i-film" /></svg>专辑 MV</button>
        </div>
      </div>
    </div>

    <div class="tracks">
      <div
        v-for="(t, i) in album.tracks"
        :key="t.id ?? t.title"
        class="track"
        :class="{ playing: player.title === t.title }"
        draggable="true"
        @dragstart="beginTrackDrag(t.title, $event)"
        @click="playOne(t.title)"
      >
        <div class="no">{{ String(i + 1).padStart(2, '0') }}</div>
        <div class="tt"><b>{{ t.title }}</b><small v-if="t.note">{{ t.note }}</small></div>
        <div class="badges">
          <span class="bslot"><span v-if="hasLocal(t.title)" class="badge local">本地</span></span>
          <span class="bslot"><span v-if="mvFor(t.title)" class="badge">MV</span></span>
        </div>
        <div class="acts">
          <button v-if="mvFor(t.title)" class="mini" title="观看 MV" @click.stop="openMv(t.title)">
            <svg><use href="#i-film" /></svg>
          </button>
          <button class="mini" title="加入播放队列" @click.stop="addToQueue(t.title)"><svg><use href="#i-queue" /></svg></button>
          <button class="mini" title="播放" @click.stop="playOne(t.title)"><svg><use href="#i-play" /></svg></button>
        </div>
      </div>
    </div>
  </template>
</template>
