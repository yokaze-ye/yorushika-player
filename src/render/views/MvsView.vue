<script setup lang="ts">
import { catalog } from '../lib/store';

function openMv(title: string): void {
  window.dispatchEvent(new CustomEvent('yoru:open-mv', { detail: title }));
}
</script>

<template>
  <div class="section" style="margin-top: 34px">
    <div class="section-head">
      <div><h2>MV 映像</h2><div class="sub">Music Videos · {{ Object.keys(catalog.mvs).length }} 支</div></div>
    </div>
    <div class="grid-mv">
      <div v-for="(mv, title) in catalog.mvs" :key="title" class="mv-card" @click="openMv(title)">
        <div class="mv-thumb">
          <img v-if="mv.pic" :src="mv.pic" referrerpolicy="no-referrer" loading="lazy" decoding="async" />
          <div class="play-ov"><span><svg><use href="#i-play" /></svg></span></div>
          <div class="mv-dur">{{ mv.dur }}</div>
        </div>
        <div class="mv-meta">
          <b>{{ title }}</b>
          <span>{{ (mv.mvTitle ?? '').replace(/^【[^】]*】/, '').slice(0, 52) }}</span>
        </div>
      </div>
    </div>
    <div class="mv-note">
      MV 均来自 B 站官方账号或官方投稿的转载，内嵌播放；部分曲目官方未发布 MV，故未收录。<br />点击卡片可在播放器内观看，或跳转 B 站原页面。
    </div>
  </div>
</template>
