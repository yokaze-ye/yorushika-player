import { computed, reactive, ref } from 'vue';
import catalogJson from '../data/catalog.json';
import { api } from './api';
import { applyLangPreference, t } from './i18n';
import { loadPrefs, savePrefs } from './prefs';
import { bili, clearBiliCache, loadBiliStatus, loginBili, logoutBili, setBiliMode, setBiliSource } from './bili-state';
import { toast, toastMsg } from './toast';
import { updates } from './updates';
import { sanitizeCdPlaybackEngine, type CdPlaybackEngine } from '../../common/preferences';
import type { MediaKeyAction } from '../../common/jsb';
import type { AboutInfo, Album, BiliResolveResult, Catalog, LibrarySnapshot, Track, ViewName } from './types';

export { bili, clearBiliCache, loadBiliStatus, loginBili, logoutBili, setBiliMode, setBiliSource };
export { toast, toastMsg };

export const catalog = catalogJson as unknown as Catalog;

export const albumById = (id: string): Album | undefined => catalog.albums.find((a) => a.id === id);
export const mvFor = (title: string) => catalog.mvs?.[title] ?? null;

/** 曲目扁平表：搜索与队列用 */
export const allTracks: Array<Track & { albumId?: string; albumTitle?: string; single?: boolean }> = [
  ...catalog.albums.flatMap((a) => a.tracks.map((t) => ({ ...t, albumId: a.id, albumTitle: a.title }))),
  ...catalog.singles
    .filter((s) => !catalog.albums.some((a) => a.tracks.some((t) => t.title === s.title)))
    .map((s) => ({ id: s.id, title: s.title, single: true })),
];

export const ui = reactive({
  view: 'home' as ViewName,
  albumId: '',
  query: '',
  nowPlaying: false,
  /** 播放队列面板是否打开（拖歌时自动打开） */
  queueOpen: false,
});

export function openNowPlaying(): void {
  if (!player.title) return;
  ui.nowPlaying = true;
}

export function closeNowPlaying(): void {
  ui.nowPlaying = false;
}

export type CdEngine = CdPlaybackEngine;

function readCdEngine(): CdEngine {
  try {
    return sanitizeCdPlaybackEngine(localStorage.getItem('yorushika.cdEngine'));
  } catch {
    return 'auto';
  }
}

let cdMciBroken = false;
let cdStreamBroken = false;
let cdStreamStarting = false;
let cdStreamId = '';
/** 每次切 CD 轨/离开 CD 都递增；异步返回时用它丢弃过期结果。 */
let cdLoadSeq = 0;
let cdMciActionBusy = false;
let cdMciWanted: { playing: boolean; seq: number } | null = null;
let cdReloadOnPlay = false;

/** CD 播放方式：自动回退链，或手动只用 MCI / libcdio 缓冲流 / 抓轨 WAV；记忆在 localStorage */
export const cdPrefs = reactive({ engine: readCdEngine() as CdEngine });

const CD_ENGINE_TOASTS: Record<CdEngine, string> = {
  auto: 'cd.engineAutoToast',
  mci: 'cd.engineMciToast',
  stream: 'cd.engineStreamToast',
  wav: 'cd.engineWavToast',
};

export async function setCdEngine(engine: CdEngine): Promise<void> {
  const next = sanitizeCdPlaybackEngine(engine);
  const mciWasBroken = cdMciBroken;
  const streamWasBroken = cdStreamBroken;
  // 手动选到某个引擎，或再次点击它：清掉本次会话的失败标记，允许重新尝试。
  if (next === 'auto' || next === 'mci') cdMciBroken = false;
  if (next === 'auto' || next === 'stream') cdStreamBroken = false;
  const retry =
    next === 'auto'
      ? mciWasBroken || streamWasBroken
      : next === 'mci'
        ? mciWasBroken
        : next === 'stream'
          ? streamWasBroken
          : false;
  if (next === cdPrefs.engine) {
    try {
      localStorage.setItem('yorushika.cdEngine', next);
    } catch {
      /* ignore */
    }
    void savePrefs({ cdEngine: next });
    if (retry && player.cdMode && player.cdTracks.length) await playCdAt(player.qi);
    return;
  }
  cdPrefs.engine = next;
  try {
    localStorage.setItem('yorushika.cdEngine', next);
  } catch {
    /* ignore */
  }
  void savePrefs({ cdEngine: next });
  toast(t(CD_ENGINE_TOASTS[next]));
  if (player.cdMode && player.cdTracks.length) await playCdAt(player.qi);
}

export const lib = reactive<LibrarySnapshot>({
  folder: null,
  map: {},
  files: [],
  unmatched: [],
  imported: [],
  scan: { running: false, done: 0, total: 0, phase: '' },
});

export type PlayMode = 0 | 1 | 2; // 顺序 / 随机 / 单曲循环

