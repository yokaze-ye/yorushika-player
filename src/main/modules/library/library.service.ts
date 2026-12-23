import { Inject, Injectable } from '@nestjs/common';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppLogger } from '../../core/logger.service';
import { APP_PATHS, type AppPaths } from '../../core/paths';
import { Matcher, type AlbumEntry } from './match';
import { fail, type ActionFailure } from '../../../common/result';
import { defaultState, parsePersistedState, type PersistedState } from '../../../common/state';

export const AUDIO_EXT = new Set(['.mp3', '.flac', '.m4a', '.wav', '.ogg', '.oga', '.opus', '.aac', '.wma']);
const AUDIO_EXT_RE = /\.(mp3|flac|m4a|wav|ogg|oga|opus|aac|wma)$/i;

export function isAudio(p: string): boolean {
  return AUDIO_EXT_RE.test(p);
}

export interface ScanState {
  running: boolean;
  done: number;
  total: number;
  phase: string;
}

export interface LibrarySnapshot {
  folder: string | null;
  map: Record<string, string>;
  files: string[];
  unmatched: string[];
  imported: Array<{ name: string; path: string }>;
  scan: ScanState;
}

export interface ImportResult {
  ok: boolean;
  matched?: boolean;
  title?: string;
  name?: string;
  score?: number;
  path?: string;
  reused?: boolean;
  candidates?: string[];
  error?: string;
  code?: string;
  message?: string;
  retryable?: boolean;
}

/** 曲库：扫描 / 导入 / 映射 / 状态（对齐 C# 版行为，数据文件与旧版共用） */
@Injectable()
export class LibraryService {
  readonly songs: string[] = [];
  readonly albums: AlbumEntry[] = [];

  folder: string | null = null;
  map = new Map<string, string>();
  files: string[] = [];
  unmatched: string[] = [];
  imported: Array<{ name: string; path: string }> = [];
  scan: ScanState = { running: false, done: 0, total: 0, phase: '' };
  state: PersistedState = defaultState();

  private importHash = new Map<string, string>();
  private matcher = new Matcher([], []);
  private scanGeneration = 0;

  constructor(
    @Inject(AppLogger) private readonly log: AppLogger,
    @Inject(APP_PATHS) private readonly paths: AppPaths,
  ) {
    this.load();
  }

  private get dataDir(): string {
    return this.paths.dataDir;
  }

  private ensureDirs(): void {
    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(path.join(this.dataDir, 'library'), { recursive: true });
    fs.mkdirSync(path.join(this.dataDir, 'lyrics'), { recursive: true });
  }

  load(): void {
    this.ensureDirs();
    try {
      const songsTxt = fs.readFileSync(path.join(this.paths.resourcesDir, 'songs.txt'), 'utf8');
      this.songs.push(...songsTxt.split('\n').map((s) => s.replace(/\r$/, '').trim()).filter(Boolean));
    } catch (e) {
      this.log.warn('读取 songs.txt 失败：' + (e as Error).message);
    }
    try {
      const albumsTxt = fs.readFileSync(path.join(this.paths.resourcesDir, 'albums.tsv'), 'utf8');
      const byAlbum = new Map<string, string[]>();
      for (const line of albumsTxt.split('\n')) {
        const parts = line.replace(/\r$/, '').split('\t');
        if (parts.length < 3) continue;
        if (!byAlbum.has(parts[0])) byAlbum.set(parts[0], []);
        byAlbum.get(parts[0])!.push(parts[2]);
      }
      this.albums.push(...[...byAlbum.entries()].map(([title, tracks]) => ({ title, tracks })));
    } catch (e) {
      this.log.warn('读取 albums.tsv 失败：' + (e as Error).message);
    }
    this.matcher = new Matcher(this.songs, this.albums);

    try {
      const fp = path.join(this.dataDir, 'folder.txt');
      if (fs.existsSync(fp)) {
        const f = fs.readFileSync(fp, 'utf8').trim();
        if (f && fs.existsSync(f)) this.folder = f;
      }
    } catch (e) {
      this.log.warn('读取 folder.txt 失败：' + (e as Error).message);
    }

    // 便携版：解压目录下的「音乐 / 曲库 / music」自动成为曲库
    if (!this.folder && this.paths.portableRoot) {
      for (const name of ['音乐', '曲库', 'music', 'Music', 'songs']) {
        const dir = path.join(this.paths.portableRoot, name);
        try {
          if (fs.existsSync(dir) && fs.readdirSync(dir).some((f) => isAudio(f))) {
            this.folder = dir;
            break;
          }
        } catch {
          /* 忽略不可读目录 */
        }
      }
    }

    try {
      const lp = path.join(this.dataDir, 'library.tsv');
      if (fs.existsSync(lp)) {
        for (const line of fs.readFileSync(lp, 'utf8').split('\n')) {
          const i = line.indexOf('\t');
          if (i <= 0) continue;
          const title = line.substring(0, i);
          const p = line.substring(i + 1).replace(/\r$/, '');
          if (p && fs.existsSync(p)) this.map.set(title, p);
        }
      }
    } catch (e) {
      this.log.warn('读取 library.tsv 失败：' + (e as Error).message);
    }

    this.loadPersistedState();

    try {
      const ip = path.join(this.dataDir, 'import.hash.tsv');
      if (fs.existsSync(ip)) {
        for (const line of fs.readFileSync(ip, 'utf8').split('\n')) {
          const i = line.indexOf('\t');
          if (i <= 0) continue;
          const h = line.substring(0, i);
          const p = line.substring(i + 1).replace(/\r$/, '');
          if (fs.existsSync(p)) this.importHash.set(h, p);
        }
      }
    } catch (e) {
      this.log.warn('读取 import.hash.tsv 失败：' + (e as Error).message);
    }

    this.log.info(`曲库载入：folder=${this.folder || '(未设置)'} map=${this.map.size} songs=${this.songs.length} albums=${this.albums.length}`);

    // 和旧版一致：启动时自动重扫一次已设置的曲库目录（后台进行，不挡开窗）
    if (this.folder) {
      setTimeout(() => {
        if (this.folder && !this.scan.running) this.startScan(this.folder);
      }, 400);
    }
  }

