/**
 * LIVE 录音/光盘「时长 + 结构」匹配原型（不依赖光驱，先用文件/数字验证）。
 *
 * 策略（务实版）：
 *   1. 先按「整场」比总时长（±2% 容差）——绝大多数 Live 录音/CD 是整场；
 *   2. 整场都对不上时，才尝试「前 k 段 / 后 k 段」的部分录音；
 *   3. 有多个候选都在容差内且时长相近（如 2024 两场只差 42 秒）→ 明确标记
 *      「无法仅凭时长区分，需要音轨/片段相似度确认」。
 *
 * 用法：
 *   node build/match-live.mjs --duration 4638
 *   node build/match-live.mjs --file "D:\\live.flac"
 *   node build/match-live.mjs --tracks "243,251,268,..."
 *   node build/match-live.mjs --selftest
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const { lives } = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'lives.json'), 'utf8'));

const TOL = 0.02; // 整场 ±2%
const PART_TOL = 0.02; // 部分录音 ±2%
const TRACK_TOL = 0.05; // 多轨平均误差

const fmt = (s) => {
  const t = Math.round(s);
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
};
const sum = (segs) => segs.reduce((a, s) => a + s.dur, 0);

/* ---------------- 时长读取（WAV / FLAC / CBR MP3） ---------------- */
function wavDuration(buf) {
  if (buf.toString('latin1', 0, 4) !== 'RIFF' || buf.toString('latin1', 8, 12) !== 'WAVE') return null;
  let off = 12;
  let byteRate = 0;
  let dataSize = 0;
  while (off + 8 <= buf.length) {
    const id = buf.toString('latin1', off, off + 4);
    const size = buf.readUInt32LE(off + 4);
    if (id === 'fmt ') byteRate = buf.readUInt32LE(off + 16);
    if (id === 'data') dataSize = Math.min(size, buf.length - off - 8);
    off += 8 + size + (size % 2);
  }
  return byteRate && dataSize ? dataSize / byteRate : null;
}

function flacDuration(buf) {
  if (buf.toString('latin1', 0, 4) !== 'fLaC') return null;
  let off = 4;
  while (off + 4 <= buf.length) {
    const type = buf[off] & 0x7f;
    const len = (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3];
    if (type === 0 && len >= 34) {
      const d = buf.subarray(off + 4, off + 4 + 34);
      let bits = 0n;
      for (const b of d.subarray(10, 18)) bits = (bits << 8n) | BigInt(b);
      const sampleRate = Number((bits >> 44n) & 0xfffffn);
      const totalSamples = Number(bits & 0xfffffffffn);
      return sampleRate && totalSamples ? totalSamples / sampleRate : null;
    }
    if (type === 127) break;
    off += 4 + len;
  }
  return null;
}

function mp3Duration(buf) {
  for (let i = 0; i < Math.min(buf.length - 4, 8192); i++) {
    if (buf[i] !== 0xff || (buf[i + 1] & 0xe0) !== 0xe0) continue;
    const ver = (buf[i + 1] >> 3) & 3;
    const layer = (buf[i + 1] >> 1) & 3;
    const brIdx = (buf[i + 2] >> 4) & 0xf;
    const srIdx = (buf[i + 2] >> 2) & 3;
    if (ver === 1 || layer === 0 || brIdx === 0 || brIdx === 15 || srIdx === 3) continue;
    const sr = [44100, 48000, 32000][srIdx] * (ver === 3 ? 1 : ver === 2 ? 0.5 : 0.25);
    const bitrate = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0][brIdx] * 1000;
    return ((buf.length - i) * 8) / bitrate;
  }
  return null;
}

export function fileDuration(file) {
  const buf = fs.readFileSync(file);
  return wavDuration(buf) ?? flacDuration(buf) ?? mp3Duration(buf);
}

/* ---------------- 匹配 ---------------- */
export function matchTracks(live, tracks) {
  const segs = live.songs;
  let best = null;
  for (const skipReadings of [true, false]) {
    const pool = segs.filter((s) => (skipReadings ? s.kind !== 'reading' : true));
    for (let start = 0; start + tracks.length <= pool.length; start++) {
      const window = pool.slice(start, start + tracks.length);
      const errs = window.map((seg, i) => Math.abs(tracks[i] - seg.dur) / Math.max(seg.dur, 1));
      const meanErr = errs.reduce((a, b) => a + b, 0) / errs.length;
      if (!best || meanErr < best.meanErr) best = { start, skipReadings, meanErr, covered: sum(window), count: tracks.length };
    }
  }
  return best;
}

