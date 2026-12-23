<script setup lang="ts">
import { computed } from 'vue';
import Cover from '../components/Cover.vue';
import { allTracks, beginTrackDrag, catalog, go, hasLocal, mvFor, playTrack, ui, addToQueue } from '../lib/store';

const norm = (s: string): string =>
  String(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\u3000]/g, '')
    .replace(/[!-/:-@[-`{-~、。！？「」『』【】〈〉《》・…—–~～'"“”]/g, '');

const albums = computed(() => {
  const q = norm(ui.query);
  return catalog.albums.filter((a) => norm(a.title).includes(q) || norm(a.titleZh).includes(q));
});

const tracks = computed(() => {
  const q = norm(ui.query);
  return allTracks.filter((t) => norm(t.title).includes(q)).slice(0, 60);
});

const queue = computed(() => tracks.value.map((t) => t.title));

function openMv(title: string): void {
  window.dispatchEvent(new CustomEvent('yoru:open-mv', { detail: title }));
}
</script>

<template>
  <div class="section" style="margin-top: 34px">
    <template v-if="albums.length">
      <div class="section-head">
        <div><h2>专辑</h2><div class="sub">{{ albums.length }} 个结果</div></div>
      </div>
      <div class="grid-albums" style="grid-template-columns: repeat(auto-fill, minmax(160px, 1fr))">
        <div v-for="a in albums" :key="a.id" class="album-card" @click="go('album', { album: a.id })">
          <div class="card-cover"><Cover :album="a" size="card" :index="catalog.albums.indexOf(a)" /></div>
          <div class="card-meta"><b>{{ a.title }}</b><span>{{ a.date.slice(0, 4) }} · {{ a.titleZh }}</span></div>
        </div>
      </div>
    </template>

    <div class="section-head" style="margin-top: 36px">
      <div><h2>歌曲</h2><div class="sub">{{ tracks.length }} 个结果</div></div>
    </div>

    <div v-if="tracks.length" class="tracks">
      <div
        v-for="(t, i) in tracks"
        :key="t.title + i"
        class="track"
        draggable="true"
        @dragstart="beginTrackDrag(t.title, $event)"
        @click="playTrack(t.title, queue)"
      >
        <div class="no">{{ String(t.no ?? i + 1).padStart(2, '0') }}</div>
        <div class="tt"><b>{{ t.title }}</b><small>{{ t.albumTitle ?? '单曲' }}</small></div>
        <div class="badges">
          <span class="bslot"><span v-if="hasLocal(t.title)" class="badge local">本地</span></span>
          <span class="bslot"></span>
        </div>
        <div class="acts">
          <button v-if="mvFor(t.title)" class="mini" title="观看 MV" @click.stop="openMv(t.title)">
            <svg><use href="#i-film" /></svg>
          </button>
          <button class="mini" title="加入播放队列" @click.stop="addToQueue(t.title)">
            <svg><use href="#i-queue" /></svg>
          </button>
          <button class="mini" title="播放" @click.stop="playTrack(t.title, queue)">
            <svg><use href="#i-play" /></svg>
          </button>
        </div>
      </div>
    </div>

    <div v-else class="empty"><b>没有找到「{{ ui.query }}」</b><span>试试日文原名或更短的关键词</span></div>
  </div>
</template>
