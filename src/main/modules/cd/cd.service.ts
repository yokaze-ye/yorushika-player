/**
 * CD / 光驱支持（Windows）
 * Copyright (c) 2026 时雨丸子 · SPDX-License-Identifier: GPL-3.0-only
 *
 * 通过随包携带的 PowerShell + C# helper 读取光驱 TOC，并把 CDDA 音频扇区抓成 WAV。
 * 抓轨文件保存在数据目录的 cd/<discId>/track-XX.wav；光驱里没有盘时返回空 disc。
 */
import { Inject, Injectable } from '@nestjs/common';
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';

export interface CdTrackInfo {
  track: number;
  startLba: number;
  duration: number;
  /** 专辑被时长指纹识别后填入的真实曲名 */
  title?: string;
  cached?: boolean;
}

export interface CdDriveInfo {
  letter: string;
  name: string;
  mediaLoaded: boolean;
  status?: string;
  error?: string;
}

export interface CdDiscInfo {
  drive: string;
  name: string;
  firstTrack: number;
  lastTrack: number;
  leadOutLba: number;
  tracks: CdTrackInfo[];
  totalDuration: number;
  discId: string;
  cachedTracks: number[];
  recognition: CdRecognition;
}

export interface CdRecognition {
  kind: 'album' | 'live' | 'none';
  id?: string;
  title?: string;
  avgError?: number;
  ambiguous?: boolean;
}

interface CdAlbumFingerprint {
  id: string;
  title: string;
  trackCount: number;
  tracks: { no: number; title: string; duration: number | null }[];
}

export interface CdStatusResult {
  ok: boolean;
  drives: CdDriveInfo[];
  disc: CdDiscInfo | null;
  error?: string;
}

export interface CdRipResult {
  ok: boolean;
  track?: number;
  cached?: boolean;
  duration?: number;
  error?: string;
}

