import { Inject, Injectable } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { net } from 'electron';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { VersionService } from '../version/version.service';
import { evaluateUpdate, type UpdateCheckResult, type UpdateManifest } from '../../../common/update';

const RELEASES_API = 'https://api.github.com/repos/Yokaze-ye/yorushika-player/releases/latest';

/** 检查更新：只读 GitHub Release 和签名清单，不下载/不执行更新包。 */
@Injectable()
export class UpdateService {
  constructor(
    @Inject(APP_PATHS) private readonly paths: AppPaths,
    @Inject(VersionService) private readonly version: VersionService,
    @Inject(AppLogger) private readonly log: AppLogger,
  ) {}

  async check(): Promise<UpdateCheckResult> {
    const currentVersion = this.version.version;
    let pub = '';
    try {
      pub = fs.readFileSync(path.join(this.paths.resourcesDir, 'update-public.pem'), 'utf8');
    } catch {
      return { ok: false, currentVersion, error: 'update-public-key-missing' };
    }
    let mirrorNotAvailable: UpdateCheckResult | null = null;
    for (const mirrorUrl of this.mirrorUrls()) {
      try {
        const raw = await this.getText(mirrorUrl, 256 * 1024, 10000);
        const manifest = JSON.parse(raw) as UpdateManifest;
        const evaluated = evaluateUpdate(manifest, currentVersion, pub);
        if (!evaluated.ok) {
          this.log.warn(`镜像更新清单验签/校验不通过，回退 GitHub（${evaluated.error || 'unknown'}）`);
          continue;
        }
        const result: UpdateCheckResult = {
          ok: true,
          available: !!evaluated.available,
          currentVersion,
          latestVersion: String(manifest.version),
          notes: String(manifest.notes || '').slice(0, 4000),
          publishedAt: manifest.publishedAt || '',
          downloadUrl: manifest.url,
          sha256: manifest.sha256,
          size: manifest.size,
          ...(evaluated.error ? { error: evaluated.error } : {}),
        };
        if (result.available) {
          this.log.info(`更新检查（镜像）：当前 ${currentVersion}，远端 ${manifest.version}，可用更新=true`);
          return result;
        }
        if (!mirrorNotAvailable) mirrorNotAvailable = result;
      } catch (e) {
        this.log.warn('镜像更新检查失败，回退 GitHub：' + (e as Error).message);
      }
    }
    try {
      const relRaw = await this.getText(RELEASES_API, 2 * 1024 * 1024, 12000);
      const rel = JSON.parse(relRaw) as {
        tag_name?: string;
        html_url?: string;
        draft?: boolean;
        prerelease?: boolean;
        published_at?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      if (rel.draft || rel.prerelease) return { ok: true, available: false, currentVersion };
      const asset = (rel.assets ?? []).find((a) => a.name === 'update.json' && /^https:\/\//.test(a.browser_download_url || ''));
      if (!asset?.browser_download_url) return { ok: false, currentVersion, error: 'release-has-no-update-manifest' };
      const manifestRaw = await this.getText(asset.browser_download_url, 256 * 1024, 12000);
      const manifest = JSON.parse(manifestRaw) as UpdateManifest;
      const evaluated = evaluateUpdate(manifest, currentVersion, pub);
      if (!evaluated.ok) {
        this.log.warn(`更新检查失败：远程清单验签/校验不通过（${evaluated.error || 'unknown'}）`);
        return { ok: false, currentVersion, error: evaluated.error || 'manifest-invalid' };
      }
      this.log.info(`更新检查：当前 ${currentVersion}，远端 ${manifest.version}，可用更新=${evaluated.available}`);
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
        ...(evaluated.error ? { error: evaluated.error } : {}),
      };
    } catch (e) {
      const err = e as Error & { status?: number };
      if (mirrorNotAvailable) return mirrorNotAvailable;
      if (err.status === 404) return { ok: true, available: false, currentVersion, error: 'no-release' };
      this.log.warn('更新检查失败：' + err.message);
      return { ok: false, currentVersion, error: err.message };
    }
  }

  /** resources/update-mirror.json 可选配置：镜像清单 URL 列表；不填就只走 GitHub。 */
  private mirrorUrls(): string[] {
    try {
      const cfg = JSON.parse(
        fs.readFileSync(path.join(this.paths.resourcesDir, 'update-mirror.json'), 'utf8'),
      ) as { manifestUrls?: unknown };
      return (Array.isArray(cfg.manifestUrls) ? cfg.manifestUrls : []).filter(
        (u): u is string => typeof u === 'string' && /^https:\/\//.test(u),
      );
    } catch {
      return [];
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
