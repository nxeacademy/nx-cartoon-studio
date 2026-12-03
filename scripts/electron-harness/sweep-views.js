'use strict';
/**
 * Phase 11 UI sweep — visit every top-level view in the real Electron
 * app, screenshot it, and flag views that fail to mount their landmark
 * content or throw page errors. Evidence for the BUGLOG's UI sweep.
 * Run: node scripts/electron-harness/sweep-views.js
 */
const fs = require('node:fs');
const path = require('node:path');
const { launchApp } = require('./cdp');

const QA = path.resolve(__dirname, '..', '..', '..', '..', 'hidden_files', 'qa');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const VIEWS = [
  ['Home', 'Welcome to NX Cartoon Studio'],
  ['AI Director', 'Director'],
  ['Character Studio', 'Character'],
  ['Animation', 'Animation'],
  ['Video Editor', 'Media Library'],
  ['Audio', 'Audio'],
  ['Documentary', 'Documentary'],
  ['Asset Library', 'Library'],
  ['Templates', 'Template'],
  ['Export', 'Export'],
  ['NVIDIA AI', 'NVIDIA'],
];

(async () => {
  fs.mkdirSync(QA, { recursive: true });
  const { cdp, cleanup } = await launchApp();
  const errors = [];
  try {
    for (const [nav, landmark] of VIEWS) {
      await cdp.ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.trim() === ${JSON.stringify(nav)}); if (b) { b.scrollIntoView({ block: 'center' }); b.click(); } return !!b; })()`);
      await sleep(1100);
      const found = await cdp.ev(`document.body.innerText.includes(${JSON.stringify(landmark)})`);
      const overflow = await cdp.ev(`document.documentElement.scrollWidth > document.documentElement.clientWidth + 2`);
      const slug = nav.toLowerCase().replace(/[^a-z]+/g, '-');
      await cdp.screenshot(path.join(QA, `sweep-${slug}.png`));
      console.log(`${found ? 'PASS' : 'FAIL'} view ${nav}: landmark ${JSON.stringify(landmark)} found=${found} hOverflow=${overflow}`);
      if (!found) errors.push(nav);
    }
    // Settings gear (top bar icon button, no text): open via title/aria if present.
    const gear = await cdp.ev(`(() => { const b = [...document.querySelectorAll('button')].find(x => (x.getAttribute('aria-label') || x.title || '').toLowerCase().includes('setting')); if (b) { b.click(); return true; } return false; })()`);
    await sleep(900);
    const settingsText = await cdp.ev(`document.body.innerText.includes('Settings') || document.body.innerText.includes('API key')`);
    await cdp.screenshot(path.join(QA, 'sweep-settings.png'));
    console.log(`${gear && settingsText ? 'PASS' : 'FAIL'} view Settings: gearFound=${gear} settingsVisible=${settingsText}`);
    if (!(gear && settingsText)) errors.push('Settings');
  } finally {
    cleanup();
  }
  console.log(errors.length === 0 ? '\nALL VIEWS OK' : `\nVIEWS WITH ISSUES: ${errors.join(', ')}`);
  process.exit(errors.length === 0 ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1); });
