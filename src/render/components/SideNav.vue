<script setup lang="ts">
import { computed } from 'vue';
import { catalog, go, lib, navCounts, ui, appVersion } from '../lib/store';

const matched = computed(() => Object.keys(lib.map).length);
/** CD / MCI 是 Windows 专属能力；macOS / Linux 上不显示入口，避免点了只得到“不支持”。 */
const onWindows = window.yoru?.platform === 'win32';
</script>

<template>
  <aside class="side">
    <div class="brand">
      <div class="seal"><img src="/logo-mark-black.png" alt="ヨルシカ" draggable="false" /></div>
      <div class="brand-txt"><b>ヨルシカ</b><span>YORUSHIKA</span></div>
    </div>

    <!-- 导航 + 作品目录放在一个可上下滑的容器里，窄屏也能滚 -->
    <div class="side-scroll">
      <nav class="nav">
        <button class="nav-item" :class="{ active: ui.view === 'home' }" @click="go('home')">
          <svg><use href="#i-home" /></svg><span>首页</span>
        </button>
        <button class="nav-item" :class="{ active: ui.view === 'albums' || ui.view === 'album' }" @click="go('albums')">
          <svg><use href="#i-disc" /></svg><span>专辑</span><em>{{ navCounts.albums }}</em>
        </button>
        <button class="nav-item" :class="{ active: ui.view === 'singles' }" @click="go('singles')">
          <svg><use href="#i-note" /></svg><span>单曲</span><em>{{ navCounts.singles }}</em>
        </button>
        <button class="nav-item" :class="{ active: ui.view === 'mvs' }" @click="go('mvs')">
          <svg><use href="#i-film" /></svg><span>MV</span><em>{{ navCounts.mvs }}</em>
        </button>
        <button class="nav-item" :class="{ active: ui.view === 'live' }" @click="go('live')">
          <svg><use href="#i-live" /></svg><span>LIVE</span>
        </button>
        <button v-if="onWindows" class="nav-item" :class="{ active: ui.view === 'cd' }" @click="go('cd')">
          <svg><use href="#i-disc" /></svg><span>CD</span>
        </button>
        <button class="nav-item" :class="{ active: ui.view === 'library' }" @click="go('library')">
          <svg><use href="#i-folder" /></svg><span>我的曲库</span>
        </button>
      </nav>

      <div class="side-label">作品目录</div>
      <div class="side-albums">
        <button
          v-for="a in catalog.albums"
          :key="a.id"
          class="side-album"
          :class="{ active: ui.view === 'album' && ui.albumId === a.id }"
          @click="go('album', { album: a.id })"
        >
          <i><u>{{ a.title[0] }}</u></i><span>{{ a.title }}</span>
        </button>
      </div>
    </div>

    <div class="side-foot">
      <div class="lib-status" :class="{ ok: matched > 0 }">
        <i></i>
        <span>{{ matched > 0 ? `本地曲库 · 已匹配 ${matched} 首` : '未连接本地曲库' }}</span>
      </div>
      <div class="ver">YORUSHIKA PLAYER · {{ appVersion || 'v2.0.0-dev' }}</div>
    </div>
  </aside>
</template>
