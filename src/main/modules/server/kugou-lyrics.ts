/**
 * 酷狗歌词公开接口的协议辅助：搜索候选筛选、签名 URL、KRC 解包。
 * 只读取公开歌词，不携带 Cookie、账号或本机标识；网络请求由 ServerService 发起。
 */
import crypto from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { durationMatches, lyricTitleKey } from '../../../common/lyrics.ts';

const KG_APP_ID = '3116';
const KG_CLIENT_VER = '11070';
/** 公开移动端歌词接口的签名盐值（参与请求完整性签名，不是用户凭据）。 */
const KG_SIGN_SALT = 'LnT6xpN3khm36zse0QzvmgTZ3waWdRSA';
/** KRC 文件头 krc1 之后的 XOR 混淆密钥。 */
const KRC_KEY = Buffer.from([
  0x40, 0x47, 0x61, 0x77, 0x5e, 0x32, 0x74, 0x47, 0x51, 0x36, 0x31, 0x2d, 0xce, 0xd2, 0x6e, 0x69,
]);
const MAX_KRC_BYTES = 4 * 1024 * 1024;
const NON_STUDIO = /(?:^|[^a-z])(?:live|concert|instrumental|off\s*vocal|karaoke)(?:[^a-z]|$)|ライブ|演唱会|演唱會|现场|現場|音乐会|音樂會|伴奏|纯音乐|純音樂|カラオケ|インスト/i;

export interface KugouSong {
  album_audio_id?: number | string;
  songname?: string;
  singername?: string;
  album_name?: string;
  duration?: number;
  hash?: string;
}

export interface KugouSongHit {
  id: string;
  hash: string;
  name: string;
  singer: string;
  album: string;
  /** 秒 */
  duration: number;
}

function baseTitle(raw: string): string {
  return raw.replace(/\s*[\(（][^()（）]*[\)）]\s*$/, '');
}

/**
 * 从酷狗搜索候选里挑出与当前歌曲对得上的版本。
 * 同歌手、同名（允许标题末尾带翻译括注），排除 LIVE/伴奏/纯音乐；
 * 本地曲库必须通过时长匹配，只有在线提示时长时按最接近者排序，不硬拒绝。
 */
export function selectKugouSong(
  songs: readonly KugouSong[],
  title: string,
  duration?: number,
  hintDuration?: number,
): KugouSongHit | null {
  const wanted = lyricTitleKey(title);
  if (!wanted) return null;
  const local = Number(duration) > 0 ? Number(duration) : 0;
  const hint = Number(hintDuration) > 0 ? Number(hintDuration) : 0;
  const target = local || hint;
  const hits: Array<{ diff: number; hit: KugouSongHit }> = [];
  for (const song of songs) {
    if (!song || typeof song !== 'object') continue;
    const name = String(song.songname ?? '').trim();
    const singer = String(song.singername ?? '').trim();
    const album = String(song.album_name ?? '').trim();
    if (!name || !singer || NON_STUDIO.test(name) || NON_STUDIO.test(album)) continue;
    if (!/ヨルシカ|yorushika/i.test(singer.normalize('NFKC'))) continue;
    const fullKey = lyricTitleKey(name);
    const plainKey = lyricTitleKey(baseTitle(name));
    if (fullKey !== wanted && plainKey !== wanted) continue;
    const dur = Number(song.duration) || 0;
    if (local > 0 && dur > 0 && !durationMatches(local, dur)) continue;
    const id = String(song.album_audio_id ?? '').trim();
    const hash = String(song.hash ?? '').trim();
    if (!/^\d+$/.test(id) || !hash) continue;
    hits.push({
      diff: target > 0 && dur > 0 ? Math.abs(dur - target) : 0,
      hit: { id, hash, name, singer, album, duration: dur },
    });
  }
  hits.sort((a, b) => a.diff - b.diff);
  return hits[0]?.hit ?? null;
}

/** 生成带签名的歌词接口 GET 地址（参数按字典序参与 MD5）。 */
export function kugouSignedUrl(base: string, params: Record<string, string>): string {
  const all: Record<string, string> = { ...params, appid: KG_APP_ID, clientver: KG_CLIENT_VER };
  const keys = Object.keys(all).sort();
  let signText = KG_SIGN_SALT;
  for (const key of keys) signText += `${key}=${all[key]}`;
  signText += KG_SIGN_SALT;
  all.signature = crypto.createHash('md5').update(signText, 'utf8').digest('hex');
  const query = Object.keys(all)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(all[key])}`)
    .join('&');
  return `${base}?${query}`;
}

/** 歌词接口要求的轻量请求头；mid 是时间戳的哈希，不含设备指纹或账号。 */
export function kugouHeaders(now = Date.now()): Record<string, string> {
  return {
    'User-Agent': 'Android14-1070-11070-201-0-Lyric-wifi',
    'KG-Rec': '1',
    'KG-RC': '1',
    'KG-CLIENTTIMEMS': String(now),
    mid: crypto.createHash('md5').update(String(now), 'utf8').digest('hex'),
    Referer: 'https://www.kugou.com/',
  };
}

/** 解包公开接口返回的 base64 KRC：krc1 头 + 16 字节循环 XOR + zlib。失败一律返回 null。 */
export function decodeKugouKrc(base64: string): string | null {
  try {
    const buf = Buffer.from(base64, 'base64');
    if (buf.length <= 4 || buf.subarray(0, 4).toString('latin1') !== 'krc1') return null;
    const packed = Buffer.allocUnsafe(buf.length - 4);
    for (let i = 4; i < buf.length; i++) packed[i - 4] = buf[i] ^ KRC_KEY[(i - 4) % KRC_KEY.length];
    const plain = inflateSync(packed, { maxOutputLength: MAX_KRC_BYTES });
    if (plain.length > MAX_KRC_BYTES) return null;
    return plain.toString('utf8');
  } catch {
    return null;
  }
}
