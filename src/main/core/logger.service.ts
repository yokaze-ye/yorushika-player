import { Inject, Injectable } from '@nestjs/common';
import fs from 'node:fs';
import path from 'node:path';
import { APP_PATHS, type AppPaths } from './paths';
import { redactLog } from '../../common/log-redact';

/** 主进程日志：写 dataDir/electron.log，同时按需打到控制台 */
@Injectable()
export class AppLogger {
  private ready = false;
  private readonly file: string;
  private size = 0;

  constructor(@Inject(APP_PATHS) private readonly paths: AppPaths) {
    this.file = paths.logFile;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      this.ready = true;
      this.size = fs.existsSync(this.file) ? fs.statSync(this.file).size : 0;
    } catch {
      this.ready = false;
    }
  }

  private write(level: string, msg: string): void {
    const line = `${new Date().toISOString()} [${level}] ${redactLog(msg)}`;
    if (this.ready) {
      try {
        if (this.size > 2 * 1024 * 1024) {
          const old = this.file + '.1';
          try { fs.rmSync(old, { force: true }); } catch { /* ignore */ }
          fs.renameSync(this.file, old);
          this.size = 0;
        }
        fs.appendFileSync(this.file, line + '\n', 'utf8');
        this.size += Buffer.byteLength(line + '\n', 'utf8');
      } catch {
        /* 日志失败不影响主流程 */
      }
    }
    if (process.env.YORU_ELECTRON_VERBOSE === '1' || level !== 'debug') {
      // eslint-disable-next-line no-console
      console.log(`[main:${level}]`, msg);
    }
  }

  info(msg: string): void {
    this.write('info', msg);
  }

  debug(msg: string): void {
    this.write('debug', msg);
  }

  warn(msg: string): void {
    this.write('warn', msg);
  }

  error(msg: string): void {
    this.write('error', msg);
  }

  get logPath(): string {
    return this.file;
  }
}
