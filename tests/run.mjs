/**
 * 夜鹿播放器 · Electron 版回归测试
 *
 * 干净数据目录（YORUSHIKA_HOME）+ 静音 WAV 曲库 + CDP 驱动界面断言。
 *
 *   node tests/run.mjs            跑全部
 *   node tests/run.mjs eggs       只跑名字里带 eggs 的
 *   node tests/run.mjs --offline  只跑不访问外部网络的用例
 *   node tests/run.mjs --online   只跑依赖网络的 B 站 / 更新检查用例
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe');
const PORT = Number(process.env.YORU_TEST_PORT || 9666);
const TMP = path.join(ROOT, 'tests', '.tmp');
const ARGS = process.argv.slice(2);
const FILTER = ARGS.find((arg) => !arg.startsWith('--')) || '';
const MODE = ARGS.includes('--offline') ? 'offline' : ARGS.includes('--online') ? 'online' : 'all';
const APP_VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;

/* ---------------- fixture ---------------- */

function writeSilentWav(file, seconds, rate = 8000) {
  const samples = Math.floor(seconds * rate);
  const dataSize = samples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
}

const TRACKS = [
  { title: '藍二乗', seconds: 8 },
  { title: 'カトレア', seconds: 8 },
  { title: '言って。', seconds: 8 },
  { title: '春泥棒', seconds: 240 },
];

/** 固定的歌词夹具：不读取真实用户缓存，干净机器上也能跑本地歌词回归。 */
function writeSyntheticLyrics(dataDir) {
  const lines = [
    { t: 0.2, x: '夜の風が吹く', tx: '夜风吹过' },
    { t: 0.8, x: '高架下、この詩を歌う', tx: '高架桥下，唱起这首诗' },
  ];
  const variants = [
    { x: '疾うに過ぎた日々', tx: '早已逝去的日子' },
    { x: '静かな海を歩く', tx: '走过安静的海边' },
    { x: '青い空を見上げる', tx: '仰望蓝天' },
    { x: '今日も風が吹く', tx: '今天风也吹着' },
  ];
  for (let i = lines.length; i < 36; i++) {
    const v = variants[(i - 2) % variants.length];
    lines.push({ t: 7.4 + (i - 2) * 0.015, x: v.x, tx: v.tx });
  }
  fs.mkdirSync(path.join(dataDir, 'lyrics'), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'lyrics', '藍二乗.json'),
    JSON.stringify({ ok: true, src: 'test-fixture', refDuration: 8, lines }),
    'utf8',
  );
}

function makeFixture() {
  const root = path.join(TMP, 'fixture');
  const home = path.join(root, 'home');
  const music = path.join(root, 'music');
  const dataDir = path.join(home, 'data');
  fs.rmSync(root, { recursive: true, force: true });
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(music, { recursive: true });

  for (const t of TRACKS) writeSilentWav(path.join(music, `${t.title} - ヨルシカ.wav`), t.seconds);
  fs.writeFileSync(path.join(dataDir, 'folder.txt'), music, 'utf8');
  // UI 文案断言默认按中文写；固定夹具语言，避免英文/日文系统的 CI runner 因系统语言不同而误报。
  fs.writeFileSync(
    path.join(dataDir, 'prefs.json'),
    JSON.stringify({ lang: 'zh', biliSource: false, biliMode: 'mix', cdEngine: 'mci', autoUpdateCheck: true }, null, 2),
    'utf8',
  );

  // 模拟「以前拖进来过、后来扫描又匹配到别处」的重复文件：不应再出现在未识别列表
  fs.mkdirSync(path.join(dataDir, 'library'), { recursive: true });
  writeSilentWav(path.join(dataDir, 'library', 'カトレア - ヨルシカ (1).wav'), 2);

  // 不依赖真实用户的歌词缓存；夹具音频只有 8 秒，歌词参考时长同步设为 8 秒。
  writeSyntheticLyrics(dataDir);
  // 线上音源的歌词适配用例：固定一份带录音室参考时长的歌词，避免依赖网易云实时接口
  fs.mkdirSync(path.join(dataDir, 'lyrics'), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'lyrics', '451.json'),
    JSON.stringify({
      ok: true,
      src: 'test',
      refDuration: 200,
      lines: [
        { t: 1, x: '一行目', tx: '第一行' },
        { t: 60, x: '二行目', tx: '第二行' },
        { t: 120, x: '三行目', tx: '第三行' },
      ],
    }),
    'utf8',
  );
  // 同名错歌缓存：时长远大于 93 秒的「创作」类纯音乐，不能被拿来显示
  fs.writeFileSync(
    path.join(dataDir, 'lyrics', '夜鹿测试同名错歌.json'),
    JSON.stringify({
      ok: true,
      src: 'test',
      refDuration: 290,
      lines: [{ t: 0.5, x: '这是另一首同名歌的歌词', tx: '错误翻译' }],
    }),
    'utf8',
  );
  return { root, home, music, dataDir };
}

/* ---------------- CDP ---------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message));
        else resolve(msg.result);
      }
    });
  }

  static async connect() {
    const deadline = Date.now() + 30000;
    let target = null;
    while (Date.now() < deadline) {
      try {
        const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && !t.url.includes('splash.html'));
        if (target) break;
      } catch {
        /* 还没起来 */
      }
      await sleep(300);
    }
    if (!target) throw new Error('CDP 没有就绪（30s）');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      ws.addEventListener('open', resolve, { once: true });
      ws.addEventListener('error', reject, { once: true });
    });
    const cdp = new Cdp(ws);
    await cdp.send('Runtime.enable');
    return cdp;
  }

  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async eval(expression, timeout = 20000) {
    const res = await Promise.race([
      this.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }),
      sleep(timeout).then(() => {
        throw new Error('CDP eval 超时：' + expression.slice(0, 60));
      }),
    ]);
    if (res.exceptionDetails) {
      throw new Error('页面异常：' + (res.exceptionDetails.exception?.description || res.exceptionDetails.text));
    }
    return res.result?.value;
  }

  async waitFor(expression, label, timeout = 15000) {
    const deadline = Date.now() + timeout;
    let last;
    while (Date.now() < deadline) {
      last = await this.eval(expression).catch((e) => String(e));
      if (last) return last;
      await sleep(150);
    }
    throw new Error(`等待超时：${label}（最后值 ${JSON.stringify(last)}）`);
  }

  close() {
    try {
      this.ws.close();
    } catch {
      /* 忽略 */
    }
  }
}

/* ---------------- 断言 ---------------- */

const cases = [];
function add(group, name, fn) {
  const network = group === 'bili' || group === 'update' || (group === 'mv' && name.includes('封面'));
  cases.push({ group, name, fn, network });
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg || '断言失败');
}
function eq(actual, expected, msg) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}
const near = (rgb, target, tol = 7) => Array.isArray(rgb) && rgb.every((v, i) => Math.abs(v - target[i]) <= tol);
const rgbOf = (sel) =>
  `(()=>{const el=document.querySelector('${sel}');if(!el)return null;const m=getComputedStyle(el).backgroundColor.match(/\\d+/g);return m?m.slice(0,3).map(Number):null})()`;

/* ===== 用例 ===== */

add('boot', '启动：首页 8 张专辑 / 7 个导航 / 纸色标题栏', async (cdp) => {
  await cdp.waitFor(`document.querySelectorAll('.album-card').length===8`, '专辑渲染');
  await cdp.waitFor(`document.querySelectorAll('.nav-item').length===7`, '导航渲染');
  const tb = await cdp.eval(rgbOf('.titlebar'));
  assert(near(tb, [231, 228, 220]), '标题栏应为纸色 #E7E4DC，实际 ' + JSON.stringify(tb));
  const ver = await cdp.eval(`document.querySelector('.ver')?.innerText || ''`);
  assert(ver.includes(`v${APP_VERSION}`), '左下角应显示版本号，实际 ' + ver);
  // 关于面板数据：作者 / 构建指纹字段（防冒名用）
  const about = await cdp.eval(`(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/about').then(r=>r.json())})()`);
  eq(about.author, '时雨丸子', '关于面板作者');
  assert(typeof about.buildId === 'string' && 'buildId' in about, '关于面板应带构建指纹字段');
  eq(about.license, 'MIT', '关于面板许可证');
  // 侧栏作品目录：条目高度固定 + 列表自己滚（内容放不下才出滚动条）
  const sideInfo = await cdp.eval(
    `(()=>{const a=document.querySelector('.side-albums');const row=document.querySelector('.side-album');const s=getComputedStyle(a);const r=getComputedStyle(row);return {overflow:s.overflowY,shrink:r.flexShrink,h:row.getBoundingClientRect().height}})()`,
  );
  eq(sideInfo.overflow, 'auto', '作品目录应可滚动');
  eq(sideInfo.shrink, '0', '作品目录条目不应被压缩');
  assert(sideInfo.h > 20, '条目高度应固定，实际 ' + sideInfo.h);

  // 焦点框不要系统强调色（橘色）：要么不画，要么用当前文字色（主题色）
  const focusInfo = await cdp.eval(
    `(()=>{const b=document.querySelector('.nav-item');b.focus();const s=getComputedStyle(b);return [s.outlineStyle,s.outlineColor,s.color].join('|')})()`,
  );
  const [oStyle, oColor, textColor] = String(focusInfo).split('|');
  assert(oStyle === 'none' || oColor === textColor, '聚焦轮廓应为主题色而不是系统橘色，实际 ' + focusInfo);
});

add('library', '曲库：启动自动扫描，4 首全部匹配', async (cdp) => {
  const n = await cdp.waitFor(
    `(()=>{const m=document.querySelector('.lib-status span');if(!m)return 0;const x=m.innerText.match(/(\\d+)/);return x?Number(x[1]):0})()`,
    '曲库匹配数',
  );
  assert(n >= 4, `应匹配 4 首，实际 ${n}`);
  const lib = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const j=await fetch(b+'/api/library').then(r=>r.json());return Object.keys(j.map).length})()`,
  );
  eq(lib, 4, '曲库映射数量');
});

add('library', '曲库：已匹配的旧导入文件不再出现在未识别列表', async (cdp) => {
  const r = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const j=await fetch(b+'/api/library').then(r=>r.json());return {imported:j.imported,matched:Object.keys(j.map).length}})()`,
  );
  assert(r.matched >= 4, '应已匹配 4 首，实际 ' + r.matched);
  eq(r.imported.length, 0, '未识别列表应为空（同名文件已匹配）');
});

