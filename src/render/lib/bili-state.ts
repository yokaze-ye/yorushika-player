/** 渲染层的 B 站音源/账号状态；与播放器主 store 分开，组件仍从 store 统一导入。 */
import { reactive } from 'vue';
import { api } from './api';
import { t } from './i18n';
import { savePrefs } from './prefs';
import { toast } from './toast';
import type { BiliAccount } from './types';

export const bili = reactive<{
  enabled: boolean;
  /** 音源模式：mix = 本地优先混合；bili = 仅使用 B 站音源 */
  mode: 'mix' | 'bili';
  account: BiliAccount;
  cache: { count: number; bytes: number };
  loading: boolean;
}>({
  enabled: (() => {
    try {
      return localStorage.getItem('yorushika.biliSource') === '1';
    } catch {
      return false;
    }
  })(),
  mode: (() => {
    try {
      return localStorage.getItem('yorushika.biliMode') === 'bili' ? 'bili' : 'mix';
    } catch {
      return 'mix';
    }
  })(),
  account: { loggedIn: false },
  cache: { count: 0, bytes: 0 },
  loading: false,
});

export async function loadBiliStatus(): Promise<void> {
  try {
    const s = await api.biliStatus();
    bili.account = s.account;
    bili.cache = s.cache;
  } catch {
    /* 服务未就绪 */
  }
}

export function setBiliSource(on: boolean): void {
  bili.enabled = !!on;
  try {
    localStorage.setItem('yorushika.biliSource', on ? '1' : '0');
  } catch {
    /* 忽略 */
  }
  void savePrefs({ biliSource: bili.enabled });
  if (on) void loadBiliStatus();
  toast(on ? t('toast.biliSourceOn') : t('toast.biliSourceOff'));
}

export function setBiliMode(mode: 'mix' | 'bili'): void {
  bili.mode = mode === 'bili' ? 'bili' : 'mix';
  try {
    localStorage.setItem('yorushika.biliMode', bili.mode);
  } catch {
    /* 忽略 */
  }
  void savePrefs({ biliMode: bili.mode });
  toast(bili.mode === 'bili' ? t('toast.biliModeBili') : t('toast.biliModeMix'));
}

export async function loginBili(): Promise<void> {
  if (bili.loading) return;
  bili.loading = true;
  try {
    const r = await api.biliLogin();
    await loadBiliStatus();
    if (r.ok) toast(r.account?.uname ? `${t('toast.biliLoggedInAs')}${r.account.uname}` : t('toast.biliLoginOk'));
    else if (r.error) toast(r.error);
  } catch {
    toast(t('toast.biliLoginOpenFail'));
  } finally {
    bili.loading = false;
  }
}

export async function logoutBili(): Promise<void> {
  try {
    const s = await api.biliLogout();
    bili.account = s.account;
    bili.cache = s.cache;
    toast(t('toast.biliLogoutOk'));
  } catch {
    toast(t('toast.biliLogoutFail'));
  }
}

export async function clearBiliCache(): Promise<void> {
  try {
    const s = await api.biliClearCache();
    bili.account = s.account;
    bili.cache = s.cache;
    toast(t('toast.biliCacheCleared'));
  } catch {
    toast(t('toast.biliCacheClearFail'));
  }
}
