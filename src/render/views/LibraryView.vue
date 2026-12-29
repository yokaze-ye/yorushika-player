<script setup lang="ts">
import { computed, ref } from 'vue';
import { api } from '../lib/api';
import { t } from '../lib/i18n';
import { allTracks, catalog, lib, loadLibrary, pickFolder, pollScan, toast } from '../lib/store';
import type { LibrarySnapshot } from '../lib/types';

const matched = computed(() => Object.keys(lib.map).length);
const total = computed(() => catalog.songs.length);
const pct = computed(() => (total.value ? Math.round((matched.value / total.value) * 100) : 0));
const scanning = computed(() => lib.scan.running);
const scanPct = computed(() => (lib.scan.total ? Math.round((lib.scan.done / lib.scan.total) * 100) : 0));
const isMobile = window.yoru?.platform === 'android';

const matchOpen = ref(false);
const matchQuery = ref('');
const matchTarget = ref<{ name: string; path: string } | null>(null);
const matchResults = computed(() => {
  const q = matchQuery.value.normalize('NFKC').toLowerCase();
  if (!q) return [];
  return allTracks.filter((t) => t.title.normalize('NFKC').toLowerCase().includes(q)).slice(0, 12);
});

async function pickFiles(): Promise<void> {
  const snap = (await api.pickFiles()) as (LibrarySnapshot & { added?: number }) | null;
  if (!snap) return;
  Object.assign(lib, snap);
  await loadLibrary();
  const added = typeof snap.added === 'number' ? snap.added : Object.keys(lib.map).length;
  toast(added ? `已导入，当前已匹配 ${added} 首` : '已导入，但没有匹配到曲目');
}

async function rescan(): Promise<void> {
  if (!lib.folder) {
    toast('尚未选择曲库文件夹');
    return;
  }
  const snap = await api.scan(lib.folder);
  Object.assign(lib, snap);
  await pollScan();
}

function openMatch(name: string, path: string): void {
  matchTarget.value = { name, path };
  matchQuery.value = name.replace(/\.[^.]+$/, '');
  matchOpen.value = true;
}

async function applyMatch(title: string): Promise<void> {
  if (!matchTarget.value) return;
  const res = await fetch(
    `${window.yoru?.apiBase ?? ''}/api/map?path=${encodeURIComponent(matchTarget.value.path)}&title=${encodeURIComponent(title)}`,
  );
  let r: { ok?: boolean; error?: string; message?: string; code?: string } = {};
  try {
    r = (await res.json()) as { ok?: boolean; error?: string; message?: string; code?: string };
  } catch {
    /* 非 JSON 错误响应按失败处理 */
  }
  if (!res.ok || r.ok !== true) {
    const known = ['map_path_not_allowed', 'map_file_missing', 'map_not_audio', 'map_failed'];
    if (r.code && known.includes(r.code)) toast(t(`error.${r.code}`));
    else toast(r.message || r.error ? `匹配失败：${r.message || r.error}` : '匹配失败，请检查文件后重试');
    return;
  }
  matchOpen.value = false;
  toast(`已匹配：${title}`);
  await loadLibrary();
}
</script>

<template>
  <div class="section" style="margin-top: 34px">
    <div class="section-head"><div><h2>我的曲库</h2><div class="sub">Local Library</div></div></div>
    <div class="lib-panel">
      <div class="panel">
        <h3>连接你已有的音乐文件</h3>
        <p>本播放器不内置任何音频。选择音频文件，或扫描一个文件夹，程序会按文件名自动匹配曲目，之后即可离线播放。</p>
        <button type="button" class="drop" @click="pickFiles">
          <div class="big">选择音频文件</div>
          <div class="small">MP3 / FLAC / M4A / WAV / OGG / OPUS · 可多选</div>
        </button>
        <div v-if="!isMobile" class="drop-hint" style="margin-top: 12px">
          或 <button type="button" class="link" @click.stop="pickFolder">扫描整个文件夹</button>，适合整张专辑或整个曲库。
        </div>
        <div class="pathline">
          {{ lib.folder ? lib.folder : matched ? `已导入 ${matched} 首到播放器曲库` : '尚未选择目录' }}
        </div>
        <div v-if="scanning" class="lib-progress">
          <div class="lib-progress-bar"><i :style="{ width: scanPct + '%' }"></i></div>
          <div class="lib-progress-text">正在扫描曲库：{{ lib.scan.done }}/{{ lib.scan.total }} {{ lib.scan.phase }}</div>
        </div>
        <div v-if="!isMobile" class="drop-hint">
          拖入会复制进播放器曲库并永久保存；整张专辑更推荐「扫描整个文件夹」，不占额外空间。副本位置：%LOCALAPPDATA%\YorushikaPlayer\library
        </div>
        <div v-else class="drop-hint">
          Android 版会把选中的音频复制到应用私有目录；卸载应用会同时删除这些副本。第一版暂不支持整目录扫描，请直接多选音频文件。
        </div>
        <div class="hint">
          文件名包含曲名即可，例如 <b>ヨルシカ - ただ君に晴れ.flac</b> 或 <b>01 夏陰、ピアノを弾く.mp3</b>。序号与歌手前缀会自动去除。
        </div>
      </div>

      <div class="panel dark">
        <h3>匹配情况</h3>
        <p>曲库只在本机读取，不上传、不复制文件。</p>
        <div class="stat-row">
          <div><b>{{ matched }}</b><span>已匹配</span></div>
          <div><b>{{ total }}</b><span>曲目总数</span></div>
          <div><b>{{ pct }}%</b><span>完成度</span></div>
        </div>
        <div class="unmatched">
          <template v-if="lib.unmatched.length">
            <div v-for="f in lib.unmatched.slice(0, 40)" :key="f">· {{ f }}</div>
          </template>
          <template v-else>{{ matched ? '没有未匹配的文件。' : '选择文件夹后显示未匹配的文件。' }}</template>
        </div>
        <div v-if="lib.imported.length" class="import-unmatched">
          <h4>已拖入 / 已选择但没识别到（{{ lib.imported.length }}）</h4>
          <div v-for="f in lib.imported.slice(0, 20)" :key="f.path" class="iu-row">
            <span :title="f.path">{{ f.name }}</span>
            <button class="pill" @click="openMatch(f.name, f.path)">手动匹配</button>
          </div>
        </div>
        <div v-if="matched && !scanning" style="margin-top: 18px">
          <button class="pill" @click="rescan">重新扫描</button>
        </div>
      </div>
    </div>

    <div v-if="matchOpen" class="modal open">
      <div class="modal-box">
        <div class="modal-head">
          <div class="modal-title">手动匹配 · {{ matchTarget?.name }}</div>
          <div class="modal-actions">
            <button class="ctl" @click="matchOpen = false"><svg><use href="#i-x" /></svg></button>
          </div>
        </div>
        <div class="modal-body" style="padding: 16px">
          <input v-model="matchQuery" class="match-input" placeholder="搜索曲目" />
          <div class="match-list">
            <button v-for="t in matchResults" :key="t.title" class="match-item" @click="applyMatch(t.title)">
              {{ t.title }}
            </button>
            <div v-if="!matchResults.length" class="empty">没有匹配的曲目</div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
