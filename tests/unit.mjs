import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, parsePersistedState } from '../src/common/state.ts';
import { redactLog } from '../src/common/log-redact.ts';
import { fail } from '../src/common/result.ts';
import { autoTimingForDuration, estimatePlaybackTime, findActiveLyricIndex, mapLyricTime, normalizeTiming } from '../src/render/lib/lyricTiming.ts';
import { Matcher, cleanName, nameCandidates, leadingTrackNumber, normKey, score } from '../src/main/modules/library/match.ts';
import crypto from 'node:crypto';
import { signUpdateManifest, verifyUpdateManifest } from '../build/update-manifest.mjs';
import { durationMatches, furiganaKaraokeWords, isCredit, isInstrumentalNotice, lyricTitleKey, normKey as lyricNormKey, parseKrc, parseLrc, parseQrc, parseTtml, parseYrc, translationKaraokeWords, validKaraokeWords } from '../src/common/lyrics.ts';
import { selectKugouSong } from '../src/main/modules/server/kugou-lyrics.ts';
import { decodeQqQrcHex, selectQqSong } from '../src/main/modules/server/qq-lyrics.ts';
import { rankBiliCandidates } from '../src/common/bili-rank.ts';
import { compareVersions, evaluateUpdate } from '../src/common/update.ts';
import { isOfficialReleaseAssetUrl } from '../src/common/update-url.ts';
import { isAllowedExternalUrl, isBilibiliDomainUrl } from '../src/common/external-url.ts';
import { sanitizeTiming } from '../src/main/modules/server/lyric-timing-store.ts';
import { cleanTitle, durToSec, isAllowedUploader, wbiSignedQuery } from '../src/main/modules/bili/bili-http.ts';
import { isMediaKeyAction } from '../src/common/jsb.ts';
import { DEFAULT_PREFERENCES, sanitizeCdPlaybackEngine, sanitizeDesktopLyricsFontSize } from '../src/common/preferences.ts';
import { desktopLyricsClickAction, sanitizeDesktopLyricsCommand, sanitizeDesktopLyricsMove, sanitizeDesktopLyricsPayload } from '../src/common/desktop-lyrics.ts';

const baseState = { ...defaultState(), volume: 0.35, lastTitle: '藍二乗', position: 12.5, mode: 2, queue: ['藍二乗'] };

test('state schema: 合法值逐字段保留', () => {
  assert.deepEqual(parsePersistedState(baseState), baseState);
  assert.equal(parsePersistedState({ ...baseState, volume: 0 }).volume, 0);
  assert.equal(parsePersistedState({ ...baseState, volume: 1 }).volume, 1);
});

test('state schema: 错误版本/越界/类型错误返回 null', () => {
  for (const bad of [
    null,
    [],
    {},
    { ...baseState, schemaVersion: 2 },
    { ...baseState, volume: -0.01 },
    { ...baseState, volume: 1.01 },
    { ...baseState, volume: 'loud' },
    { ...baseState, position: -1 },
    { ...baseState, mode: 3 },
    { ...baseState, queue: '藍二乗' },
    { ...baseState, queue: [1] },
    { ...baseState, lastTitle: 123 },
  ]) {
    assert.equal(parsePersistedState(bad), null, JSON.stringify(bad));
  }
});

test('CD 播放偏好：默认自动（优先 MCI、失败自动回退），且不算作用户手动选择', () => {
  assert.equal(DEFAULT_PREFERENCES.cdEngine, 'auto');
  assert.equal(DEFAULT_PREFERENCES.cdEngineManual, false);
});

test('CD 播放方式：自动/MCI/libcdio 缓冲流/抓轨 WAV 可选，非法值回退自动', () => {
  for (const engine of ['auto', 'mci', 'stream', 'wav']) {
    assert.equal(sanitizeCdPlaybackEngine(engine), engine);
  }
  for (const bad of [undefined, null, '', 'ripper', 1, {}]) {
    assert.equal(sanitizeCdPlaybackEngine(bad), 'auto');
  }
});

