/**
 * Yorushika Player · 渲染层入口
 * Copyright (c) 2026 时雨丸子
 * SPDX-License-Identifier: GPL-3.0-only
 */
import { createApp } from 'vue';
import App from './App.vue';
import {
  addToQueue,
  audioInfo,
  beginSeek,
  endSeek,
  openNowPlaying,
  playerInfo,
  nextTrack,
  prevTrack,
  cycleMode,
  playTrack,
  removeFromQueue,
  seekToTime,
  setCaptionColor,
  togglePlay,
  handleExternalMediaKey,
} from './lib/store';
import './styles/app.css';
import './styles/electron-shell.css';

if (window.yoru?.platform === 'linux') {
  document.documentElement.classList.add('platform-linux');
}

createApp(App).mount('#app');

// 调试钩子：只在开发/显式测试构建的 Electron 壳里挂；生产构建会被 Vite 裁掉。
if (__YORU_DEBUG_HOOKS__ && window.yoru) {
  (window as unknown as Record<string, unknown>).__yoru = {
    playTrack,
    openNowPlaying,
    setCaptionColor,
    seekToTime,
    togglePlay,
    audioInfo,
    playerInfo,
    nextTrack,
    prevTrack,
    cycleMode,
    addToQueue,
    removeFromQueue,
    beginSeek,
    endSeek,
    mediaKey: handleExternalMediaKey,
  };
}
