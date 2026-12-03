/**
 * Phase 9 end-to-end verification — the character-layer bake.
 *
 * Renders two projects through the SHIPPED export graph builder
 * (dist/main/exportGraph.js) and proves with PIXELS, not log lines:
 *  1. A character with x keyframes (0 → +220 over 6 s) is at the
 *     expected left position early and the expected right position
 *     late (red-pixel centroid of extracted frames).
 *  2. A second, static character sits at its preview position, and
 *     its opacity keyframes (1 → 0.2) visibly fade it; after its clip
 *     ends it is gone (background colour restored).
 *  3. Rotation direction matches the preview (CSS/Pixi clockwise):
 *     a half-red/half-blue sprite rotated +90° shows red on TOP.
 *  4. Both outputs are ffprobe-valid (duration + streams).
 * Also dumps the two motion frames as PNGs for the QA screenshot set.
 * Run: npm run build:main && node scripts/verify-export-phase9.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');
const { characterLeftPct } = require('../dist/shared/timeline.js');

const W = 640, H = 360;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-phase9-'));
const outDir = path.join(__dirname, '..', 'samples', 'out');
fs.mkdirSync(outDir, { recursive: true });
const qaDir = path.resolve(__dirname, '..', '..', '..', 'hidden_files', 'qa');

let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };

/* ---------- test media ---------- */
const png = (name, source) => {
  const p = path.join(work, name);
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', source, '-frames:v', '1', p]);
  return p;
};
const bgPng = png('bg.png', `color=c=0x000080:s=${W}x${H}`);
const redPng = png('red.png', 'color=c=red:s=100x100');
const greenPng = png('green.png', 'color=c=0x00ff00:s=100x100');
const halfPng = path.join(work, 'half.png');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=50x100', '-f', 'lavfi', '-i', 'color=c=blue:s=50x100', '-filter_complex', 'hstack=inputs=2', '-frames:v', '1', halfPng]);

const asset = (id, name, p, w = 100, h = 100) => ({ id, name, kind: 'image', sourcePath: p, storedPath: '', duration: 0, width: w, height: h, sizeBytes: fs.statSync(p).size, thumbnail: null, mime: 'png' });
const kf = (time, property, value) => ({ id: `k${time}-${property}`, time, property, value, easing: 'linear' });

function render(project, output) {
  const { args } = buildExportArgs(project, { format: 'MP4', width: W, height: H, fps: 30, quality: 'High', outputPath: output }, work);
  const run = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  if (run.status !== 0) { console.error('FFMPEG FAILED\n', (run.stderr || '').slice(-2500)); process.exit(1); }
  return JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', output], { encoding: 'utf8' }));
}
function frameAt(file, t) {
  return execFileSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 64 * 1024 * 1024 });
}
const px = (buf, x, y) => { const i = (y * W + x) * 3; return [buf[i], buf[i + 1], buf[i + 2]]; };
function redCentroidX(buf) {
  let sum = 0, n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const [r, g, b] = px(buf, x, y);
    if (r > 150 && g < 90 && b < 90) { sum += x; n++; }
  }
  return n ? { cx: sum / n, n } : { cx: -1, n: 0 };
}
function saveFramePng(file, t, dest) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', dest]);
}

/* ---------- project 1: motion + static fade ---------- */
const p1 = createEmptyProject('Phase 9 — Character Bake');
p1.width = W; p1.height = H;
p1.assets = [asset('bg', 'bg.png', bgPng, W, H), asset('red', 'red.png', redPng), asset('green', 'green.png', greenPng)];
p1.clips = [
  { id: 'bgc', trackId: 'track-video', assetId: 'bg', name: 'bg', type: 'image', start: 0, duration: 6, in: 0, out: 6, properties: defaultProperties(), keyframes: [] },
  {
    id: 'mover', trackId: 'track-character', assetId: 'red', name: 'Mover', type: 'character', start: 0, duration: 6, in: 0, out: 6,
    properties: defaultProperties(), keyframes: [kf(0, 'x', 0), kf(6, 'x', 220)],
  },
  {
    id: 'fader', trackId: 'track-character', assetId: 'green', name: 'Fader', type: 'character', start: 1, duration: 4, in: 0, out: 4,
    properties: defaultProperties({ x: 222, y: -150 }), keyframes: [kf(1, 'opacity', 1), kf(5, 'opacity', 0.2)],
  },
];
const out1 = path.join(outDir, 'phase9-character-bake.mp4');
const probe1 = render(p1, out1);
const dur1 = parseFloat(probe1.format.duration);
check('bake render: duration ≈ 6 s', dur1 > 5.7 && dur1 < 6.4, `${dur1.toFixed(2)}s`);
check('bake render: video + audio streams', probe1.streams.some(s => s.codec_type === 'video') && probe1.streams.some(s => s.codec_type === 'audio'), probe1.streams.map(s => s.codec_type).join(','));