test('桌面歌词字号：默认 42，合法数值四舍五入并限制在 22–52', () => {
  assert.equal(DEFAULT_PREFERENCES.desktopLyricsFontSize, 42);
  assert.equal(sanitizeDesktopLyricsFontSize(undefined), 42);
  assert.equal(sanitizeDesktopLyricsFontSize('not-a-number'), 42);
  assert.equal(sanitizeDesktopLyricsFontSize(41.6), 42);
  assert.equal(sanitizeDesktopLyricsFontSize(1), 22);
  assert.equal(sanitizeDesktopLyricsFontSize(999), 52);
  assert.equal(sanitizeDesktopLyricsFontSize('44'), 44);
});

test('redactLog: Cookie/token/查询串/用户目录脱敏', () => {
  const out = redactLog('Cookie: SESSDATA=abc; token=xyz https://a.test/x?token=1 C:\\Users\\Alice\\Music');
  assert.ok(!out.includes('SESSDATA=abc'));
  assert.ok(!out.includes('token=xyz'));
  assert.ok(!out.includes('?token=1'));
  assert.ok(!out.includes('Alice'));
  assert.ok(out.includes('%USERPROFILE%'));
});

test('ActionFailure: 字段齐全', () => {
  assert.deepEqual(fail('map_file_missing', '不存在'), {
    ok: false, code: 'map_file_missing', message: '不存在', retryable: false,
  });
  assert.equal(fail('x', 'y', true, 'detail').retryable, true);
});

test('lyricTiming: scale/offset/anchors/自动适配', () => {
  assert.equal(mapLyricTime(100, { scale: 2, offset: 5 }), 205);
  assert.equal(mapLyricTime(50, { offset: -1 }), 49);
  assert.equal(mapLyricTime(50, { anchors: [{ l: 0, a: 10 }, { l: 100, a: 210 }] }), 110);
  assert.equal(mapLyricTime(150, { anchors: [{ l: 0, a: 10 }, { l: 100, a: 210 }] }), 260);
  assert.equal(normalizeTiming({ scale: 0 }).offset, 0);
  assert.equal(autoTimingForDuration(200, 260).mode, 'duration');
  assert.equal(autoTimingForDuration(200, 201).mode, 'identity');
  assert.equal(autoTimingForDuration(20, 200).mode, 'identity');
  assert.equal(estimatePlaybackTime({ position: 10, at: 1000, playing: true }, 1250), 10.25);
  assert.equal(estimatePlaybackTime({ position: 10, at: 1000, playing: false }, 5000), 10);
  assert.equal(estimatePlaybackTime({ position: 10, at: 1000, playing: true }, 9000), 11.2);
  assert.equal(estimatePlaybackTime({ position: 10, at: 1000, playing: true, duration: 11 }, 9000), 11);
  const lrc = [{ t: 0 }, { t: 1.2 }, { t: 2.4 }, { t: 3.3 }];
  assert.equal(findActiveLyricIndex(lrc, -1), -1);
  assert.equal(findActiveLyricIndex(lrc, 0), 0);
  assert.equal(findActiveLyricIndex(lrc, 2.399), 1);
  assert.equal(findActiveLyricIndex(lrc, 2.4), 2);
  assert.equal(findActiveLyricIndex(lrc, 99), 3);
});

test('matcher: 归一化/曲序/候选/打分', () => {
  assert.equal(normKey(' 藍二乗！ '), '藍二乗');
  assert.equal(cleanName('01. 藍二乗'), '藍二乗');
  assert.deepEqual(leadingTrackNumber('03 - 春泥棒'), { num: 3, rest: '春泥棒' });
  assert.ok(nameCandidates('藍二乗 - ヨルシカ').includes('藍二乗'));
  assert.ok(score('藍二乗', '藍二乗') > score('藍二乗', '春泥棒'));
  const m = new Matcher(['藍二乗', '春泥棒'], [{ title: '創作', tracks: ['春泥棒', '創作'] }]);
  assert.equal(m.matchName('01. 強盗と花束.flac', '創作').title, '春泥棒');
  assert.equal(m.matchName('02. 春泥棒.flac', '未知专辑').title, '春泥棒');
});

