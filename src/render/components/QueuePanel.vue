<script setup lang="ts">
import { computed, ref } from 'vue';
import { activeListName, addToQueue, moveQueueItem, player, playQueueAt, removeFromQueue } from '../lib/store';

const emit = defineEmits<{ (e: 'close'): void }>();

const items = computed(() => player.queue);
const dragFrom = ref(-1);
const dragOver = ref(-1);
const dropActive = ref(false);

function playAt(i: number): void {
  void playQueueAt(i);
}

function onTrackDrop(e: DragEvent): void {
  const title = e.dataTransfer?.getData('text/yoru-track');
  if (title) {
    e.preventDefault();
    addToQueue(title);
  }
  dropActive.value = false;
}

function onDragStart(i: number, e: DragEvent): void {
  dragFrom.value = i;
  e.dataTransfer?.setData('text/plain', String(i));
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
}

function onDragOver(i: number, e: DragEvent): void {
  e.preventDefault();
  dragOver.value = i;
}

function onDrop(i: number): void {
  const from = dragFrom.value;
  dragFrom.value = -1;
  dragOver.value = -1;
  if (from < 0 || from === i) return;
  moveQueueItem(from, i);
}

function onDragEnd(): void {
  dragFrom.value = -1;
  dragOver.value = -1;
}

function removeAt(i: number): void {
  removeFromQueue(i);
}
</script>

<template>
  <div
    class="queue open"
    :class="{ 'drop-active': dropActive }"
    @dragover.prevent="dropActive = true"
    @dragleave="dropActive = false"
    @drop="onTrackDrop"
  >
    <div class="queue-head">
      <b>播放队列</b>
      <button class="ctl" @click="emit('close')"><svg><use href="#i-x" /></svg></button>
    </div>

    <div class="queue-list">
      <div
        v-for="(t, i) in items"
        :key="t + i"
        class="queue-row"
        :class="{ active: t === player.title, over: dragOver === i, dragging: dragFrom === i }"
        draggable="true"
        @dragstart="onDragStart(i, $event)"
        @dragover="onDragOver(i, $event)"
        @drop="onDrop(i)"
        @dragend="onDragEnd"
        @click="playAt(i)"
      >
        <span class="idx">{{ String(i + 1).padStart(2, '0') }}</span>
        <span class="ttl">{{ t }}</span>
        <button class="row-x" title="移出队列" @click.stop="removeAt(i)">
          <svg><use href="#i-x" /></svg>
        </button>
      </div>

      <div v-if="!items.length" class="queue-empty">
        <b>播放队列是空的</b>
        <span>把歌曲拖进来，或者直接用专辑顺序播放</span>
        <em>当前顺序来自：{{ activeListName() }}</em>
      </div>
    </div>
  </div>
</template>

<style scoped>
.queue-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 9px 10px;
  border-radius: 9px;
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.16s ease;
}
.queue-row:hover {
  background: rgba(255, 255, 255, 0.07);
}
.queue-row.active {
  background: rgba(255, 255, 255, 0.14);
}
.queue-row.over {
  box-shadow: inset 0 2px 0 currentColor;
}
.queue-row.dragging {
  opacity: 0.45;
}
.queue-row .idx {
  font-family: var(--mono);
  font-size: 9px;
  opacity: 0.55;
  width: 18px;
  flex: none;
}
.queue-row .ttl {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12.5px;
}
.queue-row .row-x {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  color: inherit;
  opacity: 0;
  transition: opacity 0.16s ease, background 0.16s ease;
}
.queue-row:hover .row-x {
  opacity: 0.75;
}
.queue-row .row-x:hover {
  opacity: 1;
  background: rgba(255, 255, 255, 0.14);
}
.queue-row .row-x svg {
  width: 12px;
  height: 12px;
}

.queue-empty {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 26px 18px;
  color: #a8a59d;
  text-align: center;
}
.queue-empty b {
  font-family: var(--serif);
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.06em;
  color: inherit;
  opacity: 0.9;
}
.queue-empty span {
  font-size: 11px;
  opacity: 0.7;
}
.queue-empty em {
  font-style: normal;
  font-size: 10px;
  letter-spacing: 0.08em;
  opacity: 0.5;
  margin-top: 4px;
}

.queue.drop-active {
  outline: 1px dashed rgba(255, 255, 255, 0.5);
  outline-offset: -6px;
}
</style>
