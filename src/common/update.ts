import crypto from 'node:crypto';

export interface UpdateManifest {
  version: string;
  url: string;
  sha256: string;
  size?: number;
  minVersion?: string;
  notes?: string;
  publishedAt?: string;
  channel?: string;
  signature: string;
  algorithm?: string;
}

export interface UpdateCheckResult {
  ok: boolean;
  available?: boolean;
  currentVersion?: string;
  latestVersion?: string;
  notes?: string;
  publishedAt?: string;
  releasePage?: string;
  downloadUrl?: string;
  sha256?: string;
  size?: number;
  error?: string;
}


const FIELDS = ['version', 'url', 'sha256', 'size', 'minVersion', 'notes', 'publishedAt', 'channel'];

function stable(v: unknown): string {
  if (Array.isArray(v)) return '[' + v.map(stable).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v as Record<string, unknown>).sort().map((k) => JSON.stringify(k) + ':' + stable((v as Record<string, unknown>)[k])).join(',') + '}';
  }
  return JSON.stringify(v);
}

export function updatePayload(manifest: UpdateManifest): Buffer {
  const out: Record<string, unknown> = {};
  const m = manifest as unknown as Record<string, unknown>;
  for (const k of FIELDS) if (m[k] !== undefined) out[k] = m[k];
  return Buffer.from(stable(out), 'utf8');
}

/** 与 build/update-manifest.mjs 兼容的 Ed25519 验签。公钥必须是随包固定公钥，而不是清单自带。 */
export function verifyUpdateManifest(manifest: UpdateManifest, publicKeyPem: string): boolean {
  if (!manifest || typeof manifest.signature !== 'string' || manifest.algorithm !== 'ed25519') return false;
  if (!/^[0-9a-f]{64}$/i.test(String(manifest.sha256 || ''))) return false;
  try {
    return crypto.verify(null, updatePayload(manifest), crypto.createPublicKey(publicKeyPem), Buffer.from(manifest.signature, 'base64'));
  } catch {
    return false;
  }
}

export function parseVersion(value: string): { nums: number[]; pre: string } | null {
  const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:-([0-9A-Za-z.-]+))?$/.exec(String(value || '').trim());
  if (!m) return null;
  return { nums: [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)], pre: m[4] || '' };
}

export function compareVersions(a: string, b: string): number | null {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return null;
  for (let i = 0; i < 3; i++) if (pa.nums[i] !== pb.nums[i]) return pa.nums[i] > pb.nums[i] ? 1 : -1;
  if (pa.pre === pb.pre) return 0;
  if (!pa.pre) return 1;
  if (!pb.pre) return -1;
  return pa.pre > pb.pre ? 1 : -1;
}

/** 清单本身合法性 + 是否比当前新 + 最低支持版本。失败一律不提示可更新。 */
export function evaluateUpdate(
  manifest: UpdateManifest,
  currentVersion: string,
  publicKeyPem: string,
): { ok: boolean; available?: boolean; error?: string } {
  if (!verifyUpdateManifest(manifest, publicKeyPem)) return { ok: false, error: 'manifest-signature-invalid' };
  try {
    const u = new URL(manifest.url);
    if (u.protocol !== 'https:' || u.username || u.password) return { ok: false, error: 'manifest-url-invalid' };
  } catch {
    return { ok: false, error: 'manifest-url-invalid' };
  }
  const cmp = compareVersions(manifest.version, currentVersion);
  if (cmp === null) return { ok: false, error: 'manifest-version-invalid' };
  if (manifest.minVersion) {
    const minCmp = compareVersions(currentVersion, manifest.minVersion);
    if (minCmp === null) return { ok: false, error: 'manifest-minversion-invalid' };
    if (minCmp < 0) return { ok: true, available: false, error: 'needs-newer-app' };
  }
  return { ok: true, available: cmp > 0 };
}
