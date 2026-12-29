/**
 * CD 缓冲流式播放（Windows）。
 *
 * 由随包的 yoru-cd-stream.exe（libcdio）从光驱读出 CD-DA 原始 PCM，
 * 主进程按小段读到内存缓存，再通过 `/api/cd-stream?id=...` 以 WAV + Range
 * 提供给渲染层的 <audio>。暂停/恢复只发生在浏览器音频元素上，不再重新定位
 * 光驱，因此不会出现 MCI 直读时暂停点与恢复点不一致的问题。
 */
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import { spawn, type ChildProcessByStdio } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import type { Readable } from 'node:stream';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { CdService } from './cd.service';

const SECTOR_BYTES = 2352;
const CHUNK_SECTORS = 16;
const CHUNK_BYTES = CHUNK_SECTORS * SECTOR_BYTES;
const PREFETCH_CHUNKS = 256;
const WAV_HEADER_BYTES = 44;
const MAX_TRACK_SECTORS = 450000;

export interface CdStreamOpenResult {
  ok: boolean;
  id?: string;
  track?: number;
  startLba?: number;
  sectors?: number;
  dataBytes?: number;
  totalBytes?: number;
  durationSec?: number;
  error?: string;
}

export interface CdStreamStatusResult {
  ok: boolean;
  open?: boolean;
  id?: string;
  track?: number;
  totalChunks?: number;
  bufferedChunks?: number;
  bufferedBytes?: number;
  dataBytes?: number;
  reader?: { startChunk: number; nextChunk: number; endChunk: number } | null;
  error?: string;
}

interface StreamReader {
  startChunk: number;
  endChunk: number;
  nextChunk: number;
  expectedBytes: number;
  child: ChildProcessByStdio<null, Readable, Readable>;
  cancelled: boolean;
}

interface StreamSession {
  id: string;
  drive: string;
  track: number;
  startLba: number;
  sectors: number;
  totalChunks: number;
  dataBytes: number;
  totalBytes: number;
  cache: Map<number, Buffer>;
  bufferedBytes: number;
  reader: StreamReader | null;
  waiters: Set<() => void>;
  error: string;
}