const FULL = lives.map((l) => ({ live: l, seconds: l.fullDuration }));

export function matchDuration(duration) {
  // 1) 整场
  const full = FULL.map((r) => ({ mode: 'full', label: '整场', live: r.live, covered: r.seconds, err: Math.abs(duration - r.seconds) / r.seconds })).sort((a, b) => a.err - b.err);
  const fullPass = full.filter((r) => r.err <= TOL);
  if (fullPass.length) return { mode: 'full', candidates: fullPass, all: full, ambiguous: nearDuplicates(full, fullPass[0]) };

  // 2) 部分录音（只在前/后截断时启用；要求覆盖 15%~95%）
  const part = [];
  for (const live of lives) {
    const segs = live.songs;
    const lead = segs[0]?.t ?? 0;
    const tail = live.fullDuration - lead - sum(segs);
    let acc = lead;
    for (let k = 1; k <= segs.length; k++) {
      acc += segs[k - 1].dur;
      if (acc / live.fullDuration < 0.15 || acc / live.fullDuration > 0.95) continue;
      part.push({ mode: 'prefix', label: `前 ${k} 段`, live, covered: acc, err: Math.abs(duration - acc) / acc });
    }
    acc = tail;
    for (let k = 1; k <= segs.length; k++) {
      acc += segs[segs.length - k].dur;
      if (acc / live.fullDuration < 0.15 || acc / live.fullDuration > 0.95) continue;
      part.push({ mode: 'suffix', label: `后 ${k} 段`, live, covered: acc, err: Math.abs(duration - acc) / acc });
    }
  }
  const partSorted = part.sort((a, b) => a.err - b.err);
  const partPass = partSorted.filter((r) => r.err <= PART_TOL);
  if (partPass.length) return { mode: 'partial', candidates: partPass, all: partSorted, ambiguous: nearDuplicates(partSorted, partPass[0]) };
  return { mode: 'none', candidates: [], all: full.slice(0, 5), ambiguous: false };
}

/**
 * 时长本身只能当"先验"：如果另一场的时长解释也在 3% 以内，
 * 就可能"其实是那一场被变速/剪辑过"，必须标记为需要音轨确认。
 */
function nearDuplicates(sorted, top) {
  return sorted
    .filter((r) => r !== top && r.err <= 0.035 && Math.abs(r.covered - top.covered) / Math.max(top.covered, 1) < 0.06)
    .map((r) => r.live.id);
}

/* ---------------- 输出 ---------------- */
export function report(duration, { silent = false } = {}) {
  const log = silent ? () => {} : console.log;
  const res = matchDuration(duration);
  log(`\n输入时长 ${fmt(duration)}（${Math.round(duration)} 秒）`);
  if (res.mode === 'full') {
    log('模式：整场\n');
    res.all.slice(0, 5).forEach((r, i) => {
      log(`${r.err <= TOL ? '✅' : '  '} ${i + 1}. ${r.live.title.padEnd(30)} 偏差 ${(r.err * 100).toFixed(2)}%  （全场 ${fmt(r.covered)}）`);
    });
    const top = res.candidates[0];
    log(`\n首选：${top.live.id}（${top.live.title}）`);
    if (res.ambiguous && res.ambiguous.length) {
      log(`⚠️ 时长相近，无法仅凭时长区分：${res.ambiguous.join('、')}`);
      log('   需要「音轨/片段相似度」或用户手选确认。');
    }
    return { matched: true, mode: 'full', top: top.live.id, ambiguous: !!(res.ambiguous && res.ambiguous.length), candidates: res.candidates.map((r) => r.live.id) };
  }
  if (res.mode === 'partial') {
    log('整场都对不上，按「部分录音」尝试：\n');
    res.all.slice(0, 5).forEach((r, i) => {
      log(`${r.err <= PART_TOL ? '✅' : '  '} ${i + 1}. ${r.live.title.padEnd(30)} ${r.label.padEnd(8)} 偏差 ${(r.err * 100).toFixed(2)}%（覆盖 ${fmt(r.covered)}）`);
    });
    const top = res.candidates[0];
    log(`\n首选：${top.live.id}（${top.label}）`);
    if (res.ambiguous && res.ambiguous.length) {
      log(`⚠️ 多个「部分录音」解释都成立：${res.ambiguous.join('、')}，需要音轨相似度确认。`);
    }
    return { matched: true, mode: 'partial', top: top.live.id, ambiguous: !!(res.ambiguous && res.ambiguous.length), candidates: res.candidates.map((r) => r.live.id) };
  }
  log('\n❌ 整场和部分录音都对不上（不是这 5 场，或剪辑幅度过大）');
  return { matched: false, candidates: res.all.map((r) => r.live.id) };
}

