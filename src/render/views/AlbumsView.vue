<script setup lang="ts">
import Cover from '../components/Cover.vue';
import { catalog, go, playAlbum } from '../lib/store';
</script>

<template>
  <div class="section" style="margin-top: 34px">
    <div class="section-head">
      <div>
        <h2>全部专辑</h2>
        <div class="sub">{{ catalog.albums.length }} 张作品 · {{ catalog.stats.tracks }} 首曲目</div>
      </div>
    </div>
    <div class="grid-albums">
      <div v-for="(a, i) in catalog.albums" :key="a.id" class="album-card" @click="go('album', { album: a.id })">
        <div class="card-cover">
          <Cover :album="a" size="card" :index="i" />
          <div class="card-play" title="播放" @click.stop="playAlbum(a.id)">
            <svg><use href="#i-play" /></svg>
          </div>
        </div>
        <div class="card-meta"><b>{{ a.title }}</b><span>{{ a.date.slice(0, 4) }} · {{ a.titleZh }}</span></div>
      </div>
    </div>
  </div>
</template>
