import { isOfficialReleaseAssetUrl } from './update-url.ts';

/** 应用里实际会交给系统浏览器的 B 站页面域名。 */
const BILIBILI_EXTERNAL_HOSTS = new Set(['www.bilibili.com', 'space.bilibili.com', 'search.bilibili.com']);

function parseHttpsUrl(value: unknown): URL | null {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port) return null;
    return url;
  } catch {
    return null;
  }
}

/** 登录窗口只允许在 B 站域名内跳转（passport/account/www 等都算）。 */
export function isBilibiliDomainUrl(value: unknown): boolean {
  const url = parseHttpsUrl(value);
  if (!url) return false;
  const host = url.hostname.toLowerCase();
  return host === 'bilibili.com' || host.endsWith('.bilibili.com');
}

/**
 * 允许用系统浏览器打开的外部地址：只限 B 站页面和本仓库的官方更新资产。
 * 主进程的 JSB 和窗口弹窗拦截都走这里，渲染层不能自行扩大范围。
 */
export function isAllowedExternalUrl(value: unknown): boolean {
  const url = parseHttpsUrl(value);
  if (!url) return false;
  if (BILIBILI_EXTERNAL_HOSTS.has(url.hostname)) return true;
  return isOfficialReleaseAssetUrl(url.href);
}