// Expected geometry (preview math at project = export resolution):
// dispH = dispW = 0.46*360 = 165.6 (square assets); the slot's LEFT
// edge is 640*slot and the CENTRE is left + dispW/2 (the preview
// convention — Phase 11 parity fix); mover cx(t) = centre + x(t),
// x(t) = 220*t/6. The 220 range keeps the sprite fully in frame.
const moverBase = 640 * (characterLeftPct({ id: 'mover', characterId: null }) / 100) + (0.46 * 360) / 2;
const early = redCentroidX(frameAt(out1, 0.75));
const late = redCentroidX(frameAt(out1, 5.25));
check('mover present early', early.n > 500, `${early.n} red px`);
check('mover early position ≈ centre + 27.5', Math.abs(early.cx - (moverBase + 27.5)) <= 25, `centroid ${early.cx.toFixed(1)} vs ${(moverBase + 27.5).toFixed(1)}`);
check('mover late position ≈ centre + 192.5', Math.abs(late.cx - (moverBase + 192.5)) <= 25, `centroid ${late.cx.toFixed(1)} vs ${(moverBase + 192.5).toFixed(1)}`);
check('mover actually moved right', late.cx - early.cx > 150, `Δ ${(late.cx - early.cx).toFixed(1)} px`);

const fEarly = frameAt(out1, 2.0);
const fLate = frameAt(out1, 4.6);
const fGone = frameAt(out1, 5.75);
const gEarly = px(fEarly, 548, 113)[1];
const gLate = px(fLate, 548, 113)[1];
const gGone = px(fGone, 548, 113);
check('fader visible at t=2 (opacity .75)', gEarly > 140, `G=${gEarly}`);
check('fader faded at t=4.6 (opacity .25)', gLate > 15 && gLate < gEarly - 60, `G=${gLate} vs ${gEarly}`);
check('fader gone after its clip ends', gGone[1] < 20 && gGone[2] > 90, `rgb(${gGone.join(',')})`);
check('mover still present at t=5.75', redCentroidX(fGone).n > 500, `${redCentroidX(fGone).n} red px`);

if (fs.existsSync(qaDir)) {
  saveFramePng(out1, 0.75, path.join(qaDir, 'qa9-export-frame-early.png'));
  saveFramePng(out1, 5.25, path.join(qaDir, 'qa9-export-frame-late.png'));
  // Side-by-side pair on one canvas for the screenshot deliverable.
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', path.join(qaDir, 'qa9-export-frame-early.png'), '-i', path.join(qaDir, 'qa9-export-frame-late.png'), '-filter_complex', 'hstack=inputs=2', '-frames:v', '1', path.join(qaDir, 'qa9-export-motion-pair.png')]);
}

/* ---------- project 2: rotation direction ---------- */
const p2 = createEmptyProject('Phase 9 — Rotation');
p2.width = W; p2.height = H;
p2.assets = [asset('bg', 'bg.png', bgPng, W, H), asset('half', 'half.png', halfPng)];
p2.clips = [
  { id: 'bgc', trackId: 'track-video', assetId: 'bg', name: 'bg', type: 'image', start: 0, duration: 2, in: 0, out: 2, properties: defaultProperties(), keyframes: [] },
  { id: 'rot', trackId: 'track-character', assetId: 'half', name: 'Rotator', type: 'character', start: 0, duration: 2, in: 0, out: 2, properties: defaultProperties({ rotation: 90 }), keyframes: [] },
];
const out2 = path.join(outDir, 'phase9-rotation.mp4');
render(p2, out2);
const rf = frameAt(out2, 1.0);
// Centre ≈ (slot-left + dispW/2, 263) with the identity slot for 'rot'.
// +90° clockwise (preview) puts the red LEFT half on TOP.
const rotCx = Math.round(640 * (characterLeftPct({ id: 'rot', characterId: null }) / 100) + (0.46 * 360) / 2);
const above = px(rf, rotCx, 223);
const below = px(rf, rotCx, 303);
check('rotation +90°: red half on top (clockwise, like the preview)', above[0] > 150 && above[2] < 90, `above rgb(${above.join(',')})`);
check('rotation +90°: blue half at bottom', below[2] > 120 && below[0] < 90, `below rgb(${below.join(',')})`);

console.log(failures === 0 ? 'PHASE 9 CHARACTER BAKE VERIFIED ✓' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