add('library', '导入入口：整块可点 + 拖入走真实路径 + 导入接口可用', async (cdp) => {
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(b=>b.innerText.includes('我的曲库')).click()`);
  await cdp.waitFor(`!!document.querySelector('.drop')`, '导入框');
  const info = await cdp.eval(
    `(()=>{const d=document.querySelector('.drop');return {tag:d.tagName,nested:d.querySelectorAll('button').length,bridge:typeof window.yoru.pathForFile,folder:!!document.querySelector('.drop-hint button.link'),fake:window.yoru.pathForFile(new File(['x'],'a.wav'))}})()`,
  );
  eq(info.tag, 'BUTTON', '导入框应是整块可点的按钮');
  eq(info.nested, 0, '导入框里不应嵌套按钮（否则会同时弹两个系统框）');
  eq(info.bridge, 'function', '拖入需要 pathForFile 桥');
  eq(info.folder, true, '扫描文件夹按钮应独立存在');
  eq(info.fake, '', '拿不到路径时应返回空串而不是抛错');
  const snap = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const r=await fetch(b+'/api/import-paths',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({paths:[]})});const j=await r.json();return {status:r.status,map:Object.keys(j.map||{}).length}})()`,
  );
  eq(snap.status, 200, '导入接口应可用');
  assert(snap.map >= 4, '导入后曲库映射不应丢失');
  await cdp.eval(`[...document.querySelectorAll('.nav-item')][0].click()`);
});

add('player', '播放：点歌能出声（进度走动）', async (cdp) => {
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗')})()`);
  await cdp.waitFor(`document.querySelector('.p-title').innerText==='藍二乗'`, '播放条曲名');
  await cdp.waitFor(`window.__yoru.audioInfo().time>1.2`, '音频进度', 12000).catch(async (e) => {
    throw new Error(e.message + ' · audioInfo=' + JSON.stringify(await cdp.eval(`window.__yoru.audioInfo()`)));
  });
  const time = await cdp.waitFor(
    `(() => { const x = document.querySelectorAll('.p-seek span')[0]?.innerText || ''; return x && x !== '0:00' ? x : ''; })()`,
    '界面进度更新',
    6000,
  );
  assert(time !== '0:00', '界面进度应更新，实际 ' + time);
});

add('player', '下一首：按点播的作品目录往下走', async (cdp) => {
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗',['藍二乗','カトレア','言って。'])})()`);
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.1`, '第一首起播', 12000);
  const before = await cdp.eval(`document.querySelector('.p-title').innerText`);
  await cdp.eval(`(()=>{const b=[...document.querySelectorAll('.p-controls .ctl')];b[b.length-1].click()})()`);
  await cdp.waitFor(`document.querySelector('.p-title').innerText!==${JSON.stringify(before)}`, '切歌');
});

add('queue', '队列：默认空，加入后才出现条目', async (cdp) => {
  await cdp.eval(`document.querySelector('#btn-queue').click()`);
  await cdp.waitFor(`!!document.querySelector('.queue')`, '队列面板');
  assert(await cdp.eval(`!!document.querySelector('.queue-empty')`), '队列默认应为空');
  await cdp.eval(`window.__yoru.addToQueue('カトレア')`);
  await cdp.waitFor(`document.querySelectorAll('.queue-row').length===1`, '队列出现 1 条');
  await cdp.eval(`window.__yoru.removeFromQueue(0)`);
  await cdp.eval(`document.querySelector('.queue .ctl').click()`);
});

add('queue', '拖拽入队：把歌曲拖进队列面板', async (cdp) => {
  await cdp.eval(`document.querySelector('#btn-queue').click()`);
  await cdp.eval(
    `(()=>{const dt=new DataTransfer();dt.setData('text/yoru-track','カトレア');const ev=new DragEvent('drop',{dataTransfer:dt,bubbles:true,cancelable:true});document.querySelector('.queue').dispatchEvent(ev)})()`,
  );
  await cdp.waitFor(`document.querySelectorAll('.queue-row').length===1`, '拖入后队列出现条目');
  const title = await cdp.eval(`document.querySelector('.queue-row .ttl').innerText`);
  eq(title, 'カトレア', '拖入的曲目');
  await cdp.eval(`window.__yoru.removeFromQueue(0)`);
  await cdp.eval(`document.querySelector('.queue .ctl').click()`);
});

add('queue', '拖歌：开始拖动就自动打开队列面板', async (cdp) => {
  await cdp.eval(`(()=>{const b=[...document.querySelectorAll('.side-album')][0];b.click()})()`);
  await cdp.waitFor(`document.querySelectorAll('.track').length>0`, '专辑曲目');
  await cdp.eval(
    `(()=>{const row=document.querySelector('.track');const dt=new DataTransfer();const ev=new DragEvent('dragstart',{dataTransfer:dt,bubbles:true,cancelable:true});row.dispatchEvent(ev);window.__lastDragType=dt.types.join(',')})()`,
  );
  await cdp.waitFor(`!!document.querySelector('.queue')`, '队列面板自动打开');
  const ty = await cdp.eval(`window.__lastDragType`);
  assert(ty.includes('text/yoru-track'), '拖拽应带曲名类型，实际 ' + ty);
  await cdp.eval(`document.querySelector('.queue .ctl').click()`);
});

add('queue', '顺序归属：点专辑回专辑，点队列回队列', async (cdp) => {
  // 队列里先放两首
  await cdp.eval(`(()=>{window.__yoru.addToQueue('藍二乗');window.__yoru.addToQueue('言って。')})()`);
  // 从专辑点「言って。」：顺序应跟着《夏草が邪魔をする》走
  await cdp.eval(
    `(async()=>{await window.__yoru.playTrack('言って。',['夏陰、ピアノを弾く','カトレア','言って。','あの夏に咲け','飛行','靴の花火','雲と幽霊'],'夏草が邪魔をする')})()`,
  );
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.2`, '专辑曲起播', 12000);
  await cdp.eval(`(()=>{const b=[...document.querySelectorAll('.p-controls .ctl')];b[b.length-1].click()})()`);
  await cdp.waitFor(`document.querySelector('.p-title').innerText!=='言って。'`, '切歌');
  eq(await cdp.eval(`document.querySelector('.p-title').innerText`), 'カトレア', '下一首应回到专辑顺序');

  // 点队列里的歌：顺序切回队列
  await cdp.eval(`document.querySelector('#btn-queue').click()`);
  await cdp.waitFor(`document.querySelectorAll('.queue-row').length>=2`, '队列行');
  await cdp.eval(`document.querySelectorAll('.queue-row')[0].click()`);
  await cdp.waitFor(`document.querySelector('.p-title').innerText==='藍二乗'`, '从队列播放');
  await cdp.eval(`(()=>{const b=[...document.querySelectorAll('.p-controls .ctl')];b[b.length-1].click()})()`);
  await cdp.waitFor(`document.querySelector('.p-title').innerText==='言って。'`, '队列的下一首');

  // 清空队列，避免影响后面的用例
  await cdp.eval(`(()=>{window.__yoru.removeFromQueue(0);window.__yoru.removeFromQueue(0)})()`);
  await cdp.eval(`document.querySelector('.queue .ctl').click()`);
});

add('player', '拖动进度条：按下淡出、松手跳转并淡入', async (cdp) => {
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗',['藍二乗','カトレア'])})()`);
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.5`, '播放中', 12000);
  const v0 = await cdp.eval(`window.__yoru.audioInfo().volume`);
  await cdp.eval(`window.__yoru.beginSeek()`);
  await sleep(260);
  const v1 = await cdp.eval(`window.__yoru.audioInfo().volume`);
  assert(v1 < v0 - 0.2, `按下后应淡出，${v0} → ${v1}`);
  await cdp.eval(`window.__yoru.endSeek(0.5)`);
  await sleep(600);
  const st = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(st.time > 2, '松手应跳到中段，实际 ' + st.time);
  assert(st.volume > 0.5, '松手应淡入回原音量，实际 ' + st.volume);
});

add('lyrics', '歌词：《藍二乗》36 行、带翻译', async (cdp) => {
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗');window.__yoru.openNowPlaying()})()`);
  const n = await cdp.waitFor(`document.querySelectorAll('.nline').length`, '歌词行数');
  assert(n >= 30, `歌词应有 30+ 行，实际 ${n}`);
  const tr = await cdp.eval(`document.querySelector('.nline .tr')?.innerText||''`);
  assert(tr.length > 0, '歌词应带中文翻译');
});

add('lyrics', '歌词：当前句放大加粗', async (cdp) => {
  await cdp.waitFor(`!!document.querySelector('.nline.on')`, '高亮歌词行');
  const tf = await cdp.eval(`getComputedStyle(document.querySelector('.nline.on')).transform`);
  const fw = await cdp.eval(`getComputedStyle(document.querySelector('.nline.on .orig')).fontWeight`);
  assert(tf && tf !== 'none', '高亮行应有缩放，实际 ' + tf);
  assert(Number(fw) >= 700, '高亮行应加粗，实际 ' + fw);
});