export const player = reactive({
  title: '',
  albumId: '',
  playing: false,
  current: 0,
  duration: 0,
  volume: 0.7,
  /** 手动播放队列：默认空，拖歌进来才有内容 */
  queue: [] as string[],
  /** 最近一次点播的上下文（专辑 / 单曲 / 搜索结果），队列为空时播放规则作用在它上面 */
  context: [] as string[],
  contextName: '',
  /** 当前歌在「生效列表」里的位置 */
  qi: -1,
  /** 顺序规则作用在谁身上：最近一次点播来自作品目录还是播放队列 */
  source: 'context' as 'context' | 'queue',
  mode: 0 as PlayMode,
  loading: false,
  /** 当前音源是否来自在线（B 站音轨） */
  online: false,
  /** 在线音源的 bvid（用于按音源保存歌词时间轴；本地为空） */
  bvid: '',
  /** 歌词时间轴的来源 key：local:<曲名> / bili:<bvid>（CD/现场录音以后用 cd:<录音标识>） */
  sourceKey: '',
  /** CD 轨道是否识别出真实曲名（未识别时不要按占位标题抓错歌词） */
  cdRecognized: false,
  /** 当前是否在播放 CD 上下文（顺序/随机/单曲循环作用在整张盘的轨道上） */
  cdMode: false,
  /** CD 是否由 Windows MCI 直接播放（不经过 HTMLAudioElement） */
  cdMci: false,
  cdDiscId: '',
  cdTracks: [] as { track: number; title: string; recognized: boolean; cached: boolean }[],
});

/**
 * 当前生效的播放列表，按「最近一次操作」决定：
 * - 点队列里的歌 → 队列
 * - 点专辑/搜索结果里的歌 → 那份作品目录（哪怕队列里还有歌）
 * - 队列空了 → 回落到作品目录
 */
export function activeList(): string[] {
  if (player.source === 'queue' && player.queue.length) return player.queue;
  if (player.context.length) return player.context;
  if (player.queue.length) return player.queue;
  return player.title ? [player.title] : [];
}

/** 列表名字（界面上提示「当前顺序来自哪张专辑」用） */
export function activeListName(): string {
  if (player.source === 'queue' && player.queue.length) return t('list.queue');
  if (player.context.length) return player.contextName || t('list.work');
  return player.queue.length ? t('list.queue') : t('list.work');
}

/** 版本号（来自 /api/version，左下角与设置面板都显示它） */
export const appVersion = ref('');
export const about = ref<AboutInfo | null>(null);

export async function loadAbout(): Promise<void> {
  about.value = await api.about();
}
export const fullscreen = ref(false);

export async function loadVersion(): Promise<void> {
  try {
    appVersion.value = await api.version();
  } catch {
    appVersion.value = '';
  }
}

/* ---------------- B 站音源 / 账号 ---------------- */
/**
 * 启动时从主进程读取持久化偏好并覆盖模块初始化时的默认值。
 * 本地服务的端口每次启动都可能变化，所以不能把 localStorage 当跨启动存储。
 */
export async function hydratePreferences(): Promise<void> {
  const p = await loadPrefs();
  if (p.lang === 'zh' || p.lang === 'en' || p.lang === 'ja') applyLangPreference(p.lang);
  if (typeof p.biliSource === 'boolean') bili.enabled = p.biliSource;
  if (p.biliMode === 'mix' || p.biliMode === 'bili') bili.mode = p.biliMode;
  if (p.cdEngine === 'auto' || p.cdEngine === 'mci' || p.cdEngine === 'stream' || p.cdEngine === 'wav') {
    cdPrefs.engine = p.cdEngine;
  }
  if (typeof p.autoUpdateCheck === 'boolean') updates.autoCheck = p.autoUpdateCheck;
}

export async function toggleFullscreen(on?: boolean): Promise<void> {
  const next = on ?? !fullscreen.value;
  const r = await window.yoru?.call<boolean>('window.setFullscreen', next);
  fullscreen.value = r?.data ?? next;
  document.body.classList.toggle('is-fullscreen', fullscreen.value);
}

/** 壳层主题：自绘标题条的颜色（纸色 / 天空蓝 / 樱花粉），彩蛋时与页面一起过渡 */
export type CaptionTheme = 'paper' | 'sky' | 'sakura';

export const CAPTION_COLORS: Record<CaptionTheme, string> = {
  paper: '#e7e4dc',
  sky: '#5cb3ef',
  sakura: '#f7a6c4',
};

export const shell = reactive({ caption: 'paper' as CaptionTheme, color: CAPTION_COLORS.paper, ms: 0 });

/** 直接指定颜色与过渡时长（彩蛋里的两段粉色就是这么用的）；theme 决定文字前景 */
export function setCaptionColor(color: string, ms = 0, theme?: CaptionTheme): void {
  shell.color = color;
  shell.ms = ms;
  shell.caption =
    theme ??
    (color === CAPTION_COLORS.sky
      ? 'sky'
      : color === CAPTION_COLORS.sakura
        ? 'sakura'
        : color === CAPTION_COLORS.paper
          ? 'paper'
          : shell.caption);
  void window.yoru?.call('window.setCaption', { color, ms });
}

export function setCaption(theme: CaptionTheme, ms = 1900): void {
  setCaptionColor(CAPTION_COLORS[theme], ms);
}

export const hasLocal = (title: string): boolean => !!lib.map[title];

/* ---------------- 播放器 ---------------- */

const audio = new Audio();
audio.preload = 'metadata';

