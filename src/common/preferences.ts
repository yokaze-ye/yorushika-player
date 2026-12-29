/** 跨进程共享的用户偏好。 */
export type UiLanguage = 'zh' | 'en' | 'ja';
export type BiliSourceMode = 'mix' | 'bili';
/** auto：优先 MCI，失败后依次回退 libcdio 缓冲流、抓轨 WAV；wav：只用抓轨。 */
export type CdPlaybackEngine = 'auto' | 'wav';

export const DESKTOP_LYRICS_FONT_MIN = 22;
export const DESKTOP_LYRICS_FONT_MAX = 52;
export const DESKTOP_LYRICS_FONT_DEFAULT = 42;

/** 字号由服务端偏好持久化，主进程/渲染层共用这一套范围校正。 */
export function sanitizeDesktopLyricsFontSize(value: unknown): number {
  const n = typeof value === 'number' || typeof value === 'string' ? Number(value) : NaN;
  if (!Number.isFinite(n)) return DESKTOP_LYRICS_FONT_DEFAULT;
  return Math.max(DESKTOP_LYRICS_FONT_MIN, Math.min(DESKTOP_LYRICS_FONT_MAX, Math.round(n)));
}

export interface AppPreferences {
  /** 空串表示尚未设置，按系统语言决定 */
  lang: UiLanguage | '';
  biliSource: boolean;
  biliMode: BiliSourceMode;
  cdEngine: CdPlaybackEngine;
  /** 用户是否手动选过 CD 播放方式；保留给偏好迁移与状态读取。 */
  cdEngineManual: boolean;
  /** 桌面歌词字号（22–52）；新用户默认 42。通过 prefs.json 持久化，不依赖随机端口下的 localStorage。 */
  desktopLyricsFontSize: number;
  /** 启动后是否自动检查一次 GitHub 更新；手动检查不受影响。 */
  autoUpdateCheck: boolean;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  lang: '',
  biliSource: false,
  biliMode: 'mix',
  cdEngine: 'auto',
  cdEngineManual: false,
  desktopLyricsFontSize: DESKTOP_LYRICS_FONT_DEFAULT,
  autoUpdateCheck: true,
};
