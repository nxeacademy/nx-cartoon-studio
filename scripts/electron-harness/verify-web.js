'use strict';
/**
 * Phase 11 — WEB-build driven QA (the vite preview in plain Chromium).
 *
 * The Electron harness proves the packaged-app paths; this one proves
 * the WEB shim paths Boss's earlier QA used: no preload bridge, so
 * window.nx is the in-page fallback — file drops must import via blob
 * URLs, and every Apply must behave exactly as in Electron.
 * Scenarios: W1 boot+home, W2 editor+library, W3 synthetic file drop
 * imports via the blob path, W4 preset Apply writes keyframes,
 * W5 lip-sync Apply writes the facial channel + mouth overlay renders.
 * Run: npm run build && node scripts/electron-harness/verify-web.js
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const QA = path.resolve(ROOT, '..', '..', 'hidden_files', 'qa');
// The Playwright headless shell (the /opt/meta-chromium build refuses
// to start without an internal WebGL domain policy).
const CHROME = (() => {
  const base = path.join(os.homedir(), '.cache', 'ms-playwright');
  for (const dir of fs.readdirSync(base).filter(d => d.startsWith('chromium_headless_shell')).sort().reverse()) {
    const bin = path.join(base, dir, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
    if (fs.existsSync(bin)) return bin;
  }
  throw new Error('no chromium headless shell found under ~/.cache/ms-playwright');
})();
const CDP_PORT = 21333 + Math.floor(Math.random() * 800);
const HTTP_PORT = 14173 + Math.floor(Math.random() * 400);
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function fetchJson(url) { const r = await fetch(url); if (!r.ok) throw new Error(`${url} → ${r.status}`); return r.json(); }

class Cdp {
  constructor(ws) { this.ws = ws; this.id = 0; this.pending = new Map(); ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && this.pending.has(m.id)) { const { res, rej } = this.pending.get(m.id); this.pending.delete(m.id); m.error ? rej(new Error(JSON.stringify(m.error))) : res(m.result); } }; }
  send(method, params = {}) { const id = ++this.id; return new Promise((res, rej) => { this.pending.set(id, { res, rej }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async ev(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error('page JS: ' + JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result.value; }
  async waitFor(expr, timeout = 15000, label = expr) { const t0 = Date.now(); for (;;) { try { if (await this.ev(expr)) return; } catch { /* retry */ } if (Date.now() - t0 > timeout) throw new Error('waitFor timeout: ' + label); await sleep(250); } }
  async click(x, y) { await this.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await this.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }); }
  async shot(file) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); }
}