test('update manifest: Ed25519 覆盖 url/version/hash，篡改被拒绝', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const manifest = signUpdateManifest({
    version: '1.2.1', url: 'https://example.test/app.zip', sha256: 'a'.repeat(64), notes: 'fix', minVersion: '1.2.0',
  }, privateKey.export({ type: 'pkcs8', format: 'pem' }).toString());
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  assert.equal(verifyUpdateManifest(manifest, pub), true);
  assert.equal(verifyUpdateManifest({ ...manifest, url: 'https://evil.test/app.zip' }, pub), false);
  assert.equal(verifyUpdateManifest({ ...manifest, sha256: 'b'.repeat(64) }, pub), false);
  assert.equal(verifyUpdateManifest({ ...manifest, minVersion: '1.0.0' }, pub), false);
});

test('LRC: 多时间戳拆行、排序、credit 过滤、忽略无时间戳行', () => {
  const lrc = '[00:01.5][00:03.25]雨が降った\n[00:00.00] 作词 : n-buna\n[00:02.00]第二行\n无时间戳的文字\n';
  assert.deepEqual(parseLrc(lrc), [
    { t: 1.5, text: '雨が降った' },
    { t: 2, text: '第二行' },
    { t: 3.25, text: '雨が降った' },
  ]);
  assert.equal(parseLrc('').length, 0);
  assert.equal(isCredit('作曲 : n-buna'), true);
  assert.equal(isCredit('词：n-buna'), true);
  assert.equal(isCredit('曲：n-buna'), true);
  assert.equal(isCredit('普通の歌詞'), false);
});

test('逐字歌词解析：Enhanced LRC / YRC / TTML', () => {
  const enhanced = parseLrc('[00:01.00]<00:01.00>Hello <00:01.50>world<00:02.00>\n[00:03.00]next');
  assert.equal(enhanced.length, 2);
  assert.equal(enhanced[0].text, 'Hello world');
  assert.deepEqual(enhanced[0].words, [
    { t: 1, e: 1.5, text: 'Hello ' },
    { t: 1.5, e: 2, text: 'world' },
  ]);
  assert.equal(enhanced[1].words, undefined);

  const yrc = parseYrc('[1000,2000](1000,500,0)あ(1500,500,0)い(2000,1000,0)う');
  assert.equal(yrc.length, 1);
  assert.equal(yrc[0].t, 1);
  assert.equal(yrc[0].text, 'あいう');
  assert.deepEqual(yrc[0].words, [
    { t: 1, e: 1.5, text: 'あ' },
    { t: 1.5, e: 2, text: 'い' },
    { t: 2, e: 3, text: 'う' },
  ]);

  const ttml = `<tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata"><body><div>
    <p begin="1.000" end="3.000"><span begin="1.000" end="1.500">あ</span><span begin="1.500" end="2.000">い</span><span ttm:role="x-translation" xml:lang="zh-Hans">你好</span></p>
    <p begin="3.000" end="4.000">う</p>
  </div></body></tt>`;
  const ttmlLines = parseTtml(ttml);
  assert.equal(ttmlLines.length, 2);
  assert.equal(ttmlLines[0].text, 'あい');
  assert.equal(ttmlLines[0].tr, '你好');
  assert.deepEqual(ttmlLines[0].words, [
    { t: 1, e: 1.5, text: 'あ' },
    { t: 1.5, e: 2, text: 'い' },
  ]);
  assert.equal(ttmlLines[1].text, 'う');
  assert.equal(ttmlLines[1].words, undefined);
});

