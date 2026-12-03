'use strict';
/* Phase 11 facial-bake pixel proof (scripts/verify-export-facial.js): render the SAME scene twice through
 * the shipped export graph — once plain, once with lip-sync (wide-open
 * viseme held) + a blink — and compare pixels at the mouth/eye anchors. */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ROOT = path.resolve(__dirname, '..');
const { buildExportArgs } = require(path.join(ROOT, 'dist/main/exportGraph.js'));
const { createEmptyProject, defaultProperties } = require(path.join(ROOT, 'dist/shared/types.js'));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-facial-'));
const W = 640, H = 360;
const bg = path.join(work, 'bg.png');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=0x87CEEB:s=${W}x${H}`, '-frames:v', '1', bg]);
// Character art: plain light face-coloured square (no painted mouth/eyes),
// so any dark pixels at the anchors must come from the overlays.
const chr = path.join(work, 'char.png');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0xF2C894:s=200x200', '-frames:v', '1', chr]);

function project(withFacial) {
  const p = createEmptyProject('Facial Bake Proof');
  p.width = W; p.height = H;
  p.assets = [
    { id: 'bg', name: 'bg', kind: 'image', sourcePath: bg, storedPath: '', duration: 0, width: W, height: H, sizeBytes: 1, thumbnail: null },
    { id: 'ch', name: 'hero', kind: 'image', sourcePath: chr, storedPath: '', duration: 0, width: 200, height: 200, sizeBytes: 1, thumbnail: null },
  ];
  const charClip = {
    id: 'c1', trackId: 'track-character', assetId: 'ch', name: 'hero', type: 'character', characterId: 'hero-x',
    start: 0, duration: 3, in: 0, out: 3, properties: defaultProperties(), keyframes: [],
  };
  if (withFacial) {
    charClip.lipSync = { dialogue: 'aaa', duration: 3, visemeTimeline: [{ time: 0.1, viseme: 'A' }, { time: 1.5, viseme: 'A' }] };
    // blink centred at 1.5s: eye scaleY 1 → 0.06 → 1
    charClip.keyframes = [
      { id: 'b1', time: 1.3, property: 'eye.L.scaleY', value: 1, easing: 'linear' },
      { id: 'b2', time: 1.5, property: 'eye.L.scaleY', value: 0.06, easing: 'linear' },
      { id: 'b3', time: 1.7, property: 'eye.L.scaleY', value: 1, easing: 'linear' },
      { id: 'b4', time: 1.3, property: 'eye.R.scaleY', value: 1, easing: 'linear' },
      { id: 'b5', time: 1.5, property: 'eye.R.scaleY', value: 0.06, easing: 'linear' },
      { id: 'b6', time: 1.7, property: 'eye.R.scaleY', value: 1, easing: 'linear' },
    ];
  }
  p.clips = [
    { id: 'v1', trackId: 'track-video', assetId: 'bg', name: 'bg', type: 'image', start: 0, duration: 3, in: 0, out: 3, properties: defaultProperties(), keyframes: [] },
    charClip,
  ];
  return p;
}

function render(withFacial, out) {
  const { args } = buildExportArgs(project(withFacial), { format: 'MP4', width: W, height: H, fps: 30, quality: 'High', outputPath: out }, work);
  const r = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (r.status !== 0) { console.error(r.stderr.slice(-1500)); throw new Error('render failed'); }
}
function framePx(mp4, t, x, y) {
  const raw = execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', mp4, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 });
  const i = (y * W + x) * 3;
  return [raw[i], raw[i + 1], raw[i + 2]];
}

const plain = path.join(work, 'plain.mp4');
const facial = path.join(work, 'facial.mp4');
render(false, plain);
render(true, facial);

// Character box: dispH = 0.46*360 ≈ 166, square art → dispW ≈ 166.
// characterLeftPct for characterId 'hero-x': compute the same way the graph does.
let hash = 0; const key = 'hero-x';
for (let i = 0; i < key.length; i++) hash = (hash * 31 + key.charCodeAt(i)) >>> 0;
const leftPct = 13 + (hash % 5) * 9.5;
const boxLeft = W * leftPct / 100, boxTop = H * 0.96 - 166;
const mouthX = Math.round(boxLeft + 0.5 * 166), mouthY = Math.round(boxTop + 0.284 * 166);
const eyeX = Math.round(boxLeft + 0.4795 * 166), eyeY = Math.round(boxTop + 0.25 * 166);
console.log('mouth anchor px:', mouthX, mouthY, ' eye anchor px:', eyeX, eyeY);
const mp = framePx(plain, 1.5, mouthX, mouthY);
const mf = framePx(facial, 1.5, mouthX, mouthY);
const ep = framePx(plain, 1.5, eyeX, eyeY);
const ef = framePx(facial, 1.5, eyeX, eyeY);
console.log('mouth plain=', mp, ' facial=', mf);
console.log('eye   plain=', ep, ' facial=', ef);
const mouthDiff = Math.abs(mp[0] - mf[0]) + Math.abs(mp[1] - mf[1]) + Math.abs(mp[2] - mf[2]);
const eyeDiff = Math.abs(ep[0] - ef[0]) + Math.abs(ep[1] - ef[1]) + Math.abs(ep[2] - ef[2]);
console.log('mouthDiff=', mouthDiff, ' eyeDiff=', eyeDiff);
console.log(mouthDiff > 60 && eyeDiff > 25 ? 'FACIAL BAKE PIXEL PROOF ✓ (mouth + eyelid land on the face in the exported MP4)' : 'FACIAL BAKE PROOF FAILED');
process.exit(mouthDiff > 60 && eyeDiff > 25 ? 0 : 1);
