<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { api } from '../lib/api';
import type { Live, LiveSong } from '../lib/types';

const lives = ref<Live[]>([]);
const uploader = ref<{ name: string; mid: number } | undefined>();
const activeId = ref('');
const loading = ref(true);

const active = computed(() => lives.value.find((l) => l.id === activeId.value) ?? lives.value[0]);
onMounted(async () => {
  const pack = await api.lives();
  lives.value = pack.lives;
  uploader.value = pack.uploader;
  activeId.value = pack.lives[0]?.id ?? '';
  loading.value = false;
});

function openAt(song: LiveSong): void {
  const bv = active.value?.fullBvid;
  if (!bv) return;
  window.dispatchEvent(
    new CustomEvent('yoru:open-video', {
      detail: { bvid: bv, title: `${active.value?.title} · ${song.title}`, t: song.t },
    }),
  );
}

function playFull(): void {
  if (active.value?.fullBvid) {
    window.dispatchEvent(
      new CustomEvent('yoru:open-video', { detail: { bvid: active.value.fullBvid, title: active.value.title, t: 0 } }),
    );
  }
}

function openExternal(url: string): void {
  void window.yoru?.call('shell.openExternal', url);
}

function openSpace(mid?: number, name?: string): void {
  if (mid) openExternal(`https://space.bilibili.com/${mid}`);
  else if (name) openExternal(`https://search.bilibili.com/upuser?keyword=${encodeURIComponent(name)}`);
}

function openVideoPage(bvid?: string | null): void {
  if (bvid) openExternal(`https://www.bilibili.com/video/${bvid}`);
}

const kindLabel: Record<string, string> = {
  reading: '朗读',
  inst: '纯音乐',
  intro: '开场',
  outro: '谢幕',
};