test('逐字歌词：缺失/覆盖不全/越界的真实时间轴退回整行，不补造', () => {
  const line = {
    t: 1,
    text: 'あいう',
    words: [
      { t: 1, e: 1.5, text: 'あ' },
      { t: 1.5, e: 2.4, text: 'い' },
      { t: 2.4, e: 3.6, text: 'う' },
    ],
  };
  assert.ok(validKaraokeWords(line, 4, 5));
  assert.equal(validKaraokeWords(line, 3.5), null, '不能越过下一行');
  assert.equal(validKaraokeWords(line, 4, 3.4), null, '不能越过音频结尾');
  assert.equal(validKaraokeWords({ ...line, text: 'あいえ' }, 4), null, '文本必须完整覆盖');
  assert.equal(validKaraokeWords({ ...line, words: line.words.slice(0, 2) }, 4), null, '缺少词尾');
  assert.equal(
    validKaraokeWords(
      { t: 1, text: 'あい', words: [{ t: 1, e: 2, text: 'あ' }, { t: 1.8, e: 2.5, text: 'い' }] },
      4,
    ),
    null,
    '时间重叠',
  );
  // 没有结尾时间、也没有下一行可借时，宁可退回整行，也不加一个估算的 0.5s。
  const truncated = parseLrc('[00:01.00]<00:01.00>あ<00:02.00>い');
  assert.equal(truncated.length, 1);
  assert.equal(truncated[0].words, undefined);
});

test('中文逐字歌词：只从日语 words 派生同一段时间，日语缺时间则回退整句翻译', () => {
  const line = {
    t: 1,
    text: 'あいう',
    tr: '你好呀',
    words: [
      { t: 1, e: 1.5, text: 'あ' },
      { t: 1.5, e: 2.4, text: 'い' },
      { t: 2.4, e: 3.6, text: 'う' },
    ],
  };
  const derived = translationKaraokeWords(line, 4, 5);
  assert.ok(derived);
  assert.equal(derived.map((w) => w.text).join(''), '你好呀');
  assert.equal(derived[0].t, 1);
  assert.equal(derived.at(-1).e, 3.6);
  for (let i = 0; i < derived.length; i++) {
    assert.ok(derived[i].e > derived[i].t);
    if (i) assert.ok(derived[i].t >= derived[i - 1].e);
  }
  // 词间的真实停顿不拿来给中文填色：第一字跟第一词结束，第二字从下一词开始。
  const withGap = {
    t: 1,
    text: 'あい',
    tr: '你好',
    words: [
      { t: 1, e: 1.5, text: 'あ' },
      { t: 2, e: 2.5, text: 'い' },
    ],
  };
  assert.deepEqual(translationKaraokeWords(withGap, 4), [
    { t: 1, e: 1.5, text: '你' },
    { t: 2, e: 2.5, text: '好' },
  ]);
  assert.equal(translationKaraokeWords({ ...line, words: undefined }), null, '没有逐字源时不生成翻译时间');
  assert.equal(translationKaraokeWords({ ...line, tr: '' }), null);
  assert.equal(translationKaraokeWords(line, 3.4), null, '越过下一行时不派生');
});

test('平假名模式逐字：注音分段沿用同一句词时间，不因 ruby 丢失逐字填色', () => {
  const line = {
    t: 0.2,
    text: '夜の風が吹く',
    words: [
      { t: 0.2, e: 0.4, text: '夜の' },
      { t: 0.4, e: 0.6, text: '風が' },
      { t: 0.6, e: 0.8, text: '吹く' },
    ],
  };
  const segs = [
    { s: '夜', r: 'よる' },
    { s: 'の' },
    { s: '風', r: 'かぜ' },
    { s: 'が' },
    { s: '吹', r: 'ふ' },
    { s: 'く' },
  ];
  const got = furiganaKaraokeWords(line, segs, 1.0);
  assert.ok(got);
  assert.deepEqual(got.map((w) => ({ t: Number(w.t.toFixed(6)), e: Number(w.e.toFixed(6)), text: w.text })), [
    { t: 0.2, e: 0.3, text: '夜' },
    { t: 0.3, e: 0.4, text: 'の' },
    { t: 0.4, e: 0.5, text: '風' },
    { t: 0.5, e: 0.6, text: 'が' },
    { t: 0.6, e: 0.7, text: '吹' },
    { t: 0.7, e: 0.8, text: 'く' },
  ]);
  assert.equal(furiganaKaraokeWords(line, [{ s: '違う文' }], 1.0), null, '注音正文不匹配时不乱套时间');
  assert.equal(furiganaKaraokeWords({ ...line, words: undefined }, segs), null);
});

