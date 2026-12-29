/**
 * CD 的 Windows MCI 播放后端（winmm / mciSendStringW）。
 *
 * MCI 的 cdaudio 设备直接让 Windows 播放 CD 上的音轨，不需要先把整轨抓成 WAV。
 * 我们用常驻的 PowerShell helper 持有 MCI 设备（设备状态是进程内的），用 stdin/stdout 发命令。
 *
 * 兼容性加固：
 *  - 轨道边界用 TOC 时长计算（不依赖驱动是否支持 length track）
 *  - MCI 的位置起点（有无 2 秒 lead-in）从 open 后的初始 position 自动推断
 *  - 结束判定有多个冗余条件（current track 变了 / position 到轨尾 / playing 后 stopped）
 *  - 暂停统一用「记录位置 + stop」：系统硬件 pause 在部分光驱上需要 0.4–1.1 秒，
 *    而 stop 约几十毫秒；恢复时用 play from 从记录位置继续
 *  - resume / seek 失败时都有基于记录位置的兜底
 *  - open/play 对慢起转或暂时忙的 USB 光驱做重试
 */
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import readline, { type Interface } from 'node:readline';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { CdService } from './cd.service';

export interface CdMciStatus {
  ok: boolean;
  opened: boolean;
  playing: boolean;
  paused: boolean;
  ended: boolean;
  track: number;
  positionMs: number;
  durationMs: number;
  absolutePositionMs?: number;
  error?: string;
}

interface Waiter {
  id: number;
  resolve: (v: Record<string, unknown>) => void;
  reject: (e: Error) => void;
  timer: NodeJS.Timeout;
}

