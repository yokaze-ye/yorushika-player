import { reactive } from 'vue';
import { api } from './api';
import type { UpdateCheckResult } from '../../common/update';
import { isOfficialReleaseAssetUrl } from '../../common/update-url';
import { savePrefs } from './prefs';

/** 启动自动检查与设置页手动检查共享的状态。 */
export const updates = reactive<{
  checking: boolean;
  result: UpdateCheckResult | null;
  dismissed: boolean;
  /** 与 prefs.json 的 autoUpdateCheck 对应；只控制启动自动检查，手动检查始终可用 */
  autoCheck: boolean;
}>({
  checking: false,
  result: null,
  dismissed: false,
  autoCheck: true,
});

let inflight: Promise<UpdateCheckResult> | null = null;

export function checkForUpdates(): Promise<UpdateCheckResult> {
  if (inflight) return inflight;
  updates.checking = true;
  inflight = api
    .checkUpdate()
    .then((r) => {
      updates.result = r;
      if (!(r.ok && r.available)) updates.dismissed = false;
      return r;
    })
    .finally(() => {
      updates.checking = false;
      inflight = null;
    });
  return inflight;
}

export function dismissUpdateNotice(): void {
  updates.dismissed = true;
}

export function setAutoUpdateCheck(on: boolean): void {
  updates.autoCheck = !!on;
  void savePrefs({ autoUpdateCheck: updates.autoCheck });
}

export function openUpdatePage(): void {
  // 只打开已签名清单里的官方 Release 资产直链，不信任可被改写的普通发布页。
  const url = updates.result?.downloadUrl || '';
  if (!url || !isOfficialReleaseAssetUrl(url)) return;
  void window.yoru?.call('shell.openExternal', url);
  dismissUpdateNotice();
}
