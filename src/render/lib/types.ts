export interface Track {
  id?: string;
  no?: number;
  title: string;
  note?: string;
}

export interface Palette {
  a: string;
  b: string;
  c: string;
  ink: string;
}

export interface Album {
  id: string;
  title: string;
  titleZh: string;
  date: string;
  type: string;
  typeZh: string;
  tag: string;
  desc: string;
  palette: Palette;
  tracks: Track[];
}

export interface Single {
  id: string;
  title: string;
  date: string;
  note: string;
  album: string | null;
}

export interface Mv {
  bvid: string;
  page?: number;
  title?: string;
  mvTitle?: string;
  author?: string;
  dur?: string;
  pic?: string;
  play?: number;
  official?: boolean;
  comp?: string;
}

export interface Artist {
  name: string;
  nameZh: string;
  reading: string;
  members: string;
  formed: string;
  origin: string;
  intro: string;
}

export interface Catalog {
  artist: Artist;
  albums: Album[];
  singles: Single[];
  songs: Array<{ title: string; albums: string[] }>;
  stats: {
    albums: number;
    tracks: number;
    albumTracks?: number;
    singles: number;
    extraSingles?: number;
    songs: number;
    mvs: number;
  };
  mvs: Record<string, Mv>;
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

export interface LiveSong {
  title: string;
  /** 在整场视频里的开始秒数 */
  t: number;
  /** 原始时间码（显示用） */
  time?: string;
  /** reading=朗读，inst=纯音乐，intro/outro=开场/谢幕 */
  kind?: 'reading' | 'inst' | 'intro' | 'outro';
}

export interface Live {
  id: string;
  title: string;
  date: string;
  venue: string;
  /** 整场视频 */
  fullBvid: string | null;
  /** 时间轴整理者 */
  timelineBy?: string;
  songs: LiveSong[];
}

export interface LivePack {
  uploader?: { name: string; mid: number };
  lives: Live[];
}

export type ViewName = 'home' | 'albums' | 'album' | 'singles' | 'mvs' | 'library' | 'search' | 'live' | 'cd';

export interface CdTrackInfo {
  track: number;
  startLba: number;
  duration: number;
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
  recognition?: CdRecognition;
}

export interface CdRecognition {
  kind: 'album' | 'live' | 'none';
  id?: string;
  title?: string;
  avgError?: number;
  ambiguous?: boolean;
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

export interface CdStreamStatus {
  ok: boolean;
  open: boolean;
  id?: string;
  track?: number;
  totalChunks?: number;
  bufferedChunks?: number;
  bufferedBytes?: number;
  dataBytes?: number;
  reader?: { startChunk: number; nextChunk: number; endChunk: number } | null;
  error?: string;
}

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

export interface AboutInfo {
  product: string;
  author: string;
  license: string;
  version: string;
  display: string;
  buildDate: string;
  buildTime: string;
  buildId: string;
  electron: string;
}

export interface BiliAccount {
  loggedIn: boolean;
  uname?: string;
  mid?: number;
  face?: string;
  vip?: boolean;
}

export interface BiliCacheInfo {
  count: number;
  bytes: number;
}

export interface BiliStatus {
  account: BiliAccount;
  cache: BiliCacheInfo;
}

export interface BiliCandidate {
  bvid: string;
  title: string;
  author: string;
  duration: number;
  play?: number;
  pic?: string;
}

export interface BiliResolveResult {
  ok: boolean;
  title?: string;
  bvid?: string;
  bitrate?: number;
  codec?: string;
  duration?: number;
  videoTitle?: string;
  author?: string;
  cached?: boolean;
  needPick?: boolean;
  candidates?: BiliCandidate[];
  error?: string;
}

export interface BiliCandidatesResult {
  ok: boolean;
  title?: string;
  currentBvid?: string;
  candidates: BiliCandidate[];
  error?: string;
}

export interface BiliLoginResult {
  ok: boolean;
  cancelled?: boolean;
  account?: BiliAccount;
  error?: string;
}
