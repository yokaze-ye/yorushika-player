// 通过 CDP 截图并取关键 DOM 状态（Electron 调试端口由 YORUSHIKA_ELECTRON_DEBUG_PORT 指定）
const port = process.env.YORUSHIKA_ELECTRON_DEBUG_PORT || '9222';
const out = process.argv[3] || 'build/shot.png';
const expr = process.argv[2] || 'document.title';

const list = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json());
const page = list.find((t) => t.type === 'page');
if (!page) throw new Error('没有页面目标');

const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0;
const pending = new Map();
function send(method, params = {}) {
  const msgId = ++id;
  return new Promise((resolve, reject) => {
    pending.set(msgId, { resolve, reject });
    ws.send(JSON.stringify({ id: msgId, method, params }));
  });
}

await new Promise((resolve) => ws.addEventListener('open', resolve));
ws.addEventListener('message', (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(msg.error.message));
    else resolve(msg.result);
  }
});

await send('Page.enable');
const evalRes = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
console.log('EVAL:', JSON.stringify(evalRes.result?.value, null, 2));

const shot = await send('Page.captureScreenshot', { format: 'png' });
const { writeFileSync } = await import('node:fs');
writeFileSync(out, Buffer.from(shot.data, 'base64'));
console.log('SHOT:', out);
ws.close();
process.exit(0);