add('lyrics', '歌词：暂停时重新打开也立即定位当前句', async (cdp) => {
  await cdp.eval(`document.querySelector('.np-back')?.click()`);
  await sleep(200);
  await cdp.eval(`(()=>{const y=window.__yoru;if(y.audioInfo().paused===false)y.togglePlay();y.seekToTime(7)})()`);
  await sleep(350);
  await cdp.eval(`window.__yoru.openNowPlaying()`);
  await sleep(220);
  const got = await cdp.eval(
    `(()=>{const ls=[...document.querySelectorAll('.nline')];return {n:ls.length,on:ls.findIndex(e=>e.classList.contains('on')),paused:window.__yoru.audioInfo().paused,text:document.querySelector('.nline.on')?.innerText||''}})()`,
  );
  assert(got.n >= 30 && got.on >= 0, '暂停打开歌词页应立即高亮当前句：' + JSON.stringify(got));
  assert(got.paused === true, '此验证应在暂停状态进行');
  assert(got.text.includes('高架下'), '7 秒处应定位第二句《高架下、藍二乗…》，实际：' + got.text.slice(0, 40));
  await cdp.eval(`window.__yoru.togglePlay()`);
});

add('lyrics', '歌词：同名错歌时长不符时不显示，并清掉错误缓存', async (cdp) => {
  const r = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const j=await fetch(b+'/api/lyrics?title='+encodeURIComponent('夜鹿测试同名错歌')+'&duration=93').then(r=>r.json());return {ok:j.ok,n:(j.lines||[]).length}})()`,
  );
  eq(r.ok, false, '时长不符的同名歌词不应被采用');
  eq(r.n, 0, '错误歌词不应显示');
});

add('lyrics', '纯音乐：专辑纯音乐标题直接不取歌词', async (cdp) => {
  const r = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const j=await fetch(b+'/api/lyrics?title='+encodeURIComponent('創作')+'&duration=93').then(r=>r.json());return {ok:j.ok,n:(j.lines||[]).length}})()`,
  );
  eq(r.ok, false, '纯音乐标题应直接返回无歌词');
  eq(r.n, 0, '纯音乐不应显示歌词');
});

add('lyrics', '假名注音：切学习模式后汉字上方出现平假名', async (cdp) => {
  await cdp.eval(`document.querySelector('.np-study').click()`);
  await cdp.waitFor(`document.querySelectorAll('.np-lyrics rt').length>10`, '假名注音');
  const rt = await cdp.eval(`document.querySelector('.np-lyrics rt')?.innerText || ''`);
  assert(/^[\u3040-\u309f]+$/.test(rt), '注音应为平假名，实际 ' + rt);
  const font = await cdp.eval(`getComputedStyle(document.querySelector('.nline .orig')).fontSize`);
  assert(parseFloat(font) >= 25, '学习模式歌词应放大，实际 ' + font);
  // 下一句次强调：比普通句突出、比当前句弱
  await cdp.waitFor(`document.querySelectorAll('.np-lyrics.study .nline.next').length===1`, '下一句次强调');
  const nextStyle = await cdp.eval(
    `(()=>{const el=document.querySelector('.nline.next');const s=getComputedStyle(el);const o=getComputedStyle(el.querySelector('.orig'));return {opacity:s.opacity,transform:s.transform,weight:o.fontWeight}})()`,
  );
  assert(Number(nextStyle.opacity) > 0.55 && Number(nextStyle.opacity) < 1, '下一句透明度应介于普通与当前之间：' + nextStyle.opacity);
  assert(nextStyle.transform !== 'none', '下一句应有轻微放大：' + nextStyle.transform);
  assert(Number(nextStyle.weight) >= 500, '下一句应比普通句稍粗：' + nextStyle.weight);
  // 词典查不到的生僻字（疾うに）也要有假名
  const rare = await cdp.eval(
    `(async()=>{const r=await fetch(window.yoru.apiBase+'/api/furigana?title='+encodeURIComponent('藍二乗')).then(r=>r.json());const line=(r.lines||[]).find(l=>l.some(s=>s.s.includes('疾')));return JSON.stringify(line||[])})()`,
  );
  assert(rare.includes('とう'), '疾うに 应注音 とう，实际 ' + rare);
  // 唱音不是字典音：詩 在《藍二乗》里唱「うた」
  const sung = await cdp.eval(
    `(async()=>{const r=await fetch(window.yoru.apiBase+'/api/furigana?title='+encodeURIComponent('藍二乗')).then(r=>r.json());const line=(r.lines||[]).find(l=>l.some(s=>s.s.includes('詩')));return JSON.stringify(line||[])})()`,
  );
  assert(sung.includes('うた'), '詩 应标唱音 うた，实际 ' + sung);
  await cdp.eval(`document.querySelector('.np-study').click()`);
});

add('eggs', '藍二乗：墨迹彩蛋 + 标题栏转天空蓝', async (cdp) => {
  const cls = await cdp.waitFor(
    `document.querySelector('.np-ink').className.includes('bleed') && document.querySelector('.np-ink').className.includes('baked')`,
    '墨迹动画',
  );
  assert(!!cls, '墨迹应使用烘焙图并播放');
  await sleep(2200);
  const sky = await cdp.eval(`document.querySelector('.np-sky').className`);
  assert(sky.includes('show'), '天空层应显示：' + sky);
  const tb = await cdp.eval(rgbOf('.titlebar'));
  assert(near(tb, [92, 179, 239]), '标题栏应为天空蓝 #5CB3EF，实际 ' + JSON.stringify(tb));
});

add('eggs', '春泥棒：3:32 樱花彩蛋（8 秒）+ 标题栏转樱花粉', async (cdp) => {
  await cdp.eval(
    `(async()=>{document.querySelector('.np-back')?.click();await new Promise(r=>setTimeout(r,600));await window.__yoru.playTrack('春泥棒');window.__yoru.openNowPlaying();})()`,
  );
  await cdp.waitFor(`document.querySelector('.np-title')?.innerText==='春泥棒'`, '春泥棒唱片页');
  await cdp.waitFor(`window.__yoru.audioInfo().duration>200`, '春泥棒音频就绪', 12000);
  await sleep(900);
  await cdp.eval(`window.__yoru.seekToTime(213)`);
  await cdp.waitFor(`document.querySelectorAll('.petal').length>10`, '樱花瓣');
  await sleep(1200);
  const sky = await cdp.eval(`document.querySelector('.np-sakura-sky').className`);
  assert(sky.includes('show'), '樱花天空层应显示：' + sky);
  const petals = await cdp.eval(`document.querySelectorAll('.petal').length`);
  assert(petals >= 20, `花瓣应有 20+，实际 ${petals}`);
  await cdp
    .waitFor(
      `(()=>{const m=getComputedStyle(document.querySelector('.titlebar')).backgroundColor.match(/\\d+/g);return m&&Math.abs(+m[0]-247)<7&&Math.abs(+m[1]-166)<7&&Math.abs(+m[2]-196)<7})()`,
      '标题栏樱花粉',
      6000,
    )
    .catch(async () => {
      const rgb = await cdp.eval(rgbOf('.titlebar'));
      throw new Error('标题栏应为樱花粉 #F7A6C4，实际 ' + JSON.stringify(rgb));
    });
  // 8 秒时花瓣还在飘（不硬切）；之后每片自然落完、淡出，粉色背景保留
  await sleep(6800);
  const during = await cdp.eval(`document.querySelectorAll('.petal').length`);
  assert(during > 0, '8 秒时花瓣应还在飘，实际 ' + during);
  await cdp.waitFor(`document.querySelectorAll('.petal').length===0`, '花瓣自然落完', 9000);
  const after = await cdp.eval(`document.querySelector('.np-sakura-sky').className`);
  assert(after.includes('show'), '花瓣落完后粉色背景要保留：' + after);
});

add('eggs', '退出重进：粉色清掉，可再次触发', async (cdp) => {
  await cdp.eval(`document.querySelector('.np-back').click()`);
  await sleep(900);
  const tb = await cdp.eval(rgbOf('.titlebar'));
  assert(near(tb, [231, 228, 220]), '退出后标题栏应回纸色，实际 ' + JSON.stringify(tb));
  await cdp.eval(`window.__yoru.openNowPlaying()`);
  await sleep(700);
  const cls = await cdp.eval(`document.querySelector('.np-sakura-sky').className`);
  assert(!cls.includes('show'), '重进后应重新开始（背景还没粉）');
});

