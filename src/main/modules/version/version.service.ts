/**
 * VersionService 的构建信息 + 「关于」数据。
 * 构建指纹 buildId 由 build/package.mjs 写入 resources/version.json；
 * 开发模式没有 buildId 时显示为「开发构建」。
 */
import { Inject, Injectable } from '@nestjs/common';
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { APP_PATHS, type AppPaths } from '../../core/paths';

interface BuildInfo {
  version?: string;
  date?: string;
  time?: string;
  buildId?: string;
}

const AUTHOR = '时雨丸子';
const LICENSE = 'GPL-3.0-only';

/** 版本号：package.json 的 version + 构建时写入的日期/指纹（resources/version.json） */
@Injectable()
export class VersionService {
  readonly version: string;
  readonly buildDate: string;
  readonly buildTime: string;
  readonly buildId: string;

  constructor(@Inject(APP_PATHS) private readonly paths: AppPaths) {
    let v = '';
    try {
      v = app.getVersion();
    } catch {
      v = '';
    }

    let info: BuildInfo = {};
    try {
      const p = path.join(this.paths.resourcesDir, 'version.json');
      if (fs.existsSync(p)) info = JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '')) as BuildInfo;
    } catch {
      info = {};
    }

    if (!v) v = info.version || '';
    this.version = v || '1.0.0';
    this.buildDate = info.date || '';
    this.buildTime = info.time || '';
    this.buildId = info.buildId || '';
  }

  /** 页面左下角展示用：v1.0.2 · 2026-12-13 */
  display(): string {
    const base = this.version.startsWith('v') ? this.version : 'v' + this.version;
    return this.buildDate ? `${base} · ${this.buildDate}` : base;
  }

  /** 「关于」面板数据：作者、许可证、构建指纹 */
  about(): Record<string, unknown> {
    let electron = '';
    try {
      electron = process.versions.electron || '';
    } catch {
      electron = '';
    }
    return {
      product: 'Yorushika Player',
      author: AUTHOR,
      license: LICENSE,
      version: this.version,
      display: this.display(),
      buildDate: this.buildDate,
      buildTime: this.buildTime,
      buildId: this.buildId || '',
      electron,
    };
  }
}