/* ---------------- 音量渐变（切歌 / 拖动进度条都用它） ---------------- */
let fadeToken = 0;
function fadeTo(target: number, ms: number): Promise<void> {
  const my = ++fadeToken;
  const from = audio.volume;
  if (ms <= 0) {
    audio.volume = target;
    return Promise.resolve();
  }
  const t0 = performance.now();
  return new Promise((resolve) => {
    const tick = (): void => {
      if (my !== fadeToken) {
        resolve();
        return;
      }
      const p = Math.min(1, (performance.now() - t0) / ms);
      audio.volume = Math.max(0, Math.min(1, from + (target - from) * p));
      // 用定时器而不是 requestAnimationFrame：页面不可见/刚 reload 时 rAF 可能停掉，
      // 而 startPlayback 要等这个 Promise 才能设置曲名、开始下一首，不能把播放逻辑挂在渲染帧上。
      if (p < 1) window.setTimeout(tick, 16);
      else resolve();
    };
    window.setTimeout(tick, 16);
  });
}

audio.addEventListener('timeupdate', () => {
  if (player.cdMode && player.cdMci) return;
  player.current = audio.currentTime;
  if (player.title && !player.cdMode && Date.now() - lastStateSaveAt > 5000) {
    lastStateSaveAt = Date.now();
    void api.saveState({ lastTitle: player.title, position: player.current });
  }
});
let lastStateSaveAt = 0;
audio.addEventListener('durationchange', () => {
  if (player.cdMode && player.cdMci) return;
  player.duration = isFinite(audio.duration) ? audio.duration : 0;
});
audio.addEventListener('play', () => {
  if (!(player.cdMode && player.cdMci)) player.playing = true;
});
audio.addEventListener('pause', () => {
  if (!(player.cdMode && player.cdMci)) player.playing = false;
});
audio.addEventListener('ended', () => {
  if (!(player.cdMode && player.cdMci)) nextTrack(true);
});
audio.addEventListener('error', () => {
  if (
    player.cdMode &&
    !player.cdMci &&
    cdPrefs.engine === 'stream' &&
    !cdStreamStarting &&
    cdStreamId &&
    String(audio.src).includes('id=' + cdStreamId)
  ) {
    // 手动选的缓冲流失败：不自动改播 WAV，停在原地；再次点播放会重新尝试缓冲流。
    cdStreamBroken = true;
    cdStreamId = '';
    player.playing = false;
    cdReloadOnPlay = true;
    void api.cdStreamClose();
    toast(t('cd.streamUnavailable'));
    return;
  }
  if (
    !player.cdMode ||
    player.cdMci ||
    cdPrefs.engine !== 'auto' ||
    cdStreamBroken ||
    cdStreamStarting ||
    !cdStreamId ||
    !String(audio.src).includes('id=' + cdStreamId)
  ) {
    return;
  }
  // 缓冲流在中途失效：本次会话不再重试流式，回退到抓轨 WAV，避免反复报错。
  // 自动模式下 MCI 已先失败过，所以这里会直接进入 WAV 兜底。
  cdStreamBroken = true;
  void api.cdStreamClose();
  toast(t('cd.streamFallback'));
  void playCdAt(player.qi);
});

