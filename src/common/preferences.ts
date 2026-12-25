/** 跨进程共享的用户偏好。 */
export type UiLanguage = 'zh' | 'en' | 'ja';
export type BiliSourceMode = 'mix' | 'bili';
export type CdPlaybackEngine = 'mci' | 'wav';

export interface AppPreferences {
  /** 空串表示尚未设置，按系统语言决定 */
  lang: UiLanguage | '';
  biliSource: boolean;
  biliMode: BiliSourceMode;
  cdEngine: CdPlaybackEngine;
  /** 启动后是否自动检查一次 GitHub 更新；手动检查不受影响。 */
  autoUpdateCheck: boolean;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  lang: '',
  biliSource: false,
  biliMode: 'mix',
  cdEngine: 'mci',
  autoUpdateCheck: true,
};