test('桌面歌词开关：连点 1/2/3 下依次打开、锁定、关闭；面板命令白名单', () => {
  assert.equal(desktopLyricsClickAction(1), 'show');
  assert.equal(desktopLyricsClickAction(2), 'lock');
  assert.equal(desktopLyricsClickAction(3), 'hide');
  assert.equal(desktopLyricsClickAction(0), null);
  assert.equal(desktopLyricsClickAction(4), null);

  assert.deepEqual(sanitizeDesktopLyricsCommand({ type: 'next' }), { type: 'next' });
  assert.deepEqual(sanitizeDesktopLyricsCommand({ type: 'cycleMode' }), { type: 'cycleMode' });
  assert.deepEqual(sanitizeDesktopLyricsCommand({ type: 'setVolume', value: 0.3 }), {
    type: 'setVolume',
    value: 0.3,
  });
  assert.deepEqual(sanitizeDesktopLyricsCommand({ type: 'setVolume', value: 9 }), {
    type: 'setVolume',
    value: 1,
  });
  assert.equal(sanitizeDesktopLyricsCommand({ type: 'quit' }), null);
  assert.equal(sanitizeDesktopLyricsCommand({ type: 'setVolume', value: 'loud' }), null);
  assert.equal(sanitizeDesktopLyricsCommand(null), null);
  assert.deepEqual(sanitizeDesktopLyricsCommand({ type: 'toggleStudy' }), { type: 'toggleStudy' });
  assert.deepEqual(sanitizeDesktopLyricsMove({ dx: 12.4, dy: -3.6 }), { dx: 12, dy: -4 });
  assert.deepEqual(sanitizeDesktopLyricsMove({ dx: 999, dy: -999 }), { dx: 500, dy: -500 });
  assert.equal(sanitizeDesktopLyricsMove({ dx: 0, dy: 0 }), null);
  assert.equal(sanitizeDesktopLyricsMove({ dx: 'x', dy: 1 }), null);

  const payload = sanitizeDesktopLyricsPayload({
    title: '藍二乗',
    playing: true,
    currentTime: 1,
    mode: 2,
    volume: 0.42,
    study: true,
    furigana: [[{ s: '夜', r: 'よる' }, { s: '風' }]],
    lines: [{ t: 1, text: '夜', tr: '夜', words: [{ t: 1, e: 2, text: '夜' }] }],
    revision: 'r',
  });
  assert.equal(payload?.mode, 2);
  assert.equal(payload?.volume, 0.42);
  assert.equal(payload?.study, true);
  assert.deepEqual(payload?.furigana, [[{ s: '夜', r: 'よる' }, { s: '風' }]]);
});

test('逐字歌词：酷狗 KRC 行内时间与词偏移解析', () => {
  const krc = [
    '[ti:测试]',
    '[1000,2000]<0,500,0>あ<500,500,0>い<1000,1000,0>う',
    '[4000,1000]普通の行',
  ].join('\n');
  const lines = parseKrc(krc);
  assert.equal(lines.length, 2);
  assert.equal(lines[0].t, 1);
  assert.equal(lines[0].text, 'あいう');
  assert.deepEqual(lines[0].words, [
    { t: 1, e: 1.5, text: 'あ' },
    { t: 1.5, e: 2, text: 'い' },
    { t: 2, e: 3, text: 'う' },
  ]);
  assert.equal(lines[1].text, '普通の行');
  assert.equal(lines[1].words, undefined);
});

