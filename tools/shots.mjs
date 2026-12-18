// Screenshotter: serves game/ on localhost, drives headless Chrome over
// CDP, waits for window.__shotReady (set by main.js after the staged
// ?shot= state has rendered), and saves real JPEG renders at 1280x896.
// Usage: node tools/shots.mjs [seed]
import { execFile } from 'node:child_process';
import { existsSync, readdirSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const seed = process.argv[2] ?? '20261218';
const SHOTS = [
  ['1-cover.jpg', 'cover'],
  ['2-bid.jpg', 'bid'],
  ['3-trick.jpg', 'trick'],
  ['4-end.jpg', 'end'],
];
// SHOT_LOSS=1 also renders the loss screen to /tmp for a visual check
// (it is not one of the four submitted screenshots).
if (process.env.SHOT_LOSS) SHOTS.push(['../loss-check.jpg', 'loss']);

function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const cache = join(process.env.HOME, '.cache', 'ms-playwright');
  if (existsSync(cache)) {
    for (const dir of readdirSync(cache).sort().reverse()) {
      const candidate = join(cache, dir, 'chrome-linux64', 'chrome');
      if (dir.startsWith('chromium-') && existsSync(candidate)) return candidate;
    }
  }
  return 'google-chrome';
}

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const server = createServer((req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  let pathname = decodeURIComponent(url.pathname);
  if (pathname.endsWith('/')) pathname += 'index.html';
  const file = resolve(join(root, 'game', normalize(pathname)));
  if (!file.startsWith(join(root, 'game') + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404).end('not found');
    return;
  }
  res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const chrome = execFile(findChrome(), [
  '--headless=new', '--disable-gpu', '--no-sandbox', '--hide-scrollbars',
  '--window-size=1280,896', '--remote-debugging-port=0',
  `--user-data-dir=/tmp/lantern-shot-${process.pid}`, 'about:blank',
], () => {});

// Chrome with port 0 writes the chosen port to DevToolsActivePort; simpler
// to poll a fixed approach: relaunch is messy, so read stderr instead.
let wsUrl = null;
await new Promise((resolvePromise, reject) => {
  let buf = '';
  const timer = setTimeout(() => reject(new Error('Chrome DevTools did not come up: ' + buf)), 15000);
  chrome.stderr.on('data', (chunk) => {
    buf += chunk;
    const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
    if (m) { wsUrl = m[1]; clearTimeout(timer); resolvePromise(); }
  });
});

const ws = new WebSocket(wsUrl);
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
let msgId = 0;
const pending = new Map();
const events = [];
ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data);
  if (msg.id !== undefined && pending.has(msg.id)) {
    pending.get(msg.id)(msg);
    pending.delete(msg.id);
  } else if (msg.method) events.push(msg);
};
function send(method, params = {}, sessionId = undefined) {
  const id = ++msgId;
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
  return new Promise((r) => pending.set(id, r));
}

const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
const sendT = (method, params = {}) => send(method, params, sessionId);
await sendT('Runtime.enable');
await sendT('Page.enable');
await sendT('Emulation.setDeviceMetricsOverride', { width: 1280, height: 896, deviceScaleFactor: 1, mobile: false });

for (const [name, shot] of SHOTS) {
  const url = `http://127.0.0.1:${port}/index.html?shot=${shot}&seed=${seed}`;
  events.length = 0;
  await sendT('Page.navigate', { url });
  let ready = false;
  for (let i = 0; i < 60; i++) {
    const { result } = await sendT('Runtime.evaluate', { expression: 'window.__shotReady === true', returnByValue: true });
    if (result?.result?.value === true) { ready = true; break; }
    await new Promise((r) => setTimeout(r, 200));
  }
  await new Promise((r) => setTimeout(r, 350)); // let a few frames settle
  const errors = events
    .filter((e) => e.method === 'Runtime.exceptionThrown')
    .map((e) => JSON.stringify(e.params.exceptionDetails).slice(0, 400));
  let quality = 86;
  let data = null;
  for (;;) {
    const shotResult = await sendT('Page.captureScreenshot', { format: 'jpeg', quality });
    data = Buffer.from(shotResult.result.data, 'base64');
    if (data.length < 250 * 1024 || quality <= 55) break;
    quality -= 8;
  }
  writeFileSync(join(root, 'screenshots', name), data);
  console.log(`${name}: ready=${ready} ${(data.length / 1024).toFixed(1)} KiB q=${quality} errors=${errors.length}`);
  for (const e of errors) console.log('  EXCEPTION', e);
}

chrome.kill();
server.close();
process.exit(0);