add('live', 'LIVE：5 场、时间码、点歌空降到对应时间', async (cdp) => {
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(b=>b.innerText.includes('LIVE')).click()`);
  await cdp.waitFor(`document.querySelectorAll('.live-tab').length===5`, 'LIVE 场次');
  const rows = await cdp.eval(`document.querySelectorAll('.set-row').length`);
  assert(rows >= 17, '歌单应有 17+ 段，实际 ' + rows);
  const times = await cdp.eval(`[...document.querySelectorAll('.set-time')].slice(0,3).map(e=>e.innerText).join('|')`);
  assert(/:\d\d/.test(times), '应显示时间码，实际 ' + times);
  // 第一首《藍二乗》在 2:37 = 157s
  await cdp.eval(`document.querySelector('.set-row').click()`);
  await cdp.waitFor(`document.querySelector('.modal')?.className.includes('open')`, '视频弹窗');
  const src = await cdp.eval(`document.querySelector('.modal iframe')?.src || ''`);
  assert(/bvid=BV1tQxzz3EgL/.test(src), '应指向 2021 前世全场，实际 ' + src);
  assert(/[?&]t=157(&|$)/.test(src), '应从 157 秒起播，实际 ' + src);
  await cdp.eval(`document.querySelector('.modal .ctl').click()`);

  // 来源信息：UP 名 / UID / 播放量提示（时间轴作者不展示）
  const credit = await cdp.eval(`document.querySelector('.live-credit')?.innerText || ''`);
  assert(credit.includes('黯雨流年'), '应标注视频 UP，实际 ' + credit);
  assert(credit.includes('21968124'), '应标注 UP 的 UID，实际 ' + credit);
  assert(credit.includes('播放量'), '应有播放量提示，实际 ' + credit);
});

add('cd', 'CD：检测光驱 / 轨道列表；有盘时抓最短轨并播放', async (cdp) => {
  await cdp.waitFor(`document.querySelectorAll('.nav-item').length >= 7`, '导航渲染');
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(b=>b.innerText.trim()==='CD').click()`);
  await cdp.waitFor(`!!document.querySelector('.cd-page')`, 'CD 页面');
  await cdp.waitFor(`!!document.querySelector('.cd-info, .cd-empty')`, 'CD 状态', 25000);
  eq(
    await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="mci"] .cd-engine-rec')?.innerText || ''`),
    '推荐',
    'MCI 按钮旁边应有推荐小字',
  );
  const st = await cdp.eval(`(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/cd/status').then(r=>r.json())})()`);
  assert(st && st.ok === true, 'CD 状态接口应返回 ok：' + JSON.stringify(st).slice(0, 200));
  if (!st.disc) {
    console.log('  (此机器当前无光盘，跳过抓轨)');
    return;
  }
  const rec = st.disc.recognition || { kind: 'none' };
  console.log('  CD recognition:', JSON.stringify(rec));
  if (rec.kind === 'album') {
    assert(st.disc.tracks.every((t) => t.title), '识别专辑后应为每轨填真实曲名');
    eq(await cdp.eval(`document.querySelector('.cd-info h1')?.innerText || ''`), rec.title, 'CD 页应显示识别出的专辑名');
  }
  eq(await cdp.eval(`document.querySelectorAll('.cd-track').length`), st.disc.tracks.length, 'CD 轨道列表数量');
  const title0 = await cdp.eval(`document.querySelector('.cd-track .cd-name b')?.innerText || ''`);
  if (rec.kind === 'album') eq(title0, st.disc.tracks[0].title, 'CD 轨道应显示真实曲名');
  else assert(title0.includes('01') || /Track|轨|トラック/.test(title0), '轨道标题：' + title0);
  const shortest = st.disc.tracks.slice().sort((a, b) => a.duration - b.duration)[0];
  const t0 = Date.now();
  const rip = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/cd/rip',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({track:${shortest.track}})}).then(r=>r.json())})()`,
    180000,
  );
  assert(rip.ok === true, '应能抓轨成功：' + JSON.stringify(rip).slice(0, 200));
  console.log('  CD rip track', shortest.track, shortest.duration + 's', ((Date.now() - t0) / 1000).toFixed(1) + 's');
  const st2 = await cdp.eval(`(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/cd/status').then(r=>r.json())})()`);
  assert(st2.disc.cachedTracks.includes(shortest.track), '抓轨后应标记已缓存');
  const head = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const r=await fetch(b+'/api/cd-audio?disc=${st.disc.discId}&track=${shortest.track}',{headers:{Range:'bytes=0-43'}});return {status:r.status,type:r.headers.get('content-type'),len:(await r.arrayBuffer()).byteLength}})()`,
  );
  assert([200, 206].includes(head.status) && head.len >= 44, 'WAV 应可读取：' + JSON.stringify(head));
  const riff = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const r=await fetch(b+'/api/cd-audio?disc=${st.disc.discId}&track=${shortest.track}',{headers:{Range:'bytes=0-11'}});const u=new Uint8Array(await r.arrayBuffer());return String.fromCharCode(...u.slice(0,4))+String.fromCharCode(...u.slice(8,12))})()`,
  );
  eq(riff, 'RIFFWAVE', '抓轨文件应为 WAV');
  await cdp.eval(`document.querySelector('.cd-refresh').click()`);
  await cdp.waitFor(
    `document.querySelector('.cd-track[data-track="${shortest.track}"]')?.classList.contains('cached')`,
    '刷新后显示已抓轨',
    15000,
  );
  await cdp.eval(`document.querySelector('.cd-track[data-track="${shortest.track}"] .cd-name').click()`);
  await cdp.waitFor(`window.__yoru.playerInfo().cdMci === true`, 'MCI 系统播放 CD', 30000);
  await cdp.waitFor(`window.__yoru.playerInfo().current > 0.2`, 'MCI 播放进度', 20000);
  const inf = await cdp.eval(`window.__yoru.playerInfo()`);
  eq(inf.contextLength, st.disc.tracks.length, 'CD 应把整张盘装进播放上下文');
  eq(inf.qi, st.disc.tracks.findIndex((x) => x.track === shortest.track), '当前索引应指向点到的那轨');
  if (rec.kind === 'album') {
    eq(await cdp.eval(`document.querySelector('.p-title')?.innerText || ''`), shortest.title, '播放条应显示 CD 识别出的真实曲名');
  }
  assert(
    inf.duration > shortest.duration - 2 && inf.duration < shortest.duration + 2,
    'CD MCI 时长应匹配 TOC：' + JSON.stringify({ d: inf.duration, want: shortest.duration }),
  );
  const durText = await cdp.eval(`[...document.querySelectorAll('.p-seek > span')].pop()?.innerText || ''`);
  assert(/\d+:\d\d/.test(durText), '进度条应显示 CD 时长：' + durText);
  if (rec.kind === 'album') {
    await cdp.eval(`window.__yoru.openNowPlaying()`);
    await cdp.waitFor(
      `!!document.querySelector('.nowplay.open .np-cd-disc .np-cd-hole') && !document.querySelector('.nowplay.open .np-vinyl') && !document.querySelector('.nowplay.open .np-cd-disc img')`,
      'CD 播放页显示无封面的普通 CD 光盘',
      10000,
    );
    await cdp.eval(`document.querySelector('.np-back')?.click()`);
    await sleep(200);
  }
  // 播放策略：顺序下一首应沿着整张 CD 的上下文走，而不是去本地曲库找同名歌
  const curIdx = st.disc.tracks.findIndex((x) => x.track === shortest.track);
  const nextIdx = (curIdx + 1) % st.disc.tracks.length;
  const nextTr = st.disc.tracks[nextIdx];
  await cdp.eval(`window.__yoru.nextTrack()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().qi === ${nextIdx} && window.__yoru.playerInfo().sourceKey.endsWith(':${nextTr.track}') && window.__yoru.playerInfo().current > 0.2`,
    'CD 顺序下一首（MCI 起播）',
    25000,
  );
  const infNext = await cdp.eval(`window.__yoru.playerInfo()`);
  if (rec.kind === 'album') eq(infNext.title, nextTr.title, '下一首应是 CD 上下文里的下一轨');
  // MCI 的暂停/继续与进度跳转也要接上应用的控制按钮
  await cdp.eval(`window.__yoru.togglePlay()`);
  await cdp.waitFor(`window.__yoru.playerInfo().playing === false`, 'MCI 暂停', 8000);
  await cdp.eval(`window.__yoru.togglePlay()`);
  await cdp.waitFor(`window.__yoru.playerInfo().playing === true`, 'MCI 继续播放', 8000);
  await cdp.eval(`window.__yoru.seekToTime(5)`);
  await cdp.waitFor(`window.__yoru.playerInfo().current > 4`, 'MCI 进度跳转', 12000);
  const d2 = Number(await cdp.eval(`window.__yoru.playerInfo().duration`));
  await cdp.eval(`window.__yoru.seekToTime(${Math.max(0, d2 - 4)})`);
  await cdp.waitFor(`window.__yoru.playerInfo().qi === ${(nextIdx + 1) % st.disc.tracks.length}`, 'CD 播完自动下一轨', 15000);
  const track3 = st.disc.tracks[(nextIdx + 1) % st.disc.tracks.length];
  await cdp.waitFor(
    `window.__yoru.playerInfo().title === ${JSON.stringify(track3.title)} && window.__yoru.playerInfo().current > 0.2 && window.__yoru.playerInfo().playing === true`,
    'CD 自动下一轨实际开始播放',
    20000,
  );
  // 播放策略：点 PlayerBar 的模式按钮切到单曲循环，CD 轨尾应重播同一轨
  await cdp.eval(`document.querySelector('#btn-mode').click();document.querySelector('#btn-mode').click()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().mode === 2 && document.querySelector('#btn-mode').classList.contains('one')`,
    '切换到单曲循环模式',
    8000,
  );
  const loopQi = await cdp.eval(`window.__yoru.playerInfo().qi`);
  const loopDur = Number(await cdp.eval(`window.__yoru.playerInfo().duration`));
  await cdp.eval(`window.__yoru.seekToTime(${Math.max(0, loopDur - 4)})`);
  await cdp.waitFor(`window.__yoru.playerInfo().current > ${Math.max(0, loopDur - 15)}`, '单曲循环快进到轨尾', 12000);
  await cdp.waitFor(
    `window.__yoru.playerInfo().qi === ${loopQi} && window.__yoru.playerInfo().current < 20`,
    '单曲循环重播同一 CD 轨',
    15000,
  );
  await cdp.waitFor(
    `window.__yoru.playerInfo().qi === ${loopQi} && window.__yoru.playerInfo().current > 0.2 && window.__yoru.playerInfo().playing === true`,
    '单曲循环实际重播同轨',
    15000,
  );
  await cdp.eval(`document.querySelector('#btn-mode').click()`);
  await cdp.waitFor(`window.__yoru.playerInfo().mode === 0`, '切回顺序播放', 8000);
  // 手动切换 CD 播放方式：MCI ↔ 已抓轨 WAV
  await cdp.eval(`document.querySelector('.cd-track[data-track="${shortest.track}"] .cd-name').click()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === true && window.__yoru.playerInfo().current > 0.2`,
    '回到 MCI 播放',
    15000,
  );
  await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="wav"]').click()`);
  await cdp.waitFor(`localStorage.getItem('yorushika.cdEngine') === 'wav'`, '记住 WAV 播放方式', 5000);
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.cdEngine==='wav')`,
    'WAV 偏好写入服务端',
    5000,
  );
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === false && String(window.__yoru.audioInfo().src).includes('/api/cd-audio')`,
    '切换到已抓轨 WAV 播放',
    15000,
  );
  await cdp.waitFor(`window.__yoru.audioInfo().time > 0.2`, 'WAV 播放进度', 12000);
  await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="mci"]').click()`);
  await cdp.waitFor(`localStorage.getItem('yorushika.cdEngine') === 'mci'`, '切回 MCI 播放方式', 5000);
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.cdEngine==='mci')`,
    'MCI 偏好写入服务端',
    5000,
  );
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === true && window.__yoru.playerInfo().current > 0.2`,
    '从 WAV 切回 MCI',
    15000,
  );
});

