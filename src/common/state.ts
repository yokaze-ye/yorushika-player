export interface PersistedState {
  schemaVersion: 1;
  volume: number;
  lastTitle: string;
  position: number;
  mode: 0 | 1 | 2;
  queue: string[];
}

export const STATE_SCHEMA_VERSION = 1 as const;

export function defaultState(): PersistedState {
  return { schemaVersion: STATE_SCHEMA_VERSION, volume: 0.7, lastTitle: '', position: 0, mode: 0, queue: [] };
}

/** 逐字段校验；任何类型不合法都视为损坏，不猜、不把脏数据带进运行态。 */
export function parsePersistedState(raw: unknown): PersistedState | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.schemaVersion !== STATE_SCHEMA_VERSION) return null;
  const volume = Number(r.volume);
  if (!Number.isFinite(volume) || volume < 0 || volume > 1) return null;
  if (typeof r.lastTitle !== 'string' || r.lastTitle.length > 300) return null;
  const position = Number(r.position);
  if (!Number.isFinite(position) || position < 0) return null;
  if (r.mode !== 0 && r.mode !== 1 && r.mode !== 2) return null;
  if (!Array.isArray(r.queue) || r.queue.length > 1000 || r.queue.some((x) => typeof x !== 'string')) return null;
  return {
    schemaVersion: 1,
    volume,
    lastTitle: r.lastTitle,
    position,
    mode: r.mode,
    queue: r.queue.slice(0, 1000) as string[],
  };
}