@Injectable()
export class CdMciService implements OnModuleDestroy {
  private child: ChildProcessWithoutNullStreams | null = null;
  private rl: Interface | null = null;
  private waiters: Waiter[] = [];
  private nextRequestId = 0;
  private controlQueue: Promise<void> = Promise.resolve();
  private opened = false;
  private currentTrack = 0;
  private startMs = 0;
  private endMs = 0;
  private durationMs = 0;
  private paused = false;
  private ended = false;
  private sawPlaying = false;
  /** 正在下发控制命令（stop/seek/play/resume…）时，轮询看到中途的 stopped 不能当成播完 */
  private transition = 0;
  /** 暂停时记录绝对位置：pause 命令不可用时改用 stop 兜底；暂停时 seek 也用它 */
  private pausedPosAbs: number | null = null;
  private lastAbsMs = 0;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
    @Inject(CdService) private readonly cd: CdService,
  ) {}

  private helperPath(): string {
    return path.join(this.paths.resourcesDir, 'cd-mci-helper.ps1');
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  private async ensureChild(): Promise<void> {
    if (this.child) return;
    if (process.platform !== 'win32') throw new Error('CD MCI 仅支持 Windows');
    const tmpDir = path.join(this.paths.dataDir, 'cd-tmp');
    try {
      fs.mkdirSync(tmpDir, { recursive: true });
    } catch {
      /* ignore */
    }
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', this.helperPath()],
      {
        windowsHide: true,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: { ...process.env, TEMP: tmpDir, TMP: tmpDir },
      },
    );
    this.child = child;
    this.rl = readline.createInterface({ input: child.stdout });
    this.rl.on('line', (line) => {
      let parsed: Record<string, unknown>;
      try {
        parsed = JSON.parse(line) as Record<string, unknown>;
      } catch (e) {
        this.log.warn('CD MCI helper 输出无法解析：' + (e as Error).message);
        return;
      }
      // 响应按请求 ID 匹配；超时后才到的旧响应直接丢弃，不能错配给下一个命令。
      const id = Number(parsed.id);
      const index = Number.isFinite(id) && id > 0 ? this.waiters.findIndex((w) => w.id === id) : 0;
      const w = index >= 0 ? this.waiters.splice(index, 1)[0] : undefined;
      if (!w) return;
      clearTimeout(w.timer);
      w.resolve(parsed);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      const s = String(chunk).trim();
      if (s) this.log.warn('CD MCI stderr: ' + s.slice(0, 400));
    });
    child.on('error', (e) => this.handleExit(e));
    child.on('exit', () => this.handleExit());
  }

  private handleExit(err?: Error): void {
    const pending = this.waiters.splice(0);
    for (const w of pending) {
      clearTimeout(w.timer);
      w.reject(err ?? new Error('mci helper exited'));
    }
    try {
      this.rl?.close();
    } catch {
      /* ignore */
    }
    this.rl = null;
    this.child = null;
    this.opened = false;
    this.currentTrack = 0;
    this.startMs = 0;
    this.endMs = 0;
    this.durationMs = 0;
    this.paused = false;
    this.ended = false;
    this.sawPlaying = false;
    this.pausedPosAbs = null;
    this.lastAbsMs = 0;
  }

  private async cmd(text: string, timeout = 15000): Promise<Record<string, unknown>> {
    await this.ensureChild();
    if (!this.child) throw new Error('mci helper not running');
    const id = ++this.nextRequestId;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        const i = this.waiters.findIndex((w) => w.id === id);
        if (i >= 0) this.waiters.splice(i, 1);
        reject(new Error('mci helper timeout: ' + text.split(' ')[0]));
      }, timeout);
      this.waiters.push({ id, resolve, reject, timer });
      this.child!.stdin.write(`${id} ${text}\n`);
    });
  }

  /** play/pause/resume/seek/stop 串行执行，避免慢光驱上的旧命令和新切轨/停止互相穿插。 */
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const run = this.controlQueue.then(work, work);
    this.controlQueue = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  private fail(error: string): CdMciStatus {
    return { ok: false, opened: this.opened, playing: false, paused: this.paused, ended: this.ended, track: this.currentTrack, positionMs: 0, durationMs: this.durationMs, error };
  }

  /** MCI 的 position 有的驱动从 0 起算，有的带 2 秒 lead-in（本机 ASUS 是 2001ms）；用 open 后的初始位置推断 */
  private inferBase(posMs: number): number {
    if (!Number.isFinite(posMs)) return 2000;
    if (posMs >= 0 && posMs < 500) return 0;
    if (posMs >= 500 && posMs <= 6000) return Math.round(posMs / 1000) * 1000;
    return 2000;
  }

  async status(): Promise<CdMciStatus> {
    if (process.platform !== 'win32') return this.fail('CD MCI 仅支持 Windows');
    if (!this.child || !this.opened) {
      return { ok: true, opened: false, playing: false, paused: false, ended: false, track: 0, positionMs: 0, durationMs: 0 };
    }
    try {
      const r = await this.cmd('status');
      if (r.ok !== true) return this.fail(String(r.error || 'mci status failed'));
      const mode = String(r.mode || '');
      const rawPosNumber = Number(r.positionMs);
      const abs = Number.isFinite(rawPosNumber) ? rawPosNumber : 0;
      if (!this.paused) this.lastAbsMs = abs;
      const viewAbs = this.paused && this.pausedPosAbs != null ? this.pausedPosAbs : abs;
      if (this.currentTrack && !this.paused && this.transition === 0) {
        const rawTrack = Number(r.currentTrack) || 0;
        const atEnd = this.endMs > this.startMs && abs >= this.endMs - 80;
        const trackChanged = !!rawTrack && rawTrack !== this.currentTrack;
        if (atEnd || (trackChanged && abs >= this.endMs - 500)) {
          // 轨尾：position 到达 end（有的驱动不更新 current track），或 current track 变了且已经接近轨尾。
          // 注意不能在开头只看 current track：按 TOC 算的起点可能比驱动自己的边界早几毫秒，会被报成上一轨。
          this.ended = true;
        } else if (mode === 'playing') {
          this.sawPlaying = true;
          this.ended = false;
        } else if (mode === 'stopped' && this.sawPlaying) {
          this.ended = true;
        }
      }
      const pos = this.currentTrack ? Math.max(0, Math.min(this.durationMs, viewAbs - this.startMs)) : 0;
      return {
        ok: true,
        opened: true,
        playing: mode === 'playing' && !this.paused && !this.ended,
        paused: this.paused,
        ended: this.ended,
        track: this.currentTrack,
        positionMs: pos,
        durationMs: this.durationMs,
        absolutePositionMs: viewAbs,
      };
    } catch (e) {
      return this.fail((e as Error).message);
    }
  }

  playTrack(trackRaw: number): Promise<CdMciStatus> {
    return this.serialize(() => this.playTrackNow(trackRaw));
  }

  private async playTrackNow(trackRaw: number): Promise<CdMciStatus> {
    const track = Math.trunc(Number(trackRaw));
    if (!Number.isFinite(track) || track < 1) return this.fail('bad track');
    const st = await this.cd.status(true);
    if (!st.disc) return this.fail('no audio disc');
    const idx = st.disc.tracks.findIndex((x) => x.track === track);
    if (idx < 0) return this.fail('track not found');
    const tocMs = st.disc.tracks.map((x) => Math.max(0, Math.round(Number(x.duration) * 1000)));
    const tocTotal = tocMs.reduce((a, b) => a + b, 0);
    this.transition++;
    let lastError = '';
    try {
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const o = await this.cmd('open ' + st.disc.drive, 30000);
          if (o.ok !== true) {
            lastError = String(o.error || 'mci open failed');
          } else {
            const initPos = typeof o.positionMs === 'number' ? o.positionMs : NaN;
            const baseMs = this.inferBase(initPos);
            let mciTotalMs = Number(o.totalMs);
            if (!Number.isFinite(mciTotalMs) || mciTotalMs <= 0) mciTotalMs = tocTotal;
            let start = baseMs;
            for (let i = 0; i < idx; i++) start += tocMs[i] || 0;
            let end = start + (tocMs[idx] || Math.max(1000, Math.round(st.disc.tracks[idx].duration * 1000)));
            if (end > baseMs + mciTotalMs) end = baseMs + mciTotalMs;
            if (end <= start) end = start + Math.max(1000, tocMs[idx] || 1000);
            const r = await this.cmd(`play ${start} ${end}`);
            if (r.ok === true) {
              this.opened = true;
              this.currentTrack = track;
              this.startMs = start;
              this.endMs = end;
              this.durationMs = Math.max(0, end - start);
              this.paused = false;
              this.ended = false;
              this.sawPlaying = false;
              this.pausedPosAbs = null;
              this.lastAbsMs = start;
              this.log.info(`CD MCI 播放：${st.disc.drive} 第 ${track} 轨（${start}–${end} ms，base=${baseMs}）`);
              return await this.status();
            }
            lastError = String(r.error || 'mci play failed err=' + String(r.err ?? ''));
          }
        } catch (e) {
          lastError = (e as Error).message;
        }
        if (attempt < 2) {
          this.log.warn(`CD MCI 播放失败，500ms 后重试（第 ${attempt + 1} 次）：${lastError}`);
          await this.sleep(500);
          try {
            await this.cmd('close');
          } catch {
            /* ignore */
          }
        }
      }
      this.log.warn('CD MCI 播放重试后仍失败：' + lastError);
      try {
        await this.cmd('close');
      } catch {
        /* ignore */
      }
      this.opened = false;
      return this.fail(lastError || 'mci play failed');
    } finally {
      this.transition--;
    }
  }

  pause(): Promise<CdMciStatus> {
    return this.serialize(() => this.pauseNow());
  }

  private async pauseNow(): Promise<CdMciStatus> {
    if (!this.child || !this.currentTrack) return this.status();
    if (this.paused || this.ended) return this.status();
    this.transition++;
    try {
      // 必须在停转前取位置：MCI 的 stop 不会保留播放进度。
      let prevAbs = this.lastAbsMs || this.startMs;
      const before = await this.cmd('status');
      if (before.ok === true && typeof before.positionMs === 'number') prevAbs = before.positionMs;
      // 提前标记 paused，让轮询不要把暂停过程中的 stopped 误判成轨尾。
      this.paused = true;
      const r = await this.cmd('stop');
      if (r.ok !== true) {
        this.paused = false;
        this.log.warn(`CD MCI 暂停失败，保持播放：err=${String(r.err ?? '')}`);
        return await this.status();
      }
      this.pausedPosAbs = prevAbs;
      this.lastAbsMs = prevAbs;
      this.ended = false;
      return await this.status();
    } catch (e) {
      this.paused = false;
      return this.fail((e as Error).message);
    } finally {
      this.transition--;
    }
  }

  resume(): Promise<CdMciStatus> {
    return this.serialize(() => this.resumeNow());
  }

  private async resumeNow(): Promise<CdMciStatus> {
    if (!this.child || !this.currentTrack) return this.status();
    if (!this.paused) return this.status();
    this.transition++;
    try {
      // pause 统一走 stop，因此恢复时从记录的绝对位置重新起播。
      // 停在极靠近轨尾的位置时往回留一点，避免 play from=to 直接失败。
      let target = this.pausedPosAbs ?? this.lastAbsMs ?? this.startMs;
      target = Math.max(this.startMs, Math.min(this.endMs - 120, target));
      let r = await this.cmd(`play ${target} ${this.endMs}`);
      if (r.ok !== true) {
        // 个别光驱刚 stop 完需要一点时间才接受下一次 play。
        await this.sleep(160);
        r = await this.cmd(`play ${target} ${this.endMs}`);
      }
      if (r.ok === true) {
        this.paused = false;
        this.ended = false;
        this.sawPlaying = false;
        this.pausedPosAbs = null;
        this.lastAbsMs = target;
      } else {
        this.log.warn(`CD MCI 恢复播放失败：err=${String(r.err ?? '')}`);
      }
      return await this.status();
    } catch (e) {
      return this.fail((e as Error).message);
    } finally {
      this.transition--;
    }
  }

  seek(seconds: number): Promise<CdMciStatus> {
    return this.serialize(() => this.seekNow(seconds));
  }

  private async seekNow(seconds: number): Promise<CdMciStatus> {
    if (!this.child || !this.currentTrack) return this.status();
    const offset = Math.max(0, Math.min(Math.max(0, this.durationMs - 500), Math.round(Number(seconds) * 1000)));
    const target = this.startMs + (Number.isFinite(offset) ? offset : 0);
    this.transition++;
    try {
      try {
        await this.cmd('stop');
      } catch {
        /* ignore */
      }
      let seekOk = true;
      try {
        const s = await this.cmd('seek ' + target);
        seekOk = s.ok === true;
        if (!seekOk) this.log.warn(`CD MCI seek 不可用，直接用 play from 跳转：err=${String(s.err ?? '')}`);
      } catch (e) {
        seekOk = false;
        this.log.warn('CD MCI seek 异常，直接用 play from 跳转：' + (e as Error).message);
      }
      if (this.paused) {
        this.pausedPosAbs = target;
      } else {
        const r = await this.cmd(`play ${target} ${this.endMs}`);
        if (r.ok !== true) return this.fail(String(r.error || 'mci seek play failed'));
      }
      this.ended = false;
      this.sawPlaying = false;
      this.lastAbsMs = target;
      if (!this.paused) this.pausedPosAbs = null;
      void seekOk;
      return await this.status();
    } catch (e) {
      return this.fail((e as Error).message);
    } finally {
      this.transition--;
    }
  }

  stop(): Promise<CdMciStatus> {
    return this.serialize(() => this.stopNow());
  }

  private async stopNow(): Promise<CdMciStatus> {
    this.transition++;
    try {
      if (this.child) {
        try {
          await this.cmd('stop');
        } catch {
          /* ignore */
        }
      }
      this.currentTrack = 0;
      this.startMs = 0;
      this.endMs = 0;
      this.durationMs = 0;
      this.paused = false;
      this.ended = false;
      this.sawPlaying = false;
      this.pausedPosAbs = null;
      this.lastAbsMs = 0;
      return await this.status();
    } finally {
      this.transition--;
    }
  }

  async onModuleDestroy(): Promise<void> {
    const child = this.child;
    if (!child) return;
    try {
      await Promise.race([this.cmd('quit', 2000), new Promise((r) => setTimeout(r, 2000))]);
    } catch {
      /* ignore */
    }
    try {
      child.stdin.end();
      child.kill();
    } catch {
      /* ignore */
    }
    this.handleExit();
  }
}
