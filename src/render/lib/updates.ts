import { reactive } from 'vue';
import { api } from './api';
import type { UpdateCheckResult } from '../../common/update';
import { loadPrefs, savePrefs } from './prefs';

/** 启动自动检查与设置页手动检查共享的状态。 */
export const updates = reactive<{
  checking: boolean;
  result: UpdateCheckResult | null;
  dismissed: boolean;
  channel: 'stable' | 'debug';
}>({
  checking: false,
  result: null,
  dismissed: false,
  channel: 'stable',
});

let inflight: Promise<UpdateCheckResult> | null = null;

export function checkForUpdates(): Promise<UpdateCheckResult> {
  if (inflight) return inflight;
  updates.checking = true;
  inflight = api
    .checkUpdate()
    .then((r) => {
      updates.result = r;
      if (r.channel === 'stable' || r.channel === 'debug') updates.channel = r.channel;
      if (!(r.ok && r.available)) updates.dismissed = false;
      return r;
    })
    .finally(() => {
      updates.checking = false;
      inflight = null;
    });
  return inflight;
}

export async function hydrateUpdateChannel(): Promise<void> {
  const p = await loadPrefs();
  if (p.updateChannel === 'stable' || p.updateChannel === 'debug') updates.channel = p.updateChannel;
}

export async function setUpdateChannel(channel: 'stable' | 'debug'): Promise<void> {
  if (updates.checking) return;
  updates.channel = channel;
  updates.result = null;
  updates.dismissed = false;
  await savePrefs({ updateChannel: channel });
  await checkForUpdates();
}

export function dismissUpdateNotice(): void {
  updates.dismissed = true;
}

export function openUpdatePage(): void {
  const url = updates.result?.releasePage || updates.result?.downloadUrl || '';
  if (url) void window.yoru?.call('shell.openExternal', url);
  dismissUpdateNotice();
}
