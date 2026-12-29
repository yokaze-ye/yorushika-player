import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultState, parsePersistedState } from '../src/common/state.ts';
import { redactLog } from '../src/common/log-redact.ts';
import { fail } from '../src/common/result.ts';
import { autoTimingForDuration, estimatePlaybackTime, findActiveLyricIndex, mapLyricTime, normalizeTiming } from '../src/render/lib/lyricTiming.ts';
import { Matcher, cleanName, nameCandidates, leadingTrackNumber, normKey, score } from '../src/main/modules/library/match.ts';
import crypto from 'node:crypto';
import { signUpdateManifest, verifyUpdateManifest } from '../build/update-manifest.mjs';
import { durationMatches, isCredit, isInstrumentalNotice, lyricTitleKey, normKey as lyricNormKey, parseLrc, parseTtml, parseYrc } from '../src/common/lyrics.ts';
import { rankBiliCandidates } from '../src/common/bili-rank.ts';
import { compareVersions, evaluateUpdate } from '../src/common/update.ts';
import { isOfficialReleaseAssetUrl } from '../src/common/update-url.ts';
import { isAllowedExternalUrl, isBilibiliDomainUrl } from '../src/common/external-url.ts';
import { sanitizeTiming } from '../src/main/modules/server/lyric-timing-store.ts';
import { cleanTitle, durToSec, isAllowedUploader, wbiSignedQuery } from '../src/main/modules/bili/bili-http.ts';
import { isMediaKeyAction } from '../src/common/jsb.ts';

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
