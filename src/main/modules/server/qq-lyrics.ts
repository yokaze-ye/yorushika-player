/**
 * QQ 音乐 QRC 歌词协议辅助。
 *
 * SPDX-License-Identifier: GPL-3.0-only
 *
 * QRC 解密实现改编自 JPOP Corpus Tool 的
 * rust/crates/jp-lyric-format/src/crypt.rs（GPL-3.0-or-later；
 * Copyright (C) 2026 Yisoragoto and JPOP Corpus contributors）。
 * JPOP 的实现参考 LDDC（chenmozhijin/LDDC，GPL-3.0-only）。
 * 本项目按 GPL-3.0-only 分发；完整署名、版权与许可见仓库 NOTICE.md。
 *
 * QQ 的 QRC 响应是 hex 密文：用 DES 三明治解密后再 zlib 解压。它的 DES 按小端 32 位字排列，
 * S2/S4 各有一个与标准 DES 不同的查表值；这里按协议常量实现，不依赖任何账号、
 * Cookie 或私有接口。
 */
import { inflateSync } from 'node:zlib';
import { durationMatches, lyricTitleKey } from '../../../common/lyrics.ts';

export interface QqSong {
  id?: number | string;
  songID?: number | string;
  mid?: string;
  name?: string;
  title?: string;
  interval?: number;
  album?: { name?: string };
  singer?: Array<{ name?: string }>;
}

export interface QqSongHit {
  id: string;
  name: string;
  artist: string;
  album: string;
  duration: number;
}

const MAX_QRC_BYTES = 8 * 1024 * 1024;
const QRC_KEY = Buffer.from('!@#)(*$%123ZXC!@!@#)(NHL', 'latin1');
const NON_STUDIO =
  /(?:^|[^a-z])(?:live|concert|instrumental|off\s*vocal|karaoke)(?:[^a-z]|$)|ライブ|演唱会|演唱會|现场|現場|音乐会|音樂會|伴奏|纯音乐|純音樂|カラオケ|インスト|instrumental/i;

function baseTitle(raw: string): string {
  return raw.replace(/\s*[\(（][^()（）]*[\)）]\s*$/, '');
}

/** 从 QQ 搜索候选里挑主标题、歌手、版本与时长都对得上的录音室条目。 */
export function selectQqSong(
  songs: readonly QqSong[],
  title: string,
  duration?: number,
  hintDuration?: number,
): QqSongHit | null {
  const wanted = lyricTitleKey(title);
  if (!wanted) return null;
  const local = Number(duration) > 0 ? Number(duration) : 0;
  const hint = Number(hintDuration) > 0 ? Number(hintDuration) : 0;
  const target = local || hint;
  const hits: Array<{ diff: number; hit: QqSongHit }> = [];
  for (const song of songs) {
    if (!song || typeof song !== 'object') continue;
    const name = String(song.name ?? song.title ?? '').trim();
    const artist = (song.singer ?? []).map((x) => String(x?.name ?? '')).filter(Boolean).join('/');
    const album = String(song.album?.name ?? '').trim();
    if (!name || !artist) continue;
    if (!/ヨルシカ|yorushika/i.test(artist.normalize('NFKC'))) continue;
    if (NON_STUDIO.test(name) || NON_STUDIO.test(album)) continue;
    const fullKey = lyricTitleKey(name);
    const plainKey = lyricTitleKey(baseTitle(name));
    if (fullKey !== wanted && plainKey !== wanted) continue;
    const id = String(song.id ?? song.songID ?? '').trim();
    if (!/^\d+$/.test(id)) continue;
    const dur = Number(song.interval) || 0;
    if (local > 0 && dur > 0 && !durationMatches(local, dur)) continue;
    hits.push({
      diff: target > 0 && dur > 0 ? Math.abs(dur - target) : 0,
      hit: { id, name, artist, album, duration: dur },
    });
  }
  hits.sort((a, b) => a.diff - b.diff);
  return hits[0]?.hit ?? null;
}