function wavHeader(dataBytes: number): Buffer {
  const h = Buffer.alloc(WAV_HEADER_BYTES);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(2, 22);
  h.writeUInt32LE(44100, 24);
  h.writeUInt32LE(44100 * 2 * 2, 28);
  h.writeUInt16LE(4, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

@Injectable()
export class CdStreamService implements OnModuleDestroy {
  /** 同时只保留一个当前会话；旧 Range 连接收到的新请求会被拒绝。 */
  private session: StreamSession | null = null;
  /** open/close 代次：较慢的旧 open 在等待光驱信息期间被新操作取代后必须放弃建会话。 */
  private revision = 0;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
    @Inject(CdService) private readonly cd: CdService,
  ) {}

  private helperPath(): string {
    return path.join(this.paths.resourcesDir, 'yoru-cd-stream.exe');
  }

  /** 新建一轨的播放会话，并立刻预读开头一小段。 */
  async open(discId: string, trackRaw: number): Promise<CdStreamOpenResult> {
    if (process.platform !== 'win32') return { ok: false, error: 'CD 流式播放目前仅支持 Windows' };
    if (!fs.existsSync(this.helperPath())) return { ok: false, error: '缺少 libcdio CD 读取组件' };
    const track = Math.trunc(Number(trackRaw));
    if (!Number.isFinite(track) || track < 1) return { ok: false, error: 'bad track' };
    const openRevision = ++this.revision;
    const st = await this.cd.status();
    if (openRevision !== this.revision) return { ok: false, error: 'CD stream open superseded' };
    const disc = st.disc;
    if (!disc) return { ok: false, error: st.error || 'no audio disc' };
    if (discId && disc.discId !== discId) return { ok: false, error: 'disc changed' };
    const idx = disc.tracks.findIndex((x) => x.track === track);
    if (idx < 0) return { ok: false, error: 'track not found' };
    const tr = disc.tracks[idx];
    const endLba = idx + 1 < disc.tracks.length ? disc.tracks[idx + 1].startLba : disc.leadOutLba;
    const sectors = Math.max(0, Math.min(MAX_TRACK_SECTORS, endLba - tr.startLba));
    if (sectors < 1) return { ok: false, error: 'empty track' };
    this.disposeSession();
    const dataBytes = sectors * SECTOR_BYTES;
    const s: StreamSession = {
      id: randomBytes(12).toString('hex'),
      drive: disc.drive,
      track,
      startLba: tr.startLba,
      sectors,
      totalChunks: Math.ceil(sectors / CHUNK_SECTORS),
      dataBytes,
      totalBytes: WAV_HEADER_BYTES + dataBytes,
      cache: new Map(),
      bufferedBytes: 0,
      reader: null,
      waiters: new Set(),
      error: '',
    };
    this.session = s;
    this.log.info(`CD 流式会话开始：${disc.drive} 第 ${track} 轨（LBA ${tr.startLba}，${sectors} 扇区）`);
    this.startReader(s, 0);
    return {
      ok: true,
      id: s.id,
      track,
      startLba: s.startLba,
      sectors: s.sectors,
      dataBytes,
      totalBytes: s.totalBytes,
      durationSec: dataBytes / (44100 * 4),
    };
  }

  closeSession(): void {
    this.revision++;
    this.disposeSession();
  }

  private disposeSession(): void {
    const s = this.session;
    this.session = null;
    if (!s) return;
    this.stopReader(s);
    s.cache.clear();
    s.bufferedBytes = 0;
    this.notify(s);
  }

  status(): CdStreamStatusResult {
    const s = this.session;
    if (!s) return { ok: true, open: false };
    return {
      ok: true,
      open: true,
      id: s.id,
      track: s.track,
      totalChunks: s.totalChunks,
      bufferedChunks: s.cache.size,
      bufferedBytes: s.bufferedBytes,
      dataBytes: s.dataBytes,
      reader: s.reader ? { startChunk: s.reader.startChunk, nextChunk: s.reader.nextChunk, endChunk: s.reader.endChunk } : null,
      ...(s.error ? { error: s.error } : {}),
    };
  }

  private notify(s: StreamSession): void {
    const waiters = Array.from(s.waiters);
    s.waiters.clear();
    for (const wake of waiters) wake();
  }

  private waitChange(s: StreamSession, ms: number): Promise<void> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (): void => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        s.waiters.delete(finish);
        resolve();
      };
      const timer = setTimeout(finish, ms);
      s.waiters.add(finish);
    });
  }

  private stopReader(s: StreamSession): void {
    const r = s.reader;
    if (!r) return;
    r.cancelled = true;
    s.reader = null;
    try {
      r.child.kill();
    } catch {
      /* 已经退出 */
    }
  }

  private startReader(s: StreamSession, fromChunk: number): void {
    this.stopReader(s);
    if (s !== this.session) return;
    const first = Math.max(0, Math.min(s.totalChunks - 1, Math.floor(fromChunk)));
    const endChunk = Math.min(s.totalChunks, first + PREFETCH_CHUNKS);
    const startSector = first * CHUNK_SECTORS;
    const sectorCount = Math.min(s.sectors - startSector, (endChunk - first) * CHUNK_SECTORS);
    if (sectorCount <= 0) {
      s.error = 'track end';
      this.notify(s);
      return;
    }
    s.error = '';
    let child: ChildProcessByStdio<null, Readable, Readable>;
    try {
      child = spawn(
        this.helperPath(),
        ['--drive', s.drive, '--start-lsn', String(s.startLba + startSector), '--sectors', String(sectorCount), '--chunk', '16'],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] },
      ) as ChildProcessByStdio<null, Readable, Readable>;
    } catch (e) {
      s.error = 'spawn cd helper failed: ' + (e as Error).message;
      this.notify(s);
      return;
    }
    const r: StreamReader = {
      startChunk: first,
      endChunk,
      nextChunk: first,
      expectedBytes: sectorCount * SECTOR_BYTES,
      child,
      cancelled: false,
    };
    s.reader = r;
    let pending: Buffer = Buffer.alloc(0);
    let stderr = '';
    child.stderr.on('data', (b: Buffer) => {
      stderr = (stderr + b.toString('utf8')).slice(-2000);
    });
    child.stdout.on('data', (b: Buffer) => {
      if (r.cancelled || s.reader !== r) return;
      pending = pending.length ? Buffer.concat([pending, b]) : b;
      while (r.nextChunk < r.endChunk) {
        const idx = r.nextChunk;
        const expected = Math.min(CHUNK_BYTES, r.expectedBytes - (idx - r.startChunk) * CHUNK_BYTES);
        if (expected <= 0 || pending.length < expected) break;
        const chunk = Buffer.from(pending.subarray(0, expected));
        pending = pending.subarray(expected);
        r.nextChunk++;
        if (!s.cache.has(idx)) {
          s.cache.set(idx, chunk);
          s.bufferedBytes += chunk.length;
        }
      }
      this.notify(s);
    });
    const failed = (msg: string): void => {
      if (r.cancelled || s.reader !== r) return;
      s.reader = null;
      if (!s.error) s.error = msg;
      this.log.warn(`CD 流式读取失败（第 ${s.track} 轨，块 ${r.startChunk}）：${msg}`);
      this.notify(s);
    };
    child.on('error', (e: Error) => failed('cd helper error: ' + e.message));
    child.on('exit', (code: number | null, signal: NodeJS.Signals | null) => {
      if (r.cancelled || s.reader !== r) return;
      if (code !== 0 || r.nextChunk < r.endChunk) {
        const detail = stderr.trim().split(/\r?\n/).slice(-2).join(' ');
        const msg = detail || `cd helper exit=${String(code)} signal=${String(signal)} chunks=${r.nextChunk}/${r.endChunk}`;
        failed(msg);
      } else {
        s.reader = null;
        this.notify(s);
      }
    });
  }

  private async ensureChunk(s: StreamSession, idx: number): Promise<Buffer> {
    for (;;) {
      if (!s.cache.has(idx)) {
        if (s !== this.session) throw new Error('CD stream session closed');
        if (s.error) throw new Error(s.error);
        const r = s.reader;
        if (!r || idx < r.startChunk || idx >= r.endChunk) this.startReader(s, idx);
        else if (r.nextChunk > idx) throw new Error('CD stream cache gap');
        await this.waitChange(s, 1000);
        continue;
      }
      return s.cache.get(idx)!;
    }
  }

  private writeBuffer(res: http.ServerResponse, buf: Buffer): Promise<boolean> {
    if (res.destroyed || res.writableEnded) return Promise.resolve(false);
    return new Promise((resolve) => {
      let done = false;
      const finish = (value: boolean): void => {
        if (done) return;
        done = true;
        res.off('drain', onDrain);
        res.off('close', onClose);
        res.off('error', onClose);
        resolve(value);
      };
      const onDrain = (): void => finish(true);
      const onClose = (): void => finish(false);
      res.once('drain', onDrain);
      res.once('close', onClose);
      res.once('error', onClose);
      try {
        if (res.write(buf)) finish(true);
      } catch {
        finish(false);
      }
    });
  }

  /** 处理 `/api/cd-stream?id=...` 的单段 Range 请求，边读边缓存边发送。 */
  async serve(req: http.IncomingMessage, res: http.ServerResponse, id: string): Promise<void> {
    res.on('error', () => {
      /* 客户端断开由写入循环处理 */
    });
    const s = this.session;
    if (!s || s.id !== id) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('CD stream not found');
      return;
    }
    const total = s.totalBytes;
    const range = req.headers.range;
    let start = 0;
    let end = total - 1;
    let status = 200;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
      if (!m) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      let a = m[1] === '' ? NaN : parseInt(m[1], 10);
      let b = m[2] === '' ? NaN : parseInt(m[2], 10);
      if (!Number.isFinite(a) && Number.isFinite(b)) {
        a = Math.max(0, total - b);
        b = total - 1;
      }
      if (!Number.isFinite(a)) a = 0;
      if (!Number.isFinite(b) || b >= total) b = total - 1;
      if (a > b || a >= total) {
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
      start = a;
      end = b;
      status = 206;
    }
    res.writeHead(status, {
      'Content-Type': 'audio/wav',
      'Content-Length': end - start + 1,
      'Accept-Ranges': 'bytes',
      ...(status === 206 ? { 'Content-Range': `bytes ${start}-${end}/${total}` } : {}),
      'Cache-Control': 'no-store',
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    try {
      let pos = start;
      if (pos < WAV_HEADER_BYTES) {
        const headerEnd = Math.min(end, WAV_HEADER_BYTES - 1);
        if (!(await this.writeBuffer(res, wavHeader(s.dataBytes).subarray(pos, headerEnd + 1)))) return;
        pos = headerEnd + 1;
      }
      const dataEnd = end - WAV_HEADER_BYTES;
      let dataPos = Math.max(0, pos - WAV_HEADER_BYTES);
      while (dataPos <= dataEnd) {
        const idx = Math.floor(dataPos / CHUNK_BYTES);
        const chunk = await this.ensureChunk(s, idx);
        const within = dataPos - idx * CHUNK_BYTES;
        const take = Math.min(chunk.length - within, dataEnd - dataPos + 1);
        if (take <= 0) throw new Error('CD stream short chunk');
        if (!(await this.writeBuffer(res, chunk.subarray(within, within + take)))) return;
        dataPos += take;
      }
      res.end();
    } catch (e) {
      const msg = (e as Error).message;
      if (s === this.session) s.error = s.error || msg;
      this.log.warn(`CD 流式输出失败：${msg}`);
      if (!res.writableEnded) res.destroy();
    }
  }

  onModuleDestroy(): void {
    this.closeSession();
  }
}
