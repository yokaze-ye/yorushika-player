/** 跨进程共享的用户偏好。 */
export type UiLanguage = 'zh' | 'en' | 'ja';
export type BiliSourceMode = 'mix' | 'bili';
export type CdPlaybackEngine = 'mci' | 'wav';
export type UpdateChannel = 'stable' | 'debug';

export interface AppPreferences {
  /** 空串表示尚未设置，按系统语言决定 */
  lang: UiLanguage | '';
  biliSource: boolean;
  biliMode: BiliSourceMode;
  cdEngine: CdPlaybackEngine;
  updateChannel: UpdateChannel;
}

export const DEFAULT_PREFERENCES: AppPreferences = {
  lang: '',
  biliSource: false,
  biliMode: 'mix',
  cdEngine: 'mci',
  updateChannel: 'stable',
};