// 通用 DES 置换表（一位起的最高位编号）以及 QQ 的非标准 S2/S4 修正。
const IP = [
  58, 50, 42, 34, 26, 18, 10, 2, 60, 52, 44, 36, 28, 20, 12, 4, 62, 54, 46, 38, 30, 22, 14, 6,
  64, 56, 48, 40, 32, 24, 16, 8, 57, 49, 41, 33, 25, 17, 9, 1, 59, 51, 43, 35, 27, 19, 11, 3, 61,
  53, 45, 37, 29, 21, 13, 5, 63, 55, 47, 39, 31, 23, 15, 7,
];
const FP = [
  40, 8, 48, 16, 56, 24, 64, 32, 39, 7, 47, 15, 55, 23, 63, 31, 38, 6, 46, 14, 54, 22, 62, 30,
  37, 5, 45, 13, 53, 21, 61, 29, 36, 4, 44, 12, 52, 20, 60, 28, 35, 3, 43, 11, 51, 19, 59, 27,
  34, 2, 42, 10, 50, 18, 58, 26, 33, 1, 41, 9, 49, 17, 57, 25,
];
const PC1 = [
  57, 49, 41, 33, 25, 17, 9, 1, 58, 50, 42, 34, 26, 18, 10, 2, 59, 51, 43, 35, 27, 19, 11, 3, 60,
  52, 44, 36, 63, 55, 47, 39, 31, 23, 15, 7, 62, 54, 46, 38, 30, 22, 14, 6, 61, 53, 45, 37, 29,
  21, 13, 5, 28, 20, 12, 4,
];
const PC2 = [
  14, 17, 11, 24, 1, 5, 3, 28, 15, 6, 21, 10, 23, 19, 12, 4, 26, 8, 16, 7, 27, 20, 13, 2, 41, 52,
  31, 37, 47, 55, 30, 40, 51, 45, 33, 48, 44, 49, 39, 56, 34, 53, 46, 42, 50, 36, 29, 32,
];
const EXPAND = [
  32, 1, 2, 3, 4, 5, 4, 5, 6, 7, 8, 9, 8, 9, 10, 11, 12, 13, 12, 13, 14, 15, 16, 17, 16, 17, 18,
  19, 20, 21, 20, 21, 22, 23, 24, 25, 24, 25, 26, 27, 28, 29, 28, 29, 30, 31, 32, 1,
];
const P = [
  16, 7, 20, 21, 29, 12, 28, 17, 1, 15, 23, 26, 5, 18, 31, 10, 2, 8, 24, 14, 32, 27, 3, 9, 19,
  13, 30, 6, 22, 11, 4, 25,
];
const SBOX: readonly (readonly number[])[] = [
  [
    14, 4, 13, 1, 2, 15, 11, 8, 3, 10, 6, 12, 5, 9, 0, 7, 0, 15, 7, 4, 14, 2, 13, 1, 10, 6, 12,
    11, 9, 5, 3, 8, 4, 1, 14, 8, 13, 6, 2, 11, 15, 12, 9, 7, 3, 10, 5, 0, 15, 12, 8, 2, 4, 9,
    1, 7, 5, 11, 3, 14, 10, 0, 6, 13,
  ],
  [
    15, 1, 8, 14, 6, 11, 3, 4, 9, 7, 2, 13, 12, 0, 5, 10, 3, 13, 4, 7, 15, 2, 8, 15, 12, 0, 1,
    10, 6, 9, 11, 5, 0, 14, 7, 11, 10, 4, 13, 1, 5, 8, 12, 6, 9, 3, 2, 15, 13, 8, 10, 1, 3, 15,
    4, 2, 11, 6, 7, 12, 0, 5, 14, 9,
  ],
  [
    10, 0, 9, 14, 6, 3, 15, 5, 1, 13, 12, 7, 11, 4, 2, 8, 13, 7, 0, 9, 3, 4, 6, 10, 2, 8, 5,
    14, 12, 11, 15, 1, 13, 6, 4, 9, 8, 15, 3, 0, 11, 1, 2, 12, 5, 10, 14, 7, 1, 10, 13, 0, 6,
    9, 8, 7, 4, 15, 14, 3, 11, 5, 2, 12,
  ],
  [
    7, 13, 14, 3, 0, 6, 9, 10, 1, 2, 8, 5, 11, 12, 4, 15, 13, 8, 11, 5, 6, 15, 0, 3, 4, 7, 2,
    12, 1, 10, 14, 9, 10, 6, 9, 0, 12, 11, 7, 13, 15, 1, 3, 14, 5, 2, 8, 4, 3, 15, 0, 6, 10,
    10, 13, 8, 9, 4, 5, 11, 12, 7, 2, 14,
  ],
  [
    2, 12, 4, 1, 7, 10, 11, 6, 8, 5, 3, 15, 13, 0, 14, 9, 14, 11, 2, 12, 4, 7, 13, 1, 5, 0, 15,
    10, 3, 9, 8, 6, 4, 2, 1, 11, 10, 13, 7, 8, 15, 9, 12, 5, 6, 3, 0, 14, 11, 8, 12, 7, 1, 14,
    2, 13, 6, 15, 0, 9, 10, 4, 5, 3,
  ],
  [
    12, 1, 10, 15, 9, 2, 6, 8, 0, 13, 3, 4, 14, 7, 5, 11, 10, 15, 4, 2, 7, 12, 9, 5, 6, 1, 13,
    14, 0, 11, 3, 8, 9, 14, 15, 5, 2, 8, 12, 3, 7, 0, 4, 10, 1, 13, 11, 6, 4, 3, 2, 12, 9, 5,
    15, 10, 11, 14, 1, 7, 6, 0, 8, 13,
  ],
  [
    4, 11, 2, 14, 15, 0, 8, 13, 3, 12, 9, 7, 5, 10, 6, 1, 13, 0, 11, 7, 4, 9, 1, 10, 14, 3, 5,
    12, 2, 15, 8, 6, 1, 4, 11, 13, 12, 3, 7, 14, 10, 15, 6, 8, 0, 5, 9, 2, 6, 11, 13, 8, 1, 4,
    10, 7, 9, 5, 0, 15, 14, 2, 3, 12,
  ],
  [
    13, 2, 8, 4, 6, 15, 11, 1, 10, 9, 3, 14, 5, 0, 12, 7, 1, 15, 13, 8, 10, 3, 7, 4, 12, 5, 6,
    11, 0, 14, 9, 2, 7, 11, 4, 1, 9, 12, 14, 2, 0, 6, 10, 13, 15, 3, 5, 8, 2, 1, 14, 7, 4, 10,
    8, 13, 15, 12, 9, 0, 3, 5, 6, 11,
  ],
];