@Injectable()
export class CdService {
  private cache: { at: number; value: CdStatusResult } | null = null;
  private ripping = new Set<number>();
  private albumCatalog: CdAlbumFingerprint[] | null = null;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
  ) {}

  private helperPath(): string {
    return path.join(this.paths.resourcesDir, 'cd-helper.ps1');
  }

  private runHelper(args: string[], timeout = 60000): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      // Add-Type 会在 TEMP 下编译临时程序集；强制放到数据目录里，避免受限的临时目录导致 CD 功能不可用。
      const tmpDir = path.join(this.paths.dataDir, 'cd-tmp');
      try {
        fs.mkdirSync(tmpDir, { recursive: true });
      } catch {
        /* 交给 execFile 报错 */
      }
      execFile(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.helperPath(), ...args],
        {
          windowsHide: true,
          timeout,
          maxBuffer: 16 * 1024 * 1024,
          env: { ...process.env, TEMP: tmpDir, TMP: tmpDir },
        },
        (err, stdout, stderr) => {
          const text = String(stdout || '').trim();
          const a = text.indexOf('{');
          const b = text.lastIndexOf('}');
          if (a >= 0 && b > a) {
            try {
              resolve(JSON.parse(text.slice(a, b + 1)) as Record<string, unknown>);
              return;
            } catch {
              /* fall through */
            }
          }
          reject(new Error(err?.message || String(stderr || '').trim() || 'cd helper failed'));
        },
      );
    });
  }

  private discIdFor(disc: { firstTrack: number; lastTrack: number; tracks: CdTrackInfo[] }): string {
    const sig = `${disc.firstTrack}-${disc.lastTrack}:` + disc.tracks.map((t) => `${t.track}:${t.startLba}`).join(',');
    return crypto.createHash('sha1').update(sig).digest('hex').slice(0, 12);
  }

  private trackFile(discId: string, track: number): string {
    // v4：修复 TOC 的 2 秒 lead-in（MSF→LBA 减 150）后重新抓的 WAV 放这里。
    return path.join(this.paths.dataDir, 'cd-v4', discId, `track-${String(track).padStart(2, '0')}.wav`);
  }

  /** 用「轨道数 + 按顺序的时长」指纹识别专辑，识别后就能给轨道填真实曲名（歌词也就对得上了）。 */
  private identify(disc: { firstTrack: number; lastTrack: number; tracks: CdTrackInfo[] }): { recognition: CdRecognition; titles?: string[] } {
    try {
      if (!this.albumCatalog) {
        const f = path.join(this.paths.resourcesDir, 'cd-catalog.json');
        const j = JSON.parse(fs.readFileSync(f, 'utf8')) as { albums?: CdAlbumFingerprint[] };
        this.albumCatalog = j.albums ?? [];
      }
      const catalog = this.albumCatalog ?? [];
      const candidates: { album: CdAlbumFingerprint; avg: number; max: number }[] = [];
      for (const a of catalog) {
        if (a.trackCount !== disc.tracks.length) continue;
        let sum = 0;
        let max = 0;
        let n = 0;
        for (let i = 0; i < a.tracks.length; i++) {
          const want = a.tracks[i].duration;
          if (want == null) continue;
          const err = Math.abs(disc.tracks[i].duration - want);
          sum += err;
          max = Math.max(max, err);
          n++;
        }
        if (n < Math.max(3, Math.ceil(a.trackCount * 0.6))) continue;
        candidates.push({ album: a, avg: sum / n, max });
      }
      candidates.sort((x, y) => x.avg - y.avg);
      const top = candidates[0];
      if (top && top.avg <= 1.2 && top.max <= 3.0) {
        return {
          recognition: { kind: 'album', id: top.album.id, title: top.album.title, avgError: Math.round(top.avg * 1000) / 1000 },
          titles: top.album.tracks.map((t) => t.title),
        };
      }
    } catch {
      /* 指纹资源缺失/损坏时不影响 CD 基本功能 */
    }
    const live = this.matchLive(disc.tracks.map((t) => t.duration));
    if (live) return { recognition: live };
    return { recognition: { kind: 'none' } };
  }

  /** 时长结构疑似某场 LIVE 时给出提示（真正的曲目/歌词还要等音轨相似度确认）。 */
  private matchLive(durations: number[]): CdRecognition | null {
    try {
      const p = path.join(this.paths.resourcesDir, 'lives.json');
      const j = JSON.parse(fs.readFileSync(p, 'utf8')) as {
        lives?: { id: string; title: string; songs?: { dur: number; kind?: string }[] }[];
      };
      const rows: { id: string; title: string; err: number }[] = [];
      for (const live of j.lives ?? []) {
        if (!Array.isArray(live.songs) || live.songs.length < durations.length) continue;
        let best = Infinity;
        for (const skipReadings of [true, false]) {
          const pool = live.songs.filter((s) => (skipReadings ? s.kind !== 'reading' : true));
          for (let start = 0; start + durations.length <= pool.length; start++) {
            let sum = 0;
            for (let i = 0; i < durations.length; i++) {
              const seg = pool[start + i];
              sum += Math.abs(durations[i] - seg.dur) / Math.max(seg.dur, 1);
            }
            best = Math.min(best, sum / durations.length);
          }
        }
        if (best <= 0.05) rows.push({ id: live.id, title: live.title, err: best });
      }
      rows.sort((a, b) => a.err - b.err);
      if (!rows.length) return null;
      const top = rows[0];
      const ambiguous = rows.length > 1 && Math.abs(rows[1].err - top.err) < 0.02;
      return { kind: 'live', id: top.id, title: top.title, avgError: Math.round(top.err * 10000) / 10000, ambiguous };
    } catch {
      return null;
    }
  }

  async status(force = false): Promise<CdStatusResult> {
    if (process.platform !== 'win32') {
      return { ok: false, drives: [], disc: null, error: 'CD / 光驱功能目前仅支持 Windows' };
    }
    if (!force && this.cache && Date.now() - this.cache.at < 2000) return this.cache.value;
    let value: CdStatusResult;
    try {
      const raw = await this.runHelper(['-Action', 'status']);
      const drives = (Array.isArray(raw.drives) ? raw.drives : []) as CdDriveInfo[];
      const d = raw.disc as (Omit<CdDiscInfo, 'discId' | 'cachedTracks' | 'recognition'> & {
        tracks?: CdTrackInfo[];
      }) | null;
      let disc: CdDiscInfo | null = null;
      if (d && Array.isArray(d.tracks) && d.tracks.length) {
        const base = { ...d, tracks: d.tracks.map((t) => ({ ...t })) };
        const discId = this.discIdFor(base);
        const id = this.identify(base);
        if (id.titles) for (let i = 0; i < base.tracks.length; i++) base.tracks[i].title = id.titles[i];
        const cachedTracks: number[] = [];
        for (const t of base.tracks) {
          t.cached = fs.existsSync(this.trackFile(discId, t.track));
          if (t.cached) cachedTracks.push(t.track);
        }
        disc = { ...base, discId, cachedTracks, recognition: id.recognition };
        // 旧版 cd / cd-v2 / cd-v3 目录里的 WAV 有偏移/字节序/2 秒 lead-in 问题，遇到就清掉，避免占空间或误用。
        for (const dir of ['cd', 'cd-v2', 'cd-v3']) {
          try {
            const legacy = path.join(this.paths.dataDir, dir);
            if (fs.existsSync(legacy)) fs.rmSync(legacy, { recursive: true, force: true });
          } catch {
            /* 清理失败不影响检测 */
          }
        }
      }
      value = { ok: raw.ok !== false, drives, disc, ...(raw.error ? { error: String(raw.error) } : {}) };
    } catch (e) {
      value = { ok: false, drives: [], disc: null, error: (e as Error).message };
      this.log.warn('CD helper 调用失败：' + (e as Error).message.slice(0, 1600).replace(/\s+/g, ' '));
    }
    this.cache = { at: Date.now(), value };
    return value;
  }

  async ripTrack(trackRaw: number): Promise<CdRipResult> {
    const track = Math.trunc(Number(trackRaw));
    if (!Number.isFinite(track) || track < 1) return { ok: false, error: 'bad track' };
    if (this.ripping.has(track)) return { ok: false, error: 'track is already being ripped' };
    const st = await this.status(true);
    const disc = st.disc;
    if (!disc) return { ok: false, error: 'no audio disc' };
    const idx = disc.tracks.findIndex((x) => x.track === track);
    if (idx < 0) return { ok: false, error: 'track not found' };
    const t = disc.tracks[idx];
    const out = this.trackFile(disc.discId, track);
    try {
      if (fs.existsSync(out) && fs.statSync(out).size > 44) {
        return { ok: true, track, cached: true, duration: t.duration };
      }
    } catch {
      /* 继续重抓 */
    }
    const endLba = idx + 1 < disc.tracks.length ? disc.tracks[idx + 1].startLba : disc.leadOutLba;
    fs.mkdirSync(path.dirname(out), { recursive: true });
    this.ripping.add(track);
    try {
      this.log.info(`CD 抓轨开始：${disc.drive} 第 ${track} 轨（${t.startLba}–${endLba}）`);
      const raw = await this.runHelper(
        ['-Action', 'rip', '-Drive', disc.drive, '-StartLba', String(t.startLba), '-EndLba', String(endLba), '-OutFile', out],
        600000,
      );
      if (raw.ok !== true) {
        try {
          fs.rmSync(out, { force: true });
        } catch {
          /* ignore */
        }
        this.log.warn(`CD 抓轨失败：${disc.drive} 第 ${track} 轨：${String(raw.error || 'unknown')}`);
        return { ok: false, error: String(raw.error || 'rip failed') };
      }
      try {
        fs.writeFileSync(
          path.join(path.dirname(out), 'disc.json'),
          JSON.stringify({ discId: disc.discId, drive: disc.drive, name: disc.name, tracks: disc.tracks, rippedAt: new Date().toISOString() }, null, 2),
          'utf8',
        );
      } catch {
        /* metadata 写失败不影响抓轨结果 */
      }
      this.log.info(`CD 抓轨完成：${disc.drive} 第 ${track} 轨 → ${out}`);
      return { ok: true, track, cached: false, duration: t.duration };
    } catch (e) {
      this.log.warn(`CD 抓轨异常：${(e as Error).message}`);
      return { ok: false, error: (e as Error).message };
    } finally {
      this.ripping.delete(track);
      this.cache = null;
    }
  }

  audioFile(discId: string, track: number): string | null {
    if (!/^[a-f0-9]{6,32}$/.test(discId)) return null;
    const n = Math.trunc(Number(track));
    if (!Number.isFinite(n) || n < 1 || n > 200) return null;
    const f = this.trackFile(discId, n);
    try {
      if (fs.statSync(f).size > 44) return f;
    } catch {
      /* ignore */
    }
    return null;
  }

  /** 抓轨 WAV 的存放目录（传了 discId 就打开那张盘的子目录）；目录不存在时会先创建。 */
  ripDirectory(discId = ''): string {
    const base = path.join(this.paths.dataDir, 'cd-v4');
    const id = String(discId || '');
    const target = /^[a-f0-9]{6,32}$/.test(id) ? path.join(base, id) : base;
    try {
      fs.mkdirSync(target, { recursive: true });
    } catch {
      /* shell.openPath 会给出错误 */
    }
    return target;
  }
}