test('逐字歌词：QQ QRC 解密、后缀词时间与候选筛选', () => {
  const xml = decodeQqQrcHex(
    'ee7befb746f93831d42dcdf2e21f0d5d833c044042289012e0c11abf870c7dfb9c809065c5235ff1cf6f94cef240c69add963e0164dd48ddbfc31abddb1b167277d92192f367e70a22f0ba7ac5e81564dd377778fc4103ff',
  );
  assert.equal(
    xml,
    '<QrcInfos><Lyric_1 LyricType="1" LyricContent="[1000,600]hi(1000,200)!(1200,400)"/></QrcInfos>',
    'QQ QRC 非标准 DES 与 zlib 解密应得到原始 XML',
  );
  const pinned = parseQrc(xml);
  assert.equal(pinned.length, 1);
  assert.equal(pinned[0].text, 'hi!');
  assert.deepEqual(pinned[0].words, [
    { t: 1, e: 1.2, text: 'hi' },
    { t: 1.2, e: 1.6, text: '!' },
  ]);
  const malformed = parseQrc('[1000,2000]<bad>');
  assert.equal(malformed[0]?.words, undefined, '异常内容不应生成假的逐字时间');
  const bare = parseQrc('[1000,2000]あ(1000,500) い(1500,600)う(2100,900)');
  assert.equal(bare[0].text, 'あ いう');
  assert.deepEqual(bare[0].words, [
    { t: 1, e: 1.5, text: 'あ' },
    { t: 1.5, e: 2.1, text: ' い' },
    { t: 2.1, e: 3, text: 'う' },
  ]);
  const songs = [
    { id: 1, name: '藍二乗', interval: 248, album: { name: '藍二乗' }, singer: [{ name: 'ヨルシカ' }] },
    { id: 2, name: '藍二乗 (Live)', interval: 248, album: { name: 'LIVE' }, singer: [{ name: 'ヨルシカ' }] },
    { id: 3, name: '藍二乗', interval: 248, album: { name: '翻唱' }, singer: [{ name: '其他歌手' }] },
  ];
  assert.equal(selectQqSong(songs, '藍二乗', 246)?.id, '1');
  assert.equal(selectQqSong(songs, '藍二乗', 150), null, '时长明显不符时不采用');
});

test('逐字歌词：酷狗候选按歌手/标题/版本/时长筛选', () => {
  const songs = [
    { album_audio_id: 1, songname: '藍二乗', singername: 'ヨルシカ', album_name: 'ヨルシカ LIVE「月光」', duration: 241, hash: 'a' },
    { album_audio_id: 2, songname: '藍二乗', singername: 'ヨルシカ', album_name: 'だから僕は音楽を辞めた', duration: 246, hash: 'b' },
    { album_audio_id: 3, songname: '藍二乗', singername: '其他歌手', album_name: '翻唱', duration: 246, hash: 'c' },
    { album_audio_id: 4, songname: '藍二乗 (Live)', singername: 'ヨルシカ', album_name: '现场', duration: 246, hash: 'd' },
    { album_audio_id: 5, songname: '言って。 (说吧。)', singername: 'ヨルシカ', album_name: '夏草が邪魔をする', duration: 242, hash: 'e' },
  ];
  const studio = selectKugouSong(songs, '藍二乗', 246);
  assert.equal(studio?.id, '2');
  assert.equal(selectKugouSong(songs, '藍二乗', 400), null, '本地时长完全对不上时不采用');
  const translatedTitle = selectKugouSong(songs, '言って。', 242);
  assert.equal(translatedTitle?.id, '5');
});

test('歌词匹配：时长容差/纯音乐占位/规范化', () => {
  assert.equal(durationMatches(93, 93), true);
  assert.equal(durationMatches(93, 94), true);
  assert.equal(durationMatches(93, 290.445), false);
  assert.equal(durationMatches(290, 290 + 14), true);   // max(5, 5%) = 14.5
  assert.equal(durationMatches(290 + 16, 290), false);
  assert.equal(durationMatches(0, 93), false);
  assert.equal(isInstrumentalNotice([{ text: '此歌曲为没有填词的纯音乐，请您欣赏' }]), true);
  assert.equal(isInstrumentalNotice([{ text: '雨が降った' }, { text: '花が散った' }]), false);
  assert.equal(isInstrumentalNotice([{ text: '纯音乐' }, { text: 'a' }, { text: 'b' }, { text: 'c' }]), false);
  assert.equal(lyricNormKey(' ＡＢＣ　歌 '), 'abc歌');
  assert.equal(lyricTitleKey(' 憂、燦々！ '), '憂燦々');
  assert.equal(lyricTitleKey('A・B / C'), 'abc');
});

