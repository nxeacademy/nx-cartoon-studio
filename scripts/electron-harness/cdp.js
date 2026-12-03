'use strict';
/**
 * Minimal CDP driver for the REAL Electron app (Phase 11 Step 0).
 *
 * Why this exists: every prior QA pass drove the WEB build in headless
 * Chromium. Boss runs the packaged Electron app, and a whole class of
 * bugs (File.path removal, file:// texture/CORS behaviour, OS drag &
 * drop) only exists there. This driver launches the actual Electron
 * binary for this repo under Xvfb, connects to its DevTools port and
 * drives the real window — real mouse events, real OS-style file drops
 * (Input.dispatchDragEvent with file paths), real IPC via the app's own
 * preload bridge.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const ELECTRON = path.join(ROOT, 'node_modules', 'electron', 'dist', 'electron');
// Unique port per run: a crashed earlier run's Electron can linger and
// keep answering on a shared port, silently redirecting later runs to
// the WRONG app instance (this bit Phase 11's first verify run — the
// welcome-recents seed "didn't load" because CDP was talking to a
// leftover instance with a different HOME).
const PORT = 19333 + Math.floor(Math.random() * 800);

async function fetchJson(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} → HTTP ${r.status}`);
  return r.json();
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.seq = 0;
    this.pending = new Map();
    ws.addEventListener('message', (m) => {
      const msg = JSON.parse(m.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`${msg.error.message} (${msg.error.code})`));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  /** Evaluate in the page; returns the value (throws with page-side detail). */
  async ev(expression, awaitPromise = true) {
    const r = await this.send('Runtime.evaluate', {
      expression, awaitPromise, returnByValue: true,
    });
    if (r.exceptionDetails) {
      const d = r.exceptionDetails;
      throw new Error(`page eval failed: ${d.exception?.description || d.text} :: ${expression.slice(0, 120)}`);
    }
    return r.result?.value;
  }
  async waitFor(expression, timeoutMs = 20000, label = expression) {
    const t0 = Date.now();
    for (;;) {
      const v = await this.ev(`!!(${expression})`).catch(() => false);
      if (v) return true;
      if (Date.now() - t0 > timeoutMs) throw new Error(`waitFor timed out: ${label}`);
      await new Promise(r => setTimeout(r, 250));
    }
  }
  async centerOf(selector) {
    return this.ev(`(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, width: r.width, height: r.height }; })()`);
  }
  async mouse(type, x, y, extra = {}) {
    await this.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: type === 'mousePressed' || type === 'mouseReleased' ? 1 : 0, ...extra });
  }
  async click(x, y) {
    await this.mouse('mousePressed', x, y);
    await this.mouse('mouseReleased', x, y);
  }
  async clickSelector(selector) {
    const c = await this.centerOf(selector);
    if (!c) throw new Error(`selector not found: ${selector}`);
    await this.click(c.x, c.y);
    return c;
  }
  /** Real pointer drag with intermediate moves (goes through the app's
   * own mousemove/mouseup window listeners exactly like a user's hand). */
  async drag(x1, y1, x2, y2, steps = 12) {
    await this.mouse('mousePressed', x1, y1);
    for (let i = 1; i <= steps; i++) {
      await this.mouse('mouseMoved', x1 + (x2 - x1) * (i / steps), y1 + (y2 - y1) * (i / steps), { buttons: 1 });
      await new Promise(r => setTimeout(r, 30));
    }
    await this.mouse('mouseReleased', x2, y2);
  }
  /** OS-style file drop: Chromium builds genuine path-backed File
   * objects for these, exactly like an Explorer/Finder drop. */
  async dropFiles(x, y, files) {
    const data = { items: [{ mimeType: 'text/plain', data: '' }], files, dragOperationsMask: 1 };
    await this.send('Input.dispatchDragEvent', { type: 'dragEnter', x, y, data });
    await this.send('Input.dispatchDragEvent', { type: 'dragOver', x, y, data });
    await this.send('Input.dispatchDragEvent', { type: 'drop', x, y, data });
  }
  async screenshot(file) {
    const r = await this.send('Page.captureScreenshot', { format: 'png' });
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    return file;
  }
}

/** Launch the built app (dist/) in real Electron under Xvfb with a
 * throwaway HOME (fresh userData) and connect CDP. */
async function launchApp() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-e2e-home-'));
  const child = spawn('xvfb-run', ['-a', '-s', '-screen 0 1600x900x24', ELECTRON, '.', `--remote-debugging-port=${PORT}`], {
    cwd: ROOT,
    env: { ...process.env, HOME: home, ELECTRON_DISABLE_SANDBOX: '1', NX_E2E_HOME: home },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.on('data', () => { /* electron noise */ });
  const cleanup = () => {
    // Kill the whole tree (xvfb-run's children survive a wrapper kill).
    try { spawn('pkill', ['-f', `user-data-dir=${home}`]); } catch { /* gone */ }
    try { child.kill('SIGKILL'); } catch { /* gone */ }
  };
  process.on('exit', cleanup);
  // Wait for the debug port, then the page target.
  let target = null;
  const t0 = Date.now();
  while (Date.now() - t0 < 45000) {
    try {
      const list = await fetchJson(`http://127.0.0.1:${PORT}/json/list`);
      target = list.find(t => t.type === 'page' && t.webSocketDebuggerUrl);
      if (target) break;
    } catch { /* not up yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  if (!target) { cleanup(); throw new Error('Electron debug target never appeared'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', rej, { once: true }); });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  // Splash hides ~1.5 s after mount; wait for the top bar + a quiet moment.
  await cdp.waitFor(`document.querySelector('header') && document.body.innerText.includes('NX Cartoon Studio')`, 30000, 'app shell');
  await new Promise(r => setTimeout(r, 2200));
  return { cdp, cleanup, home };
}

module.exports = { launchApp, ROOT };
