/**
 * 首次启动解除拦截
 * Copyright (c) 2026 时雨丸子 · SPDX-License-Identifier: GPL-3.0-only
 *
 * 便携版从网上下载/解压后，exe 可能带 Zone.Identifier（「来自 Internet」标记），
 * Windows 会更积极地弹 SmartScreen。应用自身无法在启动前去掉本次 exe 的标记，
 * 但首次成功启动后可以异步清除程序目录的 exe/cmd/bat 标记，后续启动不再因此被拦。
 * 等价于旧版自带的「解除拦截.bat」；只裁剪标记，不改 Defender、防火墙或执行策略。
 */
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AppLogger } from './logger.service';
import type { AppPaths } from './paths';

export function unblockOnFirstRun(paths: AppPaths, log: AppLogger): void {
  if (process.platform !== 'win32') return; // Windows 的 Mark-of-the-Web 机制，其他系统没有这一步
  if (paths.dev) return;
  const root = paths.portableRoot;
  if (!root) return;

  // 以「程序目录 + 本次 exe 的大小/修改时间」作为签名：同一份 exe 只跑一次，
  // 重新打包/替换 exe 后会自动再跑一次。
  let stamp: string;
  try {
    const st = fs.statSync(process.execPath);
    stamp = `${st.size}-${Math.round(st.mtimeMs)}`;
  } catch {
    return;
  }
  const key = crypto
    .createHash('sha1')
    .update(`${root.toLowerCase()}|${stamp}`)
    .digest('hex')
    .slice(0, 16);
  const marker = path.join(paths.dataDir, `unblock-${key}.done`);
  try {
    if (fs.existsSync(marker)) return;
  } catch {
    /* 继续尝试 */
  }

  const script =
    "Get-ChildItem -LiteralPath $env:YORU_UNBLOCK_DIR -File -ErrorAction SilentlyContinue | " +
    "Where-Object { $_.Extension -in '.exe','.cmd','.bat' } | " +
    'ForEach-Object { Unblock-File -LiteralPath $_.FullName -ErrorAction SilentlyContinue }';
  try {
    const child = execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script],
      {
        env: { ...process.env, YORU_UNBLOCK_DIR: root },
        windowsHide: true,
        timeout: 20000,
      },
      (err) => {
        if (err) {
          log.warn('首次启动解除拦截失败：' + err.message);
          return;
        }
        try {
          fs.mkdirSync(path.dirname(marker), { recursive: true });
          fs.writeFileSync(marker, new Date().toISOString(), 'utf8');
        } catch {
          /* 标记写不进去也不影响本次解除 */
        }
        log.info('首次启动：已清除程序目录的下载拦截标记');
      },
    );
    child.unref();
  } catch (e) {
    log.warn('启动解除拦截进程失败：' + (e as Error).message);
  }
}
