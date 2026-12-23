<script setup lang="ts">
import { beginTrackDrag, albumById, catalog, hasLocal, mvFor, playTrack, player, addToQueue } from '../lib/store';

function openMv(title: string): void {
  window.dispatchEvent(new CustomEvent('yoru:open-mv', { detail: title }));
}

function playSingle(title: string): void {
  void playTrack(title, catalog.singles.map((s) => s.title));
}
</script>

<template>
  <div class="section" style="margin-top: 34px">
    <div class="section-head">
      <div>
        <h2>单曲</h2>
        <div class="sub">
          Singles · {{ catalog.singles.length }} 张数字单曲 · 其中
          {{ catalog.singles.filter((s) => !s.album).length }} 首不在专辑里
        </div>
      </div>
    </div>
    <table class="table">
      <thead>
        <tr><th></th><th>曲名</th><th>收录专辑</th><th>发行</th><th></th></tr>
      </thead>
      <tbody>
        <tr
          v-for="(s, i) in catalog.singles"
          :key="s.id"
          :class="{ playing: player.title === s.title }"
          draggable="true"
          @dragstart="beginTrackDrag(s.title, $event)"
          @click="playSingle(s.title)"
        >
          <td class="idx">{{ String(i + 1).padStart(2, '0') }}</td>
          <td>
            <div class="t-title">
              {{ s.title }}
              <span v-if="hasLocal(s.title)" class="badge local">本地</span>
            </div>
            <div v-if="s.note" class="t-note">{{ s.note }}</div>
          </td>
          <td class="t-album">{{ s.album ? albumById(s.album)?.title ?? '—' : '—' }}</td>
          <td class="t-date">{{ s.date.replace(/-/g, '.') }}</td>
          <td class="t-act">
            <button v-if="mvFor(s.title)" class="mini" title="MV" @click.stop="openMv(s.title)">
              <svg><use href="#i-film" /></svg>
            </button>
            <button class="mini" title="加入播放队列" @click.stop="addToQueue(s.title)">
              <svg><use href="#i-queue" /></svg>
            </button>
            <button class="mini" title="播放" @click.stop="playSingle(s.title)">
              <svg><use href="#i-play" /></svg>
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
