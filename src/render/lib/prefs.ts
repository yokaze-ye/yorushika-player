import type { AppPreferences } from '../../common/preferences';
import { apiUrl, getJson } from './http';

/** 读取主进程持久化的用户偏好；服务未就绪/网络失败时返回空对象。 */
export async function loadPrefs(): Promise<Partial<AppPreferences>> {
  try {
    return await getJson<Partial<AppPreferences>>('/api/prefs');
  } catch {
    return {};
  }
}

/** 串行保存，避免快速连续切换时旧请求覆盖新值；失败不影响界面操作。 */
let saveQueue: Promise<void> = Promise.resolve();

export function savePrefs(patch: Partial<AppPreferences>): Promise<void> {
  saveQueue = saveQueue.then(async () => {
    try {
      await fetch(apiUrl('/api/prefs'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
        keepalive: true,
      });
    } catch {
      /* 偏好保存失败不阻塞界面 */
    }
  });
  return saveQueue;
}