test('Bili 候选评分: 高置信才自动选、可疑标题扣分、并列不自动选、上限', () => {
  const good = { bvid: 'BV1good', title: '爆弾魔 (Re-Recording) - ヨルシカ', author: 'lldazell', duration: 220, play: 1000 };
  const banned = { bvid: 'BV1bad', title: '爆弾魔 钢琴 翻唱 教学', author: 'someone', duration: 220, play: 999999 };
  const one = rankBiliCandidates('爆弾魔', [banned, good]);
  assert.equal(one.auto?.bvid, 'BV1good');
  assert.equal(one.candidates.length, 1);
  const tie = rankBiliCandidates('爆弾魔', [good, { ...good, bvid: 'BV1good2' }]);
  assert.equal(tie.auto, null);
  assert.equal(tie.candidates.length, 2);
  const many = Array.from({ length: 20 }, (_, i) => ({ ...good, bvid: 'BV1' + i }));
  assert.equal(rankBiliCandidates('爆弾魔', many).all.length, 12);
  assert.equal(rankBiliCandidates('爆弾魔', many).candidates.length, 8);
  assert.equal(rankBiliCandidates('爆弾魔', [banned]).auto, null);
});

test('update check: 版本比较 + 与构建脚本签名兼容 + 最低版本/篡改拒绝', () => {
  assert.equal(compareVersions('1.2.1', '1.2.0'), 1);
  assert.equal(compareVersions('1.2.0', '1.2.0'), 0);
  assert.equal(compareVersions('v1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.2', '1.2.0'), 0);
  assert.equal(compareVersions('1.2.0-beta', '1.2.0'), -1);
  assert.equal(compareVersions('bad', '1.2.0'), null);
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const priv = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
  const pub = publicKey.export({ type: 'spki', format: 'pem' }).toString();
  const manifest = signUpdateManifest({
    version: '1.2.1', url: 'https://github.com/x/y/releases/download/v1.2.1/app.zip', sha256: 'a'.repeat(64),
    size: 123, notes: 'fix', minVersion: '1.2.0',
  }, priv);
  assert.deepEqual(evaluateUpdate(manifest, '1.2.0', pub), { ok: true, available: true });
  assert.deepEqual(evaluateUpdate(manifest, '1.2.1', pub), { ok: true, available: false });
  assert.equal(evaluateUpdate(manifest, '1.1.0', pub).error, 'needs-newer-app');
  assert.equal(evaluateUpdate({ ...manifest, url: 'https://evil.test/app.zip' }, '1.2.0', pub).ok, false);
  assert.equal(evaluateUpdate({ ...manifest, url: 'http://x/app.zip' }, '1.2.0', pub).ok, false);
});

test('update URL: 只允许本仓库指定 tag 的 Release 资产', () => {
  const ok = 'https://github.com/Yokaze-ye/yorushika-player/releases/download/v1.2.0/yorushika-player-1.2.0-win-x64.zip';
  assert.equal(isOfficialReleaseAssetUrl(ok), true);
  assert.equal(isOfficialReleaseAssetUrl(ok, 'v1.2.0'), true);
  assert.equal(isOfficialReleaseAssetUrl(ok.replace('/Yokaze-ye/', '/yokaze-ye/'), 'v1.2.0'), true);
  assert.equal(isOfficialReleaseAssetUrl(ok, 'v1.2.1'), false);
  assert.equal(isOfficialReleaseAssetUrl('http://github.com/Yokaze-ye/yorushika-player/releases/download/v1.2.0/x.zip'), false);
  assert.equal(isOfficialReleaseAssetUrl('https://github.com.evil.test/Yokaze-ye/yorushika-player/releases/download/v1.2.0/x.zip'), false);
  assert.equal(isOfficialReleaseAssetUrl('https://github.com/Yokaze-ye/yorushika-player/releases/download/v1.2.0/../x.zip'), false);
  assert.equal(isOfficialReleaseAssetUrl('https://github.com/Yokaze-ye/yorushika-player/releases/download/v1.2.0/a/b.zip'), false);
  assert.equal(isOfficialReleaseAssetUrl('https://github.com/Yokaze-ye/yorushika-player/releases/download/v1.2.0/x.zip?x=1'), false);
});