add('player', '空格：只切播放/暂停，不触发聚焦按钮', async (cdp) => {
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗')})()`);
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.3`, '起播', 12000);
  const crumbBefore = await cdp.eval(`document.querySelector('.crumb').innerText`);
  await cdp.eval(
    `(()=>{document.querySelector('.nav-item').focus();window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true}));window.dispatchEvent(new KeyboardEvent('keyup',{code:'Space',key:' ',bubbles:true}))})()`,
  );
  await cdp.waitFor(`window.__yoru.audioInfo().paused`, '空格暂停', 8000);
  const crumb = await cdp.eval(`document.querySelector('.crumb').innerText`);
  await cdp.eval(
    `(()=>{window.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',key:' ',bubbles:true}));window.dispatchEvent(new KeyboardEvent('keyup',{code:'Space',key:' ',bubbles:true}))})()`,
  );
  await cdp.waitFor(`!window.__yoru.audioInfo().paused`, '空格恢复播放', 8000);
  eq(crumb, crumbBefore, '空格不应切换页面');
});

add('bili', 'B 站音源：关于区折叠 / 开关 / 账号入口', async (cdp) => {
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '设置面板');
  await cdp.waitFor(`!!document.querySelector('.settings-box .bili-row')`, 'B 站音源设置');
  const before = await cdp.eval(
    `(()=>{const b=document.querySelector('.settings-box');return {sw:!!b.querySelector('.switch'),arrow:!!b.querySelector('.bili-arrow'),author:(b.querySelector('.about-author')?.innerText||'').trim(),details:!!b.querySelector('.about-details'),acct:(b.querySelector('.bili-account')?.innerText||'')}})()`,
  );
  eq(before.sw, true, '应有 B 站音源开关');
  eq(before.arrow, true, '应有账号入口箭头');
  assert(before.author.includes('时雨丸子'), '默认应显示作者：' + before.author);
  eq(before.details, false, '默认应折叠版本等详情');
  assert(/未登录|已登录/.test(before.acct), '应显示 B 站账号状态：' + before.acct);
  await cdp.eval(`document.querySelector('.about-toggle').click()`);
  await cdp.waitFor(`!!document.querySelector('.about-details')`, '展开关于详情');
  const details = await cdp.eval(`document.querySelector('.about-details').innerText`);
  assert(details.includes('MIT') && details.includes('许可证'), '展开后应显示许可证：' + details.slice(0, 80));
  await cdp.eval(`document.querySelector('.about-toggle').click()`);
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
});

add('bili', 'B 站音源：没本地文件也能听（在线标识 + 缓存）', async (cdp) => {
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`!!document.querySelector('.switch')`, '开关');
  await cdp.eval(`(()=>{const sw=document.querySelector('.switch');if(!sw.classList.contains('on'))sw.click()})()`);
  await cdp.waitFor(`document.querySelector('.switch').classList.contains('on') && localStorage.getItem('yorushika.biliSource')==='1'`, '开启 B 站音源');
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.biliSource===true)`,
    'B 站音源偏好写入服务端',
    5000,
  );
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
  await sleep(300);
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('451')})()`);
  await cdp.waitFor(`String(window.__yoru.audioInfo().src).includes('bili-audio')`, '在线音源装载', 30000);
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.5`, '在线音源播放', 15000);
  const info = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(!info.paused && info.duration > 60, '在线音频应在播放，实际 ' + JSON.stringify({ paused: info.paused, duration: info.duration }));
  const badge = await cdp.eval(`document.querySelector('.online-tag')?.innerText || ''`);
  eq(badge, '在线', '播放条应显示在线标识');
  const st = await cdp.eval(`(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/bili/status').then(r=>r.json())})()`);
  assert(st.cache.count >= 1, '应写入在线缓存，实际 ' + JSON.stringify(st.cache));
  // 关掉开关，避免影响后续用例
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`!!document.querySelector('.switch')`, '开关');
  await cdp.eval(`(()=>{const sw=document.querySelector('.switch');if(sw.classList.contains('on'))sw.click()})()`);
  await sleep(300);
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
});

add('bili', '歌词适配：在线音源自动按时长缩放，微调可保存/重置，支持 CD 锚点', async (cdp) => {
  const lyr = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const j=await fetch(b+'/api/lyrics?title=451').then(r=>r.json());return {ok:j.ok, n:(j.lines||[]).length, ref:j.refDuration||0}})()`,
  );
  assert(lyr.ok && lyr.n === 3, '在线音源应拿到同一份歌词：' + JSON.stringify(lyr));
  eq(lyr.ref, 200, '歌词应带录音室参考时长');
  await cdp.eval(`window.__yoru.openNowPlaying()`);
  await cdp.waitFor(`!!document.querySelector('.nowplay.open .np-sync-btn')`, '播放页歌词同步按钮');
  await cdp.eval(`document.querySelector('.np-sync-btn').click()`);
  await cdp.waitFor(`!!document.querySelector('.np-sync-pop')`, '歌词同步面板');
  const tag = await cdp.eval(`document.querySelector('.np-sync-tag')?.innerText||''`);
  assert(/自动适配/.test(tag), '在线视频与录音室时长不同时应自动缩放：' + tag);
  await cdp.eval(`[...document.querySelectorAll('.np-sync-row button')].find(b=>b.textContent.includes('+0.5')).click()`);
  const key = await cdp.eval(`window.__yoru.playerInfo().sourceKey`);
  await cdp.waitFor(
    `(async()=>{const b=window.yoru.apiBase;const j=await fetch(b+'/api/lyric-timing?key='+encodeURIComponent(${JSON.stringify(key)})).then(r=>r.json());return !!(j.timing && Math.abs((j.timing.offset||0)-0.5)<1e-6)})()`,
    '保存歌词偏移',
    5000,
  );
  // CD 基础：分段锚点可以原样存进去（歌词时间 -> 音频时间）
  const anchorSave = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/lyric-timing',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:'cd:demo',timing:{anchors:[{l:0,a:10},{l:100,a:140}]}})}).then(r=>r.json())})()`,
  );
  assert(anchorSave.ok && anchorSave.timing?.anchors?.length === 2, '应能保存 CD 分段锚点：' + JSON.stringify(anchorSave));
  await cdp.eval(`document.querySelector('.np-sync-reset').click()`);
  await cdp.waitFor(
    `(async()=>{const b=window.yoru.apiBase;const j=await fetch(b+'/api/lyric-timing?key='+encodeURIComponent(${JSON.stringify(key)})).then(r=>r.json());return !j.timing})()`,
    '重置歌词偏移',
    5000,
  );
  await cdp.eval(`document.querySelector('.np-back')?.click()`);
  await sleep(300);
});

add('bili', '在线来源：仅限 lldazell，在线标识不可点击', async (cdp) => {
  const r = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const p=window.__yoru.playerInfo();return await fetch(b+'/api/bili/candidates?title='+encodeURIComponent(p.title)).then(r=>r.json())})()`,
  );
  assert(r.ok && r.candidates.length > 0, '应返回指定 UP 的候选：' + JSON.stringify(r).slice(0, 200));
  assert(r.candidates.every((c) => c.author === 'lldazell'), '候选中不能出现其他 UP：' + JSON.stringify(r.candidates.slice(0, 3)));
  const tag = await cdp.eval(`(()=>{const e=document.querySelector('.online-tag');return e?{tag:e.tagName,text:e.innerText}:null})()`);
  assert(tag && tag.tag === 'SPAN', '在线标识应改为不可点击的 span：' + JSON.stringify(tag));
  await cdp.eval(`document.querySelector('.online-tag')?.click()`);
  await sleep(300);
  eq(await cdp.eval(`document.querySelectorAll('.bili-pick-box').length`), 0, '不应再弹出来源选择框');
});

add('bili', '缓存：只保留最近 2 首在线音频，播放第 3 首清最早', async (cdp) => {
  const r = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;const call=(title)=>fetch(b+'/api/bili/resolve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title})}).then(r=>r.json());const a=await call('言って。');const c=await call('藍二乗');const st=await fetch(b+'/api/bili/status').then(r=>r.json());const old=await fetch(b+'/api/bili-audio?title='+encodeURIComponent('451'),{headers:{Range:'bytes=0-1'}});const fresh=await fetch(b+'/api/bili-audio?title='+encodeURIComponent('藍二乗'),{headers:{Range:'bytes=0-1'}});return {aOk:a.ok,cOk:c.ok,count:st.cache.count,old:old.status,fresh:fresh.status}})()`,
    45000,
  );
  assert(r.aOk && r.cOk, '在线音源解析应成功：' + JSON.stringify(r));
  eq(r.count, 2, '在线音频缓存应只保留最近 2 首');
  eq(r.old, 404, '最早那首的缓存音频应被清掉');
  eq(r.fresh, 206, '最新那首的缓存音频应可读取');
});

