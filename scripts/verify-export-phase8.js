/**
 * Phase 8 end-to-end export proofs — transitions, clip effects, audio mixing.
 * Renders REAL projects through the SHIPPED graph builder
 * (dist/main/exportGraph.js) and checks the pixels/durations that come out:
 *  1. xfade transition: total duration shrinks by the transition length and
 *     the midpoint frame is a genuine blend of both scenes (purple, not a cut).
 *  2. Speed 2x halves a clip's rendered duration.
 *  3. Reverse swaps the first/last scene colours.
 *  4. Chroma key renders the keyed colour to black (composited over black).
 *  5. Combined eq+blur render + a two-clip audio mix (fades/pan/delay/master)
 *     produce a valid MP4 with both streams.
 * Run: npm run build:main && node scripts/verify-export-phase8.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-p8-'));
const outDir = path.join(__dirname, '..', 'samples', 'out');
fs.mkdirSync(outDir, { recursive: true });
let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };

function makeColor(file, color, dur) {
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=${color}:s=320x180:r=30:d=${dur}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);
  return file;
}
function makeTone(file, freq, dur) {
  execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `sine=frequency=${freq}:d=${dur}`, '-c:a', 'libmp3lame', file]);
  return file;
}
const asset = (id, name, kind, p, duration) => ({ id, name, kind, sourcePath: p, storedPath: '', duration, width: 320, height: 180, sizeBytes: fs.statSync(p).size, thumbnail: null, mime: 'mp4' });
const vclip = (id, assetId, start, duration, extra = {}) => ({
  id, trackId: 'track-video', assetId, name: id, type: 'video', start, duration, in: 0, out: duration,
  properties: defaultProperties(), keyframes: [], ...extra,
});
function render(project, name) {
  const output = path.join(outDir, name);
  const { args } = buildExportArgs(project, { format: 'MP4', width: 320, height: 180, fps: 30, quality: 'Medium', outputPath: output }, work);
  const run = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (run.status !== 0) { console.error('FFMPEG FAILED\n', (run.stderr || '').slice(-1500)); return null; }
  return output;
}
function probe(file) {
  return JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', file], { encoding: 'utf8' }));
}
function centerPixel(file, t) {
  const run = spawnSync('ffmpeg', ['-ss', String(t), '-i', file, '-frames:v', '1', '-vf', 'scale=2:2', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 });
  if (run.status !== 0 || !run.stdout || run.stdout.length < 3) return null;
  return { r: run.stdout[0], g: run.stdout[1], b: run.stdout[2] };
}

const red = makeColor(path.join(work, 'red.mp4'), 'red', 4);
const blue = makeColor(path.join(work, 'blue.mp4'), 'blue', 4);
const green = makeColor(path.join(work, 'green.mp4'), 'lime', 2);
const twoTone = path.join(work, 'twotone.mp4');
{
  const a = makeColor(path.join(work, 'tt-a.mp4'), 'red', 1);
  const b = makeColor(path.join(work, 'tt-b.mp4'), 'blue', 1);
  execFileSync('ffmpeg', ['-y', '-i', a, '-i', b, '-filter_complex', '[0:v][1:v]concat=n=2:v=1:a=0[v]', '-map', '[v]', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', twoTone]);
}
const toneA = makeTone(path.join(work, 'toneA.mp3'), 440, 6);
const toneB = makeTone(path.join(work, 'toneB.mp3'), 660, 4);

/* 1 — transition blend + duration */
{
  const p = createEmptyProject('P8 Transition');
  p.assets = [asset('a1', 'red.mp4', 'video', red, 4), asset('a2', 'blue.mp4', 'video', blue, 4)];
  p.clips = [
    vclip('c1', 'a1', 0, 2),
    vclip('c2', 'a2', 2, 2, { transitionIn: { type: 'fade', duration: 1 } }),
  ];
  const out = render(p, 'phase8-transition.mp4');
  check('transition render produced', !!out);
  if (out) {
    const dur = parseFloat(probe(out).format.duration);
    check('transition output duration ≈ 3s (2+2−1)', dur > 2.7 && dur < 3.4, `${dur.toFixed(2)}s`);
    const mid = centerPixel(out, 1.5);
    check('mid-transition frame blends both scenes', !!mid && mid.r > 60 && mid.b > 60, mid ? `rgb(${mid.r},${mid.g},${mid.b})` : 'no frame');
    const early = centerPixel(out, 0.4);
    check('pre-transition frame is pure scene A', !!early && early.r > 150 && early.b < 80, early ? `rgb(${early.r},${early.g},${early.b})` : '');
    const late = centerPixel(out, 2.6);
    check('post-transition frame is pure scene B', !!late && late.b > 120 && late.r < 80, late ? `rgb(${late.r},${late.g},${late.b})` : '');
  }
}

