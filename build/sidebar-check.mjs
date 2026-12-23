// 侧栏作品目录在「小窗口」下是否真的能滚（用 CDP 把视口压到 1200×620 检查）
const port = process.env.YORUSHIKA_ELECTRON_DEBUG_PORT || '9222';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
const page = list.find((t) => t.type === 'page' && !t.url.includes('splash.html'));
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
await new Promise((res) => ws.addEventListener('open', res));
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id);
    pending.delete(m.id);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  }
});
const send = (method, params = {}) =>
  new Promise((res, rej) => {
    const mid = ++id;
    pending.set(mid, { res, rej });
    ws.send(JSON.stringify({ id: mid, method, params }));
  });
const evalJs = async (expression) =>
  (await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })).result?.value;

await send('Emulation.setDeviceMetricsOverride', { width: 1200, height: 620, deviceScaleFactor: 1, mobile: false });
await sleep(500);

const before = await evalJs(
  `(()=>{const a=document.querySelector('.side-albums');const row=document.querySelector('.side-album');return {scrollH:a.scrollHeight,clientH:a.clientHeight,canScroll:a.scrollHeight>a.clientHeight,rowH:row.getBoundingClientRect().height,overflow:getComputedStyle(a).overflowY}})()`,
);
console.log('小窗口:', JSON.stringify(before));

await evalJs(`(()=>{const a=document.querySelector('.side-albums');a.scrollTop=120;return a.scrollTop})()`);
const after = await evalJs(`document.querySelector('.side-albums').scrollTop`);
console.log('设置 scrollTop=120 后:', after);

const shot = await send('Page.captureScreenshot', { format: 'png' });
const { writeFileSync } = await import('node:fs');
writeFileSync('build/shot-sidebar-small.png', Buffer.from(shot.data, 'base64'));

await send('Emulation.clearDeviceMetricsOverride');
ws.close();
process.exit(0);