  private saveLibrary(): void {
    try {
      const lines: string[] = [];
      for (const [title, p] of this.map) lines.push(title + '\t' + p);
      fs.writeFileSync(path.join(this.dataDir, 'library.tsv'), lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
    } catch (e) {
      this.log.warn('写 library.tsv 失败：' + (e as Error).message);
    }
  }

  private stateFile(): string {
    return path.join(this.dataDir, 'state.json');
  }

  private loadPersistedState(): void {
    const file = this.stateFile();
    if (fs.existsSync(file)) {
      try {
        const parsed = parsePersistedState(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')));
        if (!parsed) throw new Error('字段校验失败');
        this.state = parsed;
        return;
      } catch (e) {
        try {
          fs.renameSync(file, path.join(this.dataDir, `state.broken-${Date.now()}.json`));
        } catch {
          /* 保留原件失败也不能阻止启动 */
        }
        this.log.warn('读取 state.json 失败，已保留损坏副本并回退默认值：' + (e as Error).message);
        this.state = defaultState();
        this.saveState();
        return;
      }
    }
    // 一次性迁移旧版 state.txt
    const legacy = path.join(this.dataDir, 'state.txt');
    try {
      if (fs.existsSync(legacy)) {
        const next = defaultState();
        for (const line of fs.readFileSync(legacy, 'utf8').split('\n')) {
          const i = line.indexOf('=');
          if (i < 0) continue;
          const k = line.substring(0, i);
          const v = line.substring(i + 1).replace(/\r$/, '');
          if (k === 'volume') {
            const d = Number(v);
            if (Number.isFinite(d) && d >= 0 && d <= 1) next.volume = d;
          }
          if (k === 'lastTitle') next.lastTitle = v;
        }
        this.state = next;
        this.saveState();
      }
    } catch (e) {
      this.log.warn('迁移旧 state.txt 失败：' + (e as Error).message);
    }
  }

  saveState(): void {
    const file = this.stateFile();
    const tmp = file + '.tmp';
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2), 'utf8');
      fs.renameSync(tmp, file);
    } catch (e) {
      try {
        fs.rmSync(tmp, { force: true });
      } catch {
        /* ignore */
      }
      this.log.warn('写 state.json 失败：' + (e as Error).message);
    }
  }

  private saveImportHash(): void {
    try {
      const lines: string[] = [];
      for (const [h, p] of this.importHash) lines.push(h + '\t' + p);
      fs.writeFileSync(path.join(this.dataDir, 'import.hash.tsv'), lines.join('\n') + (lines.length ? '\n' : ''), 'utf8');
    } catch (e) {
      this.log.warn('写 import.hash.tsv 失败：' + (e as Error).message);
    }
  }

  setState(partial: Partial<PersistedState>): PersistedState {
    if (partial && typeof partial.volume === 'number' && isFinite(partial.volume)) {
      this.state.volume = Math.max(0, Math.min(1, partial.volume));
    }
    if (partial && typeof partial.lastTitle === 'string') this.state.lastTitle = partial.lastTitle;
    if (partial && typeof partial.position === 'number' && isFinite(partial.position) && partial.position >= 0) {
      this.state.position = partial.position;
    }
    if (partial && (partial.mode === 0 || partial.mode === 1 || partial.mode === 2)) this.state.mode = partial.mode;
    if (partial && Array.isArray(partial.queue)) {
      this.state.queue = partial.queue.filter((x): x is string => typeof x === 'string').slice(0, 1000);
    }
    this.saveState();
    return { ...this.state, queue: [...this.state.queue] };
  }

  private refreshImported(): void {
    this.imported = [];
    const used = new Set([...this.map.values()]);
    const mappedTitles = new Set([...this.map.keys()]);
    const dir = path.join(this.dataDir, 'library');
    try {
      for (const f of fs.readdirSync(dir)) {
        if (!isAudio(f)) continue;
        const full = path.join(dir, f);
        if (used.has(full)) continue;
        // 已经通过「扫描文件夹」匹配到别的位置的同一首歌，不要再显示成「没识别到」
        const guess = this.matcher.matchName(f, '');
        if (guess.title && mappedTitles.has(guess.title)) continue;
        this.imported.push({ name: f, path: full });
      }
    } catch {
      /* 目录可能不存在 */
    }
  }

  toJSON(): LibrarySnapshot {
    this.refreshImported();
    const map: Record<string, string> = {};
    for (const [k, v] of this.map) map[k] = v;
    return {
      folder: this.folder || null,
      map,
      files: this.files.slice(0, 400),
      unmatched: this.unmatched.slice(0, 300),
      imported: this.imported.slice(0, 300),
      scan: { ...this.scan },
    };
  }

  setFolder(folder: string): void {
    this.folder = folder;
    try {
      fs.writeFileSync(path.join(this.dataDir, 'folder.txt'), folder, 'utf8');
    } catch (e) {
      this.log.warn('写 folder.txt 失败：' + (e as Error).message);
    }
  }

  collectAudioFiles(root: string): string[] {
    const out: string[] = [];
    const walk = (dir: string): void => {
      let ents: fs.Dirent[];
      try {
        ents = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of ents) {
        const full = path.join(dir, ent.name);
        if (ent.isDirectory()) walk(full);
        else if (ent.isFile() && isAudio(ent.name)) out.push(full);
      }
    };
    walk(root);
    return out;
  }

  startScan(folder: string): LibrarySnapshot {
    if (!folder || !fs.existsSync(folder)) return this.toJSON();
    this.setFolder(folder);
    if (this.scan.running) return this.toJSON();
    const gen = ++this.scanGeneration;
    const files = this.collectAudioFiles(folder);
    this.files = files.map((f) => path.basename(f));
    this.scan = { running: true, done: 0, total: files.length, phase: '匹配曲目' };
    void (async () => {
      const next = new Map<string, string>();
      const scores = new Map<string, number>();
      try {
        // 匹配一次就够了；后面生成 unmatched 时直接复用，避免每首歌再做一遍 Unicode 归一化 + 编辑距离。
        const results = files.map((f) => this.matcher.matchFile(f));
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          const r = results[i];
          if (r.title) {
            const prev = scores.get(r.title);
            if (prev == null || r.score > prev) {
              next.set(r.title, f);
              scores.set(r.title, r.score);
            }
          }
          this.scan.done = i + 1;
          if (i % 40 === 39) await new Promise<void>((r2) => setImmediate(r2));
          if (gen !== this.scanGeneration) return;
        }
        // 保留本次扫描目录之外的已有映射（手工导入 / 拖入）
        const fileSet = new Set(files);
        for (const [title, p] of this.map) {
          if (!next.has(title) && !fileSet.has(p)) next.set(title, p);
        }
        this.map = next;
        this.unmatched = this.files.filter((_name, idx) => !results[idx].title).slice(0, 300);
        this.saveLibrary();
        this.log.info(`扫描完成：${this.map.size} 匹配 / ${files.length} 文件`);
      } catch (e) {
        this.log.error('扫描失败：' + (e as Error).message);
      } finally {
        if (gen === this.scanGeneration) {
          this.scan.running = false;
          this.scan.phase = '';
        }
      }
    })();
    return this.toJSON();
  }

  has(title: string): string | null {
    const p = this.map.get(title);
    if (p && fs.existsSync(p)) return p;
    return null;
  }

  importBuffer(input: { name?: string; relpath?: string; title?: string; body: Buffer }): ImportResult {
    const safeName = path.basename(input.name || 'audio.flac').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
    if (!isAudio(safeName)) return { ...fail('import_not_audio', '不是支持的音频格式'), name: safeName };
    const hash = crypto.createHash('sha256').update(input.body).digest('hex');
    let target = this.importHash.get(hash);
    let reused = false;
    if (target && fs.existsSync(target)) {
      reused = true;
    } else {
      const dir = path.join(this.dataDir, 'library');
      fs.mkdirSync(dir, { recursive: true });
      target = path.join(dir, safeName);
      let n = 1;
      while (fs.existsSync(target)) {
        target = path.join(dir, path.basename(safeName, path.extname(safeName)) + ' (' + n + ')' + path.extname(safeName));
        n++;
      }
      const tmp = target + '.part-' + crypto.randomBytes(4).toString('hex');
      try {
        fs.writeFileSync(tmp, input.body);
        fs.renameSync(tmp, target);
      } catch (e) {
        try { fs.rmSync(tmp, { force: true }); } catch { /* ignore */ }
        return { ...fail('import_write_failed', '导入写入失败，请检查磁盘空间后重试', true, (e as Error).message), name: safeName };
      }
    }
    let matchedTitle = input.title && input.title.trim() ? input.title.trim() : '';
    let match: ReturnType<Matcher['matchName']> | null = null;
    if (!matchedTitle) {
      match = this.matcher.matchName(safeName, input.relpath || '');
      matchedTitle = match.title || '';
    }
    this.importHash.set(hash, target);
    this.saveImportHash();
    if (matchedTitle) {
      this.map.set(matchedTitle, target);
      this.saveLibrary();
      this.log.info(`导入 ${matchedTitle} → ${target}${reused ? '（复用）' : ''}`);
      return {
        ok: true,
        matched: true,
        title: matchedTitle,
        score: match ? match.score : 1000,
        path: target,
        reused,
        candidates: match ? match.candidates : [],
      };
    }
    this.log.warn(`导入未识别：${safeName} → ${target}`);
    return {
      ok: true,
      matched: false,
      name: safeName,
      path: target,
      reused,
      candidates: match ? match.candidates : [],
    };
  }

  importPaths(paths: string[]): number {
    let added = 0;
    for (const src of paths) {
      try {
        if (!isAudio(src)) continue;
        const name = path.basename(src);
        const st = fs.statSync(src);
        if (st.size > 300 * 1024 * 1024) continue;
        const body = fs.readFileSync(src);
        const r = this.importBuffer({ name, relpath: path.dirname(src), body });
        if (r.matched) added++;
      } catch (e) {
        this.log.warn(`导入失败（${src}）：${(e as Error).message}`);
      }
    }
    return added;
  }

  matchQuery(name: string, relpath: string): { ok: true; title: string | null; score: number; candidates: string[] } {
    const r = this.matcher.matchName(name || '', relpath || '');
    return { ok: true, title: r.title, score: r.score, candidates: r.candidates };
  }

  setMap(filePath: string, title: string): { ok: true } | ActionFailure {
    try {
      const full = path.resolve(filePath);
      const roots = [path.resolve(path.join(this.dataDir, 'library'))];
      if (this.folder) roots.push(path.resolve(this.folder));
      const allowed = roots.some((root) => full === root || full.startsWith(root + path.sep));
      if (!allowed) return fail('map_path_not_allowed', '文件不在允许的曲库目录内');
      if (!fs.existsSync(full)) return fail('map_file_missing', '文件不存在，可能已被移动或删除');
      if (!isAudio(full)) return fail('map_not_audio', '该文件不是支持的音频格式');
      this.map.set(title, full);
      this.saveLibrary();
      this.log.info(`手动匹配 ${title} → ${full}`);
      return { ok: true };
    } catch (e) {
      this.log.warn('手动匹配失败：' + (e as Error).message);
      return fail('map_failed', '保存手动匹配失败', true, (e as Error).message);
    }
  }
}
