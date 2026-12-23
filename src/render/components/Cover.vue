<script setup lang="ts">
import type { Album } from '../lib/types';

const props = defineProps<{
  album: Album;
  size?: 'card' | 'sm' | 'lg' | 'hero';
  index?: number;
  variant?: 'dark' | 'light';
}>();

const base = { card: 210, sm: 52, lg: 290, hero: 300 }[props.size ?? 'card'];
const len = Math.max(1, props.album.title.length);
const fs = Math.max(8.5, Math.min(base * 0.135, (base * 0.78) / (len * 1.14)));
const dark = props.variant ? props.variant === 'dark' : (props.index ?? 0) % 2 === 0;
</script>

<template>
  <div class="cover" :class="[dark ? 'dark' : 'light', size === 'sm' ? 'sm' : size === 'lg' || size === 'hero' ? 'lg' : '']">
    <div class="c-orbit"></div>
    <div class="c-title" :style="{ fontSize: fs.toFixed(1) + 'px' }">{{ album.title }}</div>
    <div class="c-no">{{ String((index ?? 0) + 1).padStart(2, '0') }}</div>
    <div class="c-en">YORUSHIKA</div>
    <img class="c-logo" src="/logo-mark-black.png" alt="" draggable="false" />
    <div class="c-grain"></div>
  </div>
</template>
