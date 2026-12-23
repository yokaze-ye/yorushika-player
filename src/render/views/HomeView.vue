<script setup lang="ts">
import { computed } from 'vue';
import Cover from '../components/Cover.vue';
import { catalog, go, mvFor, playAlbum, player, playTrack } from '../lib/store';

const featured = computed(() => catalog.albums.find((a) => a.id === 'natsukusa') ?? catalog.albums[0]);
const featuredIndex = computed(() => catalog.albums.indexOf(featured.value));
const mvTitles = computed(() => Object.keys(catalog.mvs).slice(0, 4));
const albumTracks = computed(() => catalog.albums.reduce((n, a) => n + a.tracks.length, 0));
const extraSingles = computed(() => catalog.singles.filter((s) => !s.album).length);

function shuffleAll(): void {
  const titles = catalog.albums.flatMap((a) => a.tracks.map((t) => t.title));
  for (let i = titles.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [titles[i], titles[j]] = [titles[j], titles[i]];
  }
  player.mode = 1;
  void playTrack(titles[0], titles);
}

function openMv(title: string): void {
  const mv = mvFor(title);
  if (!mv) return;
  window.dispatchEvent(new CustomEvent('yoru:open-mv', { detail: title }));
}
</script>

<template>
  <section class="hero">
    <div class="hero-copy">
      <div class="eyebrow">YORUSHIKA · ヨルシカ</div>
      <h1>把夏天写进夜色里，<br /><em>再唱一首不结束的歌。</em></h1>
      <p>{{ catalog.artist.intro }}</p>
      <div class="hero-actions">
        <button class="btn-primary" @click="playAlbum(featured.id)">
          <svg><use href="#i-play" /></svg>播放《{{ featured.title }}》
        </button>
        <button class="btn-ghost" @click="shuffleAll">
          <svg><use href="#i-shuffle" /></svg>随机播放全部
        </button>
      </div>
    </div>
    <div class="hero-art" @click="go('album', { album: featured.id })">
      <Cover :album="featured" size="hero" :index="featuredIndex" variant="light" />
    </div>
  </section>

  <div class="band">
    <div><b>{{ catalog.albums.length }}</b><span>ALBUMS</span></div>
    <div><b>{{ albumTracks }}</b><span>ALBUM TRACKS</span></div>
    <div><b>{{ extraSingles }}</b><span>SINGLES</span></div>
    <div><b>{{ catalog.singles.length }}</b><span>RELEASES</span></div>
    <div><b>{{ Object.keys(catalog.mvs).length }}</b><span>MUSIC VIDEO</span></div>
    <div class="band-note">2017 — 2026<br />YORUSHIKA DISCOGRAPHY</div>
  </div>

  <section class="section">
    <div class="section-head">
      <div><h2>专辑</h2><div class="sub">Discography</div></div>
      <button class="more" @click="go('albums')">查看全部<svg><use href="#i-arrow" /></svg></button>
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
  </section>

  <section class="section">
    <div class="section-head">
      <div><h2>MV 映像</h2><div class="sub">Music Videos</div></div>
      <button class="more" @click="go('mvs')">查看全部<svg><use href="#i-arrow" /></svg></button>
    </div>
    <div class="grid-mv">
      <div v-for="t in mvTitles" :key="t" class="mv-card" @click="openMv(t)">
        <div class="mv-thumb">
          <img v-if="mvFor(t)?.pic" :src="mvFor(t)!.pic" referrerpolicy="no-referrer" loading="lazy" decoding="async" />
          <div class="play-ov"><span><svg><use href="#i-play" /></svg></span></div>
          <div class="mv-dur">{{ mvFor(t)?.dur }}</div>
        </div>
        <div class="mv-meta">
          <b>{{ t }}</b>
          <span>{{ (mvFor(t)?.mvTitle ?? '').replace(/^【[^】]*】/, '').slice(0, 52) }}</span>
        </div>
      </div>
    </div>
  </section>
</template>