function mmss(t: number): string {
  const s = Math.max(0, Math.floor(t));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const two = (n: number): string => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(sec)}` : `${m}:${two(sec)}`;
}
</script>

<template>
  <div class="section live-view">
    <div class="section-head">
      <div>
        <h2>LIVE 现场</h2>
        <div class="sub">Concerts · 点歌直接空降到那一首</div>
      </div>
    </div>

    <div v-if="loading" class="empty"><b>LIVE 数据加载中…</b></div>

    <template v-else>
      <div class="live-tabs">
        <button
          v-for="l in lives"
          :key="l.id"
          class="live-tab"
          :class="{ active: active?.id === l.id }"
          @click="activeId = l.id"
        >
          <b>{{ l.title }}</b>
          <span>{{ l.date }} · {{ l.songs.length }} 段</span>
        </button>
      </div>

      <div v-if="active" class="live-panel">
        <div class="live-head">
          <div>
            <h3>{{ active.title }}</h3>
            <div class="live-meta">
              <span>{{ active.date }}</span>
              <span>{{ active.venue }}</span>
              <span>{{ active.songs.length }} 段</span>
            </div>
          </div>
          <button v-if="active.fullBvid" class="btn-ghost" @click="playFull">
            <svg><use href="#i-play" /></svg>全场从头播
          </button>
        </div>

        <div class="live-credit">
          <div class="credit-row">
            <span class="credit-k">视频</span>
            <span class="credit-v">
              <button class="credit-link" @click="openSpace(uploader?.mid, uploader?.name)">
                {{ uploader?.name || '黯雨流年' }}
              </button>
              <span class="credit-dim">UID {{ uploader?.mid || 21968124 }}</span>
              <button v-if="active.fullBvid" class="credit-link mono" @click="openVideoPage(active.fullBvid)">
                {{ active.fullBvid }}
              </button>
            </span>
          </div>
          <div class="credit-tips">
            高清画质需要登录 B 站账号（点右上「在浏览器打开」登录后再看更清晰）；到这里播放同样计入该 UP 的播放量，喜欢的话去 B 站点个关注。
          </div>
        </div>

        <div class="setlist">
          <button
            v-for="(s, i) in active.songs"
            :key="s.title + i"
            class="set-row"
            :class="{ dim: s.kind === 'reading' || s.kind === 'intro' || s.kind === 'outro' }"
            @click="openAt(s)"
          >
            <span class="set-no">{{ String(i + 1).padStart(2, '0') }}</span>
            <span class="set-time">{{ mmss(s.t) }}</span>
            <span class="set-title">{{ s.title }}</span>
            <span v-if="s.kind" class="set-tag">{{ kindLabel[s.kind] }}</span>
            <span class="set-act"><svg><use href="#i-play" /></svg></span>
          </button>
        </div>
      </div>

      <div v-else class="empty"><b>还没有 LIVE 数据</b></div>
    </template>
  </div>
</template>

<style scoped>
.live-view {
  margin-top: 34px;
}

.live-tabs {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin: 18px 0 22px;
}

.live-tab {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 12px 16px;
  border: 1px solid var(--line-2);
  border-radius: 14px;
  background: #fffefb;
  text-align: left;
  transition: 0.2s ease;
}
.live-tab b {
  font-family: var(--serif);
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.02em;
}
.live-tab span {
  font-family: var(--mono);
  font-size: 9px;
  letter-spacing: 0.1em;
  color: var(--dim);
}
.live-tab:hover {
  border-color: var(--ink);
}
.live-tab.active {
  background: var(--ink);
  color: var(--white);
  border-color: var(--ink);
}
.live-tab.active span {
  color: rgba(247, 245, 240, 0.6);
}

.live-panel {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--line);
  border-radius: var(--r-lg);
  padding: 24px 26px 18px;
  background: #fffefb;
}

.live-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 18px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--line);
}
.live-head h3 {
  font-family: var(--serif);
  font-size: 20px;
  font-weight: 500;
  letter-spacing: 0.02em;
}
.live-meta {
  display: flex;
  gap: 14px;
  margin-top: 8px;
  font-size: 10px;
  letter-spacing: 0.12em;
  color: var(--dim);
  font-family: var(--mono);
}

/* 歌单跟页面一起滚，不单独加滚动条 */

.set-row {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 8px;
  border-radius: 10px;
  text-align: left;
  transition: background 0.16s ease;
  flex: none;
}
.set-row:hover {
  background: rgba(17, 17, 16, 0.05);
}
.set-row.dim {
  opacity: 0.62;
}
.set-no {
  font-family: var(--mono);
  font-size: 9px;
  color: var(--dim);
  width: 20px;
  flex: none;
}
.set-time {
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: 0.04em;
  color: var(--muted);
  width: 54px;
  flex: none;
}
.set-title {
  flex: 1;
  min-width: 0;
  font-family: var(--serif);
  font-size: 15px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.set-tag {
  font-size: 9px;
  letter-spacing: 0.1em;
  color: var(--dim);
  border: 1px solid var(--line-2);
  border-radius: 999px;
  padding: 1px 8px;
  flex: none;
}
.set-act {
  width: 24px;
  display: grid;
  place-items: center;
  color: var(--muted);
  flex: none;
}
.set-act svg {
  width: 14px;
  height: 14px;
}
.set-row:hover .set-act {
  color: var(--ink);
}

.live-credit {
  margin: 12px 0 4px;
  padding: 0 0 12px;
  border-bottom: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.credit-row {
  display: flex;
  gap: 10px;
  align-items: baseline;
  font-size: 10.5px;
  color: var(--muted);
}
.credit-k {
  width: 36px;
  flex: none;
  font-size: 9px;
  letter-spacing: 0.2em;
  color: var(--dim);
  text-transform: uppercase;
}
.credit-v {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: baseline;
}
.credit-link {
  color: var(--ink);
  border-bottom: 1px solid transparent;
  transition: border-color 0.16s ease;
  padding: 0;
}
.credit-link:hover {
  border-color: var(--ink);
}
.credit-link.mono {
  font-family: var(--mono);
  font-size: 9.5px;
  letter-spacing: 0.06em;
  color: var(--dim);
}
.credit-dim {
  font-family: var(--mono);
  font-size: 9px;
  letter-spacing: 0.08em;
  color: var(--dim);
}
.credit-tips {
  margin-top: 2px;
  font-size: 10px;
  line-height: 1.9;
  color: var(--dim);
}
</style>
