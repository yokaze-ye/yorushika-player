/** B 站请求的通用部分：请求头隔离、有限 HTTPS 请求、WBI 签名与纯文本规范化。 */
import crypto from 'node:crypto';
import https from 'node:https';

export interface BiliHttpResult {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

export const BILI_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36';
export const BILI_REFERER = 'https://www.bilibili.com/';
/** B 站音源唯一来源：lldazell（B 站 UID 1041772184） */
export const BILI_SOURCE_MID = 1041772184;
const BILI_SOURCE_NAMES = ['lldazell'];

export function isAllowedUploader(mid: unknown, author?: unknown): boolean {
  const id = Number(mid);
  if (Number.isFinite(id) && id > 0) return id === BILI_SOURCE_MID;
  // 兼容没有 mid 字段的旧缓存/旧数据：仅认已知昵称
  return BILI_SOURCE_NAMES.includes(String(author ?? '').trim().toLowerCase());
}

export function cleanTitle(s: string): string {
  return String(s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .trim();
}

export function durToSec(d: string | number): number {
  if (typeof d === 'number') return d;
  const parts = String(d || '').split(':').map(Number);
  if (parts.length === 2) return parts[0] * 60 + parts[1];
  if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
  return 0;
}

export function biliHeaders(cookie = '', referer = BILI_REFERER): Record<string, string> {
  const h: Record<string, string> = {
    'User-Agent': BILI_UA,
    Referer: referer,
    Origin: 'https://www.bilibili.com',
    Accept: '*/*',
  };
  if (cookie) h.Cookie = cookie;
  return h;
}

/** 只往 B 站自己的域名带 Cookie；CDN/重定向目标即使收到 headers 也去不掉这里删。 */
export function headersForBiliUrl(headers: Record<string, string>, url: string): Record<string, string> {
  const safe = { ...headers };
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    /* 交给 https.get 报错 */
  }
  if (safe.Cookie && !(host === 'bilibili.com' || host.endsWith('.bilibili.com'))) delete safe.Cookie;
  return safe;
}

/** 有界 HTTPS 请求：只跟随 HTTPS 重定向，响应最多 8 MiB。 */
export function requestBili(
  url: string,
  headers: Record<string, string>,
  timeoutMs = 15000,
  redirects = 4,
): Promise<BiliHttpResult> {
  return new Promise((resolve, reject) => {
    let done = false;
    const finish = (fn: () => void): void => {
      if (done) return;
      done = true;
      fn();
    };
    const req = https.get(url, { headers: headersForBiliUrl(headers, url), timeout: timeoutMs }, (r) => {
      const status = r.statusCode || 0;
      if ([301, 302, 303, 307, 308].includes(status) && r.headers.location && redirects > 0) {
        r.resume();
        let nextUrl: URL;
        try {
          nextUrl = new URL(r.headers.location, url);
        } catch {
          finish(() => reject(new Error('重定向地址无效')));
          return;
        }
        if (nextUrl.protocol !== 'https:') {
          finish(() => reject(new Error('拒绝非 HTTPS 重定向')));
          return;
        }
        const next = nextUrl.href;
        finish(() => {
          requestBili(next, headers, timeoutMs, redirects - 1).then(resolve, reject);
        });
        return;
      }
      const chunks: Buffer[] = [];
      let bytes = 0;
      r.on('data', (c: Buffer) => {
        bytes += c.length;
        if (bytes > 8 * 1024 * 1024) {
          r.destroy(new Error('响应过大'));
          return;
        }
        chunks.push(c);
      });
      r.on('end', () => finish(() => resolve({ status, headers: r.headers, body: Buffer.concat(chunks) })));
      r.on('error', (e) => finish(() => reject(e)));
    });
    req.on('timeout', () => {
      req.destroy(new Error('timeout'));
    });
    req.on('error', (e) => finish(() => reject(e)));
  });
}

/** B 站 WBI 签名混淆表（官方 web 端同款） */
const WBI_MIXIN_TABLE = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4, 22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44,
  52,
];

export function wbiSignedQuery(params: Record<string, string | number>, img: string, sub: string): string {
  const mix = WBI_MIXIN_TABLE.map((i) => (img + sub)[i]).join('').slice(0, 32);
  const query = Object.keys(params)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]).replace(/[!'()*]/g, ''))}`)
    .join('&');
  const w_rid = crypto.createHash('md5').update(query + mix).digest('hex');
  return `${query}&w_rid=${w_rid}`;
}
