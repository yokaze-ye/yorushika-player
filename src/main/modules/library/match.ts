import path from 'node:path';

export interface MatchResult {
  title: string | null;
  score: number;
  candidates: string[];
}

export interface AlbumEntry {
  title: string;
  tracks: string[];
}

export function normKey(value: unknown): string {
  return String(value == null ? '' : value)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

export function cleanName(raw: unknown): string {
  let name = String(raw == null ? '' : raw).normalize('NFKC');
  name = name.replace(/^\s*(?:Disc|CD|ディスク)\s*\d+\s*[-_.]?\s*/i, '');
  name = name.replace(/^\s*[[(（【]\d{1,3}[\]()）】]\s*/, '');
  name = name.replace(/^(\d{1,3})\s*([.\-、．_])\s*(.*)$/, (m, n: string, _sep, rest: string) => {
    const v = parseInt(n, 10);
    if (!isFinite(v) || !rest || /^\d/.test(rest) || v > 99) return m;
    return rest;
  });
  name = name.replace(/^(\d{1,2})\s+(.+)$/, (m, n: string, rest: string) => {
    const v = parseInt(n, 10);
    return v <= 99 ? rest : m;
  });
  for (let i = 0; i < 3; i++) name = name.replace(/\s*[[(（【][^\]()）】]*[\]()）】]\s*$/, '');
  return name;
}

export function nameCandidates(raw: unknown): string[] {
  const cleaned = cleanName(raw);
  const list: string[] = [];
  const full = normKey(cleaned);
  if (full) list.push(full);
  for (const part of cleaned.split(/\s+[-–—]\s+/)) {
    const p = normKey(part);
    if (p && !list.includes(p)) list.push(p);
  }
  return list;
}

export function leadingTrackNumber(name: string): { num: number; rest: string } {
  let rest = name;
  let m = /^\s*(?:Disc|CD|ディスク)\s*\d+\s*[-_.]?\s*/i.exec(name);
  if (m) name = name.substring(m[0].length);
  m = /^\s*[[(（【]?(\d{1,3})[\]()）】]?\s*[.\-_、．]\s*(.*)$/.exec(name);
  if (!m) m = /^\s*(\d{1,3})\s+(.+)$/.exec(name);
  if (m) {
    rest = m[2] || '';
    if (/^\d/.test(rest)) return { num: 0, rest };
    const n = parseInt(m[1], 10);
    return { num: isFinite(n) ? n : 0, rest };
  }
  if (/^\d{1,3}$/.test(name.trim())) {
    const n = parseInt(name.trim(), 10);
    return { num: isFinite(n) ? n : 0, rest: '' };
  }
  return { num: 0, rest };
}

function levenshtein(a: string, b: string): number {
  const prev = new Array<number>(b.length + 1);
  const cur = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = cur[j];
  }
  return prev[b.length];
}

export function score(a: string, b: string): number {
  if (!a || !b) return 0;
  if (a === b) return 1000;
  if (a.includes(b) || b.includes(a)) {
    const min = Math.min(a.length, b.length);
    if (min >= 3) return 600 + min * 5;
  }
  const max = Math.max(a.length, b.length);
  const dist = levenshtein(a, b);
  const r = 1 - dist / max;
  if (r >= 0.86 && Math.min(a.length, b.length) >= 4) return Math.round(r * 500);
  if (dist <= 1 && Math.min(a.length, b.length) >= 3) return 460;
  if (dist <= 2 && Math.min(a.length, b.length) >= 8) return 420;
  return 0;
}

/** 与 C# 版一致的曲名匹配：专辑目录 + 序号优先，其次文件名模糊匹配 */
export class Matcher {
  private readonly songNorms: Array<{ title: string; key: string }>;
  private readonly albumNorms: Array<{ key: string; tracks: string[] }>;

  constructor(
    private readonly songs: string[] = [],
    private readonly albums: AlbumEntry[] = [],
  ) {
    // 曲名/专辑名到规范化的映射是固定的：构造时算一次，避免每首歌、每次扫描重复 Unicode 归一化与正则。
    this.songNorms = songs.map((title) => ({ title, key: normKey(title) }));
    this.albumNorms = albums.map((a) => ({ key: normKey(a.title), tracks: a.tracks }));
  }

  matchName(fileName: string, relPath: string): MatchResult {
    const raw = String(fileName || '').replace(/\.[^.]+$/, '');
    const dn = normKey(relPath || '');
    if (dn) {
      for (const album of this.albumNorms) {
        if (!dn.includes(album.key)) continue;
        const tr = leadingTrackNumber(raw);
        if (tr.num >= 1 && tr.num <= album.tracks.length) {
          const title = album.tracks[tr.num - 1];
          return { title, score: 900, candidates: [title] };
        }
      }
    }
    const cands = nameCandidates(raw);
    const scored = new Map<string, number>();
    for (const song of this.songNorms) {
      const title = song.title;
      const tn = song.key;
      for (const cand of cands) {
        const sc = score(cand, tn);
        if (sc > 0) scored.set(title, Math.max(scored.get(title) || 0, sc));
      }
    }
    const list = [...scored.entries()].sort((a, b) => b[1] - a[1]);
    if (!list.length) return { title: null, score: 0, candidates: [] };
    return {
      title: list[0][1] >= 60 ? list[0][0] : null,
      score: list[0][1],
      candidates: list.slice(0, 3).map((x) => x[0]),
    };
  }

  matchFile(filePath: string): MatchResult {
    const base = path.basename(filePath);
    const dir = path.dirname(filePath);
    const rel = dir.split(path.sep).slice(-2).join('/');
    return this.matchName(base, rel);
  }
}