add('bili', '音源模式：仅 B 站忽略本地文件，切回混合后本地优先', async (cdp) => {
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '设置面板');
  await cdp.waitFor(`!!document.querySelector('.bili-mode-btn')`, '音源模式按钮');
  const btnText = await cdp.eval(`document.querySelector('.bili-mode-btn').innerText`);
  assert(btnText.includes('本地优先'), '默认应是混合（本地优先）：' + btnText);
  await cdp.eval(`(()=>{const sw=document.querySelector('.switch');if(!sw.classList.contains('on'))sw.click()})()`);
  await cdp.waitFor(`document.querySelector('.switch').classList.contains('on')`, '开启 B 站音源');
  await cdp.eval(`document.querySelector('.bili-mode-btn').click()`);
  await cdp.waitFor(`document.querySelectorAll('.bili-mode-opt').length === 2`, '两种音源模式');
  const opts = await cdp.eval(`[...document.querySelectorAll('.bili-mode-opt')].map(b=>b.innerText)`);
  assert(opts.some((x) => x.includes('混合使用')), '应有混合模式：' + JSON.stringify(opts));
  assert(opts.some((x) => x.includes('仅使用 B 站音源')), '应有仅 B 站模式：' + JSON.stringify(opts));
  await cdp.eval(`[...document.querySelectorAll('.bili-mode-opt')].find(b=>b.innerText.includes('仅使用 B 站音源')).click()`);
  await cdp.waitFor(`localStorage.getItem('yorushika.biliMode')==='bili'`, '选择仅 B 站模式');
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.biliMode==='bili')`,
    '仅 B 站偏好写入服务端',
    5000,
  );
  await cdp.waitFor(`document.querySelector('.bili-mode-btn').innerText.includes('仅 B 站')`, '按钮显示仅 B 站');
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
  await sleep(200);
  // 藍二乗在 fixture 里有本地文件；仅 B 站模式必须忽略它走 bili-audio
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗')})()`);
  await cdp.waitFor(`String(window.__yoru.audioInfo().src).includes('bili-audio')`, '仅 B 站模式使用在线音源', 30000);
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.3`, '仅 B 站模式在线播放', 15000);
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`!!document.querySelector('.bili-mode-btn')`, '音源模式按钮');
  await cdp.eval(`document.querySelector('.bili-mode-btn').click()`);
  await cdp.waitFor(`document.querySelectorAll('.bili-mode-opt').length === 2`, '两种音源模式');
  await cdp.eval(`[...document.querySelectorAll('.bili-mode-opt')].find(b=>b.innerText.includes('混合使用')).click()`);
  await cdp.waitFor(`localStorage.getItem('yorushika.biliMode')==='mix'`, '切回混合模式');
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.biliMode==='mix')`,
    '混合模式偏好写入服务端',
    5000,
  );
  await cdp.eval(`(()=>{const sw=document.querySelector('.switch');if(sw.classList.contains('on'))sw.click()})()`);
  await sleep(300);
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
  await sleep(200);
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗')})()`);
  await cdp.waitFor(`String(window.__yoru.audioInfo().src).includes('/api/audio')`, '混合模式本地优先', 15000);
});

add('bili', '缓存：清空在线音频不删歌词时间轴和登录配置', async (cdp) => {
  const r = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;await fetch(b+'/api/lyric-timing',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:'cd:keepme',timing:{offset:0.5,scale:1}})});await fetch(b+'/api/bili/cache',{method:'DELETE'});const s=await fetch(b+'/api/bili/status').then(r=>r.json());const t=await fetch(b+'/api/lyric-timing?key=cd:keepme').then(r=>r.json());const a=await fetch(b+'/api/bili-audio?title='+encodeURIComponent('藍二乗'),{headers:{Range:'bytes=0-1'}});return {count:s.cache.count,timing:t.timing,audio:a.status,account:s.account}})()`,
  );
  eq(r.count, 0, '清空后在线音频计数应为 0');
  assert(r.timing && r.timing.offset === 0.5, '歌词时间轴应保留：' + JSON.stringify(r));
  eq(r.audio, 404, '清空后缓存音频应不可读');
  assert(r.account && typeof r.account.loggedIn === 'boolean', '账号状态接口应正常');
  await cdp.eval(`(async()=>{const b=window.yoru.apiBase;await fetch(b+'/api/lyric-timing',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:'cd:keepme',timing:null})});})()`);
});

add('bili', 'B 站音源：没有 MV 的歌能搜出候选（匿名风控修复）', async (cdp) => {
  const r = await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/bili/resolve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({title:'カトレア'})}).then(r=>r.json())})()`,
  );
  // B 站搜索结果会变：有时高置信度直接自动选源成功，有时需要用户从候选里选。两种都算搜索解析可用。
  assert(r.ok === true || r.needPick === true, '应返回候选列表或直接解析成功：' + JSON.stringify(r).slice(0, 240));
  if (r.needPick) {
    assert(Array.isArray(r.candidates) && r.candidates.length >= 1, '候选列表应非空：' + JSON.stringify(r).slice(0, 240));
    assert(typeof r.candidates[0].bvid === 'string' && r.candidates[0].bvid.startsWith('BV'), '候选应带 bvid');
  } else {
    assert(typeof r.bvid === 'string' && r.bvid.startsWith('BV'), '自动解析应带 bvid：' + JSON.stringify(r).slice(0, 240));
  }
});

add('bili', 'B 站账号：点箭头弹出登录窗口，关闭后恢复未登录', async (cdp) => {
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '设置面板');
  await cdp.waitFor(`!!document.querySelector('.bili-arrow') && !document.querySelector('.bili-arrow').disabled`, '账号入口');
  await cdp.eval(`document.querySelector('.bili-arrow').click()`);
  await cdp.waitFor(`(document.querySelector('.bili-account')?.innerText||'').includes('正在登录')`, '登录中状态');
  let target = null;
  try {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline) {
      try {
        const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && /passport\.bilibili\.com/.test(t.url));
      } catch {
        /* 还没起来 */
      }
      if (target) break;
      await sleep(300);
    }
    assert(target, '应打开 B 站登录窗口');
    const ver = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json());
    const ws = new WebSocket(ver.webSocketDebuggerUrl);
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    await new Promise((res, rej) => {
      const timer = setTimeout(() => rej(new Error('关闭登录窗口超时')), 5000);
      ws.addEventListener('message', (ev) => {
        const m = JSON.parse(ev.data);
        if (m.id === 1) {
          clearTimeout(timer);
          res();
        }
      });
      ws.send(JSON.stringify({ id: 1, method: 'Target.closeTarget', params: { targetId: target.id } }));
    });
    ws.close();
  } finally {
    if (target) {
      try {
        await fetch(`http://127.0.0.1:${PORT}/json/close/${target.id}`);
      } catch {
        /* 已关闭 */
      }
    }
  }
  await cdp.waitFor(
    `!document.querySelector('.bili-arrow').disabled && !(document.querySelector('.bili-account')?.innerText||'').includes('正在登录')`,
    '取消后恢复账号状态',
    10000,
  );
  const acct = await cdp.eval(`document.querySelector('.bili-account')?.innerText||''`);
  assert(/未登录|已登录/.test(acct), '状态应恢复：' + acct);
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
});

add('bili', 'B 站音源：本地文件失效时自动回退到在线音源', async (cdp) => {
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`!!document.querySelector('.switch')`, '开关');
  await cdp.eval(`(()=>{const sw=document.querySelector('.switch');if(!sw.classList.contains('on'))sw.click()})()`);
  await cdp.waitFor(`document.querySelector('.switch').classList.contains('on')`, '开启 B 站音源');
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
  await sleep(200);
  // 模拟曲库文件夹被移动：映射还在，但本地文件已经不在了
  fs.rmSync(path.join(TMP, 'fixture', 'music', '言って。 - ヨルシカ.wav'), { force: true });
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('言って。')})()`);
  await cdp.waitFor(`String(window.__yoru.audioInfo().src).includes('bili-audio')`, '回退到在线音源', 30000);
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.5`, '回退音源开始播放', 15000);
  const info = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(!info.paused, '回退后的在线音频应在播放');
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`!!document.querySelector('.switch')`, '开关');
  await cdp.eval(`(()=>{const sw=document.querySelector('.switch');if(sw.classList.contains('on'))sw.click()})()`);
  await sleep(300);
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
});