/* 2 — speed */
{
  const p = createEmptyProject('P8 Speed');
  p.assets = [asset('a1', 'red.mp4', 'video', red, 4)];
  p.clips = [vclip('c1', 'a1', 0, 4, { effects: { brightness: 0, contrast: 1, saturation: 1, blur: 0, chromaKey: null, speed: 2, reverse: false, mask: null } })];
  const out = render(p, 'phase8-speed.mp4');
  check('speed render produced', !!out);
  if (out) {
    const dur = parseFloat(probe(out).format.duration);
    check('speed 2x output duration ≈ 2s', dur > 1.7 && dur < 2.4, `${dur.toFixed(2)}s`);
  }
}

/* 3 — reverse */
{
  const p = createEmptyProject('P8 Reverse');
  p.assets = [asset('a1', 'twotone.mp4', 'video', twoTone, 2)];
  p.clips = [vclip('c1', 'a1', 0, 2, { effects: { brightness: 0, contrast: 1, saturation: 1, blur: 0, chromaKey: null, speed: 1, reverse: true, mask: null } })];
  const out = render(p, 'phase8-reverse.mp4');
  check('reverse render produced', !!out);
  if (out) {
    const first = centerPixel(out, 0.2);
    const last = centerPixel(out, 1.8);
    check('reversed: first frame is the old LAST scene (blue)', !!first && first.b > 120 && first.r < 80, first ? `rgb(${first.r},${first.g},${first.b})` : '');
    check('reversed: last frame is the old FIRST scene (red)', !!last && last.r > 150 && last.b < 80, last ? `rgb(${last.r},${last.g},${last.b})` : '');
  }
}

/* 4 — chroma key over black */
{
  const p = createEmptyProject('P8 Chroma');
  p.assets = [asset('a1', 'green.mp4', 'video', green, 2)];
  p.clips = [vclip('c1', 'a1', 0, 2, { effects: { brightness: 0, contrast: 1, saturation: 1, blur: 0, chromaKey: { enabled: true, color: '#00ff00', tolerance: 40 }, speed: 1, reverse: false, mask: null } })];
  const out = render(p, 'phase8-chroma.mp4');
  check('chroma render produced', !!out);
  if (out) {
    const px = centerPixel(out, 0.5);
    check('keyed colour renders (near) black', !!px && px.g < 60 && px.r < 60 && px.b < 60, px ? `rgb(${px.r},${px.g},${px.b})` : '');
  }
}

/* 5 — combined effects + full audio mix */
{
  const p = createEmptyProject('P8 Combined');
  p.settings.masterVolume = 0.9;
  p.assets = [
    asset('a1', 'red.mp4', 'video', red, 4),
    { ...asset('a2', 'toneA.mp3', 'audio', toneA, 6), width: 0, height: 0 },
    { ...asset('a3', 'toneB.mp3', 'audio', toneB, 4), width: 0, height: 0 },
  ];
  p.clips = [
    vclip('c1', 'a1', 0, 3, { effects: { brightness: 0.25, contrast: 1.3, saturation: 0.7, blur: 5, chromaKey: null, speed: 1, reverse: false, mask: null } }),
    { id: 'au1', trackId: 'track-audio', assetId: 'a2', name: 'toneA', type: 'audio', start: 0, duration: 3, in: 0, out: 3, properties: defaultProperties({ volume: 0.8, fadeIn: 0.5, fadeOut: 0.5, pan: -0.4 }), keyframes: [] },
    { id: 'au2', trackId: 'track-audio', assetId: 'a3', name: 'toneB', type: 'audio', start: 1, duration: 2, in: 0, out: 2, properties: defaultProperties({ volume: 0.7, pan: 0.4 }), keyframes: [] },
  ];
  const out = render(p, 'phase8-combined.mp4');
  check('combined effects + mix render produced', !!out);
  if (out) {
    const pr = probe(out);
    const kinds = pr.streams.map(s => s.codec_type).sort();
    check('combined output has video+audio streams', kinds.includes('video') && kinds.includes('audio'), kinds.join(','));
    const dur = parseFloat(pr.format.duration);
    check('combined output duration ≈ 3s', dur > 2.7 && dur < 3.4, `${dur.toFixed(2)}s`);
  }
}

console.log(failures === 0 ? 'PHASE 8 EXPORT PROOFS: ALL PASS ✓' : `PHASE 8 EXPORT PROOFS: ${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
