<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import PlayerBar from './components/PlayerBar.vue';
import QueuePanel from './components/QueuePanel.vue';
import SettingsPanel from './components/SettingsPanel.vue';
import UpdateNotice from './components/UpdateNotice.vue';
import SideNav from './components/SideNav.vue';
import TopBar from './components/TopBar.vue';
import { installAutoTranslate } from './lib/i18n';
import { t } from './lib/i18n';
import { checkForUpdates, updates } from './lib/updates';
import { initDesktopLyricsSync } from './lib/desktop-lyrics';
import {
  bili,
  ensureLibraryLoaded,
  hydratePreferences,
  handleExternalMediaKey,
  importPaths,
  loadAbout,
  loadSavedState,
  loadVersion,
  mvFor,
  openNowPlaying,
  player,
  shell,
  stopAllPlayback,
  toast,
  toastMsg,
  toggleFullscreen,
  togglePlay,
  ui,
} from './lib/store';
import AlbumView from './views/AlbumView.vue';
import AlbumsView from './views/AlbumsView.vue';
import HomeView from './views/HomeView.vue';
import LibraryView from './views/LibraryView.vue';
import LiveView from './views/LiveView.vue';
import CdView from './views/CdView.vue';
import MvsView from './views/MvsView.vue';
import NowPlaying from './views/NowPlaying.vue';
import SearchView from './views/SearchView.vue';
import SinglesView from './views/SinglesView.vue';

const views = {
  home: HomeView,
  albums: AlbumsView,
  album: AlbumView,
  singles: SinglesView,
  mvs: MvsView,
  live: LiveView,
  cd: CdView,
  library: LibraryView,
  search: SearchView,
};

const currentView = computed(() => views[ui.view] ?? HomeView);
const settingsOpen = ref(false);
const dragging = ref(false);
const isLinux = window.yoru?.platform === 'linux';

function windowControl(channel: 'window.minimize' | 'window.toggleMaximize' | 'window.close'): void {
  void window.yoru?.call(channel).catch(() => {});
}

/** 通用视频弹窗：MV / LIVE 都走它；t 是起播秒数（B 站 iframe 的 t 参数） */
const modal = reactive({ open: false, bvid: '', page: 1, t: 0, title: '', external: false });
let mvFrameActiveSince = 0;
let mvExternalOpenedAt = 0;
const videoSrc = computed(() => {
  if (!modal.bvid || modal.external) return '';
  const t = modal.t > 0 ? `&t=${modal.t}` : '';
  return `https://player.bilibili.com/player.html?bvid=${modal.bvid}&page=${modal.page}${t}&autoplay=1&high_quality=1&danmaku=1`;
});

function openVideo(bvid: string, title: string, t = 0, page = 1): void {
  if (!bvid) return;
  // 打开 MV / LIVE 前无条件停掉软件里所有正在播放的音乐（audio + CD MCI），避免和视频声叠在一起。
  stopAllPlayback();
  modal.bvid = bvid;
  modal.title = title;
  modal.page = page;
  modal.t = Math.max(0, Math.floor(t));
  modal.external = false;
  mvFrameActiveSince = 0;
  modal.open = true;
}

function openMv(title?: string): void {
  const t = title || player.title;
  const mv = t ? mvFor(t) : null;
  if (mv) openVideo(mv.bvid, t, 0, mv.page ?? 1);
}

function closeMv(): void {
  modal.open = false;
  modal.bvid = '';
  modal.title = '';
  modal.t = 0;
  modal.external = false;
  mvFrameActiveSince = 0;
  mvExternalOpenedAt = 0;
}

/** 在系统浏览器打开 MV 时卸载内部 iframe，避免应用内视频继续播放出声。 */
function openMvExternal(e?: MouseEvent): void {
  if (!modal.bvid) return;
  const url = `https://www.bilibili.com/video/${modal.bvid}?p=${modal.page}`;
  if (!modal.external && mvFrameActiveSince) {
    modal.t += Math.max(0, Math.floor((Date.now() - mvFrameActiveSince) / 1000));
  }
  modal.external = true;
  mvExternalOpenedAt = Date.now();
  mvFrameActiveSince = 0;
  if (window.yoru) {
    e?.preventDefault();
    void window.yoru.call('shell.openExternal', url);
  }
}

function onMvFrameLoad(): void {
  if (modal.open && !modal.external && !mvFrameActiveSince) mvFrameActiveSince = Date.now();
}