add('i18n', '语言：切到 English，导航与搜索框翻译', async (cdp) => {
  await cdp.eval(`document.querySelector('.np-back')?.click()`);
  await sleep(500);
  await cdp.waitFor(`!window.__yoru.audioInfo().paused && window.__yoru.audioInfo().time > 0.3`, '切语言前正在播放', 8000);
  const audioBefore = await cdp.eval(`window.__yoru.audioInfo()`);
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '设置面板');
  await cdp.eval(`[...document.querySelectorAll('.seg button')][1].click()`);
  await sleep(900);
  const nav = await cdp.eval(`[...document.querySelectorAll('.nav-item span')].map(s=>s.innerText).join('|')`);
  eq(nav, 'Home|Albums|Singles|MV|LIVE|CD|My Library', '英文导航');
  const audioEn = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(
    audioEn.src === audioBefore.src && !audioEn.paused && audioEn.time >= audioBefore.time,
    '切换英文不应中断播放：' + JSON.stringify({ before: audioBefore, after: audioEn }),
  );
  const ph = await cdp.eval(`document.querySelector('.search input').placeholder`);
  assert(/search/i.test(ph), '搜索框占位应翻译：' + ph);
  eq(await cdp.eval(`localStorage.getItem('yorushika.lang')`), 'en', '语言记忆');
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.lang==='en')`,
    '语言偏好写入服务端',
    5000,
  );
  const modeText = await cdp.eval(`document.querySelector('.bili-mode-btn')?.innerText||''`);
  assert(/Local first|Bilibili only/i.test(modeText), '音源模式按钮应翻译：' + modeText);
  if (MODE !== 'offline') {
    // 这两个元素由 B 站音源的在线播放状态生成；离线套件故意跳过联网音源用例，不能要求它们存在。
    const onlineBadge = await cdp.eval(`document.querySelector('.online-tag')?.innerText||''`);
    assert(/Online/i.test(onlineBadge), '在线来源按钮应翻译：' + onlineBadge);
    const policy = await cdp.eval(`document.querySelector('.bili-policy')?.innerText||''`);
    assert(/2 most recent/i.test(policy), '缓存说明应翻译：' + policy);
  }
  const aboutToggle = await cdp.eval(`document.querySelector('.about-toggle')?.innerText||''`);
  assert(/Expand/i.test(aboutToggle), '关于折叠按钮应翻译：' + aboutToggle);
  await cdp.eval(`document.querySelector('.about-toggle').click()`);
  await cdp.waitFor(`!!document.querySelector('.about-details')`, '展开关于');
  const details = await cdp.eval(`document.querySelector('.about-details').innerText`);
  assert(/License/i.test(details) && !/许可证/.test(details), '关于详情应翻译为英文：' + details.slice(0, 80));
  await cdp.eval(`document.querySelector('.about-toggle').click()`);
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
  await sleep(200);
  await cdp.eval(`window.__yoru.openNowPlaying()`);
  await cdp.waitFor(`!!document.querySelector('.nowplay.open .np-sync-btn')`, '播放页歌词同步按钮');
  await cdp.eval(`document.querySelector('.np-sync-btn').click()`);
  await cdp.waitFor(`!!document.querySelector('.np-sync-pop')`, '歌词同步面板');
  const syncTitle = await cdp.eval(`document.querySelector('.np-sync-title')?.innerText||''`);
  assert(/Lyric sync/i.test(syncTitle), '歌词同步面板应翻译：' + syncTitle);
  const resetText = await cdp.eval(`document.querySelector('.np-sync-reset')?.innerText||''`);
  assert(/Reset/i.test(resetText), '歌词同步重置按钮应翻译：' + resetText);
  const studyTitle = await cdp.eval(`document.querySelector('.np-study')?.title||''`);
  assert(/Furigana/i.test(studyTitle), '注音按钮提示应翻译：' + studyTitle);
  const volTitle = await cdp.eval(`document.querySelector('.np-vol > .np-ctl')?.title||''`);
  assert(/Volume/i.test(volTitle), '音量按钮提示应翻译：' + volTitle);
  const muteTitle = await cdp.eval(`document.querySelector('.np-vol-mute')?.title||''`);
  assert(/Mute/i.test(muteTitle), '静音按钮提示应翻译：' + muteTitle);
  await cdp.eval(`document.querySelector('.np-back')?.click()`);
  await sleep(300);
  // 语言来回切换：英→日→英，DOM 原地翻译的文本也必须跟着变
  await cdp.eval(`(()=>{if(!document.querySelector('.queue-head'))document.querySelector('#btn-queue')?.click()})()`);
  await cdp.waitFor(`document.querySelector('.queue-head b')?.innerText === 'Queue'`, '队列面板英文标题', 5000);
  const qEn = await cdp.eval(`document.querySelector('.queue-head b')?.innerText||''`);
  assert(/Queue/i.test(qEn), '队列标题应为英文：' + qEn);
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '设置面板');
  await cdp.eval(`[...document.querySelectorAll('.seg button')][2].click()`);
  await sleep(600);
  const navJa = await cdp.eval(`[...document.querySelectorAll('.nav-item span')].map(s=>s.innerText).join('|')`);
  assert(navJa.includes('ホーム') && navJa.includes('マイライブラリ'), '日文导航：' + navJa);
  const qJa = await cdp.eval(`document.querySelector('.queue-head b')?.innerText||''`);
  eq(qJa, 'キュー', '日文队列标题');
  const modeJa = await cdp.eval(`document.querySelector('.bili-mode-btn')?.innerText||''`);
  assert(/ローカル優先|Bのみ/.test(modeJa), '日文模式按钮：' + modeJa);
  const audioJa = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(audioJa.src === audioBefore.src && !audioJa.paused, '切换日文不应中断播放');
  await cdp.eval(`[...document.querySelectorAll('.seg button')][1].click()`);
  await sleep(600);
  const navEn2 = await cdp.eval(`[...document.querySelectorAll('.nav-item span')].map(s=>s.innerText).join('|')`);
  eq(navEn2, 'Home|Albums|Singles|MV|LIVE|CD|My Library', '从日文切回英文导航');
  const qEn2 = await cdp.eval(`document.querySelector('.queue-head b')?.innerText||''`);
  assert(/Queue/i.test(qEn2), '从日文切回英文后队列标题：' + qEn2);
  const modeEn2 = await cdp.eval(`document.querySelector('.bili-mode-btn')?.innerText||''`);
  assert(/Local first|Bilibili only/i.test(modeEn2), '从日文切回英文后模式按钮：' + modeEn2);
  const audioEn2 = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(audioEn2.src === audioBefore.src && !audioEn2.paused, '从日文切回英文不应中断播放');
  // 切回中文：不再 reload，已翻译的 DOM 必须原地还原，播放中的音频不能停
  await cdp.eval(`[...document.querySelectorAll('.seg button')][0].click()`);
  await cdp.waitFor(
    `[...document.querySelectorAll('.nav-item span')].map(s=>s.innerText).join('|') === '首页|专辑|单曲|MV|LIVE|CD|我的曲库'`,
    '切回中文导航',
    5000,
  );
  eq(await cdp.eval(`document.querySelector('.queue-head b')?.innerText||''`), '播放队列', '切回中文后队列标题应还原');
  assert(/本地优先/.test(await cdp.eval(`document.querySelector('.bili-mode-btn')?.innerText||''`)), '切回中文后模式按钮应还原');
  assert((await cdp.eval(`document.querySelector('.search input')?.placeholder||''`)).includes('搜索'), '切回中文后 placeholder 应还原');
  const audioZh = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(audioZh.src === audioBefore.src && !audioZh.paused, '切回中文不应中断播放');
  await cdp.eval(`[...document.querySelectorAll('.seg button')][1].click()`);
  await cdp.waitFor(
    `[...document.querySelectorAll('.nav-item span')].map(s=>s.innerText).join('|') === 'Home|Albums|Singles|MV|LIVE|CD|My Library'`,
    '从中文切回英文导航',
    5000,
  );
  const audioEn3 = await cdp.eval(`window.__yoru.audioInfo()`);
  assert(audioEn3.src === audioBefore.src && !audioEn3.paused, '中文切回英文不应中断播放');
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
  await sleep(200);
  await cdp.eval(`document.querySelector('#btn-queue')?.click()`);
});

add('prefs', '偏好持久化：重新加载后语言仍为英文，切回中文也记住', async (cdp) => {
  // 清掉浏览器端存储再重载，证明英文偏好确实来自服务端 prefs.json（真实重启时端口会变，localStorage 本来就没有）
  await cdp.eval(`localStorage.clear(); window.__prefsReloadMarker = 1; setTimeout(()=>location.reload(),50)`);
  await cdp.waitFor(`!window.__prefsReloadMarker && document.querySelectorAll('.nav-item').length >= 7`, '重载后界面恢复', 20000);
  await cdp.waitFor(`document.documentElement.lang === 'en'`, '重载后语言为英文', 8000);
  await cdp.waitFor(
    `[...document.querySelectorAll('.nav-item span')].map(s=>s.innerText).join('|') === 'Home|Albums|Singles|MV|LIVE|CD|My Library'`,
    '重载后仍是英文导航',
    8000,
  );
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`!!document.querySelector('.seg button')`, '重载后的设置语言按钮');
  await cdp.eval(`window.__prefsReloadMarker = 1; [...document.querySelectorAll('.seg button')][0].click()`);
  await cdp.waitFor(
    `window.__prefsReloadMarker === 1 && document.querySelectorAll('.nav-item span')[0]?.innerText === '首页'`,
    '切回中文且没有刷新页面',
    15000,
  );
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.lang==='zh')`,
    '中文偏好写入服务端',
    5000,
  );
  await cdp.eval(`window.__prefsReloadMarker = 0; document.querySelector('.settings .ctl')?.click()`);
  await sleep(200);
});

add('prefs', '更新偏好：关闭启动自动检查并保存到服务端', async (cdp) => {
  await cdp.eval(`document.querySelector('.gear').click()`);
  await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '设置面板');
  await cdp.eval(`document.querySelector('.about-toggle').click()`);
  await cdp.waitFor(`!!document.querySelector('.about-update-pref .switch')`, '自动检查更新开关');
  eq(await cdp.eval(`document.querySelector('.about-update-pref .switch').classList.contains('on')`), true, '默认应自动检查更新');
  await cdp.eval(`document.querySelector('.about-update-pref .switch').click()`);
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.autoUpdateCheck===false)`,
    '关闭自动检查写入服务端',
    5000,
  );
  eq(await cdp.eval(`document.querySelector('.about-update-pref .switch').classList.contains('on')`), false, '开关应显示关闭');
  await cdp.eval(`document.querySelector('.settings .ctl').click()`);
});

add('mv', 'MV：弹窗打开并指向对应 bvid', async (cdp) => {
  await cdp.waitFor(`document.querySelectorAll('.nav-item').length >= 7`, '导航渲染');
  await cdp.eval(`window.dispatchEvent(new CustomEvent('yoru:open-mv',{detail:'藍二乗'}))`);
  await cdp.waitFor(`document.querySelector('.modal')?.className.includes('open')`, 'MV 弹窗');
  const src = await cdp.eval(`document.querySelector('.modal iframe')?.src||''`);
  assert(src.includes('BV1yH4y1w7HA'), 'bvid 应为 BV1yH4y1w7HA，实际 ' + src);
  eq(await cdp.eval(`document.querySelectorAll('.modal .mv-native-stage, .modal .mv-quality-btn').length === 0`), true, 'MV 使用官方 iframe，不应残留原生解析播放器');
  await cdp.eval(`document.querySelector('.modal .ctl').click()`);
});

add('mv', '播放栏：无 MV 的歌隐藏 MV 按钮', async (cdp) => {
  await cdp.waitFor(`document.querySelectorAll('.nav-item').length >= 7`, '导航渲染');
  const search = async (q) => {
    await cdp.eval(`(()=>{const i=document.querySelector('.search input');i.value=${JSON.stringify(q)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`);
    await cdp.waitFor(`[...document.querySelectorAll('.track .tt b')].some(b=>b.textContent.trim()===${JSON.stringify(q)})`, '搜索 ' + q);
    await cdp.waitFor(
      `[...document.querySelectorAll('.track')].some(r=>r.querySelector('.tt b')?.textContent.trim()===${JSON.stringify(q)} && r.querySelector('.badge.local'))`,
      '等待曲库载入（' + q + ' 本地徽标）',
      10000,
    );
    await cdp.eval(`[...document.querySelectorAll('.track')].find(r=>r.querySelector('.tt b')?.textContent.trim()===${JSON.stringify(q)}).click()`);
    await cdp.waitFor(`document.querySelector('.p-title')?.textContent.trim()===${JSON.stringify(q)}`, '播放 ' + q);
  };

  await search('カトレア');
  eq(await cdp.eval(`document.querySelectorAll('.p-right > .pill').length`), 0, '无 MV 的カトレア不显示 MV 按钮');
  await search('藍二乗');
  eq(await cdp.eval(`document.querySelectorAll('.p-right > .pill').length`), 1, '有 MV 的藍二乗仍显示 MV 按钮');
  await cdp.waitFor(`window.__yoru.audioInfo().paused === false`, '背景音乐播放中', 12000);
  await cdp.eval(`document.querySelector('.p-right > .pill').click()`);
  await cdp.waitFor(`document.querySelector('.modal.mv-modal')?.className.includes('open')`, '从播放栏打开 MV');
  await cdp.waitFor(`window.__yoru.audioInfo().paused === true`, '打开 MV 后背景音乐暂停', 8000);
  await cdp.eval(`document.querySelector('.modal .ctl').click()`);
});

add('window', '全屏：JSB 能进能出', async (cdp) => {
  eq(await cdp.eval(`window.yoru.call('window.setFullscreen',true).then(r=>r.data)`), true, '进全屏');
  eq(await cdp.eval(`window.yoru.call('window.setFullscreen',false).then(r=>r.data)`), false, '退全屏');
});

add('mv', 'MV 封面：CSP 下缩略图正常加载', async (cdp) => {
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(b=>b.innerText.includes('MV'))?.click()`);
  await cdp.waitFor(
    `[...document.querySelectorAll('.mv-thumb img')].some(i=>i.complete && i.naturalWidth > 0)`,
    'MV 封面图片加载',
    20000,
  );
  const broken = await cdp.eval(
    `[...document.querySelectorAll('.mv-thumb img')].filter(i=>i.complete && i.naturalWidth === 0).length`,
  );
  eq(broken, 0, '不应有加载失败的 MV 封面');
});

