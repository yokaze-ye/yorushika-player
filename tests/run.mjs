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
import { execFileSync, spawn } from 'node:child_process';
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

/** 只结束随包的 CD MCI helper（排除执行清理命令的 PowerShell 自身）。 */
function killMciHelperProcesses() {
  execFileSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      "$self=$PID; Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'powershell.exe' -and $_.ProcessId -ne $self -and $_.CommandLine -like '*cd-mci-helper.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }",
    ],
    { stdio: 'ignore' },
  );
}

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
  // 给第一句真实的词级时间轴；后面的句子保持逐行，用来验证「缺时间就回退整行」。
  lines[0].words = [
    { t: 0.2, e: 0.4, text: '夜の' },
    { t: 0.4, e: 0.6, text: '風が' },
    { t: 0.6, e: 0.8, text: '吹く' },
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
    JSON.stringify({ ok: true, src: 'test-fixture', refDuration: 8, wordsRevision: 3, lines }),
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
    JSON.stringify({ lang: 'zh', biliSource: false, biliMode: 'mix', cdEngine: 'auto', autoUpdateCheck: true }, null, 2),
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
      wordsRevision: 3,
      wordsCheckedAt: Date.now(),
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

  /** 连接指定页面的 target（例如桌面歌词窗口），而不是默认主窗口。 */
  static async attach(urlPart, timeout = 15000) {
    const deadline = Date.now() + timeout;
    let target = null;
    while (Date.now() < deadline) {
      try {
        const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
        target = list.find((t) => t.type === 'page' && String(t.url).includes(urlPart));
        if (target) break;
      } catch {
        /* 还没起来 */
      }
      await sleep(200);
    }
    if (!target) throw new Error(`找不到页面 target：${urlPart}`);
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
  eq(about.license, 'GPL-3.0-only', '关于面板许可证');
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

add('lyrics', '逐字歌词：真实时间轴逐词填色，缺时间回退整行', async (cdp) => {
  await cdp.eval(
    `(async()=>{const y=window.__yoru;await y.playTrack('藍二乗',['藍二乗']);y.seekToTime(0.25);y.openNowPlaying();if(!y.audioInfo().paused)y.togglePlay()})()`,
  );
  await cdp.waitFor(`window.__yoru.audioInfo().paused===true`, '逐字用例暂停', 8000);
  await cdp.eval(`window.__yoru.seekToTime(0.28)`);
  await cdp.waitFor(`document.querySelectorAll('.nline.on .karaoke-line .kw').length===3`, '逐字歌词 spans');
  const first = await cdp.waitFor(
    `(()=>{const y=window.__yoru;if(!y.audioInfo().paused)return null;const t=y.audioInfo().time;if(t<0.22||t>=0.39)return null;const ks=[...document.querySelectorAll('.nline.on .karaoke-line .kw')];if(ks.length!==3)return null;const st=ks.map(e=>e.dataset.state);if(st.join(',')!=='now,pending,pending')return null;return {t,states:st,p:ks[0].style.getPropertyValue('--p'),bg:getComputedStyle(ks[0]).backgroundImage}})()`,
    '第一词正在唱',
    8000,
  );
  eq(first.states, ['now', 'pending', 'pending'], '当前词应为 now，其余待唱');
  assert(first.bg.includes('linear-gradient'), '当前词应有从左到右的填色：' + first.bg);
  assert(parseFloat(first.p) > 0 && parseFloat(first.p) < 100, '当前词填色进度应在 0..100%：' + first.p);

  const cnFirst = await cdp.waitFor(
    `(()=>{const ts=[...document.querySelectorAll('.nline.on .tr .tw')];if(ts.length!==4)return null;const st=ts.map(e=>e.dataset.state);if(st.join(',')!=='now,pending,pending,pending')return null;return {states:st,text:ts.map(e=>e.textContent).join(''),bg:getComputedStyle(ts[0]).backgroundImage,p:ts[0].style.getPropertyValue('--p')}})()`,
    '中文第一字正在逐字唱',
    8000,
  );
  eq(cnFirst.text, '夜风吹过', '中文翻译应逐字渲染');
  eq(cnFirst.states, ['now', 'pending', 'pending', 'pending'], '中文应使用同一段日语时间轴逐字高亮');
  assert(cnFirst.bg.includes('linear-gradient'), '中文当前字应有从左到右的填色：' + cnFirst.bg);
  assert(parseFloat(cnFirst.p) > 0 && parseFloat(cnFirst.p) < 100, '中文填色进度应在 0..100%：' + cnFirst.p);

  await cdp.eval(`window.__yoru.seekToTime(0.7)`);
  const later = await cdp.waitFor(
    `(()=>{const y=window.__yoru;if(!y.audioInfo().paused)return null;const t=y.audioInfo().time;if(t<0.62||t>=0.79)return null;const ks=[...document.querySelectorAll('.nline.on .karaoke-line .kw')];if(ks.length!==3)return null;const st=ks.map(e=>e.dataset.state);return st.join(',')==='done,done,now'?st:null})()`,
    '前两词唱完、第三词正在唱',
    8000,
  );
  eq(later, ['done', 'done', 'now'], '前两词应为 done，第三词应为 now');
  const cnLater = await cdp.waitFor(
    `(()=>{const ts=[...document.querySelectorAll('.nline.on .tr .tw')];if(ts.length!==4)return null;const st=ts.map(e=>e.dataset.state);return st.join(',')==='done,done,done,now'?st:null})()`,
    '中文前 3 字唱完、末字正在唱',
    8000,
  );
  eq(cnLater, ['done', 'done', 'done', 'now'], '中文应跟随同一句的进度');

  // 学习模式切回普通歌词后，同一句的逐字填色必须恢复（DOM 被 ruby 替换过）。
  await cdp.eval(`document.querySelector('.np-study').click()`);
  await cdp.waitFor(
    `document.querySelectorAll('.np-lyrics rt').length>0 && document.querySelectorAll('.nline.on .tr .tw').length===4`,
    '学习模式 ruby（中文仍逐字）',
  );
  await cdp.eval(`document.querySelector('.np-study').click()`);
  await cdp.waitFor(
    `(()=>{const ks=[...document.querySelectorAll('.nline.on .karaoke-line .kw')];return ks.length===3&&ks[0].dataset.state==='done'&&ks[1].dataset.state==='done'&&ks[2].dataset.state==='now'})()`,
    '退出学习模式后逐字填色恢复',
    8000,
  );

  await cdp.eval(`window.__yoru.seekToTime(1.0)`);
  await cdp.waitFor(
    `(()=>{const y=window.__yoru;if(!y.audioInfo().paused)return false;const t=y.audioInfo().time;const on=document.querySelector('.nline.on');return t>=0.86&&t<1.4&&!!on&&!on.querySelector('.kw')&&!on.querySelector('.tw')&&on.innerText.includes('高架下')})()`,
    '没有词级时间的下一句原句与翻译都回退为整行',
    8000,
  );
});

const centeredLyricsCase = async (cdp) => {
  await cdp.eval(
    `(async()=>{const y=window.__yoru;await y.playTrack('藍二乗',['藍二乗']);y.seekToTime(0.25);y.openNowPlaying();if(!y.audioInfo().paused)y.togglePlay()})()`,
  );
  await cdp.waitFor(
    `window.__yoru.audioInfo().paused===true && window.__yoru.audioInfo().duration>7 && window.__yoru.playerInfo().title==='藍二乗'`,
    '居中用例暂停且音频就绪',
    10000,
  );
  const measure = `(()=>{const box=document.querySelector('.np-lyrics');const on=document.querySelector('.nline.on');if(!box||!on)return null;const b=box.getBoundingClientRect(),e=on.getBoundingClientRect();return {delta:Math.abs((e.top+e.height/2)-(b.top+b.height/2)),text:on.innerText,hasLines:box.classList.contains('has-lines')}})()`;
  await cdp.eval(`window.__yoru.seekToTime(0.3)`);
  const first = await cdp.waitFor(
    `(()=>{const m=${measure};return m&&m.text.includes('夜の風が吹く')&&m.hasLines&&m.delta<14?m:null})()`,
    '第一句滚到歌词区中间',
    8000,
  ).catch(async (e) => {
    const diag = await cdp.eval(
      `(()=>{const box=document.querySelector('.np-lyrics');const on=document.querySelector('.nline.on');const open=!!document.querySelector('.nowplay.open');const b=box?.getBoundingClientRect(),n=on?.getBoundingClientRect();return {open,hasBox:!!box,hasLines:box?.className,boxH:b?.height,on:on?.innerText?.slice(0,40),delta:b&&n?Math.abs((n.top+n.height/2)-(b.top+b.height/2)):null,scroll:box?{top:box.scrollTop,max:box.scrollHeight-box.clientHeight,offsetTop:on?.offsetTop,offsetH:on?.offsetHeight,behavior:getComputedStyle(box).scrollBehavior,transform:on?getComputedStyle(on).transform:''}:null,audio:window.__yoru.audioInfo(),player:window.__yoru.playerInfo(),view:document.querySelector('.view')?.className}})()`,
    ).catch((err) => String(err));
    throw new Error(`${e.message} · ${JSON.stringify(diag)}`);
  });
  assert(first.delta < 14, '第一句应在垂直中央：' + JSON.stringify(first));
  await cdp.eval(`window.__yoru.seekToTime(1.0)`);
  const second = await cdp.waitFor(
    `(()=>{const m=${measure};return m&&m.text.includes('高架下')&&m.hasLines&&m.delta<14?m:null})()`,
    '第二句滚到歌词区中间',
    8000,
  ).catch(async (e) => {
    const diag = await cdp.eval(
      `(()=>{const box=document.querySelector('.np-lyrics');const on=document.querySelector('.nline.on');const b=box?.getBoundingClientRect(),n=on?.getBoundingClientRect();return {open:!!document.querySelector('.nowplay.open'),hasBox:!!box,on:on?.innerText?.slice(0,50),delta:b&&n?Math.abs((n.top+n.height/2)-(b.top+b.height/2)):null,scroll:box?{top:box.scrollTop,max:box.scrollHeight-box.clientHeight,idx:[...box.children].indexOf(on),offsetTop:on?.offsetTop,offsetH:on?.offsetHeight}:null,audio:window.__yoru.audioInfo(),player:window.__yoru.playerInfo()}})()`,
    ).catch((err) => String(err));
    throw new Error(`${e.message} · ${JSON.stringify(diag)}`);
  });
  assert(second.delta < 14, '第二句应在垂直中央：' + JSON.stringify(second));
};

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
  // 透明度和缩放有 .5s 过渡；等过渡完成再读，避免抓到起始帧。
  await cdp.waitFor(
    `(()=>{const el=document.querySelector('.nline.next');return el&&Number(getComputedStyle(el).opacity)>0.55})()`,
    '下一句次强调过渡完成',
  );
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

const desktopLyricsCase = async (cdp) => {
  let lyricCdp;
  try {
    await cdp.eval(`window.yoru.call('desktopLyrics.setVisible', false)`);
    await sleep(120);
    await cdp.eval(
      `(async()=>{const y=window.__yoru;await y.playTrack('藍二乗',['藍二乗','カトレア','言って。']);y.seekToTime(0.25);y.openNowPlaying();if(!y.audioInfo().paused)y.togglePlay()})()`,
    );
    await cdp.waitFor(`window.__yoru.audioInfo().paused===true && !!document.querySelector('.np-word-btn')`, '唱片页词按钮', 12000);
    await cdp.eval(`window.__yoru.seekToTime(0.28)`);
    const mark = await cdp.waitFor(
      `(()=>{const b=document.querySelector('.np-word-btn');if(!b||b.offsetParent===null)return null;return {text:b.innerText.trim(),tag:b.querySelector('svg')?'svg':'text',label:b.getAttribute('aria-label')}})()`,
      '词按钮可见',
    );
    eq(mark.text, '词', '桌面歌词按钮应只显示一个“词”字');
    eq(mark.tag, 'text', '按钮应为文字而不是图标');
    assert(!!mark.label, '按钮应有无障碍名称');
    assert(
      mark.label.includes('一次') && mark.label.includes('两次') && mark.label.includes('三次'),
      '按钮提示应说明点击一次打开/点击两次锁定/点击三次关闭：' + mark.label,
    );

    // 单击：打开桌面歌词。
    await cdp.eval(`document.querySelector('.np-word-btn').click()`);
    await cdp.waitFor(`document.querySelector('.np-word-btn').classList.contains('on')`, '词按钮激活');
    lyricCdp = await Cdp.attach('/desktop-lyrics.html');
    try {
      // 清掉浏览器存储并重载，确认初始字号来自服务端默认偏好，而不是桌面窗口的 localStorage。
      await lyricCdp.eval(
        `localStorage.removeItem('yorushika.desktopLyrics.fontSize');window.__dlFontReloadMarker=1;setTimeout(()=>location.reload(),50)`,
      );
      await lyricCdp.waitFor(
        `!window.__dlFontReloadMarker && !!window.yoru && document.querySelectorAll('.dl-current .kw').length===3 && document.querySelectorAll('#dl-tr .tw').length===4`,
        '桌面歌词清除浏览器存储后重载',
        12000,
      );
      await lyricCdp.waitFor(
        `document.querySelectorAll('.dl-current .kw').length===3 && document.querySelectorAll('#dl-tr .tw').length===4`,
        '桌面歌词日语逐字 spans 与中文逐字 spans',
      );
    } catch (e) {
      const page = await lyricCdp.eval(
        `(()=>({url:location.href,hasBridge:!!window.yoru,current:document.getElementById('dl-current')?.innerText,classes:document.getElementById('dl-current')?.innerHTML,html:document.body.innerHTML.slice(0,700)}))()`,
      ).catch((err) => String(err));
      const main = await cdp.eval(
        `(async()=>{const s=await window.yoru.call('desktopLyrics.state');return {state:s.data,audio:window.__yoru.audioInfo(),player:window.__yoru.playerInfo(),lines:document.querySelectorAll('.nline').length,on:document.querySelector('.nline.on')?.innerText||''}})()`,
      ).catch((err) => String(err));
      throw new Error(`${e.message} · 桌面=${JSON.stringify(page)} · 主窗口=${JSON.stringify(main)}`);
    }
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
    await sleep(300);
    const first = await lyricCdp.waitFor(
      `(()=>{const ks=[...document.querySelectorAll('.dl-current .kw')];const ts=[...document.querySelectorAll('#dl-tr .tw')];if(ks.length!==3||ts.length!==4||ks[0].dataset.state!=='now'||ts[0].dataset.state!=='now')return null;const dl=document.getElementById('dl');const cur=document.getElementById('dl-current');const s=getComputedStyle(cur);const d=getComputedStyle(dl);const panel=getComputedStyle(document.getElementById('dl-panel'));if(d.backgroundColor!=='rgba(0, 0, 0, 0)')return null;return {text:cur.innerText.replace(/\\s+/g,''),states:ks.map(e=>e.dataset.state),p:ks[0].style.getPropertyValue('--p'),bg:getComputedStyle(ks[0]).backgroundImage,paper:d.backgroundColor,radius:d.borderRadius,font:s.fontFamily,size:parseFloat(s.fontSize),panelOpacity:panel.opacity,appRegion:d.getPropertyValue('-webkit-app-region'),tr:document.getElementById('dl-tr').innerText.trim(),trText:ts.map(e=>e.textContent).join(''),trStates:ts.map(e=>e.dataset.state),trBg:getComputedStyle(ts[0]).backgroundImage,trP:ts[0].style.getPropertyValue('--p')}})()`,
      '桌面歌词第一词正在唱',
      8000,
    );
    eq(first.text, '夜の風が吹く', '桌面歌词应显示当前句');
    eq(first.states, ['now', 'pending', 'pending'], '桌面歌词应使用同一份真实逐字时间轴');
    assert(first.bg.includes('linear-gradient'), '桌面歌词当前词应有填色渐变：' + first.bg);
    assert(parseFloat(first.p) > 0 && parseFloat(first.p) < 100, '桌面歌词填色进度应在 0..100%：' + first.p);
    assert(first.paper === 'rgba(0, 0, 0, 0)', '桌面歌词在未悬停时应为透明：' + first.paper);
    assert(parseFloat(first.radius) >= 18, '桌面歌词应为简洁圆角小窗：' + first.radius);
    assert(first.font.includes('Mincho'), '桌面歌词应沿用衬线字体：' + first.font);
    assert(first.size >= 22 && first.size <= 52, '桌面歌词字号应在可调范围内：' + first.size);
    eq(first.size, 42, '桌面歌词首次使用的初始字号应为 42');
    const defaultFont = await lyricCdp.eval(
      `(()=>{const i=document.getElementById('dl-size');const o=document.getElementById('dl-size-val');return {input:i.value,output:o.textContent}})()`,
    );
    eq(defaultFont, { input: '42', output: '42' }, '字号滑杆与数值都应显示 42');
    const collapsedA11y = await lyricCdp.eval(
      `(()=>{const head=document.querySelector('.dl-head');const tuning=document.querySelector('.dl-tuning');const play=document.getElementById('dl-play');play.focus();return {head:getComputedStyle(head).visibility,tuning:getComputedStyle(tuning).visibility,focused:document.activeElement===play}})()`,
    );
    eq(collapsedA11y, { head: 'hidden', tuning: 'hidden', focused: false }, '面板收起时隐藏控件不应进入键盘焦点');
    assert(Number(first.panelOpacity) === 0, '控制面板默认隐藏，鼠标移入才出现');
    assert(first.appRegion !== 'drag', '桌面歌词顶层不能整块设为拖动区，否则真实鼠标悬停事件会被 Chromium 吞掉');
    eq(first.tr, '夜风吹过', '桌面歌词应显示翻译');
    eq(first.trText, '夜风吹过', '桌面歌词中文应逐字渲染');
    eq(first.trStates, ['now', 'pending', 'pending', 'pending'], '桌面歌词中文应复用日语同一段逐字时间轴');
    assert(first.trBg.includes('linear-gradient'), '桌面歌词中文当前字应有渐变填色：' + first.trBg);
    assert(parseFloat(first.trP) > 0 && parseFloat(first.trP) < 100, '桌面歌词中文填色进度应在 0..100%：' + first.trP);

    // 未锁定悬停：按参考图展开顶部控制条和细调行，包含字号/上一首/下一首/播放暂停/播放顺序/音量/锁定。
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 70 });
    const hovered = await lyricCdp.waitFor(
      `(()=>{const dl=document.getElementById('dl');const d=getComputedStyle(dl);const panel=getComputedStyle(document.getElementById('dl-panel'));const head=getComputedStyle(document.querySelector('.dl-head'));if(Number(panel.opacity)<0.95||Number(head.opacity)<0.95||!d.backgroundImage.includes('linear-gradient')||d.boxShadow==='none'||!dl.classList.contains('panel-open'))return null;const ids=['dl-prev','dl-play','dl-next','dl-study','dl-mode','dl-size','dl-volume','dl-lock','dl-close'];return {bg:d.backgroundImage,headOpacity:head.opacity,opacity:panel.opacity,panelOpen:dl.classList.contains('panel-open'),titleRegion:getComputedStyle(document.querySelector('.dl-song')).getPropertyValue('-webkit-app-region'),rootRegion:d.getPropertyValue('-webkit-app-region'),lockOpen:getComputedStyle(document.querySelector('.dl-icon-unlocked')).display,lockClosed:getComputedStyle(document.querySelector('.dl-icon-locked')).display,controls:ids.filter(id=>!!document.getElementById(id)).length,size:parseFloat(getComputedStyle(document.getElementById('dl-current')).fontSize)}})()`,
      '鼠标移入后深色玻璃面板与顶部控制条出现',
    );
    assert(hovered.bg.includes('linear-gradient'), '鼠标移入后应出现参考图的深色玻璃底：' + hovered.bg);
    assert(Number(hovered.headOpacity) >= 0.95, '顶部歌名与播放控制条应显示：' + hovered.headOpacity);
    assert(Number(hovered.opacity) >= 0.95, '鼠标移入后控制面板应可见：' + hovered.opacity);
    eq(
      await lyricCdp.eval(
        `({head:getComputedStyle(document.querySelector('.dl-head')).visibility,tuning:getComputedStyle(document.querySelector('.dl-tuning')).visibility})`,
      ),
      { head: 'visible', tuning: 'visible' },
      '鼠标移入后控制面板恢复可见并可聚焦',
    );
    assert(hovered.panelOpen, '真实鼠标移动事件应展开面板（不能只靠会被拖动区吞掉的 CSS :hover）');
    eq(hovered.rootRegion, 'no-drag', '整块面板使用自定义拖动，不依赖会吞事件的 app-region');
    eq(hovered.titleRegion, 'no-drag', '歌名区域也不使用原生 drag，交由自定义 IPC 拖动');
    eq(hovered.controls, 9, '控制面板应包含字号/上一首/下一首/平假名标注/播放暂停/播放顺序/音量/锁定/隐藏');
    assert(hovered.lockOpen !== 'none' && hovered.lockClosed === 'none', '未锁定时应显示开锁图标，闭锁图标隐藏');

    // 整块面板自定义拖动：位置应变化，但逻辑/内容宽高不能被高 DPI 取整一次次放大。
    const dragSnap = `({x:window.screenX,y:window.screenY,w:window.outerWidth,h:window.outerHeight,iw:window.innerWidth,ih:window.innerHeight,cw:document.documentElement.clientWidth,ch:document.documentElement.clientHeight})`;
    const posBefore = await lyricCdp.eval(dragSnap);
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 300, y: 120 });
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x: 300, y: 120, button: 'left', clickCount: 1 });
    let dragX = 300;
    let dragY = 120;
    for (let i = 1; i <= 8; i++) {
      dragX = 300 + i * 6;
      dragY = 120 + i * 2;
      await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: dragX, y: dragY, button: 'left', buttons: 1 });
      await sleep(30);
    }
    await sleep(250);
    const posAfter = await lyricCdp.eval(dragSnap);
    assert(posAfter.x !== posBefore.x || posAfter.y !== posBefore.y, '拖动画布应移动桌面歌词窗口：' + JSON.stringify({ posBefore, posAfter }));
    eq(
      [posAfter.iw, posAfter.ih, posAfter.cw, posAfter.ch],
      [posBefore.iw, posBefore.ih, posBefore.cw, posBefore.ch],
      '拖动桌面歌词只移动窗口，内容区与布局宽高应保持不变：' + JSON.stringify({ posBefore, posAfter }),
    );
    assert(
      posAfter.w - posBefore.w <= 1 && posAfter.h - posBefore.h <= 1,
      '拖动不应让外框随每次移动累积变大（激活时最多允许 1px 系统边框）：' + JSON.stringify({ posBefore, posAfter }),
    );
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: dragX, y: dragY, button: 'left', clickCount: 1 });
    await sleep(120);

    // 字号：从默认 42 调到 44，实际改变歌词大小，并写入服务端偏好（随机端口下仍可跨启动保留）。
    await lyricCdp.eval(
      `(()=>{const i=document.getElementById('dl-size');i.value='44';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    const fontChanged = await lyricCdp.waitFor(
      `(()=>{const s=parseFloat(getComputedStyle(document.getElementById('dl-current')).fontSize);const v=document.getElementById('dl-size-val').textContent;return Math.abs(s-44)<0.1&&v==='44'?{s,v}:null})()`,
      '控制面板调大歌词字号并记住',
      5000,
    );
    eq([fontChanged.s, fontChanged.v], [44, '44'], '字号调节生效');
    await cdp.waitFor(
      `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.desktopLyricsFontSize===44)`,
      '字号 44 写入服务端偏好',
      5000,
    );
    await lyricCdp.eval(
      `localStorage.clear();window.__dlFontPersistReloadMarker=1;setTimeout(()=>location.reload(),50)`,
    );
    await lyricCdp.waitFor(
      `!window.__dlFontPersistReloadMarker && !!window.yoru && document.querySelectorAll('.dl-current .kw').length===3 && Math.abs(parseFloat(getComputedStyle(document.getElementById('dl-current')).fontSize)-44)<0.1`,
      '清除浏览器存储并重载后仍从服务端恢复 44 号字',
      12000,
    );

    // 音量：滑杆同步到主播放器（状态仍只在主渲染层持有一份）。
    await lyricCdp.eval(
      `(()=>{const i=document.getElementById('dl-volume');i.value='62';i.dispatchEvent(new Event('input',{bubbles:true}));i.dispatchEvent(new Event('change',{bubbles:true}))})()`,
    );
    const volumeChanged = await cdp.waitFor(
      `Math.abs(window.__yoru.playerInfo().volume-0.62)<0.011?window.__yoru.playerInfo().volume:null`,
      '控制面板调节主音量',
      5000,
    );
    assert(Math.abs(volumeChanged - 0.62) < 0.011, '桌面面板音量应写入主播放器：' + volumeChanged);
    await lyricCdp.waitFor(
      `document.getElementById('dl-volume').value==='62' && document.getElementById('dl-volume-val').textContent==='62%'`,
      '音量滑杆回显',
      5000,
    );

    // 播放 / 暂停。
    await lyricCdp.eval(`document.getElementById('dl-play').click()`);
    await cdp.waitFor(
      `window.__yoru.playerInfo().playing===true && window.__yoru.audioInfo().paused===false`,
      '控制面板播放',
      8000,
    );
    await lyricCdp.waitFor(
      `document.getElementById('dl-play').classList.contains('is-playing') && document.getElementById('dl-play').title==='暂停'`,
      '播放按钮变为暂停',
      5000,
    );
    await lyricCdp.eval(`document.getElementById('dl-play').click()`);
    await cdp.waitFor(
      `window.__yoru.playerInfo().playing===false && window.__yoru.audioInfo().paused===true`,
      '控制面板暂停',
      8000,
    );
    await lyricCdp.waitFor(
      `!document.getElementById('dl-play').classList.contains('is-playing') && document.getElementById('dl-play').title==='播放'`,
      '暂停按钮恢复为播放',
      5000,
    );

    // 下一首 / 上一首。
    await lyricCdp.eval(`document.getElementById('dl-next').click()`);
    await cdp.waitFor(
      `window.__yoru.playerInfo().title==='カトレア' && window.__yoru.playerInfo().playing===true`,
      '控制面板下一首',
      12000,
    );
    await lyricCdp.eval(`document.getElementById('dl-prev').click()`);
    await cdp.waitFor(
      `window.__yoru.playerInfo().title==='藍二乗' && window.__yoru.playerInfo().playing===true`,
      '控制面板上一首',
      12000,
    );
    await cdp.eval(`(()=>{const y=window.__yoru;if(!y.audioInfo().paused)y.togglePlay()})()`);
    await cdp.waitFor(`window.__yoru.audioInfo().paused===true`, '切回《藍二乗》后暂停', 8000);
    await cdp.eval(`window.__yoru.seekToTime(0.28)`);
    await lyricCdp.waitFor(`document.querySelectorAll('.dl-current .kw').length===3`, '切歌后重新显示逐字歌词', 8000);

    // 播放顺序：顺序 / 随机 / 单曲循环，并同步按钮文字。
    const modeBefore = await cdp.eval(`window.__yoru.playerInfo().mode`);
    const modeAfter = (modeBefore + 1) % 3;
    const modeNames = ['顺序播放', '随机播放', '单曲循环'];
    await lyricCdp.eval(`document.getElementById('dl-mode').click()`);
    await cdp.waitFor(`window.__yoru.playerInfo().mode===${modeAfter}`, '控制面板切换播放顺序', 5000);
    await lyricCdp.waitFor(
      `document.getElementById('dl-mode-label').textContent===${JSON.stringify(modeNames[modeAfter])}`,
      '播放顺序按钮显示新模式',
      5000,
    );

    // 平假名标注：唱片页开着学习模式时桌面歌词也显示 ruby；桌面按钮可反向切换唱片页。
    const studyBefore = await cdp.eval(`document.querySelector('.np-study').classList.contains('on')`);
    await lyricCdp.eval(`document.getElementById('dl-study').click()`);
    await cdp.waitFor(
      `document.querySelector('.np-study').classList.contains('on') === ${!studyBefore}`,
      '桌面平假名按钮同步唱片页学习模式',
      8000,
    );
    await lyricCdp.waitFor(
      `document.getElementById('dl-study').classList.contains('is-active') === ${!studyBefore}`,
      '桌面平假名按钮激活状态',
      8000,
    );
    if (!studyBefore) {
      await lyricCdp.waitFor(
        `document.querySelectorAll('.dl-current rt').length>0 && document.querySelectorAll('.dl-current .kw[data-state]').length>0 && document.querySelector('.dl-study').classList.contains('is-active')`,
        '桌面歌词显示平假名标注且仍逐字填色',
        8000,
      );
      await cdp.waitFor(
        `document.querySelectorAll('.nline.on .orig .kw[data-state]').length>0 && document.querySelector('.np-study').classList.contains('on')`,
        '唱片页平假名模式也保持逐字填色',
        8000,
      );
    }
    await lyricCdp.eval(`document.getElementById('dl-study').click()`);
    await cdp.waitFor(
      `document.querySelector('.np-study').classList.contains('on') === ${studyBefore}`,
      '桌面平假名按钮切回唱片页状态',
      8000,
    );
    await lyricCdp.waitFor(
      `document.getElementById('dl-study').classList.contains('is-active') === ${studyBefore}`,
      '桌面平假名按钮恢复未激活',
      8000,
    );
    if (!studyBefore) {
      await lyricCdp.waitFor(`document.querySelectorAll('.dl-current .kw').length===3`, '退出平假名后恢复逐字', 8000);
    }

    // 鼠标移走后必须收起面板，即使刚才点过按钮仍保留焦点。
    await lyricCdp.eval(`document.getElementById('dl-mode').focus()`);
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 2, y: 2 });
    await lyricCdp.waitFor(
      `!document.getElementById('dl').classList.contains('panel-open') && Number(getComputedStyle(document.getElementById('dl-panel')).opacity)<0.05`,
      '鼠标移开后控制面板收起（即使按钮仍有焦点）',
      5000,
    );

    // 面板里的锁定：锁定后保持歌词、透明且鼠标穿透，面板无法再调出。
    await lyricCdp.eval(`document.getElementById('dl-lock').click()`);
    const locked = await cdp.waitFor(
      `(async()=>{const r=await window.yoru.call('desktopLyrics.state');return r.ok&&r.data.visible&&r.data.locked?r.data:null})()`,
      '面板锁定桌面歌词',
      8000,
    );
    eq([locked.visible, locked.locked], [true, true], '面板锁定后的主进程状态');
    await lyricCdp.waitFor(
      `document.getElementById('dl').classList.contains('locked') && getComputedStyle(document.getElementById('dl-panel')).display==='none'`,
      '面板锁定后隐藏控制面板',
    );
    await cdp.waitFor(`document.querySelector('.np-word-btn').classList.contains('locked')`, '主窗口按钮显示锁定');
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 70 });
    await sleep(350);
    const lockedView = await lyricCdp.eval(
      `(()=>{const d=getComputedStyle(document.getElementById('dl'));const p=getComputedStyle(document.getElementById('dl-panel'));return {panelDisplay:p.display,panelOpacity:p.opacity,paper:d.backgroundColor,kw:document.querySelectorAll('.dl-current .kw').length,font:parseFloat(getComputedStyle(document.getElementById('dl-current')).fontSize),animation:getComputedStyle(document.querySelector('.dl-body')).animationName}})()`,
    );
    eq(lockedView.panelDisplay, 'none', '锁定后再次悬停也不能调出面板');
    eq(Number(lockedView.panelOpacity), 0, '锁定后控制面板保持不可见');
    assert(lockedView.kw === 3, '锁定后的固定歌词模块仍在');
    assert(lockedView.paper === 'rgba(0, 0, 0, 0)', '锁定后保持透明歌词：' + lockedView.paper);
    assert(lockedView.font === 44, '锁定后沿用所调字号：' + lockedView.font);
    assert(lockedView.animation.includes('dl-lock-settle'), '锁定应用时应播放收敛动效：' + lockedView.animation);

    // 设置页/快捷键共用解锁通道恢复后，面板仍可再次悬停调出。
    const unlocked = await cdp.eval(`window.yoru.call('desktopLyrics.setLocked', false).then(r=>r.data)`);
    eq([unlocked.visible, unlocked.locked], [true, false], '解锁状态');
    await lyricCdp.waitFor(`!document.getElementById('dl').classList.contains('locked')`, '桌面歌词解锁');
    await lyricCdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 200, y: 70 });
    await lyricCdp.waitFor(
      `Number(getComputedStyle(document.getElementById('dl-panel')).opacity)>=0.95`,
      '解锁后悬停控制面板恢复',
      5000,
    );

    // 桌面歌词的显示/锁定都在主按钮和控制条上；设置页里的整行桌面歌词入口全部移除。
    await cdp.eval(`document.querySelector('.gear').click()`);
    await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '设置面板');
    const prefRows = await cdp.eval(
      `(()=>{const rows=[...document.querySelectorAll('.desktop-lyrics-pref')];return {count:rows.length,heads:rows.map(r=>r.querySelector('b')?.textContent.trim()||''),text:rows.map(r=>r.innerText)}})()`,
    );
    eq(prefRows.count, 0, '设置页不应再出现桌面歌词显示开关/锁定行');
    eq(prefRows.heads, [], '设置页不再有“桌面歌词”或“锁定桌面歌词”行');
    await cdp.eval(`document.querySelector('.settings .ctl').click()`);
    await sleep(200);

    // 累计点击：先回到隐藏态；三次点击之间刻意间隔超过旧的 700ms 窗口，仍应依次打开→锁定→关闭。
    await cdp.eval(`window.yoru.call('desktopLyrics.setVisible', false)`);
    await cdp.waitFor(`!document.querySelector('.np-word-btn').classList.contains('on')`, '重置桌面歌词为隐藏态', 5000);
    await lyricCdp.waitFor(`!document.getElementById('dl').classList.contains('locked')`, '重置为未锁定');
    await sleep(900);
    await cdp.eval(`document.querySelector('.np-word-btn').click()`);
    const click1 = await cdp.waitFor(
      `(async()=>{const r=await window.yoru.call('desktopLyrics.state');return r.ok&&r.data.visible&&!r.data.locked?r.data:null})()`,
      '累计第 1 次点击：打开桌面歌词',
      8000,
    );
    eq([click1.visible, click1.locked], [true, false], '第一次点击只打开');
    await cdp.waitFor(`!!document.querySelector('.np-word-btn .np-word-lock') === false`, '第一次点击不显示锁标');
    await sleep(900);
    await cdp.eval(`document.querySelector('.np-word-btn').click()`);
    const click2 = await cdp.waitFor(
      `(async()=>{const r=await window.yoru.call('desktopLyrics.state');return r.ok&&r.data.visible&&r.data.locked?r.data:null})()`,
      '累计第 2 次点击（超过 700ms 后）：锁定桌面歌词',
      8000,
    );
    eq([click2.visible, click2.locked], [true, true], '第二次点击锁定');
    await cdp.waitFor(`!!document.querySelector('.np-word-btn .np-word-lock')`, '第二次点击后词按钮出现锁标', 5000);
    await lyricCdp.waitFor(`document.getElementById('dl').classList.contains('locked')`, '桌面歌词进入锁定样式');
    await sleep(900);
    await cdp.eval(`document.querySelector('.np-word-btn').click()`);
    await cdp.waitFor(`!document.querySelector('.np-word-btn').classList.contains('on')`, '累计第 3 次点击（超过 700ms 后）：关闭桌面歌词', 10000);
    await cdp.waitFor(`!document.querySelector('.np-word-btn .np-word-lock')`, '关闭后锁标收起');
    const hidden = await cdp.eval(`window.yoru.call('desktopLyrics.state').then(r=>r.data)`);
    eq([hidden.visible, hidden.locked], [false, false], '隐藏后的状态');
  } finally {
    await cdp.eval(`window.yoru.call('desktopLyrics.setVisible', false)`).catch(() => {});
    lyricCdp?.close();
  }
};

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
  const sakuraStartedAt = Date.now();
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
  // 8 秒时花瓣还在飘（不硬切）；按彩蛋实际触发起计时，避免等待标题栏变色把检查推迟到清理之后。
  await sleep(Math.max(0, 7800 - (Date.now() - sakuraStartedAt)));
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

add('cd', 'CD：检测光驱 / 轨道列表；有盘时抓最短轨并用自动模式（优先 MCI）播放', async (cdp) => {
  await cdp.waitFor(`document.querySelectorAll('.nav-item').length >= 7`, '导航渲染');
  await cdp.eval(`[...document.querySelectorAll('.nav-item')].find(b=>b.innerText.trim()==='CD').click()`);
  await cdp.waitFor(`!!document.querySelector('.cd-page')`, 'CD 页面');
  await cdp.waitFor(`!!document.querySelector('.cd-info, .cd-empty')`, 'CD 状态', 25000);
  eq(
    await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="auto"] .cd-engine-rec')?.innerText || ''`),
    '推荐',
    '自动按钮旁边应有推荐小字',
  );
  const legacyPrefs = await cdp.eval(`fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json())`);
  eq(legacyPrefs.cdEngine, 'auto', '夹具默认的 CD 播放方式应为自动');
  eq(legacyPrefs.cdEngineManual, false, '用户未手动切换时不算手动选择');
  eq(
    await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="auto"]')?.classList.contains('active') || false`),
    true,
    '首次打开发版应默认选中自动模式',
  );
  eq(
    await cdp.eval(`document.querySelectorAll('.cd-engine-btn').length`),
    4,
    '播放方式提供自动、MCI、libcdio 缓冲流、抓轨 WAV 四个按钮',
  );
  eq(await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="mci"]') !== null`), true, '提供手动 MCI 按钮');
  eq(await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="stream"]') !== null`), true, '提供手动缓冲流式按钮');
  for (const engine of ['mci', 'stream']) {
    await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="${engine}"]').click()`);
    await cdp.waitFor(`localStorage.getItem('yorushika.cdEngine') === '${engine}'`, `记住 ${engine} 播放方式`, 5000);
    await cdp.waitFor(
      `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.cdEngine==='${engine}'&&p.cdEngineManual===true)`,
      `${engine} 偏好写入服务端并标记为手动选择`,
      5000,
    );
    eq(
      await cdp.eval(`[...document.querySelectorAll('.cd-engine-btn.active')].map(b=>b.dataset.engine)`),
      [engine],
      `手动 ${engine} 按钮应处于选中状态`,
    );
  }
  await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="auto"]').click()`);
  await cdp.waitFor(
    `localStorage.getItem('yorushika.cdEngine') === 'auto'`,
    '切回自动播放方式',
    5000,
  );
  const st = await cdp.eval(`(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/cd/status').then(r=>r.json())})()`);
  assert(st && st.ok === true, 'CD 状态接口应返回 ok：' + JSON.stringify(st).slice(0, 200));
  if (!st.disc) {
    const streamIdle = await cdp.eval(
      `(async()=>{const b=window.yoru.apiBase;const s=await fetch(b+'/api/cd/stream/status').then(r=>r.json());const code=await fetch(b+'/api/cd-stream?id=missing').then(r=>r.status);return {s,code}})()`,
    );
    eq(streamIdle.s.ok, true, '无光盘时 CD 流状态接口应可用');
    eq(streamIdle.s.open, false, '无光盘时不应存在 CD 流会话');
    eq(streamIdle.code, 404, '不存在的 CD 流会话应返回 404');
    const openNoDisc = await cdp.eval(
      `(async()=>{const b=window.yoru.apiBase;return await fetch(b+'/api/cd/stream/open',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({discId:'',track:1})}).then(r=>r.json())})()`,
    );
    eq(openNoDisc.ok, false, '无光盘时打开 CD 流会话应明确失败而不是抛出未处理异常');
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
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMode === true && window.__yoru.playerInfo().cdMci === true`,
    'CD 自动模式优先由 MCI 起播',
    30000,
  );
  await cdp.waitFor(`window.__yoru.playerInfo().current > 0.2 && window.__yoru.playerInfo().playing === true`, 'MCI 播放进度', 20000);
  const inf = await cdp.eval(`window.__yoru.playerInfo()`);
  eq(inf.contextLength, st.disc.tracks.length, 'CD 应把整张盘装进播放上下文');
  eq(inf.qi, st.disc.tracks.findIndex((x) => x.track === shortest.track), '当前索引应指向点到的那轨');
  if (rec.kind === 'album') {
    eq(await cdp.eval(`document.querySelector('.p-title')?.innerText || ''`), shortest.title, '播放条应显示 CD 识别出的真实曲名');
  }
  assert(
    inf.duration > shortest.duration - 2 && inf.duration < shortest.duration + 2,
    'CD 自动模式时长应匹配 TOC：' + JSON.stringify({ d: inf.duration, want: shortest.duration }),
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
  // MCI 暂停改为「记录位置 + stop」：从点击到界面暂停的耗时必须接近即时，
  // 不要再走本机要 0.4–1.1 秒的硬件 pause。
  const pauseProbe = await cdp.eval(`(async()=>{
    const t0=performance.now();
    window.__yoru.togglePlay();
    let info=window.__yoru.playerInfo();
    while((info.mciBusy || info.playing) && performance.now()-t0<3000){
      await new Promise(r=>setTimeout(r,10));
      info=window.__yoru.playerInfo();
    }
    const ms=performance.now()-t0;
    const status=await fetch(window.yoru.apiBase+'/api/cd/mci/status').then(r=>r.json());
    return {ms:Math.round(ms),playing:info.playing,current:info.current,status};
  })()`);
  console.log('  MCI pause probe:', JSON.stringify({ ms: pauseProbe.ms, paused: pauseProbe.status.paused, playing: pauseProbe.status.playing, positionMs: pauseProbe.status.positionMs }));
  eq(pauseProbe.playing, false, 'MCI 暂停后播放器状态应立即变为暂停');
  eq(pauseProbe.status.paused, true, 'MCI 后端应记录暂停状态');
  eq(pauseProbe.status.playing, false, 'MCI 后端应已停止发声');
  assert(pauseProbe.ms < 250, `MCI 暂停应接近即时，实际 ${pauseProbe.ms}ms`);
  const pausedAt = Number(pauseProbe.current);
  assert(pausedAt > 0.1, '暂停前应有有效播放位置：' + pausedAt);
  await sleep(700);
  const stillPaused = Number(await cdp.eval(`window.__yoru.playerInfo().current`));
  assert(Math.abs(stillPaused - pausedAt) < 0.15, `暂停位置不应漂移：暂停=${pausedAt}，700ms后=${stillPaused}`);
  const resumeProbe = await cdp.eval(`(async()=>{
    const t0=performance.now();
    window.__yoru.togglePlay();
    let info=window.__yoru.playerInfo();
    while((info.mciBusy || !info.playing) && performance.now()-t0<8000){
      await new Promise(r=>setTimeout(r,10));
      info=window.__yoru.playerInfo();
    }
    return {ms:Math.round(performance.now()-t0),playing:info.playing,current:info.current};
  })()`);
  console.log('  MCI resume probe:', JSON.stringify(resumeProbe));
  eq(resumeProbe.playing, true, 'MCI 恢复后应重新播放');
  assert(
    resumeProbe.current >= pausedAt - 0.2 && resumeProbe.current <= pausedAt + 1.2,
    `恢复点应接续暂停点：暂停=${pausedAt}，恢复后=${resumeProbe.current}`,
  );
  await cdp.waitFor(
    `window.__yoru.playerInfo().current > ${pausedAt + 0.15} && window.__yoru.playerInfo().playing === true`,
    'MCI 恢复后进度继续前进',
    12000,
  );
  // 快速连点：目标状态合并，第一次 pause 之后必须跟上最新意图的 resume，不能永久停在错误状态。
  await cdp.eval(`window.__yoru.togglePlay();window.__yoru.togglePlay()`);
  await cdp.waitFor(
    `(async()=>{const s=await fetch(window.yoru.apiBase+'/api/cd/mci/status').then(r=>r.json());return s.playing===true&&window.__yoru.playerInfo().current>${pausedAt + 0.15}?true:false})()`,
    'MCI 快速双击后仍实际播放',
    12000,
  );
  await cdp.eval(`window.__yoru.seekToTime(5)`);
  await cdp.waitFor(`window.__yoru.playerInfo().current > 4 && window.__yoru.playerInfo().current < 8`, 'MCI 进度跳转', 20000);
  const d2 = Number(await cdp.eval(`window.__yoru.playerInfo().duration`));
  await cdp.eval(`window.__yoru.seekToTime(${Math.max(0, d2 - 4)})`);
  await cdp.waitFor(`window.__yoru.playerInfo().qi === ${(nextIdx + 1) % st.disc.tracks.length}`, 'CD 播完自动下一轨', 25000);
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
  // 手动切换 CD 播放方式：自动（优先 MCI）→ 已抓轨 WAV → 自动
  await cdp.eval(`document.querySelector('.cd-track[data-track="${shortest.track}"] .cd-name').click()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === true && window.__yoru.playerInfo().current > 0.2 && window.__yoru.playerInfo().playing === true`,
    '回到自动模式的 MCI 播放',
    25000,
  );
  await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="wav"]').click()`);
  await cdp.waitFor(`localStorage.getItem('yorushika.cdEngine') === 'wav'`, '记住 WAV 播放方式', 5000);
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.cdEngine==='wav')`,
    'WAV 偏好写入服务端',
    5000,
  );
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.cdEngineManual===true)`,
    'WAV 偏好标记为手动选择',
    5000,
  );
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === false && String(window.__yoru.audioInfo().src).includes('/api/cd-audio')`,
    '切换到已抓轨 WAV 播放',
    15000,
  );
  await cdp.waitFor(`window.__yoru.audioInfo().time > 0.2`, 'WAV 播放进度', 12000);
  await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="auto"]').click()`);
  await cdp.waitFor(`localStorage.getItem('yorushika.cdEngine') === 'auto'`, '切回自动播放方式', 5000);
  await cdp.waitFor(
    `fetch(window.yoru.apiBase+'/api/prefs').then(r=>r.json()).then(p=>p.cdEngine==='auto'&&p.cdEngineManual===true)`,
    '自动偏好写入服务端',
    5000,
  );
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === true && window.__yoru.playerInfo().current > 0.2 && window.__yoru.playerInfo().playing === true`,
    '从 WAV 切回自动模式并重新由 MCI 播放',
    25000,
  );
  // 高并发竞态：MCI 起播还在途中就切本地歌曲；旧请求不能在新歌开始后继续驱动光驱。
  await cdp.eval(`document.querySelector('.cd-track[data-track="${shortest.track}"] .cd-name').click()`);
  await cdp.waitFor(`window.__yoru.playerInfo().cdMode === true && window.__yoru.playerInfo().loading === true`, 'CD 重新进入慢起播', 5000);
  await sleep(50);
  await cdp.eval(`(async()=>{await window.__yoru.playTrack('藍二乗')})()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().title === '藍二乗' && window.__yoru.playerInfo().cdMode === false && window.__yoru.playerInfo().playing === true && window.__yoru.playerInfo().current > 0.25`,
    'MCI 在途时切到本地歌曲',
    25000,
  );
  await sleep(350);
  const raceState = await cdp.eval(
    `(async()=>{const s=await fetch(window.yoru.apiBase+'/api/cd/mci/status').then(r=>r.json());return {s,info:window.__yoru.playerInfo(),audio:window.__yoru.audioInfo()}})()`,
  );
  eq(raceState.s.playing, false, '切本地歌后迟到的 MCI 请求不能继续播放光驱');
  eq(raceState.info.cdMci, false, '切本地歌后播放器不应标记为 MCI 播放');
  assert(raceState.info.title === '藍二乗' && raceState.audio.paused === false, '本地歌应继续正常播放：' + JSON.stringify(raceState.info));
  // MCI helper 在播放中意外退出：轮询应发现并自动回退缓冲流，不能保留假“播放中”。
  await cdp.eval(`document.querySelector('.cd-track[data-track="${shortest.track}"] .cd-name').click()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === true && window.__yoru.playerInfo().playing === true && window.__yoru.playerInfo().current > 0.2`,
    '再次进入 MCI 播放以测试中途退出',
    25000,
  );
  killMciHelperProcesses();
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === false && window.__yoru.playerInfo().playing === true && window.__yoru.playerInfo().current > 0.2 && String(window.__yoru.audioInfo().src).includes('/api/cd-stream?id=')`,
    'MCI helper 中途退出后自动回退缓冲流',
    30000,
  );
  // 暂停中 helper 退出：保持暂停，不能擅自从头出声；下一次用户点播放时再自动装载缓冲流。
  await cdp.eval(`document.querySelector('.cd-engine-btn[data-engine="auto"]').click()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === true && window.__yoru.playerInfo().playing === true && window.__yoru.playerInfo().current > 0.2`,
    '再次点自动后重试 MCI 成功',
    25000,
  );
  await cdp.eval(`window.__yoru.togglePlay()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().mciBusy === false && window.__yoru.playerInfo().playing === false`,
    '暂停到 MCI 后端完成',
    5000,
  );
  killMciHelperProcesses();
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === false && window.__yoru.playerInfo().playing === false && window.__yoru.audioInfo().paused === true`,
    '暂停中 MCI helper 退出后保持暂停',
    10000,
  );
  await sleep(800);
  const pausedAfterCrash = await cdp.eval(`({info:window.__yoru.playerInfo(),audio:window.__yoru.audioInfo()})`);
  eq(pausedAfterCrash.info.playing, false, '暂停中 helper 退出后不能自动开始播放');
  eq(pausedAfterCrash.audio.paused, true, '暂停中 helper 退出后音频元素也必须保持暂停');
  await cdp.eval(`window.__yoru.togglePlay()`);
  await cdp.waitFor(
    `window.__yoru.playerInfo().cdMci === false && window.__yoru.playerInfo().playing === true && window.__yoru.playerInfo().current > 0.2 && String(window.__yoru.audioInfo().src).includes('/api/cd-stream?id=')`,
    '暂停态回退后下一次点播放自动装载缓冲流',
    30000,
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
  assert(details.includes('GPL-3.0-only') && details.includes('许可证'), '展开后应显示许可证：' + details.slice(0, 80));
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

// 桌面歌词用例放在最后：它会把播放停在逐字句上，不干扰前面依赖连续播放状态的歌词/彩蛋用例。
add('lyrics', '歌词：正在播放的每一句始终保持在歌词区垂直居中', centeredLyricsCase);
add('lyrics', '桌面歌词：词按钮连点 1/2/3、中文逐字、悬停控制面板与锁定', desktopLyricsCase);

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