/** 从外部浏览器切回软件时，自动恢复内部 MV（从估算的进度继续）。 */
function resumeMvAfterExternal(): void {
  if (!modal.open || !modal.external || Date.now() - mvExternalOpenedAt < 600) return;
  modal.external = false;
  mvFrameActiveSince = 0;
}
function onVisibilityForMv(): void {
  if (document.visibilityState === 'visible') resumeMvAfterExternal();
}

function onOpenMv(e: Event): void {
  const title = (e as CustomEvent<string>).detail;
  if (title) openMv(title);
}

function onOpenVideo(e: Event): void {
  const d = (e as CustomEvent<{ bvid: string; title: string; page?: number; t?: number }>).detail;
  if (d?.bvid) openVideo(d.bvid, d.title, d.t ?? 0, d.page ?? 1);
}

/* ---------------- 拖入导入 ---------------- */
interface FsEntry {
  isFile: boolean;
  isDirectory: boolean;
  fullPath?: string;
  file?: (ok: (f: File) => void, fail?: () => void) => void;
  createReader?: () => {
    readEntries: (ok: (entries: FsEntry[]) => void, fail?: () => void) => void;
  };
}

/** dragleave 会乱序触发，用深度计数避免拖到子元素就闪没 */
const dragDepth = ref(0);

function pathOf(file: File): string {
  try {
    return window.yoru?.pathForFile(file) || '';
  } catch {
    return '';
  }
}

/** 收集拖入文件/文件夹的真实磁盘路径（只传路径，主进程自己复制，稳且不占内存） */
async function collectDroppedPaths(dt: DataTransfer): Promise<string[]> {
  const out = new Set<string>();
  const walk = (entry: FsEntry): Promise<void> =>
    new Promise((resolve) => {
      const addFile = (f: File): void => {
        const p = pathOf(f) || entry.fullPath || '';
        if (p) out.add(p);
        resolve();
      };
      if (entry.isFile && entry.file) {
        entry.file(addFile, () => resolve());
      } else if (entry.isDirectory && entry.createReader) {
        const reader = entry.createReader();
        const readAll = (): void => {
          reader.readEntries(
            (ents) => {
              if (!ents.length) {
                resolve();
                return;
              }
              void (async () => {
                for (const en of ents) await walk(en);
                readAll();
              })();
            },
            () => resolve(),
          );
        };
        readAll();
      } else {
        resolve();
      }
    });

  for (const item of Array.from(dt.items ?? [])) {
    if (item.kind !== 'file') continue;
    const entry = (item as DataTransferItem & { webkitGetAsEntry?: () => FsEntry | null }).webkitGetAsEntry?.();
    if (entry) await walk(entry);
    else {
      const f = item.getAsFile?.();
      const p = f ? pathOf(f) : '';
      if (p) out.add(p);
    }
  }
  // 某些来源（例如从压缩软件拖）拿不到 items，只给 files
  if (!out.size) {
    for (const f of Array.from(dt.files ?? [])) {
      const p = pathOf(f);
      if (p) out.add(p);
    }
  }
  return [...out];
}

/** 只有外部文件拖入才接管；内部拖歌（text/yoru-track）不干扰 */
function isFileDrag(e: DragEvent): boolean {
  const types = e.dataTransfer?.types;
  if (!types) return false;
  const list = Array.from(types);
  return list.includes('Files') && !list.includes('text/yoru-track');
}

async function onDrop(e: DragEvent): Promise<void> {
  dragDepth.value = 0;
  dragging.value = false;
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (!e.dataTransfer) return;
  const paths = await collectDroppedPaths(e.dataTransfer);
  if (!paths.length) {
    toast('没有拿到文件路径，试试用「选择音频文件」');
    return;
  }
  await importPaths(paths);
}

function onDragEnter(e: DragEvent): void {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  dragDepth.value += 1;
  dragging.value = true;
}

function onDragOver(e: DragEvent): void {
  if (!isFileDrag(e)) return;
  e.preventDefault();
  if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
  dragging.value = true;
}

function onDragLeave(e: DragEvent): void {
  dragDepth.value = Math.max(0, dragDepth.value - 1);
  if (dragDepth.value === 0 || !e.relatedTarget) dragging.value = false;
}

/** 拖到一半切窗口 / 取消拖动：收掉遮罩，别让界面卡在「松开导入」 */
function resetDrag(): void {
  dragDepth.value = 0;
  dragging.value = false;
}

/* ---------------- 全局快捷键 ---------------- */
function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return !!el && (/^(INPUT|TEXTAREA)$/.test(el.tagName) || el.isContentEditable);
}