/* ---------------- 自测 ---------------- */
function selfTest() {
  const zense2021 = lives.find((l) => l.id === 'zense-2021');
  const zense2024 = lives.find((l) => l.id === 'zense-2024');
  const first6Cover = (zense2021.songs[0]?.t ?? 0) + sum(zense2021.songs.slice(0, 6));
  const tracks = zense2024.songs
    .filter((s) => s.kind !== 'reading')
    .slice(0, 8)
    .map((s) => s.dur * (1 + (Math.random() * 0.04 - 0.02)));

  const cases = [
    ['2021 整场原速', { duration: 4638 }, 'zense-2021'],
    ['2021 整场 +1.5%（接近 2022 时长，应报歧义）', { duration: 4638 * 1.015 }, 'ambiguous'],
    ['2021 整场 +3%（超容差，应报歧义/需确认）', { duration: 4638 * 1.03 }, 'ambiguous'],
    ['2024/月猫 时长相近（必须歧义）', { duration: 8109 }, 'ambiguous'],
    ['2021 只录前 6 段（应报歧义）', { duration: first6Cover }, 'ambiguous'],
    ['2024 多轨 8 轨（±2% 噪声）', { tracks }, 'zense-2024'],
  ];

  let pass = 0;
  for (const [name, input, expect] of cases) {
    let got;
    if (input.tracks) {
      const rows = lives
        .map((live) => ({ live, err: matchTracks(live, input.tracks)?.meanErr ?? 9 }))
        .sort((a, b) => a.err - b.err);
      got = rows[0].err <= TRACK_TOL ? rows[0].live.id : 'none';
      if (rows[1] && rows[1].err <= TRACK_TOL && Math.abs(rows[1].err - rows[0].err) < 0.02) got = 'ambiguous';
    } else {
      const res = report(input.duration, { silent: true });
      got = !res.matched ? 'none' : res.ambiguous ? 'ambiguous' : res.top;
    }
    const ok = got === expect;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} → ${got}（期望 ${expect}）`);
    if (ok) pass++;
  }
  console.log(`\n自测：${pass}/${cases.length} 通过`);
  process.exit(pass === cases.length ? 0 : 1);
}

/* ---------------- 入口 ---------------- */
if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) {
  const argv = process.argv.slice(2);
  const arg = (n) => {
    const i = argv.indexOf('--' + n);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  if (argv.includes('--selftest')) selfTest();
  else if (arg('tracks')) {
    const tracks = String(arg('tracks')).split(',').map(Number).filter((n) => n > 0);
    const rows = lives
      .map((live) => ({ live, m: matchTracks(live, tracks) }))
      .filter((r) => r.m)
      .sort((a, b) => a.m.meanErr - b.m.meanErr);
    console.log(`\n输入 ${tracks.length} 轨：${tracks.map((t) => Math.round(t)).join(', ')} 秒\n`);
    rows.slice(0, 5).forEach((r, i) => {
      console.log(`${r.m.meanErr <= TRACK_TOL ? '✅' : '  '} ${i + 1}. ${r.live.title.padEnd(30)} 平均误差 ${(r.m.meanErr * 100).toFixed(2)}%  ${r.m.skipReadings ? '（跳过朗诵段）' : ''}`);
    });
    if (rows[0]?.m.meanErr <= TRACK_TOL) {
      console.log(`\n首选：${rows[0].live.id}`);
      if (rows[1]?.m.meanErr <= TRACK_TOL && Math.abs(rows[1].m.meanErr - rows[0].m.meanErr) < 0.02) console.log('⚠️ 前两名接近，需要音轨相似度确认');
    } else console.log('\n❌ 没匹配到');
  } else if (arg('file')) {
    const dur = fileDuration(arg('file'));
    if (!dur) {
      console.error('读不出时长（支持 WAV / FLAC / CBR MP3）');
      process.exit(2);
    }
    report(dur);
  } else if (arg('duration')) report(Number(arg('duration')));
  else console.log('用法：--duration 秒 | --file 音频 | --tracks "秒,秒,..." | --selftest');
}
