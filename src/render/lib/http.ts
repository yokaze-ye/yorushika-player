/** 本地服务地址：preload 注入；纯浏览器打开时退化为同源 */
export function apiBase(): string {
  return window.yoru?.apiBase ?? '';
}

export function apiUrl(path: string): string {
  return (apiBase() || '') + path;
}

export async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(apiUrl(path), init);
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
  return (await res.json()) as T;
}

export async function getText(path: string): Promise<string> {
  const res = await fetch(apiUrl(path));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${path}`);
  return await res.text();
}