test('external URL: 只放行 B 站页面与本仓库官方更新资产', () => {
  const asset = 'https://github.com/Yokaze-ye/yorushika-player/releases/download/v1.2.0/yorushika-player-1.2.0-win-x64.zip';
  assert.equal(isAllowedExternalUrl(asset), true);
  assert.equal(isAllowedExternalUrl('https://www.bilibili.com/video/BV1test'), true);
  assert.equal(isAllowedExternalUrl('https://space.bilibili.com/1041772184'), true);
  assert.equal(isAllowedExternalUrl('https://search.bilibili.com/upuser?keyword=x'), true);
  for (const bad of [
    'http://www.bilibili.com/video/BV1test',
    'https://www.bilibili.com.evil.test/video/BV1test',
    'https://bilibili.com.evil.test/',
    'https://evil.test/?https://www.bilibili.com/',
    'https://www.bilibili.com:444/video/BV1test',
    'https://user:pass@www.bilibili.com/video/BV1test',
    'https://github.com/Yokaze-ye/yorushika-player/releases/latest',
    'https://github.com/evil/repo/releases/download/v1.2.0/app.zip',
    'javascript:alert(1)',
    '',
    null,
  ]) {
    assert.equal(isAllowedExternalUrl(bad), false, String(bad));
  }
});

test('媒体键：不再接管系统音量键', () => {
  for (const action of ['playpause', 'next', 'prev', 'stop']) assert.equal(isMediaKeyAction(action), true, action);
  for (const action of ['volumeup', 'volumedown', 'volumemute', 'unknown']) assert.equal(isMediaKeyAction(action), false, action);
});

test('lyric timing store: 清理不可信数值/排序锚点/默认恒等', () => {
  assert.deepEqual(sanitizeTiming({ offset: '0.5', scale: 2, anchors: [{ l: 3, a: 2 }, { l: 1, a: 1 }], mode: 'manual' }), {
    offset: 0.5,
    scale: 2,
    anchors: [{ l: 1, a: 1 }, { l: 3, a: 2 }],
    mode: 'manual',
  });
  assert.deepEqual(sanitizeTiming({}), { offset: 0, scale: 1 });
  assert.deepEqual(sanitizeTiming({ scale: 0, mode: 'bad' }), { offset: 0, scale: 1 });
  assert.equal(sanitizeTiming(null), null);
  assert.equal(sanitizeTiming([]), null);
  const many = sanitizeTiming({ anchors: Array.from({ length: 600 }, (_, i) => ({ l: i, a: i })) });
  assert.equal(many.anchors.length, 500);
});

test('B 站登录窗口：只允许 HTTPS 的 bilibili.com 子域', () => {
  for (const ok of ['https://passport.bilibili.com/login', 'https://account.bilibili.com/account/home', 'https://bilibili.com/']) {
    assert.equal(isBilibiliDomainUrl(ok), true, ok);
  }
  for (const bad of ['http://passport.bilibili.com/login', 'https://passport.bilibili.com.evil.test/', 'https://evil.test/?bilibili.com', 'https://passport.bilibili.com:444/login', 'javascript:alert(1)']) {
    assert.equal(isBilibiliDomainUrl(bad), false, bad);
  }
});

test('Bili helpers: 来源 UID / 标题清洗 / 时长 / WBI 签名', () => {
  assert.equal(isAllowedUploader(1041772184), true);
  assert.equal(isAllowedUploader('lldazell'), false);
  assert.equal(isAllowedUploader(0, 'LLDAZELL'), true);
  assert.equal(isAllowedUploader(123), false);
  assert.equal(cleanTitle(' <b>夜</b> &amp; &quot;鹿&quot; '), '夜 & "鹿"');
  assert.equal(durToSec('03:05'), 185);
  assert.equal(durToSec('1:02:03'), 3723);
  assert.equal(durToSec(42), 42);
  const query = wbiSignedQuery({ ps: 50, mid: 1041772184, pn: 1 }, 'imgkey', 'subkey');
  assert.match(query, /^mid=1041772184&pn=1&ps=50&w_rid=[a-f0-9]{32}$/);
});
