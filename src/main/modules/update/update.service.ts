import { Inject, Injectable } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { net } from 'electron';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { VersionService } from '../version/version.service';
import { PreferencesService } from '../preferences/preferences.service';
import { evaluateUpdate, isOfficialReleaseAssetUrl, type UpdateCheckResult, type UpdateManifest } from '../../../common/update';

const RELEASES_API = 'https://api.github.com/repos/Yokaze-ye/yorushika-player/releases';

/** 检查更新：只读 GitHub Release 和签名清单，不下载/不执行更新包。 */
@Injectable()
export class UpdateService {
  constructor(
    @Inject(APP_PATHS) private readonly paths: AppPaths,
    @Inject(VersionService) private readonly version: VersionService,
    @Inject(PreferencesService) private readonly preferences: PreferencesService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async check(): Promise<UpdateCheckResult> {
    const currentVersion = this.version.version;
    const channel = this.preferences.get().updateChannel;
    const releaseUrl = channel === 'debug' ? `${RELEASES_API}/tags/debug` : `${RELEASES_API}/latest`;
    try {
      const relRaw = await this.getText(releaseUrl, 2 * 1024 * 1024, 12000);
      const rel = JSON.parse(relRaw) as {
        tag_name?: string;
        html_url?: string;
        draft?: boolean;
        prerelease?: boolean;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const releaseValid =
        channel === 'debug'
          ? rel.tag_name === 'debug' && rel.prerelease === true && rel.draft !== true
          : rel.draft !== true && rel.prerelease !== true;
      if (!releaseValid) return { ok: true, available: false, currentVersion, channel, error: 'no-update-release' };
      const tag = String(rel.tag_name || '');
      const asset = (rel.assets ?? []).find(
        (a) => a.name === 'update.json' && isOfficialReleaseAssetUrl(String(a.browser_download_url || ''), tag),
      );
      if (!asset?.browser_download_url) return { ok: false, currentVersion, error: 'release-has-no-update-manifest' };
      const manifestRaw = await this.getText(asset.browser_download_url, 256 * 1024, 12000);
      const manifest = JSON.parse(manifestRaw) as UpdateManifest;
      const keyPath = path.join(this.paths.resourcesDir, 'update-public.pem');
      let pub = '';
      try {
        pub = fs.readFileSync(keyPath, 'utf8');
      } catch {
        return { ok: false, currentVersion, error: 'update-public-key-missing' };
      }
      const evaluated = evaluateUpdate(manifest, currentVersion, pub);
      if (!evaluated.ok) {
        this.log.warn(`更新检查失败：远程清单验签/校验不通过（${evaluated.error || 'unknown'}）`);
        return { ok: false, currentVersion, error: evaluated.error || 'manifest-invalid' };
      }
      if (!isOfficialReleaseAssetUrl(String(manifest.url || ''), tag)) {
        this.log.warn(`更新清单的资产地址不属于本仓库 ${tag} Release，拒绝：${String(manifest.url || '').slice(0, 120)}`);
        return { ok: false, currentVersion, channel, error: 'release-asset-url-not-official' };
      }
      this.log.info(`更新检查（${channel}）：当前 ${currentVersion}，远端 ${manifest.version}，可用更新=${evaluated.available}`);
      return {
        ok: true,
        available: !!evaluated.available,
        currentVersion,
        latestVersion: String(manifest.version),
        notes: String(manifest.notes || '').slice(0, 4000),
        publishedAt: manifest.publishedAt || rel.published_at || '',
        releasePage: String(rel.html_url || ''),
        downloadUrl: manifest.url,
        sha256: manifest.sha256,
        size: manifest.size,
        channel,
        ...(evaluated.error ? { error: evaluated.error } : {}),
      };
    } catch (e) {
      const err = e as Error & { status?: number };
      if (err.status === 404) {
        return {
          ok: true,
          available: false,
          currentVersion,
          channel,
          error: channel === 'debug' ? 'no-debug-release' : 'no-release',
        };
      }
      this.log.warn('更新检查失败：' + err.message);
      return { ok: false, currentVersion, channel, error: err.message };
    }
  }

  /** 有界 HTTPS 文本下载：用 Electron 网络栈（系统 CA/代理），限时并限制响应大小。 */
  private async getText(url: string, maxBytes: number, timeoutMs: number): Promise<string> {
    let parsed: URL;
    try {
      parsed = new URL(url);
    } catch {
      throw new Error('invalid-url');
    }
    if (parsed.protocol !== 'https:') throw new Error('only-https-allowed');
    const res = await net.fetch(parsed.href, {
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        'User-Agent': 'Yorushika-Player-Update-Check',
        Accept: 'application/vnd.github+json, application/json;q=0.9, */*;q=0.1',
        'Accept-Encoding': 'identity',
      },
    });
    if (!res.ok) {
      const err = new Error('HTTP ' + res.status) as Error & { status?: number };
      err.status = res.status;
      throw err;
    }
    if (Number(res.headers.get('content-length') || 0) > maxBytes) throw new Error('response-too-large');
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new Error('response-too-large');
    return buf.toString('utf8');
  }
}
