import { reactive } from 'vue';
import { api } from './api';
import type { UpdateCheckResult } from '../../common/update';
import { isOfficialReleaseAssetUrl } from '../../common/update-url';

/** 启动自动检查与设置页手动检查共享的状态。 */
export const updates = reactive<{
  checking: boolean;
  result: UpdateCheckResult | null;
  dismissed: boolean;
}>({
  checking: false,
  result: null,
  dismissed: false,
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

export function openUpdatePage(): void {
  // 只打开已签名清单里的官方 Release 资产直链，不信任可被改写的普通发布页。
  const url = updates.result?.downloadUrl || '';
  if (!url || !isOfficialReleaseAssetUrl(url)) return;
  void window.yoru?.call('shell.openExternal', url);
  dismissUpdateNotice();
}