function onKeydown(e: KeyboardEvent): void {
  const typing = isTyping(e.target);
  // 空格只做「播放 / 暂停」：不让它触发当前聚焦的按钮，也不让页面滚动
  if (e.code === 'Space' && !typing) {
    e.preventDefault();
    e.stopPropagation();
    togglePlay();
    return;
  }
  if (e.key === 'F11' || (e.key === 'f' && (e.ctrlKey || e.metaKey))) {
    e.preventDefault();
    void toggleFullscreen();
    return;
  }
  if (e.key === 'Escape') {
    if (modal.open) closeMv();
    else if (ui.queueOpen) ui.queueOpen = false;
    else if (settingsOpen.value) settingsOpen.value = false;
    return;
  }
  if (!typing && e.key === '/') {
    e.preventDefault();
    document.querySelector<HTMLInputElement>('.search input')?.focus();
  }
}

/** 空格在 keyup 上还会触发聚焦按钮的 click，这里一并拦掉，避免「按空格跳到别的页面」 */
function onKeyup(e: KeyboardEvent): void {
  if (e.code === 'Space' && !isTyping(e.target)) {
    e.preventDefault();
    e.stopPropagation();
  }
}

let startupUpdateTimer = 0;
let disposeMediaKeys: (() => void) | undefined;
function scheduleStartupUpdateCheck(): void {
  window.clearTimeout(startupUpdateTimer);
  if (!updates.autoCheck || navigator.onLine === false) return;
  // 等界面稳定再静默检查；不阻塞启动，失败也不会打扰用户。
  startupUpdateTimer = window.setTimeout(() => {
    if (updates.autoCheck && navigator.onLine !== false) void checkForUpdates();
  }, 1500);
}

onMounted(() => {
  initDesktopLyricsSync();
  void ensureLibraryLoaded();
  void loadVersion();
  void loadAbout();
  void loadSavedState();
  // 先从主进程恢复语言等偏好，再启动 DOM 翻译，避免启动时短暂用错语言。
  void hydratePreferences().finally(() => {
    installAutoTranslate();
    scheduleStartupUpdateCheck();
  });
  window.addEventListener('yoru:open-mv', onOpenMv);
  window.addEventListener('yoru:open-video', onOpenVideo);
  window.addEventListener('keydown', onKeydown);
  window.addEventListener('keyup', onKeyup);
  window.addEventListener('dragover', onDragOver);
  window.addEventListener('dragenter', onDragEnter);
  window.addEventListener('dragleave', onDragLeave);
  window.addEventListener('drop', onDrop);
  window.addEventListener('dragend', resetDrag);
  window.addEventListener('blur', resetDrag);
  window.addEventListener('focus', resumeMvAfterExternal);
  document.addEventListener('visibilitychange', onVisibilityForMv);
  disposeMediaKeys = window.yoru?.onMediaKey?.((action) => handleExternalMediaKey(action));
});

watch(
  () => updates.autoCheck,
  (enabled) => {
    if (enabled) scheduleStartupUpdateCheck();
    else window.clearTimeout(startupUpdateTimer);
  },
);

onBeforeUnmount(() => {
  window.clearTimeout(startupUpdateTimer);
  disposeMediaKeys?.();
  window.removeEventListener('yoru:open-mv', onOpenMv);
  window.removeEventListener('yoru:open-video', onOpenVideo);
  window.removeEventListener('keydown', onKeydown);
  window.removeEventListener('keyup', onKeyup);
  window.removeEventListener('dragover', onDragOver);
  window.removeEventListener('dragenter', onDragEnter);
  window.removeEventListener('dragleave', onDragLeave);
  window.removeEventListener('drop', onDrop);
  window.removeEventListener('dragend', resetDrag);
  window.removeEventListener('blur', resetDrag);
  window.removeEventListener('focus', resumeMvAfterExternal);
  document.removeEventListener('visibilitychange', onVisibilityForMv);
});
</script>