function permute(input: bigint, width: number, table: readonly number[]): bigint {
  let out = 0n;
  for (const position of table) {
    out = (out << 1n) | ((input >> BigInt(width - position)) & 1n);
  }
  return out;
}

function wireWord(input: Uint8Array): Buffer {
  return Buffer.from([
    input[3], input[2], input[1], input[0],
    input[7], input[6], input[5], input[4],
  ]);
}

function desKeys(key: Uint8Array): bigint[] {
  const k = permute(wireWord(key).readBigUInt64BE(), 64, PC1);
  let c = Number((k >> 28n) & 0x0fffffffn);
  let d = Number(k & 0x0fffffffn);
  const shifts = [1, 1, 2, 2, 2, 2, 2, 2, 1, 2, 2, 2, 2, 2, 2, 1];
  const out: bigint[] = [];
  for (const shift of shifts) {
    c = ((c << shift) | (c >>> (28 - shift))) & 0x0fffffff;
    d = ((d << shift) | (d >>> (28 - shift))) & 0x0fffffff;
    let round = 0n;
    for (const position of PC2) {
      let bit: number;
      if (position <= 28) bit = (c >>> (28 - position)) & 1;
      else {
        const dp = position - 28;
        bit = dp < 28 ? (d >>> (27 - dp)) & 1 : 0;
      }
      round = (round << 1n) | BigInt(bit);
    }
    out.push(round);
  }
  return out;
}

function desBlock(block: Buffer, keys: readonly bigint[], decrypt: boolean): Buffer {
  const ip = permute(wireWord(block).readBigUInt64BE(), 64, IP);
  let l = Number((ip >> 32n) & 0xffffffffn);
  let r = Number(ip & 0xffffffffn);
  for (let round = 0; round < 16; round++) {
    const expanded = permute(BigInt(r), 32, EXPAND) ^ keys[decrypt ? 15 - round : round];
    let substituted = 0;
    for (let i = 0; i < SBOX.length; i++) {
      const six = Number((expanded >> BigInt(42 - i * 6)) & 63n);
      const row = ((six & 32) >> 4) | (six & 1);
      const col = (six >> 1) & 15;
      substituted = (substituted << 4) | SBOX[i][row * 16 + col];
    }
    const next = (l ^ Number(permute(BigInt(substituted), 32, P))) >>> 0;
    l = r;
    r = next;
  }
  const final = permute((BigInt(r) << 32n) | BigInt(l), 64, FP);
  return wireWord(Buffer.from(final.toString(16).padStart(16, '0'), 'hex'));
}

/** 解出 QQ 网络 QRC：hex → 三段 DES 解密 → zlib → UTF-8。 */
export function decodeQqQrcHex(hex: string): string | null {
  try {
    if (!hex || hex.length > MAX_QRC_BYTES * 2 || hex.length % 16 !== 0 || !/^[0-9a-f]+$/i.test(hex)) {
      return null;
    }
    const encrypted = Buffer.from(hex, 'hex');
    if (!encrypted.length || encrypted.length % 8 !== 0) return null;
    const keys = [
      desKeys(QRC_KEY.subarray(16, 24)),
      desKeys(QRC_KEY.subarray(8, 16)),
      desKeys(QRC_KEY.subarray(0, 8)),
    ];
    const packed = Buffer.alloc(encrypted.length);
    for (let offset = 0; offset < encrypted.length; offset += 8) {
      const first = desBlock(Buffer.from(encrypted.subarray(offset, offset + 8)), keys[0], true);
      const second = desBlock(first, keys[1], false);
      const block = desBlock(second, keys[2], true);
      block.copy(packed, offset);
    }
    const plain = inflateSync(packed, { maxOutputLength: MAX_QRC_BYTES });
    if (plain.length > MAX_QRC_BYTES) return null;
    return plain.toString('utf8');
  } catch {
    return null;
  }
}
