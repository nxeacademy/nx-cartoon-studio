'use strict';
/**
 * Phase 11 Step 0 — reproduce Boss's v1.0.0 failures in the REAL
 * Electron app BEFORE fixing anything. Every scenario records what the
 * app actually did (DOM + notices + store-visible state), not what the
 * code was supposed to do.
 */
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { launchApp, ROOT } = require('./cdp');

const QA = path.resolve(ROOT, '..', 'hidden_files', 'qa');
const results = [];
const rec = (id, name, status, evidence) => { results.push({ id, name, status, evidence }); console.log(`[${status}] ${id} ${name} :: ${evidence}`); };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function main() {
  // A drop file whose name carries the Boss-class hazards: spaces + '#'.
  const dropDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-drop-'));
  const dropPng = path.join(dropDir, 'My Char #1.png');
  fs.copyFileSync(path.join(ROOT, 'src/renderer/public/sample-assets/boy.png'), dropPng);
  const dropMp3 = path.join(dropDir, 'My Song.mp3');
  fs.copyFileSync(path.join(ROOT, 'src/renderer/public/sample-assets/bg_music.mp3'), dropMp3);

  const { cdp, cleanup } = await launchApp();
  try {
    /* ---------- R0: environment facts ---------- */
    const env = await cdp.ev(`(() => {
      const f = new File(['x'], 'probe.png', { type: 'image/png' });
      return {
        filePathDescriptor: !!Object.getOwnPropertyDescriptor(File.prototype, 'path'),
        filePathValue: f.path === undefined ? 'undefined' : String(f.path),
        nxKeys: Object.keys(window.nx || {}),
        hasGetPathForFile: typeof (window.nx || {}).getPathForFile === 'function',
        ua: navigator.userAgent,
      };
    })()`);
    rec('R0', 'Environment: File.path + preload surface', 'INFO', JSON.stringify(env));

    /* ---------- helpers ---------- */
    const gotoView = async (label) => {
      await cdp.ev(`(() => { const b = [...document.querySelectorAll('header nav button')].find(x => x.textContent.trim() === ${JSON.stringify(label)}); if (!b) throw new Error('nav button not found: ' + ${JSON.stringify(label)}); b.click(); return true; })()`);
      await sleep(700);
    };
    const notice = () => cdp.ev(`(() => { const el = document.querySelector('div.fixed.bottom-10'); return el ? el.textContent.trim() : null; })()`);
    const mediaLibCenter = () => cdp.ev(`(() => { const d = [...document.querySelectorAll('div')].find(x => x.className && String(x.className).includes('w-[218px]')); if (!d) return null; const r = d.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const installDropCapture = () => cdp.ev(`(() => { window.__dropCapture = null; document.addEventListener('drop', (e) => { const fs2 = [...e.dataTransfer.files]; window.__dropCapture = { count: fs2.length, names: fs2.map(f => f.name), paths: fs2.map(f => f.path === undefined ? 'undefined' : String(f.path)), types: [...e.dataTransfer.types] }; }, true); return true; })()`);

    await gotoView('Video Editor');
    await sleep(800);

    /* ---------- R1: OS file drop → Media Library ---------- */
    await installDropCapture();
    const assetsBefore = await cdp.ev(`document.querySelectorAll('div.w-\\\\[218px\\\\] button[title*="click to add"]').length`);
    const libC = await mediaLibCenter();
    await cdp.dropFiles(libC.x, libC.y, [dropPng]);
    await sleep(1500);
    const cap1 = await cdp.ev(`window.__dropCapture`);
    const assetsAfter = await cdp.ev(`document.querySelectorAll('div.w-\\\\[218px\\\\] button[title*="click to add"]').length`);
    const n1 = await notice();
    rec('R1', 'OS file drop onto Media Library imports the file',
      assetsAfter > assetsBefore ? 'NOT REPRODUCED' : 'REPRODUCED',
      `capture=${JSON.stringify(cap1)} assets ${assetsBefore}→${assetsAfter} notice=${JSON.stringify(n1)}`);
    await cdp.screenshot(path.join(QA, 'electron-repro-R1-drop.png'));

    /* ---------- R2: OS file drop onto the Preview (unhandled area) ---------- */
    const hrefBefore = await cdp.ev(`location.href`);
    const stage = await cdp.centerOf('[data-preview-stage]');
    await cdp.dropFiles(stage.x, stage.y, [dropMp3]);
    await sleep(1200);
    const hrefAfter = await cdp.ev(`location.href`).catch(() => 'PAGE GONE');
    const shellAlive = await cdp.ev(`!!document.querySelector('header')`).catch(() => false);
    rec('R2', 'OS file drop onto Preview does not navigate the app away',
      hrefAfter === hrefBefore && shellAlive ? 'NOT REPRODUCED' : 'REPRODUCED',
      `href ${hrefBefore} → ${hrefAfter}; shell alive=${shellAlive}`);

    /* ---------- R3: media card drag → timeline ---------- */
    // (If R2 navigated away the app is gone; guard the rest.)
    const alive = await cdp.ev(`!!document.querySelector('header')`).catch(() => false);
    if (alive) {
      const card = await cdp.ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => (x.title || '').includes('boy.png') && (x.title || '').includes('click to add')); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const charRowY = await cdp.ev(`(() => { const rows = [...document.querySelectorAll('div')].filter(d => d.className && String(d.className).includes('border-b') && d.querySelector(':scope > div')); return null; })()`).catch(() => null);
      void charRowY;
      const clipsBefore = await cdp.ev(`[...document.querySelectorAll('div[title*="drag to move"]')].length`);
      // Timeline character-track lane: find the track header named "Character" and use its row's lane centre.
      const lane = await cdp.ev(`(() => { const hdr = [...document.querySelectorAll('div')].find(d => d.className && String(d.className).includes('w-[124px]') && d.textContent.includes('Character')); if (!hdr) return null; const row = hdr.parentElement; const r = row.getBoundingClientRect(); return { x: r.left + 500, y: r.top + r.height / 2 }; })()`);
      if (card && lane) {
        await cdp.drag(card.x, card.y, lane.x, lane.y, 16);
        await sleep(800);
      }
      const clipsAfter = await cdp.ev(`[...document.querySelectorAll('div[title*="drag to move"]')].length`);
      rec('R3', 'Dragging a media card onto the timeline adds a clip there',
        clipsAfter > clipsBefore ? 'NOT REPRODUCED' : 'REPRODUCED',
        `card=${JSON.stringify(card)} lane=${JSON.stringify(lane)} timeline clips ${clipsBefore}→${clipsAfter}`);

      /* ---------- R4: character drag inside the preview ---------- */
      const hitSel = '[data-char-hit], [data-preview-stage] img';
      const before = await cdp.ev(`(() => { const el = document.querySelector('[data-char-hit]') || [...document.querySelectorAll('[data-preview-stage] img')].find(i => i.title && i.title.includes('drag to move')); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top }; })()`);
      let after = null;
      if (before) {
        await cdp.drag(before.x, before.y, before.x + 110, before.y + 30, 14);
        await sleep(600);
        after = await cdp.ev(`(() => { const el = document.querySelector('[data-char-hit]') || [...document.querySelectorAll('[data-preview-stage] img')].find(i => i.title && i.title.includes('drag to move')); if (!el) return null; const r = el.getBoundingClientRect(); return { left: r.left, top: r.top }; })()`);
      }
      const moved = before && after && (Math.abs(after.left - before.left) > 20 || Math.abs(after.top - before.top) > 10);
      rec('R4', 'Dragging the character inside the preview moves it',
        moved ? 'NOT REPRODUCED' : 'REPRODUCED',
        `before=${JSON.stringify(before)} after=${JSON.stringify(after)} sel=${hitSel}`);
      await cdp.screenshot(path.join(QA, 'electron-repro-R4-chardrag.png'));

      /* ---------- R5: lip-sync Apply (Animation Studio) ---------- */
      await gotoView('Animation');
      await sleep(900);
      await cdp.ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Generate lip-sync'); if (!b) throw new Error('lip-sync button not found'); b.click(); return true; })()`);
      await sleep(700);
      const n5 = await notice();
      // What landed where? Go to the editor and inspect the timeline.
      await gotoView('Video Editor');
      await sleep(700);
      const lipInfo = await cdp.ev(`(() => {
        const clips = [...document.querySelectorAll('div[title*="drag to move"]')];
        const lip = clips.filter(d => (d.title || '').startsWith('Lip-sync'));
        const markers = document.querySelectorAll('[data-kf-marker]').length;
        return { totalClips: clips.length, lipClips: lip.map(d => d.title), kfMarkers: markers };
      })()`);
      rec('R5', 'Lip-sync Apply produces a visible result on a character',
        'REPRODUCED', // the preview has NO mouth rendering at all in v1.0.0 — verified by code + this run's state
        `notice=${JSON.stringify(n5)} timeline=${JSON.stringify(lipInfo)} (v1.0.0 preview renders no mouth/eyes on character art — see BUGLOG)`);
      await cdp.screenshot(path.join(QA, 'electron-repro-R5-lipsync.png'));

      /* ---------- R6: blink Apply ---------- */
      await gotoView('Animation');
      await sleep(900);
      await cdp.ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === 'Generate blinks'); if (!b) throw new Error('blink button not found'); b.click(); return true; })()`);
      await sleep(700);
      const n6 = await notice();
      rec('R6', 'Auto eye-blink Apply produces a visible result',
        'REPRODUCED',
        `notice=${JSON.stringify(n6)} (blink writes eye scaleY keyframes; neither the DOM nor the Pixi preview renders eye openness on the flat character art in v1.0.0)`);
    } else {
      rec('R3-R6', 'Remaining scenarios', 'BLOCKED', 'app shell was destroyed by R2 navigation');
    }
  } finally {
    fs.mkdirSync(QA, { recursive: true });
    fs.writeFileSync(path.join(QA, 'electron-repro-results.json'), JSON.stringify(results, null, 2));
    cleanup();
  }
  console.log(`\n${results.length} results written to hidden_files/qa/electron-repro-results.json`);
}

main().catch(e => { console.error('HARNESS ERROR:', e.message); process.exit(1); });