<template>
  <svg width="0" height="0" style="position: absolute" aria-hidden="true">
    <defs>
      <symbol id="i-home" viewBox="0 0 24 24"><path d="M4 10.6 12 4l8 6.6V20a1 1 0 0 1-1 1h-4.6v-6.2H9.6V21H5a1 1 0 0 1-1-1z" /></symbol>
      <symbol id="i-disc" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.4" /><circle cx="12" cy="12" r="2.4" /></symbol>
      <symbol id="i-note" viewBox="0 0 24 24"><path d="M9 18.2V6.4l9-2.2v11.6" /><circle cx="6.8" cy="18.2" r="2.4" /><circle cx="15.8" cy="15.8" r="2.4" /></symbol>
      <symbol id="i-film" viewBox="0 0 24 24"><rect x="3.2" y="5" width="17.6" height="14" rx="2" /><path d="M7 5v14M17 5v14M3.2 12h17.6" /></symbol>
      <symbol id="i-folder" viewBox="0 0 24 24"><path d="M3.5 7.5a2 2 0 0 1 2-2h4l2 2.2h7a2 2 0 0 1 2 2v8.8a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" /></symbol>
      <symbol id="i-search" viewBox="0 0 24 24"><circle cx="11" cy="11" r="6.4" /><path d="m16 16 4.4 4.4" /></symbol>
      <symbol id="i-play" viewBox="0 0 24 24"><path d="M7.5 4.8 19 12 7.5 19.2z" fill="currentColor" stroke="none" /></symbol>
      <symbol id="i-pause" viewBox="0 0 24 24"><rect x="6.6" y="4.6" width="3.6" height="14.8" rx="1" fill="currentColor" stroke="none" /><rect x="13.8" y="4.6" width="3.6" height="14.8" rx="1" fill="currentColor" stroke="none" /></symbol>
      <symbol id="i-prev" viewBox="0 0 24 24"><path d="M6 5v14" stroke-width="2" /><path d="M18.5 5.5 8.8 12l9.7 6.5z" fill="currentColor" stroke="none" /></symbol>
      <symbol id="i-next" viewBox="0 0 24 24"><path d="M18 5v14" stroke-width="2" /><path d="M5.5 5.5 15.2 12l-9.7 6.5z" fill="currentColor" stroke="none" /></symbol>
      <symbol id="i-shuffle" viewBox="0 0 24 24"><path d="M3.5 6.5h3.2c4 0 6.6 11 10.6 11h3.2" /><path d="m17.6 14.6 3 2.9-3 2.9" /><path d="M3.5 17.5h3.2c1.5 0 2.8-1.5 4-3.3" /><path d="M13.4 9.6c1.1-1.7 2.4-3.1 3.9-3.1h3.2" /><path d="m17.6 3.6 3 2.9-3 2.9" /></symbol>
      <symbol id="i-order" viewBox="0 0 24 24"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M20 4.4v4.2h-4.2" /></symbol>
      <symbol id="i-repeat-one" viewBox="0 0 24 24"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" /><path d="M20 4.4v4.2h-4.2" /><path d="M12.4 8.9v6.2" stroke-width="2.2" /><path d="M10.6 10.6l1.8-1.7" stroke-width="2.2" /></symbol>
      <symbol id="i-vol" viewBox="0 0 24 24"><path d="M4 9.5h3.4L12 6v12L7.4 14.5H4z" /><path d="M15.6 9a4.2 4.2 0 0 1 0 6" /><path d="M18 6.6a7.4 7.4 0 0 1 0 10.8" /></symbol>
      <symbol id="i-queue" viewBox="0 0 24 24"><path d="M4 6.5h11M4 12h11M4 17.5h7" /><path d="M18 11v9l4-2.6z" fill="currentColor" stroke="none" /></symbol>
      <symbol id="i-x" viewBox="0 0 24 24"><path d="m5.5 5.5 13 13M18.5 5.5l-13 13" /></symbol>
      <symbol id="i-back" viewBox="0 0 24 24"><path d="M14.5 5 7.5 12l7 7" /></symbol>
      <symbol id="i-ext" viewBox="0 0 24 24"><path d="M14 4h6v6" /><path d="M20 4 11 13" /><path d="M18.5 14v5a1.5 1.5 0 0 1-1.5 1.5H5.5A1.5 1.5 0 0 1 4 19V7.5A1.5 1.5 0 0 1 5.5 6H10" /></symbol>
      <symbol id="i-arrow" viewBox="0 0 24 24"><path d="M5 12h14M13 6l6 6-6 6" /></symbol>
      <symbol id="i-gear" viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.1" /><path d="M19.2 14.6a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1.03 1.56V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.11-1.56 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.56-1.03H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.56-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34H9a1.7 1.7 0 0 0 1.03-1.56V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87V9a1.7 1.7 0 0 0 1.56 1.03H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.56 1.03z" /></symbol>
      <symbol id="i-sync" viewBox="0 0 24 24"><path d="M4.5 12a7.5 7.5 0 0 1 12.8-5.3l2.2 2.1" /><path d="M19.5 4.5v4.3h-4.3" /><path d="M19.5 12a7.5 7.5 0 0 1-12.8 5.3l-2.2-2.1" /><path d="M4.5 19.5v-4.3h4.3" /></symbol>
