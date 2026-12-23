// 开屏动画验收：观察 splash 窗口的帧推进、淡出，以及主窗口何时出现
const port = process.env.YORUSHIKA_ELECTRON_DEBUG_PORT || '9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function targets() {
  try {
    return await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
  } catch {
    return [];
  }
}

function connect(target) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    ws.addEventListener('open', () => resolve({ ws, send }));
    ws.addEventListener('error', reject);
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      }
    });
    function send(method, params = {}) {
      const mid = ++id;
      return new Promise((res, rej) => {
        pending.set(mid, { res, rej });
        ws.send(JSON.stringify({ id: mid, method, params }));
      });
    }
  });
}

const t0 = Date.now();
let splash = null;
let main = null;
let frameA = null;
let frameB = null;

for (let i = 0; i < 120; i++) {
  const list = await targets();
  splash = list.find((t) => t.url.includes('splash.html'));
  main = list.find((t) => t.type === 'page' && !t.url.includes('splash.html'));
  if (splash && !frameA) {
    const c = await connect(splash);
    frameA = await c.send('Runtime.evaluate', {
      expression: "getComputedStyle(document.getElementById('eye')).backgroundPosition",
      returnByValue: true,
    }).then((r) => r.result.value);
    await sleep(400);
    frameB = await c.send('Runtime.evaluate', {
      expression: "getComputedStyle(document.getElementById('eye')).backgroundPosition + '|' + window.__seqDone",
      returnByValue: true,
    }).then((r) => r.result.value);
    // 顺手截一张开屏
    const shot = await c.send('Page.captureScreenshot', { format: 'png' });
    const { writeFileSync } = await import('node:fs');
    writeFileSync('build/shot-splash.png', Buffer.from(shot.data, 'base64'));
    c.ws.close();
    console.log('splash 首帧:', frameA);
    console.log('splash 400ms 后:', frameB, `(t=${Date.now() - t0}ms)`);
  }
  if (!splash && main) break;
  await sleep(100);
}

// 等开屏播完 + 淡出
await sleep(2600);
const after = await targets();
console.log('开屏是否还在:', !!after.find((t) => t.url.includes('splash.html')));
main = after.find((t) => t.type === 'page' && !t.url.includes('splash.html'));
if (main) {
  const c = await connect(main);
  const vis = await c.send('Runtime.evaluate', {
    expression: 'document.visibilityState',
    returnByValue: true,
  });
  const albums = await c.send('Runtime.evaluate', {
    expression: "document.querySelectorAll('.album-card').length",
    returnByValue: true,
  });
  console.log('主窗口状态:', vis.result.value, '专辑数:', albums.result.value);
  const shot = await c.send('Page.captureScreenshot', { format: 'png' });
  const { writeFileSync } = await import('node:fs');
  writeFileSync('build/shot-after-splash.png', Buffer.from(shot.data, 'base64'));
  c.ws.close();
} else {
  console.log('主窗口没出现！');
}
process.exit(0);
