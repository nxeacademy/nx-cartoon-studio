'use strict';
/**
 * Phase 11 VERIFICATION in the REAL Electron app (the fixes, driven the
 * way Boss uses the app). Companion to repro.js (which proved the
 * v1.0.0 failures). Every scenario asserts LANDING, not just absence of
 * errors: clips in the store, overlays in the DOM, notices that name
 * what changed. Results → hidden_files/qa/electron-verify11-results.json
 * plus screenshots alongside.
 */
const fs = require('node:fs');
const path = require('node:path');
const { launchApp, ROOT } = require('./cdp');

const QA = path.resolve(ROOT, '..', '..', 'hidden_files', 'qa');
fs.mkdirSync(QA, { recursive: true });
const results = [];
const record = (id, name, ok, detail) => {
  results.push({ id, name, ok, detail });
  console.log(`[${ok ? 'PASS' : 'FAIL'}] ${id} ${name} :: ${detail}`);
};
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function main() {
  const { cdp, cleanup, home } = await launchApp();
  const S = expr => cdp.ev(`(() => { const s = window.__nxStore.getState(); return (${expr}); })()`);
  const rectOf = async expr => cdp.ev(`(() => { const el = (${expr}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, top: r.top, width: r.width, height: r.height }; })()`);
  const btnByText = text => `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})`;
  // Header-scoped nav: a bare text search can hit the side panel's
  // "Animation" TAB (same label, no view switch) — the first verify11
  // run's V7a/V5/V6 failures were exactly that. Nav clicks must target
  // the header nav buttons only (as repro.js did).
  const navBtn = text => `[...document.querySelectorAll('header nav button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})`;
  const clickEl = async expr => {
    // Scroll into view first: several panels (Animation Studio) are
    // taller than the window, and a CDP click at off-viewport
    // coordinates silently lands nowhere.
    await cdp.ev(`(() => { const el = (${expr}); if (el) el.scrollIntoView({ block: 'center' }); })()`).catch(() => undefined);
    await sleep(250);
    const r = await rectOf(expr);
    if (!r) throw new Error(`element not found: ${expr}`);
    await cdp.click(r.x, r.y);
    return r;
  };

  try {
    /* ---------- V1: OS drop onto the Media Library imports ---------- */
    await clickEl(navBtn('Video Editor'));
    await cdp.waitFor(`!!document.querySelector('[data-media-library]')`, 15000, 'media library mounted');
    const beforeAssets = await S('s.project.assets.length');
    const lib = await cdp.centerOf('[data-media-library]');
    const dropPng = path.join(ROOT, 'src', 'renderer', 'public', 'sample-assets', 'tree.png');
    await cdp.dropFiles(lib.x, lib.y, [dropPng]);
    await sleep(1200);
    const afterAssets = await S('s.project.assets.length');
    const notice1 = await S('s.notice');
    record('V1', 'OS file drop onto Media Library imports the file', afterAssets === beforeAssets + 1,
      `assets ${beforeAssets}→${afterAssets}; notice=${JSON.stringify(notice1)}`);

    /* ---------- V2: OS drop onto the Preview imports + no navigation ---------- */
    const hrefBefore = await cdp.ev('location.href');
    const stage = await cdp.centerOf('[data-preview-stage]');
    const girlPng = path.join(ROOT, 'src', 'renderer', 'public', 'sample-assets', 'girl.png');
    // girl.png is already a sample asset name; use a copy with a unique name
    const uniq = path.join(QA, 'drop-hero-2.png');
    fs.copyFileSync(girlPng, uniq);
    await cdp.dropFiles(stage.x, stage.y, [uniq]);
    await sleep(1200);
    const assets2 = await S('s.project.assets.length');
    const hrefAfter = await cdp.ev('location.href');
    record('V2', 'OS file drop onto Preview imports and never navigates away',
      assets2 === afterAssets + 1 && hrefBefore === hrefAfter,
      `assets ${afterAssets}→${assets2}; href unchanged=${hrefBefore === hrefAfter}`);

    /* ---------- V3: media card → timeline drag lands at track/time ---------- */
    const clipsBefore = await S('s.project.clips.length');
    const card = await rectOf(`[...document.querySelectorAll('[data-media-library] [role="button"]')].find(el => el.textContent.includes('drop-hero-2.png'))`);
    const lane = await rectOf(`document.querySelector('[data-track-lane="track-character"]')`);
    const pps = await S('s.pxPerSec');
    const dropX = lane.left + 32 * pps;
    await cdp.drag(card.x, card.y, dropX, lane.y, 16);
    await sleep(500);
    const landed = await S(`(() => { const c = s.project.clips.find(c => c.name === 'drop-hero-2.png'); return c ? { trackId: c.trackId, start: c.start } : null; })()`);
    const clipsAfter = await S('s.project.clips.length');
    record('V3', 'Dragging a media card onto the timeline lands a clip at that track/time',
      !!landed && landed.trackId === 'track-character' && Math.abs(landed.start - 32) < 1.2 && clipsAfter === clipsBefore + 1,
      `landed=${JSON.stringify(landed)} clips ${clipsBefore}→${clipsAfter}`);

    /* ---------- V4: character drag inside the preview moves it ---------- */
    await S('s.setPlayhead(4)');
    await sleep(500);
    const hit = await cdp.centerOf('[data-char-hit="sample-clip-char-1"]');
    const xBefore = await S(`s.project.clips.find(c => c.id === 'sample-clip-char-1').properties.x`);
    if (hit) await cdp.drag(hit.x, hit.y, hit.x + 70, hit.y + 16, 12);
    await sleep(400);
    const xAfter = await S(`s.project.clips.find(c => c.id === 'sample-clip-char-1').properties.x`);
    record('V4', 'Dragging the character in the preview moves it (base props, no keyframes)',
      !!hit && Math.abs((xAfter - xBefore) - 70) <= 4,
      `hit=${!!hit} properties.x ${xBefore}→${xAfter}`);

    /* ---------- V7a: preset Apply lands + reports (no-op audit 1/3) ---------- */
    await clickEl(navBtn('Animation'));
    await sleep(700);
    const kfBefore = await S(`s.project.clips.filter(c => c.type === 'character').reduce((n, c) => n + c.keyframes.length, 0)`);
    await clickEl(btnByText('Apply to character track'));
    await sleep(600);
    const kfAfter = await S(`s.project.clips.filter(c => c.type === 'character').reduce((n, c) => n + c.keyframes.length, 0)`);
    const noticePreset = await S('s.notice');
    record('V7a', 'Preset Apply writes keyframes onto a named character clip',
      kfAfter > kfBefore && /keyframes added to/.test(noticePreset || ''),
      `char keyframes ${kfBefore}→${kfAfter}; notice=${JSON.stringify(noticePreset)}`);

    /* ---------- V5: lip-sync is VISIBLE (facial channel) ---------- */
    const mouthKfBefore = await S(`s.project.clips.reduce((n, c) => n + c.keyframes.filter(k => k.property.startsWith('mouth.') || k.property.startsWith('jaw.')).length, 0)`);
    await clickEl(btnByText('Generate lip-sync'));
    await sleep(700);
    const lip = await S(`(() => { const c = s.project.clips.find(c => c.lipSync); return c ? { id: c.id, name: c.name, start: c.start, n: c.lipSync.visemeTimeline.length, tl: c.lipSync.visemeTimeline } : null; })()`);
    const mouthKfAfter = await S(`s.project.clips.reduce((n, c) => n + c.keyframes.filter(k => k.property.startsWith('mouth.') || k.property.startsWith('jaw.')).length, 0)`);
    const noticeLip = await S('s.notice');
    const livePreview = await cdp.ev(`!!document.querySelector('[data-testid="lipsync-live-preview"]')`);
    record('V5a', 'Lip-sync Apply writes the facial channel (no mouth/jaw keyframes, no chart jump)',
      !!lip && lip.n > 5 && mouthKfAfter === mouthKfBefore && /Lip-sync applied to/.test(noticeLip || '') && livePreview,
      `clip=${lip ? lip.name : 'none'} shapes=${lip ? lip.n : 0} mouthKfs ${mouthKfBefore}→${mouthKfAfter} livePreview=${livePreview} notice=${JSON.stringify(noticeLip)}`);
    // Visible mouth in the editor preview, changing with the dialogue.
    await clickEl(navBtn('Video Editor'));
    await sleep(600);
    let mouthA = null, mouthB = null, shotOk = false;
    if (lip) {
      const e1 = lip.tl.find(e => e.viseme !== 'rest' && e.viseme !== 'pause');
      const e2 = [...lip.tl].reverse().find(e => e.viseme !== 'rest' && e.viseme !== 'pause' && e.viseme !== e1.viseme && Math.abs(e.time - e1.time) > 0.25);
      await S(`s.setPlayhead(${lip.start + e1.time + 0.02})`);
      await sleep(450);
      mouthA = await cdp.ev(`document.querySelector('[data-mouth]')?.getAttribute('data-mouth') || null`);
      await cdp.screenshot(path.join(QA, 'electron-qa-lipsync.png'));
      shotOk = true;
      if (e2) {
        await S(`s.setPlayhead(${lip.start + e2.time + 0.02})`);
        await sleep(450);
        mouthB = await cdp.ev(`document.querySelector('[data-mouth]')?.getAttribute('data-mouth') || null`);
      }
    }
    record('V5b', 'Mouth overlay is on the character in the preview and changes with the dialogue',
      !!mouthA && (!lip || !mouthB || mouthB !== mouthA) && shotOk,
      `mouth at first viseme=${JSON.stringify(mouthA)} later=${JSON.stringify(mouthB)}`);

    /* ---------- V6: blink is VISIBLE ---------- */
    await clickEl(navBtn('Animation'));
    await sleep(600);
    await clickEl(btnByText('Generate blinks'));
    await sleep(600);
    const noticeBlink = await S('s.notice');
    const blinkInfo = await S(`(() => { const c = s.project.clips.find(c => c.keyframes.some(k => k.property === 'eye.L.scaleY' && k.value < 0.2)); return c ? { id: c.id, start: c.start, t: c.keyframes.find(k => k.property === 'eye.L.scaleY' && k.value < 0.2).time } : null; })()`);
    await clickEl(navBtn('Video Editor'));
    await sleep(500);
    let lids = false;
    if (blinkInfo) {
      await S(`s.setPlayhead(${blinkInfo.t})`);
      await sleep(500);
      lids = await cdp.ev(`!!document.querySelector('[data-eyelid="L"]')`);
      if (lids) await cdp.screenshot(path.join(QA, 'electron-qa-blink.png'));
    }
    record('V6', 'Blink Apply closes the eyelids on the character (overlay at blink centre)',
      !!blinkInfo && lids && /Blink track/.test(noticeBlink || ''),
      `blinkClip=${JSON.stringify(blinkInfo)} eyelidsDrawn=${lids} notice=${JSON.stringify(noticeBlink)}`);

    /* ---------- V11: timeline clip drag moves clip AND its keyframes ---------- */
    const dragClipInfo = await S(`(() => { const c = s.project.clips.find(c => c.type === 'character' && c.keyframes.length > 0); return c ? { id: c.id, start: c.start, kf: c.keyframes[0].time } : null; })()`);
    let v11ok = false, v11detail = 'no keyframed character clip found';
    if (dragClipInfo) {
      // Locate the clip block by its start offset within its lane.
      const laneEl = await rectOf(`document.querySelector('[data-track-lane="track-character"]')`);
      const ppsNow = await S('s.pxPerSec');
      const cx = laneEl.left + dragClipInfo.start * ppsNow + 30;
      await cdp.drag(cx, laneEl.y, cx + 2 * ppsNow, laneEl.y, 14);
      await sleep(500);
      const after = await S(`(() => { const c = s.project.clips.find(c => c.id === ${JSON.stringify(dragClipInfo.id)}); return { start: c.start, kf: c.keyframes[0].time }; })()`);
      const dStart = after.start - dragClipInfo.start;
      const dKf = after.kf - dragClipInfo.kf;
      // Snapping may shave the landing; what matters is clip and keyframe
      // moved TOGETHER by ~2s (v1.0.0 left the keyframes behind).
      v11ok = Math.abs(dStart - 2) < 0.4 && Math.abs(dKf - dStart) < 0.05;
      v11detail = `start ${dragClipInfo.start}→${after.start} keyframe ${dragClipInfo.kf}→${after.kf} (deltas ${dStart.toFixed(2)}/${dKf.toFixed(2)})`;
    }
    record('V11', 'Timeline drag moves a clip and its keyframes together (D2)', v11ok, v11detail);

    /* ---------- V10: Character Studio card drag → editor → timeline ---------- */
    await clickEl(navBtn('Character Studio'));
    await sleep(700);
    const charClipsBefore = await S(`s.project.clips.filter(c => c.type === 'character').length`);
    const cardEl = await rectOf(`document.querySelector('[data-testid="char-library"] > div')`);
    // Press on the card, move enough to trigger the view switch, then to the lane.
    await cdp.mouse('mousePressed', cardEl.x, cardEl.y - 30);
    for (let i = 1; i <= 6; i++) { await cdp.mouse('mouseMoved', cardEl.x + i * 8, cardEl.y - 30 + i * 4, { buttons: 1 }); await sleep(40); }
    await sleep(700); // editor view mounts
    const lane2 = await rectOf(`document.querySelector('[data-track-lane="track-character"]')`);
    const pps2 = await S('s.pxPerSec');
    const targetX = lane2.left + 34 * pps2;
    for (let i = 1; i <= 10; i++) { await cdp.mouse('mouseMoved', cardEl.x + (targetX - cardEl.x) * (i / 10), (cardEl.y) + (lane2.y - cardEl.y) * (i / 10), { buttons: 1 }); await sleep(30); }
    await cdp.mouse('mouseReleased', targetX, lane2.y);
    await sleep(600);
    const charClipsAfter = await S(`s.project.clips.filter(c => c.type === 'character').length`);
    const landedChar = await S(`(() => { const cs = s.project.clips.filter(c => c.type === 'character'); const c = cs[cs.length - 1]; return { start: c.start, trackId: c.trackId }; })()`);
    record('V10', 'Dragging a Character Studio card lands it on the Character track in the Editor',
      charClipsAfter === charClipsBefore + 1 && landedChar.trackId === 'track-character' && Math.abs(landedChar.start - 34) < 1.5,
      `char clips ${charClipsBefore}→${charClipsAfter} landed=${JSON.stringify(landedChar)}`);

    /* ---------- V9: media library polish (chips, waveform, badges) ---------- */
    await sleep(400);
    const chips = await cdp.ev(`[...document.querySelectorAll('[data-media-library] button')].map(b => b.textContent.trim()).filter(t => ['All','Video','Image','Audio','Characters'].includes(t))`);
    await clickEl(`[...document.querySelectorAll('[data-media-library] button')].find(b => b.textContent.trim() === 'Audio')`);
    await sleep(3500); // peaks decode
    const audioCard = await cdp.ev(`(() => { const cards = [...document.querySelectorAll('[data-media-library] [role="button"]')]; const a = cards.find(el => el.textContent.includes('bg_music')); return a ? { hasWaveSvg: !!a.querySelector('svg path'), badge: a.textContent.includes('AUDIO'), dur: /\\d+\\.\\ds/.test(a.textContent) } : null; })()`);
    record('V9', 'Media Library: category chips incl. Characters; audio cards show real waveform + badges',
      Array.isArray(chips) && chips.length === 5 && !!audioCard && audioCard.hasWaveSvg && audioCard.badge && audioCard.dur,
      `chips=${JSON.stringify(chips)} audioCard=${JSON.stringify(audioCard)}`);
    await cdp.screenshot(path.join(QA, 'electron-qa-editor.png'));

    /* ---------- V8: welcome screen cards (seeded recents) ---------- */
    const projJson = await S('JSON.stringify(s.project)');
    const proj = JSON.parse(projJson);
    proj.id = 'seed-proj-1';
    proj.name = 'Seeded Welcome Project';
    const JSZip = require(path.join(ROOT, 'node_modules', 'jszip'));
    const zip = new JSZip();
    zip.file('project.json', JSON.stringify(proj));
    const nxcsPath = path.join(home, 'Seeded Welcome Project.nxcs');
    fs.writeFileSync(nxcsPath, await zip.generateAsync({ type: 'nodebuffer' }));
    const cfgDir = path.join(home, '.config', 'nx-cartoon-studio');
    fs.mkdirSync(cfgDir, { recursive: true });
    fs.writeFileSync(path.join(cfgDir, 'recent-projects.json'), JSON.stringify([{
      id: 'seed-proj-1', name: 'Seeded Welcome Project', filePath: nxcsPath,
      updatedAt: new Date().toISOString(), durationSec: 30,
      thumbnailPath: path.join(ROOT, 'src', 'renderer', 'public', 'sample-assets', 'boy.png'),
    }]));
    await clickEl(navBtn('Home'));
    await cdp.waitFor(`!!document.querySelector('[data-recent-card]')`, 10000, 'recent card renders').catch(() => {});
    const cardInfo = await cdp.ev(`(() => { const card = document.querySelector('[data-recent-card]'); return card ? { text: card.textContent.slice(0, 120), hasOpen: !!card.querySelector('[data-recent-open]'), hasImg: !!card.querySelector('img') } : null; })()`);
    await cdp.screenshot(path.join(QA, 'electron-qa-welcome.png'));
    let opened = false;
    if (cardInfo) {
      await clickEl(`document.querySelector('[data-recent-open]')`);
      await sleep(900);
      opened = (await S('s.project.name')) === 'Seeded Welcome Project' && (await S('s.view')) === 'editor';
    }
    record('V8', 'Welcome: recent-project cards with thumbnail/duration and a working Open',
      !!cardInfo && cardInfo.hasOpen && cardInfo.hasImg && opened,
      `card=${JSON.stringify(cardInfo)} openedSeed=${opened}`);
    // Remove flow
    await clickEl(navBtn('Home'));
    await sleep(700);
    await clickEl(`document.querySelector('[data-recent-remove]')`);
    await sleep(500);
    const cardsLeft = await cdp.ev(`document.querySelectorAll('[data-recent-card]').length`);
    record('V8b', 'Welcome: Remove drops the card (file kept)', cardsLeft === 0, `cards after remove=${cardsLeft} fileExists=${fs.existsSync(nxcsPath)}`);

    /* ---------- V7b: refusal — no characters, no phantom clip ---------- */
    await S('s.newProject()');
    await sleep(300);
    await clickEl(navBtn('Animation'));
    await sleep(700);
    const clipsB = await S('s.project.clips.length');
    await clickEl(btnByText('Apply to character track'));
    await sleep(500);
    const clipsA = await S('s.project.clips.length');
    const noticeRefusal = await S('s.notice');
    record('V7b', 'Apply with no characters refuses plainly and creates NO phantom clip',
      clipsA === clipsB && /Nothing to animate/.test(noticeRefusal || ''),
      `clips ${clipsB}→${clipsA} notice=${JSON.stringify(noticeRefusal)}`);

    await cdp.screenshot(path.join(QA, 'electron-qa-animation.png'));
  } catch (e) {
    record('HARNESS', 'harness completed without throwing', false, String(e && e.message || e));
  } finally {
    fs.writeFileSync(path.join(QA, 'electron-verify11-results.json'), JSON.stringify(results, null, 2));
    const fails = results.filter(r => !r.ok).length;
    console.log(`\n${results.length - fails}/${results.length} scenarios passed`);
    cleanup();
    process.exit(fails ? 1 : 0);
  }
}

main();
