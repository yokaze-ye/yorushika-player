/**
 * Linux 1.2.1 包的冒烟测试（生产构建，不依赖 __yoru 调试钩子）。
 *
 * Windows 主机上通过 WSL2 Ubuntu + WSLg 运行 Linux 包：
 *   node tests/linux-smoke.mjs
 * Linux 主机上可直接运行（需要有桌面会话；CI 可用 xvfb-run）：
 *   node tests/linux-smoke.mjs --native
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version;
const PORT = Number(process.env.YORU_LINUX_TEST_PORT || 9777);
const DISTRO = process.env.YORU_WSL_DISTRO || 'Ubuntu';
const WSL_TMP = '/tmp/yorushika-linux-test';
const WSL_HOME = WSL_TMP + '/home';
const TAR_NAME = `yorushika-player-${VERSION}-linux-x64.tar.gz`;
const TAR_PATH = path.join(ROOT, 'release', TAR_NAME);
const WSL_APP_FROM_TAR = `${WSL_TMP}/extract/yorushika-player-${VERSION}-linux-x64`;
const IS_WIN = process.platform === 'win32';
const NATIVE = process.argv.includes('--native') || process.env.YORU_LINUX_NATIVE === '1' || !IS_WIN;
const FIXTURE_ROOT = NATIVE ? WSL_TMP : `\\\\wsl.localhost\\${DISTRO}\\tmp\\yorushika-linux-test`;
const SLEEP = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const eq = (actual, expected, msg) => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    throw new Error(`${msg}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
};
const assert = (cond, msg) => {
  if (!cond) throw new Error(msg || '断言失败');
};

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

function prepareFixture() {
  fs.rmSync(FIXTURE_ROOT, { recursive: true, force: true });
  const home = path.join(FIXTURE_ROOT, 'home');
  const dataDir = path.join(home, 'data');
  const music = path.join(FIXTURE_ROOT, 'music');
  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(music, { recursive: true });

  for (const [title, seconds] of [['藍二乗', 8], ['カトレア', 8], ['言って。', 8], ['春泥棒', 240]]) {
    writeSilentWav(path.join(music, `${title} - ヨルシカ.wav`), seconds);
  }
  fs.writeFileSync(path.join(dataDir, 'folder.txt'), `${WSL_TMP}/music`, 'utf8');
  fs.writeFileSync(
    path.join(dataDir, 'prefs.json'),
    JSON.stringify({ lang: 'zh', biliSource: false, biliMode: 'mix', cdEngine: 'mci', autoUpdateCheck: true }, null, 2),
    'utf8',
  );
  fs.mkdirSync(path.join(dataDir, 'lyrics'), { recursive: true });
  fs.writeFileSync(
    path.join(dataDir, 'lyrics', '藍二乗.json'),
    JSON.stringify({
      ok: true,
      src: 'linux-test-fixture',
      refDuration: 8,
      lines: [
        { t: 0.2, x: '夜の風が吹く', tx: '夜风吹过' },
        { t: 0.9, x: '高架下、この詩を歌う', tx: '高架桥下，唱起这首诗' },
        { t: 3.0, x: '静かな海を歩く', tx: '走过安静的海边' },
        { t: 5.0, x: '青い空を見上げる', tx: '仰望蓝天' },
      ],
    }),
    'utf8',
  );
}

function shellQuote(value) {
  return "'" + value.replaceAll("'", "'\\''") + "'";
}

function windowsPathToWsl(pathValue) {
  const drive = pathValue[0].toLowerCase();
  return `/mnt/${drive}/` + pathValue.slice(3).replaceAll('\\', '/');
}

function runWsl(command) {
  const result = spawnSync('wsl.exe', ['-d', DISTRO, '--', 'bash', '-lc', command], { stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error('WSL 命令失败：' + command);
}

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
    const deadline = Date.now() + 45000;
    let target = null;
    while (Date.now() < deadline) {
      try {
        const list = await fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json());
        target = list.find((item) => item.type === 'page' && !item.url.includes('splash.html'));
        if (target) break;
      } catch {
        /* 还没起来 */
      }
      await SLEEP(300);
    }
    if (!target) throw new Error('Linux 版 Electron 的 CDP 没有就绪（45s）');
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
      SLEEP(timeout).then(() => {
        throw new Error('CDP eval 超时：' + expression.slice(0, 80));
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
      await SLEEP(150);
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

async function main() {
  const unpacked = path.join(ROOT, 'release', 'linux-unpacked', 'yorushika-player');
  if (NATIVE && !fs.existsSync(TAR_PATH) && !fs.existsSync(unpacked)) throw new Error('找不到 Linux tar.gz 或 release/linux-unpacked：请先构建 Linux 包');
  if (!NATIVE && !fs.existsSync(unpacked)) throw new Error('找不到 release/linux-unpacked：请先构建 Linux 包');
  if (!NATIVE) runWsl(`rm -rf ${WSL_TMP} && mkdir -p ${WSL_TMP}`);
  else fs.mkdirSync(WSL_TMP, { recursive: true });
  prepareFixture();

  let appDir;
  if (!NATIVE && fs.existsSync(TAR_PATH)) {
    // 优先测试实际发布的 tar.gz，而不是仅测未压缩目录。
    runWsl(`mkdir -p ${WSL_TMP}/extract && tar -xzf ${shellQuote(windowsPathToWsl(TAR_PATH))} -C ${WSL_TMP}/extract`);
    appDir = WSL_APP_FROM_TAR;
    console.log('使用实际 Linux tar.gz 解压后的应用进行测试');
  } else if (!NATIVE) {
    const src = windowsPathToWsl(path.join(ROOT, 'release', 'linux-unpacked'));
    runWsl(`cp -a ${shellQuote(src)} ${WSL_TMP}/app`);
    appDir = WSL_TMP + '/app';
  } else if (NATIVE && fs.existsSync(TAR_PATH)) {
    // 原生 Linux / GitHub Actions：优先测试实际发布的 tar.gz 解压产物。
    const extractDir = path.join(WSL_TMP, 'extract');
    fs.mkdirSync(extractDir, { recursive: true });
    const tar = spawnSync('tar', ['-xzf', TAR_PATH, '-C', extractDir], { stdio: 'inherit' });
    if (tar.error) throw tar.error;
    if (tar.status !== 0) throw new Error('解压 Linux tar.gz 失败');
    const expected = path.join(extractDir, `yorushika-player-${VERSION}-linux-x64`);
    const dirs = fs.readdirSync(extractDir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => path.join(extractDir, e.name));
    appDir = fs.existsSync(expected) ? expected : dirs[0];
    if (!appDir || !fs.existsSync(path.join(appDir, 'start-yorushika.sh'))) throw new Error('tar.gz 解压后找不到 start-yorushika.sh');
    const launcher = path.join(appDir, 'start-yorushika.sh');
    if ((fs.statSync(launcher).mode & 0o111) === 0) fs.chmodSync(launcher, 0o755);
    console.log('使用实际 Linux tar.gz 解压后的应用进行测试（原生模式）');
  } else {
    appDir = path.join(ROOT, 'release', 'linux-unpacked');
  }

  const env = {
    ...process.env,
    YORUSHIKA_HOME: WSL_HOME,
    YORUSHIKA_ELECTRON_DEBUG_PORT: String(PORT),
    YORU_NO_SPLASH: '1',
    YORU_ELECTRON_VERBOSE: '1',
  };
  delete env.ELECTRON_RUN_AS_NODE;
  let child;
  if (NATIVE) {
    const launcher = path.join(appDir, 'start-yorushika.sh');
    if ((fs.statSync(launcher).mode & 0o111) === 0) fs.chmodSync(launcher, 0o755);
    child = spawn(launcher, [], { cwd: appDir, env, stdio: 'inherit' });
  } else {
    const command =
      `cd ${shellQuote(appDir)} && ` +
      `YORUSHIKA_HOME=${shellQuote(WSL_HOME)} YORUSHIKA_ELECTRON_DEBUG_PORT=${PORT} YORU_NO_SPLASH=1 YORU_ELECTRON_VERBOSE=1 ` +
      './start-yorushika.sh';
    child = spawn('wsl.exe', ['-d', DISTRO, '--', 'bash', '-lc', command], { stdio: 'inherit' });
  }

  let cdp;
  try {
    cdp = await Cdp.connect();
    await cdp.waitFor(
      `document.querySelectorAll('.nav-item').length === 6 && !!window.yoru && (document.querySelector('.ver')?.innerText || '').length > 0`,
      'Linux 首屏',
      30000,
    );
    console.log('✓ Linux 包已启动并渲染首屏');

    const boot = await cdp.eval(`({
      platform: window.yoru.platform,
      debugHook: typeof window.__yoru,
      version: document.querySelector('.ver')?.innerText || '',
      nav: [...document.querySelectorAll('.nav-item span')].map((x) => x.innerText.trim()),
    })`);
    eq(boot.platform, 'linux', '宿主平台');
    eq(boot.debugHook, 'undefined', '生产包不应包含 __yoru');
    assert(boot.version.includes(`v${VERSION}`), '界面版本号：' + boot.version);
    eq(boot.nav.length, 6, 'Linux 应有 6 个导航');
    assert(!boot.nav.includes('CD'), 'Linux 应隐藏 Windows 专属的 CD 入口');
    console.log('✓ 版本号、Linux 平台、6 个导航，且生产包无调试钩子');

    await cdp.waitFor(`document.querySelector('.lib-status span')?.innerText.includes('4')`, 'Linux 曲库自动匹配', 15000);
    const lib = await cdp.eval(`fetch(window.yoru.apiBase + '/api/library').then((r) => r.json()).then((j) => Object.keys(j.map).length)`);
    eq(lib, 4, 'Linux 自动扫描 4 首');
    console.log('✓ 本地曲库扫描、POSIX 路径导入');

    await cdp.eval(
      `[...document.querySelectorAll('.album-card')].find((e) => e.innerText.includes('だから僕は音楽を辞めた')).click()`,
    );
    await cdp.waitFor(`document.querySelectorAll('.track').length > 1`, '专辑曲目列表');
    await cdp.eval(
      `[...document.querySelectorAll('.track')].find((e) => e.querySelector('b')?.innerText.trim() === '藍二乗').click()`,
    );
    await cdp.waitFor(`document.querySelector('.p-title')?.innerText.trim() === '藍二乗'`, 'Linux 点歌', 12000);
    await cdp.waitFor(`document.querySelector('.p-controls .main-ctl use')?.getAttribute('href') === '#i-pause'`, 'Linux 播放状态', 12000);
    await cdp.waitFor(`(() => { const x = document.querySelector('.p-seek span')?.innerText || ''; return x && x !== '0:00'; })()`, 'Linux 播放进度', 15000);
    assert(/^0:0[0-9]$/.test(await cdp.eval(`document.querySelector('.p-seek span').innerText`)), 'Linux 播放时间应前进');
    console.log('✓ 本地 WAV 在 Linux 上真实播放，进度前进');

    await cdp.eval(`document.querySelector('.p-left').click()`);
    await cdp.waitFor(`!!document.querySelector('.nowplay.open')`, 'Linux 播放页');
    await cdp.waitFor(`document.querySelectorAll('.nline').length >= 4`, 'Linux 歌词行', 15000);
    assert((await cdp.eval(`document.querySelector('.nline .tr')?.innerText || ''`)).length > 0, 'Linux 歌词应带翻译');
    await cdp.eval(`document.querySelector('.np-study').click()`);
    await cdp.waitFor(`document.querySelectorAll('.np-lyrics rt').length > 0`, 'Linux 假名注音', 15000);
    console.log('✓ Linux 歌词、翻译与假名注音');
    await cdp.eval(`document.querySelector('.np-back').click()`);
    await cdp.waitFor(`!document.querySelector('.nowplay')`, '关闭播放页', 6000);

    const external = await cdp.eval(`window.yoru.call('shell.openExternal', 'https://example.invalid/').then((r) => r.ok)`);
    eq(external, false, 'Linux 外链白名单应拒绝非白名单地址');

    await cdp.eval(`document.querySelector('.gear').click()`);
    await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, 'Linux 设置面板');
    await cdp.eval(`document.querySelector('.about-toggle').click()`);
    await cdp.waitFor(`!!document.querySelector('.about-update-pref .switch')`, 'Linux 自动更新开关');
    eq(await cdp.eval(`document.querySelector('.about-update-pref .switch').classList.contains('on')`), true, '默认开启启动检查');
    await cdp.eval(`document.querySelector('.about-update-pref .switch').click()`);
    await cdp.waitFor(
      `fetch(window.yoru.apiBase + '/api/prefs').then((r) => r.json()).then((p) => p.autoUpdateCheck === false)`,
      'Linux 偏好保存',
      5000,
    );
    console.log('✓ Linux 设置页与外链白名单，自动检查偏好可关闭');

    await cdp.eval(`window.__linuxReloadMarker = 1; setTimeout(() => location.reload(), 50)`);
    await cdp.waitFor(
      `!window.__linuxReloadMarker && document.querySelectorAll('.nav-item').length === 6 && !!window.yoru`,
      '关闭自动检查后的重载',
      25000,
    );
    await SLEEP(2600);
    eq(
      await cdp.eval(`performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/update/check')).length`),
      0,
      '关闭自动检查后启动不应请求更新接口',
    );
    await cdp.eval(`document.querySelector('.gear').click()`);
    await cdp.waitFor(`document.querySelector('.settings')?.className.includes('open')`, '重载后的设置');
    await cdp.eval(`document.querySelector('.about-toggle').click()`);
    await cdp.waitFor(`!!document.querySelector('.about-actions')`, '重载后的关于按钮');
    await cdp.eval(`[...document.querySelectorAll('.about-action')].find((b) => b.innerText.includes('检查更新')).click()`);
    await cdp.waitFor(
      `performance.getEntriesByType('resource').filter((e) => e.name.includes('/api/update/check')).length > 0`,
      '手动检查更新仍可用',
      15000,
    );
    console.log('✓ 关闭后启动不自动请求更新接口；手动检查仍生效');

    await cdp.eval(`window.yoru.call('app.quit').catch(() => {})`).catch(() => {});
    await SLEEP(800);
    console.log(`\nLinux 1.2.1 冒烟测试全部通过（${VERSION}）。`);
  } finally {
    cdp?.close();
    if (child && child.exitCode === null) {
      child.kill();
      await SLEEP(500);
      if (!NATIVE) spawnSync('wsl.exe', ['-d', DISTRO, '--', 'pkill', '-x', 'yorushika-player'], { stdio: 'ignore' });
    }
  }
}

main().catch((error) => {
  console.error('Linux 冒烟测试失败：', error);
  process.exit(1);
});
