import { Inject, Injectable } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_PREFERENCES,
  type AppPreferences,
  type BiliSourceMode,
  type CdPlaybackEngine,
  type UpdateChannel,
  type UiLanguage,
} from '../../../common/preferences';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';

/**
 * 用户偏好（语言、B 站音源设置、CD 播放引擎）。
 *
 * 不能依赖渲染层的 localStorage：本地服务每次启动使用随机端口，origin 随端口变化，
 * 浏览器存储跨启动并不可靠。因此偏好和 volume / lastTitle 分离，写入 data/prefs.json。
 */
@Injectable()
export class PreferencesService {
  private prefs: AppPreferences = { ...DEFAULT_PREFERENCES };
  private readonly file: string;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
  ) {
    this.file = path.join(this.paths.dataDir, 'prefs.json');
    this.load();
  }

  get(): AppPreferences {
    return { ...this.prefs };
  }

  /** 只接受已知字段和合法值；未知字段/非法值忽略，损坏的文件不会阻止启动。 */
  set(patch: unknown): AppPreferences {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return this.get();
    const p = patch as Record<string, unknown>;
    if (p.lang === 'zh' || p.lang === 'en' || p.lang === 'ja') this.prefs.lang = p.lang as UiLanguage;
    if (typeof p.biliSource === 'boolean') this.prefs.biliSource = p.biliSource;
    if (p.biliMode === 'mix' || p.biliMode === 'bili') this.prefs.biliMode = p.biliMode as BiliSourceMode;
    if (p.cdEngine === 'mci' || p.cdEngine === 'wav') this.prefs.cdEngine = p.cdEngine as CdPlaybackEngine;
    if (p.updateChannel === 'stable' || p.updateChannel === 'debug') this.prefs.updateChannel = p.updateChannel as UpdateChannel;
    this.save();
    return this.get();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.file)) return;
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8').replace(/^\uFEFF/, '')) as Record<string, unknown>;
      this.prefs = { ...DEFAULT_PREFERENCES };
      if (raw.lang === 'zh' || raw.lang === 'en' || raw.lang === 'ja') this.prefs.lang = raw.lang as UiLanguage;
      if (typeof raw.biliSource === 'boolean') this.prefs.biliSource = raw.biliSource;
      if (raw.biliMode === 'mix' || raw.biliMode === 'bili') this.prefs.biliMode = raw.biliMode as BiliSourceMode;
      if (raw.cdEngine === 'mci' || raw.cdEngine === 'wav') this.prefs.cdEngine = raw.cdEngine as CdPlaybackEngine;
      if (raw.updateChannel === 'stable' || raw.updateChannel === 'debug') this.prefs.updateChannel = raw.updateChannel as UpdateChannel;
    } catch (e) {
      this.prefs = { ...DEFAULT_PREFERENCES };
      this.log.warn('读取 prefs.json 失败，使用默认偏好：' + (e as Error).message);
    }
  }

  private save(): void {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      fs.writeFileSync(this.file, JSON.stringify(this.prefs, null, 2), 'utf8');
    } catch (e) {
      this.log.warn('写 prefs.json 失败：' + (e as Error).message);
    }
  }
}