export const fmt = (t: number): string => {
  if (!isFinite(t) || t <= 0) return '0:00';
  const s = Math.floor(t);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

export function setVolume(v: number): void {
  player.volume = Math.max(0, Math.min(1, v));
  fadeToken++; // 手动调音量时取消进行中的渐变
  audio.volume = player.volume;
  void api.saveState({ volume: player.volume });
}

/**
 * 歌词/桌面歌词用的实时播放位置：直接读 audio.currentTime，不能等 player.current 的 4Hz timeupdate。
 * CD MCI 不走 HTMLAudio，仍用主进程轮询出来的 player.current。
 */
export function currentPlaybackPosition(): number {
  if (player.cdMode && player.cdMci) return player.current;
  if (!player.title && !player.cdMode) return player.current;
  const t = audio.currentTime;
  if (Number.isFinite(t) && (audio.readyState > 0 || player.playing)) return t;
  return player.current;
}

/** 启动时恢复音量/播放模式/队列；上次曲目只做准备，不自动出声。 */
export async function loadSavedState(): Promise<void> {
  const s = await api.loadState();
  const v = Number(s.volume);
  if (Number.isFinite(v) && v >= 0 && v <= 1) {
    player.volume = v;
    audio.volume = v;
  }
  if (s.mode === 0 || s.mode === 1 || s.mode === 2) player.mode = s.mode;
  if (Array.isArray(s.queue)) player.queue = s.queue.filter((x): x is string => typeof x === 'string').slice(0, 1000);
  const last = String(s.lastTitle || '');
  if (!last || player.title) return;
  await ensureLibraryLoaded();
  if (player.title || !lib.map[last]) return;
  const pos = Math.max(0, Number(s.position) || 0);
  player.title = last;
  player.source = 'context';
  player.context = [last];
  player.contextName = '';
  player.qi = 0;
  player.sourceKey = 'local:' + last;
  player.online = false;
  player.playing = false;
  player.current = 0;
  audio.src = api.audioUrl(last);
  audio.volume = player.volume;
  audio.addEventListener(
    'loadedmetadata',
    () => {
      if (player.title !== last) return;
      const max = Math.max(0, (Number.isFinite(audio.duration) ? audio.duration : 0) - 1);
      audio.currentTime = Math.min(pos, max);
      player.current = audio.currentTime;
    },
    { once: true },
  );
}

export function seekTo(ratio: number): void {
  if (!player.duration) return;
  if (player.cdMode && player.cdMci) {
    void api.cdMciPost('seek', { seconds: ratio * player.duration }).then((r) => {
      if (r.ok) player.current = r.positionMs / 1000;
    });
    return;
  }
  audio.currentTime = Math.max(0, Math.min(1, ratio)) * player.duration;
}

/** 拖动进度条：按下时静音淡出，松手只跳一次并淡入（对齐旧版行为） */
export function beginSeek(): void {
  if (!(player.cdMode && player.cdMci)) void fadeTo(0, 120);
}

export function endSeek(ratio: number): void {
  seekTo(ratio);
  if (!(player.cdMode && player.cdMci)) void fadeTo(player.volume, 320);
  void api.saveState({ volume: player.volume });
}

/** 调试用：音频元素的真实状态（测试里判断到底有没有在放） */
export function audioInfo(): Record<string, unknown> {
  return {
    src: audio.src,
    paused: audio.paused,
    time: audio.currentTime,
    duration: Number.isFinite(audio.duration) ? audio.duration : 0,
    volume: audio.volume,
    readyState: audio.readyState,
    error: audio.error ? audio.error.code : null,
  };
}

/** 调试用：当前音源/时长状态（测试里验证换源后进度与歌词时间轴） */
export function playerInfo(): Record<string, unknown> {
  return {
    title: player.title,
    online: player.online,
    bvid: player.bvid,
    sourceKey: player.sourceKey,
    duration: player.duration,
    current: player.current,
    playing: player.playing,
    loading: player.loading,
    cdMode: player.cdMode,
    cdMci: player.cdMci,
    mciBusy: cdMciActionBusy,
    qi: player.qi,
    mode: player.mode,
    volume: player.volume,
    contextLength: player.context.length,
  };
}

/** 全局媒体键/耳机按键的统一入口（主进程 globalShortcut → preload 事件 → 这里）。 */
export function handleExternalMediaKey(action: MediaKeyAction): void {
  if (action === 'playpause') {
    if (player.title || player.cdMode) togglePlay();
    return;
  }
  if (action === 'next') {
    nextTrack();
    return;
  }
  if (action === 'prev') {
    prevTrack();
    return;
  }
  if (action === 'stop') {
    if (!player.title) return;
    if (player.cdMode && player.cdMci) {
      void (async () => {
        if (player.playing) {
          const paused = await api.cdMciPost('pause');
          if (paused.ok !== false) {
            player.playing = !!paused.playing;
            player.current = paused.positionMs / 1000;
          }
        }
        const rewound = await api.cdMciPost('seek', { seconds: 0 });
        if (rewound.ok) player.current = rewound.positionMs / 1000;
        void api.saveState({ lastTitle: player.title, position: 0 });
      })();
      return;
    }
    if (player.playing) togglePlay();
    audio.currentTime = 0;
    player.current = 0;
    void api.saveState({ lastTitle: player.title, position: 0 });
  }
}

/** 按秒跳转（调试 / 测试用） */
export function seekToTime(sec: number): void {
  if (!player.duration) return;
  if (player.cdMode && player.cdMci) {
    void api.cdMciPost('seek', { seconds: sec }).then((r) => {
      if (r.ok) player.current = r.positionMs / 1000;
    });
    return;
  }
  audio.currentTime = Math.max(0, Math.min(player.duration, sec));
}

export function togglePlay(): void {
  if (!player.title) return;
  if (player.cdMode && player.loading) return;
  if (player.cdMode && !player.cdMci && cdReloadOnPlay) {
    cdReloadOnPlay = false;
    void playCdAt(player.qi);
    return;
  }
  if (player.cdMode && player.cdMci) {
    const target = cdMciWanted?.playing ?? player.playing;
    queueCdMciPlayback(!target);
    return;
  }
  if (audio.paused) {
    audio.volume = 0;
    void audio
      .play()
      .then(() => {
        if (!audio.paused) void fadeTo(player.volume, 320);
      })
      .catch((e: unknown) => {
        if ((e as { name?: string } | undefined)?.name !== 'AbortError') toast(t('toast.playFailLocal'));
      });
  } else {
    // 立即暂停（CD 缓冲流与普通音源一致）：不等待淡出，暂停点就是当前进度。
    fadeToken++;
    audio.pause();
    audio.volume = player.volume;
    player.current = audio.currentTime;
    void api.saveState({ lastTitle: player.title, position: player.current });
  }
}

/**
 * 停掉软件里所有正在发声的音乐：本地/B 站在线音频（共用 audio）和 CD MCI。
 * 不看 player.playing 的缓存状态，直接停，避免状态没来得及更新时 MV 和音乐叠在一起。
 */
export function stopAllPlayback(): void {
  cdLoadSeq++;
  cdMciWanted = null;
  if (player.cdMode) player.loading = false;
  fadeToken++;
  try {
    audio.pause();
    audio.volume = player.volume;
  } catch {
    /* audio 尚未初始化时忽略 */
  }
  player.playing = false;
  if (player.cdMode) {
    if (player.cdMci) {
      queueCdMciPlayback(false);
    } else {
      // CD 正在起播但 cdMci 还没置位时，也要让可能在途的 MCI 在本次操作之后停掉。
      void api.cdMciPost('stop').catch(() => {});
    }
  } else if (player.cdMci) {
    player.cdMci = false;
    void api.cdMciPost('stop').catch(() => {});
  }
}

let onlineNoticeShown = false;

/** 在线音源（B 站视频音轨）开始播放：对用户来说就是直接听歌 */
async function playResolvedOnline(title: string, res: BiliResolveResult): Promise<void> {
  player.title = title;
  player.cdRecognized = false;
  player.cdMode = false;
  player.online = true;
  player.bvid = res.bvid || '';
  player.sourceKey = res.bvid ? 'bili:' + res.bvid : 'bili:' + title;
  player.current = 0;
  player.duration = res.duration || 0;
  player.loading = true;
  audio.src = api.biliAudioUrl(title, res.bvid || '');
  audio.volume = 0;
  try {
    await audio.play();
    void fadeTo(player.volume, 320);
    if (!onlineNoticeShown) {
      onlineNoticeShown = true;
      toast(t('toast.onlineNotice'));
    }
  } catch {
    toast(t('toast.onlinePlayFail'));
  } finally {
    player.loading = false;
  }
  await api.saveState({ lastTitle: title, position: 0 });
}

/** 真正装载并播放一首歌（不改队列）：淡出旧歌 → 换源 → 淡入新歌 */
async function startPlayback(title: string): Promise<void> {
  cdLoadSeq++;
  cdMciWanted = null;
  cdReloadOnPlay = false;
  if (player.cdMode || player.cdMci) await leaveCd();
  await fadeTo(0, 160);
  player.title = title;
  player.cdRecognized = false;
  player.cdMode = false;
  player.cdTracks = [];
  player.cdDiscId = '';
  player.current = 0;
  player.duration = 0;
  player.loading = true;
  player.online = false;
  player.bvid = '';
  player.sourceKey = 'local:' + title;

  // 仅 B 站模式：即使本地有文件也走在线音源；混合模式（默认）本地优先
  const biliOnly = bili.enabled && bili.mode === 'bili';
  const file = biliOnly ? undefined : lib.map[title];
  if (!file) {
    // 本地没有：先看用户是否允许用 B 站音源
    if (bili.enabled) {
      const res = await api.biliResolve(title);
      if (res.ok) {
        await playResolvedOnline(title, res);
        return;
      }
      player.loading = false;
      toast(res.error ? t('toast.onlineUnavailableDetail').replace('{e}', res.error) : t('toast.onlineUnavailable'));
      if (mvFor(title)) {
        toast(t('toast.localNoAudioOpenMv'));
        window.dispatchEvent(new CustomEvent('yoru:open-mv', { detail: title }));
      }
      return;
    }
    player.loading = false;
    // 和旧版一致：本地没有音源时自动打开 MV，而不是干瞪眼
    if (mvFor(title)) {
      toast(t('toast.localNoAudioOpenMv'));
      window.dispatchEvent(new CustomEvent('yoru:open-mv', { detail: title }));
    } else {
      toast(t('toast.localNoAudio'));
    }
    return;
  }
  audio.src = api.audioUrl(title);
  audio.volume = 0;
  try {
    await audio.play();
    void fadeTo(player.volume, 320);
  } catch {
    // 本地文件可能被移动/删除，或格式不支持：启用了 B 站音源就自动接上，
    // 不能因为一条过期映射就让整首歌播不了。
    if (bili.enabled) {
      const res = await api.biliResolve(title);
      if (res.ok) {
        await playResolvedOnline(title, res);
        return;
      }
      toast(
        res.error
          ? t('toast.localReadFailDetail').replace('{e}', res.error)
          : t('toast.localReadFailOnlineFail'),
      );
    } else {
      toast(t('toast.localReadFail'));
    }
  } finally {
    player.loading = false;
  }
  await api.saveState({ lastTitle: title, position: 0 });
}

/** 播放某首歌；context 是这次点播的作品目录（点专辑/搜索时顺序就跟着它走） */
export async function playTrack(title: string, context?: string[], contextName?: string): Promise<void> {
  if (context && context.length) {
    player.context = context.slice();
    player.contextName = contextName ?? '';
  } else if (!player.context.length) {
    player.context = [title];
    player.contextName = '';
  }
  // 点作品目录里的歌：顺序规则回到这份目录（队列里还有歌也不影响）
  player.source = 'context';
  player.qi = activeList().indexOf(title);
  await startPlayback(title);
}

/** 播放 CD 的某一轨：把整张盘的轨道装进播放上下文，顺序/随机/单曲循环就能作用在整张 CD 上 */
export async function playCdTrack(
  discId: string,
  tracks: Array<{ track: number; title?: string; cached?: boolean }>,
  index: number,
  albumName = '',
): Promise<void> {
  if (!tracks.length || !tracks[index]) return;
  if (player.cdDiscId && player.cdDiscId !== discId) {
    cdMciBroken = false;
    cdStreamBroken = false;
  }
  player.cdDiscId = discId;
  player.cdTracks = tracks.map((tr) => ({
    track: tr.track,
    title: tr.title || t('cd.track').replace('{n}', String(tr.track).padStart(2, '0')),
    recognized: !!tr.title,
    cached: !!tr.cached,
  }));
  player.context = player.cdTracks.map((tr) => tr.title);
  player.contextName = albumName || t('cd.title');
  player.source = 'context';
  player.cdMode = true;
  player.qi = index;
  await playCdAt(index);
}

let cdMciTimer = 0;
let cdMciPolling = false;
let cdEndLatch = false;

function stopCdMciPolling(): void {
  if (cdMciTimer) {
    window.clearInterval(cdMciTimer);
    cdMciTimer = 0;
  }
}

async function pollCdMci(): Promise<void> {
  if (cdMciPolling) return;
  cdMciPolling = true;
  const seq = cdLoadSeq;
  try {
    if (!player.cdMode || !player.cdMci) {
      stopCdMciPolling();
      return;
    }
    const s = await api.cdMciStatus();
    if (seq !== cdLoadSeq || !player.cdMode || !player.cdMci) return;
    if (!s.ok || !s.opened) {
      // MCI helper 退出、光驱被拔出或状态查询持续失败时，不能留下一个“假装在播放”的界面。
      // 本次会话标记 MCI 不可用，让自动模式按 libcdio 缓冲流 → WAV 的顺序接管。
      const wasPlaying = player.playing;
      stopCdMciPolling();
      cdMciWanted = null;
      cdMciBroken = true;
      player.cdMci = false;
      player.playing = false;
      if (cdPrefs.engine !== 'auto') {
        // 手动选的 MCI 退出：不自动改用缓冲流/WAV，下次点播放重新尝试 MCI。
        cdReloadOnPlay = true;
        toast(t('cd.mciUnavailable'));
        return;
      }
      if (wasPlaying) {
        toast(t('cd.mciFallback'));
        void playCdAt(player.qi);
      } else {
        // 暂停中 helper 退出：不要擅自从头出声。界面保持暂停，用户再次点播放时再装载回退音源。
        cdReloadOnPlay = true;
        toast(t('cd.mciStopped'));
      }
      return;
    }
    if (s.durationMs > 0) player.duration = s.durationMs / 1000;
    player.current = Math.max(0, Math.min(player.duration || 0, s.positionMs / 1000));
    if (s.ended) {
      player.playing = false;
      if (!cdEndLatch) {
        cdEndLatch = true;
        stopCdMciPolling();
        nextTrack(true);
      }
    } else {
      cdEndLatch = false;
      if (!cdMciActionBusy && !cdMciWanted) player.playing = !!s.playing;
    }
  } finally {
    cdMciPolling = false;
  }
}

function startCdMciPolling(): void {
  stopCdMciPolling();
  cdEndLatch = false;
  cdStreamId = '';
  cdMciTimer = window.setInterval(() => {
    void pollCdMci();
  }, 250);
  void pollCdMci();
}

/**
 * MCI 播放/暂停采用“最新目标状态”队列：
 *   快速连点只保留最后一次意图；服务端本身也串行化控制命令。
 * 切轨/离开 CD 后旧请求返回不会改写新会话状态。
 */
function queueCdMciPlayback(want: boolean): void {
  if (!player.cdMode || !player.cdMci) return;
  cdMciWanted = { playing: want, seq: cdLoadSeq };
  player.playing = want;
  if (cdMciActionBusy) return;
  cdMciActionBusy = true;
  void (async () => {
    try {
      for (;;) {
        const request: { playing: boolean; seq: number } | null = cdMciWanted;
        if (!request) break;
        if (request.seq !== cdLoadSeq || !player.cdMode || !player.cdMci) {
          if (cdMciWanted === request) cdMciWanted = null;
          continue;
        }
        cdMciWanted = null;
        const r = await api.cdMciPost(request.playing ? 'resume' : 'pause');
        if (request.seq !== cdLoadSeq || !player.cdMode || !player.cdMci) continue;
        if (r.ok !== false) {
          player.playing = !!r.playing;
          player.current = r.positionMs / 1000;
        } else {
          player.playing = !!r.playing;
        }
      }
    } finally {
      cdMciActionBusy = false;
      if (cdMciWanted) {
        const request: { playing: boolean; seq: number } | null = cdMciWanted;
        cdMciWanted = null;
        if (request.seq === cdLoadSeq && player.cdMode && player.cdMci) queueCdMciPlayback(request.playing);
      }
    }
  })();
}

/** 离开 CD（切轨或去放本地/在线歌）时停掉 MCI、关闭缓冲流，别让两套播放器同时响。 */
async function leaveCd(): Promise<void> {
  stopCdMciPolling();
  cdEndLatch = false;
  cdStreamId = '';
  cdMciWanted = null;
  player.cdMci = false;
  try {
    // 无条件停止：MCI 正在起播时 cdMci 还没置位，只在播放中才停会漏掉在途请求。
    await api.cdMciPost('stop');
  } catch {
    /* ignore */
  }
  await api.cdStreamClose();
}

/**
 * 按 CD 上下文索引装载一轨：
 *   自动模式：MCI 直读 > libcdio 缓冲流式 > 抓轨 WAV，失败自动回退。
 *   手动模式：只用所选引擎（MCI / 缓冲流 / WAV），失败不切换到其他引擎。
 */
export async function playCdAt(index: number): Promise<void> {
  const tr = player.cdTracks[index];
  if (!tr || !player.cdDiscId) return;
  const seq = ++cdLoadSeq;
  cdMciWanted = null;
  cdReloadOnPlay = false;
  await fadeTo(0, 160);
  if (seq !== cdLoadSeq) return;
  audio.pause();
  await leaveCd();
  if (seq !== cdLoadSeq) return;
  player.qi = index;
  player.title = tr.title;
  player.cdRecognized = tr.recognized;
  player.albumId = '';
  player.online = false;
  player.bvid = '';
  player.sourceKey = `cd:${player.cdDiscId}:${tr.track}`;
  player.current = 0;
  player.duration = 0;
  player.playing = false;
  player.loading = true;
  let started = false;
  let cancelled = false;
  try {
    const engine = cdPrefs.engine;
    const auto = engine === 'auto';
    const allowMci = engine === 'mci' || (auto && !cdMciBroken);
    const allowStream = engine === 'stream' || (auto && !cdStreamBroken);
    const allowWav = auto || engine === 'wav';
    if (allowMci) {
      if (seq !== cdLoadSeq) return;
      const mci = await api.cdMciPost('play', { track: tr.track });
      if (seq !== cdLoadSeq) return;
      if (mci.ok) {
        player.cdMci = true;
        player.duration = mci.durationMs / 1000;
        player.current = mci.positionMs / 1000;
        player.playing = !!mci.playing;
        player.loading = false;
        startCdMciPolling();
        started = true;
      } else {
        cdMciBroken = true;
        player.cdMci = false;
        try {
          await api.cdMciPost('stop');
        } catch {
          /* 让设备回到空闲，再试流式 */
        }
        if (seq !== cdLoadSeq) return;
        toast(t(auto ? 'cd.mciFallback' : 'cd.mciUnavailable'));
      }
    }
    if (!started && !cancelled && allowStream) {
      if (seq !== cdLoadSeq) return;
      const stream = await api.cdStreamOpen(player.cdDiscId, tr.track);
      if (seq !== cdLoadSeq) return;
      if (stream.ok && stream.id) {
        player.duration = stream.durationSec || 0;
        cdStreamId = stream.id;
        const streamUrl = api.cdStreamUrl(stream.id);
        audio.src = streamUrl;
        audio.volume = 0;
        cdStreamStarting = true;
        try {
          await audio.play();
          if (seq !== cdLoadSeq) {
            if (String(audio.src) === streamUrl) audio.pause();
            return;
          }
          void fadeTo(player.volume, 320);
          started = true;
        } catch (e) {
          if ((e as { name?: string } | undefined)?.name === 'AbortError') cancelled = true;
        } finally {
          cdStreamStarting = false;
        }
      }
      if (seq !== cdLoadSeq) return;
      if (!started && !cancelled) {
        cdStreamBroken = true;
        cdStreamId = '';
        await api.cdStreamClose();
        if (seq !== cdLoadSeq) return;
        toast(t(auto ? 'cd.streamFallback' : 'cd.streamUnavailable'));
      }
    }
    if (!started && !cancelled && allowWav) {
      // 手动选 WAV，或流式/MCI 不可用：确保设备已停，再走本地 WAV。
      if (seq !== cdLoadSeq) return;
      try {
        await api.cdMciPost('stop');
      } catch {
        /* ignore */
      }
      if (seq !== cdLoadSeq) return;
      player.cdMci = false;
      cdStreamId = '';
      if (!tr.cached) {
        toast(t('cd.ripping'));
        const r = await api.cdRip(tr.track);
        if (seq !== cdLoadSeq) return;
        if (!r.ok) {
          toast(r.error ? `${t('cd.ripFail')}: ${r.error}` : t('cd.ripFail'));
          return;
        }
        tr.cached = true;
      }
      const wavUrl = api.cdAudioUrl(player.cdDiscId, tr.track);
      audio.src = wavUrl;
      audio.volume = 0;
      try {
        await audio.play();
        if (seq !== cdLoadSeq) {
          if (String(audio.src) === wavUrl) audio.pause();
          return;
        }
        void fadeTo(player.volume, 320);
        started = true;
      } catch {
        if (seq === cdLoadSeq) toast(t('cd.playFail'));
      }
    }
  } finally {
    if (seq === cdLoadSeq) {
      player.loading = false;
      // 手动引擎本轮没起来（MCI 不可用、缓冲流打开失败、抓轨失败等）：
      // 下一次点播放必须重新走所选引擎，不能误播 audio 里残留的上一首/上一种音源。
      if (!started && !cancelled && cdPrefs.engine !== 'auto') cdReloadOnPlay = true;
    }
  }
  if (started && seq === cdLoadSeq) await api.saveState({ lastTitle: tr.title, position: 0 });
}

/** 点播放队列里的歌：顺序规则切回队列 */
export async function playQueueAt(index: number): Promise<void> {
  const title = player.queue[index];
  if (!title) return;
  player.source = 'queue';
  player.qi = index;
  await startPlayback(title);
}

/** 在生效列表里挑下一首能播的（没有本地音源的自动跳过） */
function pickIndex(step: number): number {
  const list = activeList();
  const n = list.length;
  if (!n) return -1;
  const from = player.qi;
  for (let k = 1; k <= n; k++) {
    const i = player.mode === 1 ? Math.floor(Math.random() * n) : (((from + step * k) % n) + n) % n;
    if (player.cdMode) return i;
    if (lib.map[list[i]] || bili.enabled) return i;
  }
  return -1;
}

export function nextTrack(auto = false): void {
  if (!activeList().length) return;
  if (player.mode === 2 && auto) {
    if (player.cdMode) void playCdAt(player.qi);
    else void startPlayback(player.title);
    return;
  }
  const i = pickIndex(1);
  if (i < 0) {
    toast(bili.enabled ? t('toast.noPlayable') : t('toast.noPlayableLocal'));
    return;
  }
  player.qi = i;
  if (player.cdMode) void playCdAt(i);
  else void startPlayback(activeList()[i]);
}

export function prevTrack(): void {
  if (!activeList().length) return;
  const i = pickIndex(-1);
  if (i < 0) return;
  player.qi = i;
  if (player.cdMode) void playCdAt(i);
  else void startPlayback(activeList()[i]);
}

export function cycleMode(): void {
  player.mode = ((player.mode + 1) % 3) as PlayMode;
  void api.saveState({ mode: player.mode });
  const modeKeys = ['mode.order', 'mode.shuffle', 'mode.one'] as const;
  toast(`${t(modeKeys[player.mode])} · ${activeListName()}`);
}

/* ---------------- 手动播放队列 ---------------- */

export function addToQueue(title: string): void {
  if (!player.queue.includes(title)) player.queue.push(title);
  void api.saveState({ queue: [...player.queue] });
  player.qi = activeList().indexOf(player.title);
  toast(t('toast.queueAdded'));
}

/** 歌曲行开始拖拽：带上曲名，并把队列面板打开，让人看得见能往哪儿放 */
export function beginTrackDrag(title: string, e: DragEvent): void {
  e.dataTransfer?.setData('text/yoru-track', title);
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'copy';
  ui.queueOpen = true;
}

export function removeFromQueue(index: number): void {
  player.queue.splice(index, 1);
  void api.saveState({ queue: [...player.queue] });
  if (!player.queue.length) player.source = 'context';
  player.qi = activeList().indexOf(player.title);
}

export function moveQueueItem(from: number, to: number): void {
  if (from < 0 || to < 0 || from === to) return;
  const [moved] = player.queue.splice(from, 1);
  player.queue.splice(to, 0, moved);
  void api.saveState({ queue: [...player.queue] });
  player.qi = activeList().indexOf(player.title);
}

/** 点专辑的「播放全部」 */
export function playAlbum(id: string): void {
  const a = albumById(id);
  if (!a) return;
  const titles = a.tracks.map((t) => t.title);
  player.albumId = a.id;
  void playTrack(titles[0], titles, a.title);
}

/* ---------------- 曲库 ---------------- */

export async function loadLibrary(): Promise<void> {
  try {
    const snap = await api.library();
    Object.assign(lib, snap);
  } catch {
    /* 服务未就绪 */
  }
}

/**
 * 启动时把曲库「等」出来：主进程的开机扫描是后台跑的，窗口可能比它先好，
 * 这里最多等 10 秒，等到有映射（或扫描确实结束）为止。
 */
export async function ensureLibraryLoaded(): Promise<void> {
  await loadLibrary();
  for (let i = 0; i < 34; i++) {
    if (Object.keys(lib.map).length > 0) return;
    if (!lib.scan.running && i > 1) return;
    await new Promise((r) => window.setTimeout(r, 300));
    await loadLibrary();
  }
}

/** 拖入 / 选择文件后按路径批量导入（主进程负责复制、匹配、写映射） */
export async function importPaths(paths: string[]): Promise<void> {
  const audio = paths.filter((p) => /\.(mp3|flac|m4a|wav|ogg|oga|opus|aac|wma)$/i.test(p));
  if (!audio.length) {
    toast(t('toast.noAudioFound'));
    return;
  }
  toast(t('toast.importing').replace('{n}', String(audio.length)));
  const snap = (await api.importPaths(audio)) as (LibrarySnapshot & { added?: number }) | null;
  if (!snap) {
    toast(t('toast.importFail'));
    return;
  }
  Object.assign(lib, snap);
  await loadLibrary();
  const added = typeof snap.added === 'number' ? snap.added : Object.keys(lib.map).length;
  const failed = audio.length - added;
  toast(
    added
      ? t('toast.imported').replace('{n}', String(added)) +
          (failed > 0 ? ' · ' + t('toast.importedPartial').replace('{n}', String(failed)) : '')
      : t('toast.noTrackMatched'),
  );
}

export async function pickFolder(): Promise<void> {
  const p = await api.pickFolder();
  if (p) await scanFolder(p);
}

export async function scanFolder(path: string): Promise<void> {
  try {
    Object.assign(lib, await api.scan(path));
    toast(t('toast.scanning'));
    await pollScan();
  } catch {
    toast(t('toast.scanFail'));
  }
}

export async function pollScan(): Promise<void> {
  for (let i = 0; i < 400 && lib.scan.running; i++) {
    await new Promise((r) => window.setTimeout(r, 300));
    await loadLibrary();
  }
}

/* ---------------- 路由 ---------------- */

export function go(view: ViewName, opts: { album?: string; query?: string } = {}): void {
  ui.view = view;
  if (opts.album !== undefined) ui.albumId = opts.album;
  if (opts.query !== undefined) ui.query = opts.query;
  document.querySelector('.main')?.scrollTo({ top: 0, behavior: 'smooth' });
}

export const navCounts = computed(() => ({
  albums: catalog.albums.length,
  singles: catalog.singles.length,
  mvs: Object.keys(catalog.mvs).length,
}));

export function crumbText(): string {
  const base = 'ヨルシカ / ';
  switch (ui.view) {
    case 'albums':
      return base + t('nav.albums');
    case 'singles':
      return base + t('nav.singles');
    case 'mvs':
      return base + t('nav.mvs');
    case 'library':
      return base + t('nav.library');
    case 'live':
      return base + t('nav.live');
    case 'cd':
      return base + t('nav.cd');
    case 'album':
      return base + t('nav.albums') + ' / ' + (albumById(ui.albumId)?.title ?? '');
    case 'search':
      return base + t('search.label') + ' / ' + ui.query;
    default:
      return base + t('nav.home');
  }
}