const results = [];
const check = (name, ok, extra = '') => { results.push({ name, ok }); console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name}${extra ? ' :: ' + extra : ''}`); };

(async () => {
  fs.mkdirSync(QA, { recursive: true });
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-web-profile-'));
  const server = spawn('npx', ['vite', 'preview', '--port', String(HTTP_PORT), '--strictPort'], { cwd: ROOT, stdio: 'ignore' });
  const chrome = spawn(CHROME, ['--no-sandbox', '--disable-gpu', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`, '--window-size=1600,900', 'about:blank'], { stdio: 'ignore' });
  const cleanup = () => { try { chrome.kill('SIGKILL'); } catch { /* gone */ } try { server.kill('SIGKILL'); } catch { /* gone */ } };
  try {
    let target = null;
    for (let i = 0; i < 60 && !target; i++) {
      try { const list = await fetchJson(`http://127.0.0.1:${CDP_PORT}/json/list`); target = list.find(t => t.type === 'page'); } catch { /* starting */ }
      if (!target) await sleep(500);
    }
    if (!target) throw new Error('chrome CDP never came up');
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
    const cdp = new Cdp(ws);
    await cdp.send('Page.enable'); await cdp.send('Runtime.enable');
    // Wait for the preview server, then navigate. NOTE: vite preview
    // binds `localhost` (IPv6 ::1) — polling 127.0.0.1 never connects.
    for (let i = 0; i < 40; i++) { try { const r = await fetch(`http://localhost:${HTTP_PORT}/`); if (r.ok) break; } catch { /* starting */ } await sleep(500); }
    await cdp.send('Page.navigate', { url: `http://localhost:${HTTP_PORT}/` });
    await cdp.waitFor(`!!window.__nxStore && !!document.querySelector('h1, h2')`, 20000, 'app boot');
    await sleep(1200);
    const S = expr => cdp.ev(`(() => { const s = window.__nxStore.getState(); return (${expr}); })()`);
    const btnByText = t => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === '${t}')`;
    const clickEl = async expr => {
      await cdp.ev(`(() => { const el = (${expr}); if (el) el.scrollIntoView({ block: 'center' }); })()`).catch(() => undefined);
      await sleep(200);
      const r = await cdp.ev(`(() => { const el = (${expr}); if (!el) return null; const b = el.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; })()`);
      if (!r) throw new Error('element not found: ' + expr);
      await cdp.click(r.x, r.y);
    };

    /* W1: boot + home renders with the redesigned welcome */
    const hero = await cdp.ev(`document.body.innerText.includes('Welcome to NX Cartoon Studio')`);
    const templates = await cdp.ev(`document.body.innerText.includes('Start from a template')`);
    check('W1 Web build boots to the redesigned Welcome (hero + template row)', hero && templates);

    /* W2: editor + media library mount under the web shim */
    await clickEl(btnByText('Video Editor'));
    await cdp.waitFor(`!!document.querySelector('[data-media-library]')`, 15000, 'library');
    const chips = await cdp.ev(`[...document.querySelectorAll('[data-media-library] button')].map(b => b.textContent.trim()).filter(t => ['All','Video','Image','Audio','Characters'].includes(t))`);
    check('W2 Editor + Media Library mount in the web build (category chips)', JSON.stringify(chips) === JSON.stringify(['All', 'Video', 'Image', 'Audio', 'Characters']), JSON.stringify(chips));

    /* W3: synthetic file drop imports through the BLOB path (no File.path on web) */
    const beforeAssets = await S('s.project.assets.length');
    await cdp.ev(`(() => {
      const lib = document.querySelector('[data-media-library]');
      const b = lib.getBoundingClientRect();
      const file = new File([new Uint8Array([137, 80, 78, 71])], 'web-drop.png', { type: 'image/png' });
      const dt = new DataTransfer(); dt.items.add(file);
      const opts = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: b.x + 60, clientY: b.y + 60 };
      lib.dispatchEvent(new DragEvent('dragover', opts));
      lib.dispatchEvent(new DragEvent('drop', opts));
      return true;
    })()`);
    await sleep(1500);
    const afterAssets = await S('s.project.assets.length');
    const notice3 = await S('s.notice');
    check('W3 Web file drop imports via the blob path', afterAssets === beforeAssets + 1, `assets ${beforeAssets}→${afterAssets}; notice=${JSON.stringify(notice3)}`);

    /* W4: preset Apply writes keyframes (web build) */
    await clickEl(btnByText('Animation'));
    await sleep(700);
    const kfBefore = await S('s.project.clips.filter(c => c.type === "character").reduce((n, c) => n + c.keyframes.length, 0)');
    await clickEl(btnByText('Apply to character track'));
    await sleep(800);
    const kfAfter = await S('s.project.clips.filter(c => c.type === "character").reduce((n, c) => n + c.keyframes.length, 0)');
    const notice4 = await S('s.notice');
    check('W4 Preset Apply writes keyframes in the web build', kfAfter > kfBefore && /keyframes added to/.test(notice4 || ''), `keyframes ${kfBefore}→${kfAfter}; notice=${JSON.stringify(notice4)}`);

    /* W5: lip-sync facial channel + mouth overlay (web build).
       The panel pre-fills sample dialogue; Generate applies it. */
    await clickEl(btnByText('Generate lip-sync'));
    await sleep(800);
    const ls = await S('(() => { const c = s.project.clips.find(c => c.lipSync); return c ? { name: c.name, shapes: c.lipSync.visemeTimeline.length } : null; })()');
    await clickEl(btnByText('Video Editor'));
    await sleep(600);
    if (ls) await S(`s.setPlayhead(${await S('s.project.clips.find(c => c.lipSync).start')} + 0.3)`);
    await sleep(500);
    const mouth = await cdp.ev(`(() => { const m = document.querySelector('[data-mouth]'); return m ? m.getAttribute('data-mouth') : null; })()`);
    check('W5 Lip-sync writes the facial channel and the mouth renders (web build)', !!ls && ls.shapes > 3 && !!mouth, `clip=${JSON.stringify(ls)} mouth=${JSON.stringify(mouth)}`);
    await cdp.shot(path.join(QA, 'web-qa-editor.png'));
  } catch (e) {
    check('HARNESS completed without throwing', false, e.message);
  } finally {
    cleanup();
  }
  const failed = results.filter(r => !r.ok).length;
  console.log(`\n${results.length - failed}/${results.length} web scenarios passed`);
  process.exit(failed === 0 ? 0 : 1);
})();