add('security', '本地 API：无同源会话 Cookie 一律 403', async (cdp) => {
  const base = await cdp.eval(`window.yoru.apiBase`);
  eq((await fetch(base + '/api/prefs', { headers: { Origin: 'https://example.invalid' } })).status, 403, '跨源无 Cookie 请求被拒绝');
  eq((await fetch(base + '/api/prefs')).status, 403, '无 Cookie 请求被拒绝');
  eq(await cdp.eval(`fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.status)`), 200, '主窗口同源请求正常');
});

add('security', '外链白名单：非白名单地址在 JSB 被拒绝', async (cdp) => {
  for (const url of ['https://example.invalid/', 'https://www.bilibili.com.evil.test/', 'javascript:alert(1)', 'http://www.bilibili.com/']) {
    const ok = await cdp.eval(`window.yoru.call('shell.openExternal',${JSON.stringify(url)}).then(r=>r.ok)`);
    eq(ok, false, '应拒绝外链：' + url);
  }
  eq(
    await cdp.eval(`window.yoru.call('shell.openExternal','https://github.com/evil/repo/releases/download/v1/app.zip').then(r=>r.ok)`),
    false,
    '应拒绝非本仓库更新地址',
  );
});

add('media', '外部媒体键：preload 订阅存在，播放/暂停与切歌可用', async (cdp) => {
  eq(await cdp.eval(`typeof window.yoru.onMediaKey`), 'function', 'preload 应提供只读媒体键订阅');
  await cdp.eval(`(async()=>{document.querySelector('.np-back')?.click();await window.__yoru.playTrack('藍二乗',['藍二乗','カトレア'])})()`);
  await cdp.waitFor(`window.__yoru.audioInfo().time>0.25`, '媒体键测试起播', 12000);
  await sleep(500); // 等起播淡入结束，避免把淡入过程误判成音量键生效
  const volumeBefore = await cdp.eval(`window.__yoru.audioInfo().volume`);
  await cdp.eval(`window.__yoru.mediaKey('volumeup')`);
  await sleep(80);
  const volumeAfter = await cdp.eval(`window.__yoru.audioInfo().volume`);
  assert(Math.abs(volumeAfter - volumeBefore) < 0.001, `不应接管系统音量键（${volumeBefore} → ${volumeAfter}）`);
  eq(await cdp.eval(`window.__yoru.audioInfo().paused`), false, '起播后应在播放');
  await cdp.eval(`window.__yoru.mediaKey('playpause')`);
  await cdp.waitFor(`window.__yoru.audioInfo().paused === true`, '媒体键暂停');
  await cdp.eval(`window.__yoru.mediaKey('playpause')`);
  await cdp.waitFor(`window.__yoru.audioInfo().paused === false`, '媒体键继续');
  await cdp.eval(`window.__yoru.mediaKey('next')`);
  await cdp.waitFor(`window.__yoru.playerInfo().title === 'カトレア'`, '媒体键下一首', 8000);
  await cdp.eval(`window.__yoru.mediaKey('prev')`);
  await cdp.waitFor(`window.__yoru.playerInfo().title === '藍二乗'`, '媒体键上一首', 8000);
  await cdp.waitFor(`window.__yoru.audioInfo().time > 0.15`, '停止键测试起播', 8000);
  await cdp.eval(`window.__yoru.mediaKey('stop')`);
  await cdp.waitFor(`window.__yoru.audioInfo().paused === true`, '停止媒体键应暂停', 8000);
  await cdp.waitFor(`window.__yoru.audioInfo().time < 0.2`, '停止媒体键应回到开头', 8000);
});

add('update', '更新检查：GitHub Release 的签名清单（当前无新版）', async (cdp) => {
  await cdp.waitFor(`!!window.yoru && !!window.__yoru`, '应用与 preload 就绪', 20000);
  const r = await cdp.eval(`fetch(window.yoru.apiBase+'/api/update/check').then(r=>r.json())`);
  eq(r.ok, true, '更新检查接口应可用：' + JSON.stringify(r));
  eq(r.currentVersion, APP_VERSION, '当前版本');
  assert(typeof r.latestVersion === 'string' && r.latestVersion.length > 0, '应返回远端最新版本');
  eq(r.available, false, '本地版本不应接受降级更新');
});

add('state', '状态恢复：音量、模式、上次本地曲目与进度（不自动播放）', async (cdp) => {
  await cdp.eval(
    `(async()=>{const b=window.yoru.apiBase;await fetch(b+'/api/state',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({volume:0.35,mode:2,queue:['藍二乗'],lastTitle:'藍二乗',position:3})})})()`,
  );
  await cdp.eval(`window.__stateReloadMarker = 1; setTimeout(()=>location.reload(),50)`);
  await cdp.waitFor(`!window.__stateReloadMarker && document.querySelectorAll('.nav-item').length >= 7`, '状态恢复重载', 20000);
  await cdp.waitFor(`Math.abs(window.__yoru.audioInfo().volume - 0.35) < 0.001`, '恢复上次音量', 8000);
  await cdp.waitFor(`window.__yoru.playerInfo().mode === 2 && window.__yoru.playerInfo().title === '藍二乗'`, '恢复模式和上次曲目', 8000);
  await cdp.waitFor(`window.__yoru.playerInfo().current > 1`, '恢复播放进度', 8000);
  eq(await cdp.eval(`window.__yoru.audioInfo().paused`), true, '恢复上次曲目后不应自动播放');
});

/* ---------------- runner ---------------- */

async function main() {
  if (!fs.existsSync(ELECTRON)) throw new Error('找不到 Electron：' + ELECTRON);
  if (!fs.existsSync(path.join(ROOT, 'dist', 'main', 'index.js'))) throw new Error('请先 npm run build');

  const fixture = makeFixture();
  console.log(`fixture: ${fixture.root}`);
  console.log(`模式：${MODE === 'offline' ? '仅本地（跳过联网用例）' : MODE === 'online' ? '仅联网用例' : '全部'}`);

  const env = {
    ...process.env,
    YORUSHIKA_HOME: fixture.home,
    YORUSHIKA_ELECTRON_DEBUG_PORT: String(PORT),
    YORU_ELECTRON_VERBOSE: '1',
    YORU_NO_SPLASH: '1',
  };
  delete env.ELECTRON_RUN_AS_NODE;

  const child = spawn(ELECTRON, ['--no-sandbox', '.'], { cwd: ROOT, env, stdio: ['ignore', 'inherit', 'inherit'] });

  let cdp;
  const results = [];
  try {
    cdp = await Cdp.connect();
    // CDP 可能先连上正在导航的主窗口；任何模式都先等应用首屏就绪，子集用例才能独立运行。
    await cdp.waitFor(`document.querySelectorAll('.nav-item').length >= 7 && !!window.yoru && !!window.__yoru`, '应用首屏', 30000);
    for (const c of cases) {
      if (MODE === 'offline' && c.network) continue;
      if (MODE === 'online' && !c.network) continue;
      if (FILTER && !`${c.group} ${c.name}`.toLowerCase().includes(FILTER.toLowerCase())) continue;
      const t0 = Date.now();
      try {
        await c.fn(cdp);
        results.push({ ...c, ok: true });
        console.log(`  ✓ [${c.group}] ${c.name} (${Date.now() - t0}ms)`);
      } catch (e) {
        results.push({ ...c, ok: false, error: e.message });
        console.log(`  ✗ [${c.group}] ${c.name}\n      ${e.message}`);
      }
    }
  } finally {
    cdp?.close();
    child.kill();
    await sleep(600);
    try {
      child.kill('SIGKILL');
    } catch {
      /* 已退出 */
    }
  }

  const passed = results.filter((r) => r.ok).length;
  console.log(`\n${passed}/${results.length} 通过`);
  if (passed !== results.length) {
    for (const r of results.filter((x) => !x.ok)) console.log(`  - [${r.group}] ${r.name}: ${r.error}`);
    process.exit(1);
  }
  process.exit(0);
}

main().catch((e) => {
  console.error('测试运行失败：', e);
  process.exit(1);
});
