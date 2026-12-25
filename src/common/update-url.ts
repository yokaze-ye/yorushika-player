export const UPDATE_REPO = 'Yokaze-ye/yorushika-player';
export const UPDATE_RELEASES_DOWNLOAD_PREFIX = `https://github.com/${UPDATE_REPO}/releases/download/`;

/** 只接受本仓库 Release 资产地址；可选要求 tag 精确匹配（防止接口/清单把别的版本混进来）。 */
export function isOfficialReleaseAssetUrl(url: string, tag?: string): boolean {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.hostname !== 'github.com' || u.username || u.password) return false;
    const prefix = `/${UPDATE_REPO.toLowerCase()}/releases/download/`;
    if (!u.pathname.toLowerCase().startsWith(prefix) || u.search || u.hash) return false;
    const parts = u.pathname.slice(prefix.length).split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1] || parts.some((p) => p === '.' || p === '..')) return false;
    if (tag && parts[0] !== tag) return false;
    return true;
  } catch {
    return false;
  }
}
