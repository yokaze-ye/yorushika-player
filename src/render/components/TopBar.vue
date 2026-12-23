<script setup lang="ts">
import { crumbText, go, ui } from '../lib/store';

const emit = defineEmits<{ (e: 'settings'): void }>();

function onInput(e: Event): void {
  const q = (e.target as HTMLInputElement).value;
  if (q.trim()) go('search', { query: q });
  else if (ui.view === 'search') go('home');
}
</script>

<template>
  <header class="topbar">
    <div class="crumb">{{ crumbText() }}</div>
    <div class="top-actions">
      <div class="search">
        <svg><use href="#i-search" /></svg>
        <input
          :value="ui.view === 'search' ? ui.query : ''"
          type="text"
          placeholder="搜索歌曲、专辑、MV"
          autocomplete="off"
          spellcheck="false"
          @input="onInput"
        />
        <kbd>/</kbd>
      </div>
      <button class="gear" title="设置" @click="emit('settings')"><svg><use href="#i-gear" /></svg></button>
    </div>
  </header>
</template>