<symbol id="i-mic-note" viewBox="0 0 24 24">
        <rect x="6.6" y="9.2" width="6" height="9" rx="3" />
        <path d="M4.8 13.4a4.8 4.8 0 0 0 9.6 0" />
        <path d="M9.6 18.2V21M7.2 21h4.8" />
        <path d="M18.4 3v4.4" />
        <ellipse cx="17.3" cy="7.8" rx="1.1" ry="0.9" fill="currentColor" stroke="none" />
        <path d="M18.4 3c1-.2 1.8.1 2.2.8" />
      </symbol>
      <symbol id="i-live" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="2.6" />
        <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2" />
        <path d="M5.4 5.4 7 7M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6" />
      </symbol>
    </defs>
  </svg>

  <div
    class="titlebar"
    :class="shell.caption === 'sky' ? 'egg-sky' : shell.caption === 'sakura' ? 'egg-sakura' : ''"
    :style="{ backgroundColor: shell.color, transitionDuration: (shell.ms || 1900) + 'ms' }"
  >
    <div v-if="isLinux" class="tb-drag" aria-hidden="true"></div>
    <span class="tb-mark"><i class="tb-dot"></i>ヨルシカ · YORUSHIKA</span>
    <div v-if="isLinux" class="tb-controls">
      <button type="button" class="tb-btn" title="最小化" aria-label="最小化" @click="windowControl('window.minimize')">
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0 5.5h10" /></svg>
      </button>
      <button type="button" class="tb-btn" title="最大化 / 还原" aria-label="最大化 / 还原" @click="windowControl('window.toggleMaximize')">
        <svg viewBox="0 0 10 10" aria-hidden="true"><rect x="0.8" y="0.8" width="8.4" height="8.4" rx="0.4" /></svg>
      </button>
      <button type="button" class="tb-btn tb-close" title="关闭" aria-label="关闭" @click="windowControl('window.close')">
        <svg viewBox="0 0 10 10" aria-hidden="true"><path d="M0.8 0.8 9.2 9.2M9.2 0.8 0.8 9.2" /></svg>
      </button>
    </div>
  </div>

  <div class="frame">
    <SideNav />
    <main class="main">
      <TopBar @settings="settingsOpen = true" />
      <div class="view">
        <component :is="currentView" />
      </div>
    </main>
  </div>

  <PlayerBar
    @open-mv="openMv()"
    @open-nowplaying="openNowPlaying"
    @toggle-queue="ui.queueOpen = !ui.queueOpen"
  />
  <QueuePanel v-if="ui.queueOpen" @close="ui.queueOpen = false" />
  <NowPlaying v-if="ui.nowPlaying" />

  <SettingsPanel :open="settingsOpen" @close="settingsOpen = false" />
  <UpdateNotice />

  <div class="dropzone" :class="{ show: dragging }">
    <div class="dz-card">
      <img src="/logo-mark-black.png" alt="" draggable="false" />
      <b>松开，导入音乐</b>
      <span>支持文件或文件夹 · 复制进曲库，重新打开也在</span>
    </div>
  </div>

  <div v-if="modal.open" class="modal open mv-modal" @click.self="closeMv">
    <div class="modal-box mv-modal-box">
      <div class="modal-head mv-modal-head">
        <div class="mv-heading">
          <span class="mv-kicker">MV</span>
          <div class="modal-title">{{ modal.title }}</div>
        </div>
        <div class="modal-actions">
          <a
            class="pill ghost"
            :href="`https://www.bilibili.com/video/${modal.bvid}?p=${modal.page}`"
            target="_blank"
            rel="noopener"
            @click="openMvExternal"
          >
            <svg><use href="#i-ext" /></svg><span>{{ t('modal.open') }}</span>
          </a>
          <button class="ctl" @click="closeMv"><svg><use href="#i-x" /></svg></button>
        </div>
      </div>
      <div class="modal-body mv-body">
        <iframe
          v-if="videoSrc"
          :key="videoSrc + (bili.account.loggedIn ? '|login' : '|guest')"
          :src="videoSrc"
          allowfullscreen
          sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
          scrolling="no"
          frameborder="0"
          @load="onMvFrameLoad"
        />
        <div v-else-if="modal.external" class="mv-external-note">{{ t('modal.externalPaused') }}</div>
      </div>
      <div class="modal-foot mv-foot">
        <span class="mv-foot-dot"></span>
        <span>高清画质需要登录 B 站账号（点右上「在浏览器打开」登录后再看更清晰）；到这里播放同样计入该 UP 的播放量，喜欢的话去 B 站点个关注。</span>
      </div>
    </div>
  </div>

  <div v-if="toastMsg" class="toast show">{{ toastMsg }}</div>
</template>
