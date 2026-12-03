'use strict';
/**
 * Phase 11 (F8) end-to-end verification — the ENAMETOOLONG fix.
 *
 * Boss's v1.0.0 export of "Three-Scene Storyboard" died instantly with
 * `spawn ENAMETOOLONG`: the whole filter graph was passed inline as a
 * -filter_complex argv entry and blew past the Windows command-line
 * limit (~32,767 chars). This verifier builds a project of that shape
 * and scale — many keyframed character clips (48 bake segments each),
 * transitions, drawtext subtitles, long Windows-style asset paths —
 * and proves:
 *   1. the generated graph is LONGER than 32,767 chars (the old code
 *      would have failed to even start FFmpeg on Windows),
 *   2. no single argv entry comes anywhere near the limit (the graph
 *      travels via -filter_complex_script),
 *   3. a real FFmpeg render of that project succeeds and the output
 *      ffprobe-validates (duration + h264/aac streams).
 * Run: npm run build:main && node scripts/verify-export-long-graph.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');

let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-long-graph-'));
// Mirror the Windows path shape on POSIX: a real directory named "C:"
// with the deep, long folder names of Boss's Downloads project.
const winDir = path.join(work, 'C:', 'Users', 'pc', 'Downloads', 'My Cartoon Project With A Very Long Name', 'Assets', 'Characters', 'Scene One');
fs.mkdirSync(winDir, { recursive: true });

const W = 640, H = 360;
const bgPath = path.join(winDir, 'village-background-with-a-long-descriptive-name.png');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `color=c=0x204060:s=${W}x${H}`, '-frames:v', '1', bgPath]);
const charPath = path.join(winDir, 'hero-character-standing-pose-with-a-long-name.png');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0xffcc33:s=120x160', '-frames:v', '1', charPath]);
const tonePath = path.join(winDir, 'background-music-loop-for-the-whole-cartoon.mp3');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:d=30', '-c:a', 'libmp3lame', tonePath]);

const asset = (id, name, kind, p, w = 0, h = 0) => ({ id, name, kind, sourcePath: p, storedPath: '', duration: 30, width: w, height: h, sizeBytes: fs.statSync(p).size, thumbnail: null, mime: 'png' });
const project = createEmptyProject('Three-Scene Storyboard');
project.assets = [
  asset('bg', 'village bg', 'image', bgPath, W, H),
  asset('hero', 'hero', 'image', charPath, 120, 160),
  asset('music', 'music', 'audio', tonePath),
];
const clip = (partial) => ({ id: 'x', trackId: 'track-video', assetId: null, name: 'c', type: 'video', start: 0, duration: 3, in: 0, out: 3, properties: defaultProperties(), keyframes: [], ...partial });
project.clips = [
  clip({ id: 'bg1', assetId: 'bg', type: 'image', start: 0, duration: 10, out: 10 }),
  clip({ id: 'bg2', assetId: 'bg', type: 'image', start: 10, duration: 10, out: 10, transitionIn: { type: 'fade', duration: 1 } }),
  clip({ id: 'bg3', assetId: 'bg', type: 'image', start: 20, duration: 10, out: 10, transitionIn: { type: 'dissolve', duration: 1 } }),
  clip({ id: 'music', trackId: 'track-audio', assetId: 'music', type: 'audio', start: 0, duration: 30, out: 30 }),
];
// 18 character clips × dense transform keyframes → hundreds of baked
// overlay segments, exactly the graph bulk that killed v1.0.0.
for (let i = 0; i < 18; i++) {
  const keyframes = [];
  for (let t = 0; t <= 28; t += 2) {
    keyframes.push({ id: `k${i}-${t}x`, time: i + t * 0.2, property: 'x', value: Math.sin(t) * 120, easing: 'linear' });
    keyframes.push({ id: `k${i}-${t}y`, time: i + t * 0.2, property: 'y', value: Math.cos(t) * 30, easing: 'linear' });
    keyframes.push({ id: `k${i}-${t}s`, time: i + t * 0.2, property: 'scale', value: 0.8 + (t % 5) * 0.1, easing: 'linear' });
  }
  project.clips.push(clip({
    id: `hero${i}`, trackId: 'track-character', assetId: 'hero', type: 'character',
    start: i, duration: 12, out: 12, keyframes,
  }));
}
for (let i = 0; i < 10; i++) {
  project.clips.push(clip({
    id: `sub${i}`, trackId: 'track-text', type: 'text', start: i * 3, duration: 2.5, out: 2.5,
    properties: defaultProperties({ text: `Dialogue subtitle number ${i}: the hero says something important here!` }),
  }));
}

const output = path.join(work, 'Three-Scene Storyboard.mp4');
const { args, filterGraph, filterGraphPath } = buildExportArgs(project, { format: 'MP4', width: W, height: H, fps: 30, quality: 'High', outputPath: output }, work);

check('graph exceeds the Windows command-line limit', filterGraph.length > 32767, `graph = ${filterGraph.length} chars`);
check('graph is passed via -filter_complex_script, not inline', args.includes('-filter_complex_script') && !args.includes('-filter_complex'));
const maxArg = Math.max(...args.map(a => a.length));
check('every argv entry is far below the limit', maxArg < 2048, `longest argv entry = ${maxArg} chars`);
check('graph script file exists and matches', fs.existsSync(filterGraphPath) && fs.readFileSync(filterGraphPath, 'utf8') === filterGraph);

const run = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
if (run.status !== 0) console.error((run.stderr || '').slice(-2000));
check('real FFmpeg render succeeds', run.status === 0);
if (run.status === 0) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', output], { encoding: 'utf8' }));
  const dur = parseFloat(probe.format.duration);
  const kinds = probe.streams.map(s => `${s.codec_type}:${s.codec_name}`);
  check('output ffprobe-valid (h264 + aac, ~28s)', kinds.includes('video:h264') && kinds.includes('audio:aac') && dur > 26 && dur < 30, `duration=${dur.toFixed(2)} streams=${kinds.join(',')}`);
}
console.log(failures === 0 ? 'LONG-GRAPH EXPORT VERIFIED ✓' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
