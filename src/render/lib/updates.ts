import { reactive } from 'vue';
import { api } from './api';
import type { UpdateCheckResult } from '../../common/update';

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
  const url = updates.result?.releasePage || updates.result?.downloadUrl || '';
  if (url) void window.yoru?.call('shell.openExternal', url);
  dismissUpdateNotice();
}
