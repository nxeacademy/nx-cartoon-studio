/**
 * Phase 10 golden-path export regressions — two shipped bugs that only a
 * real multi-clip project with a transition AND shorter audio exposes:
 *  1. xfade after a concat junction failed to configure ("First input
 *     link main timebase (1/1000000) do not match … (1/30)") because
 *     concat re-bases its output to AVTB while a fresh segment keeps the
 *     fps filter's timebase. Segments now carry settb=AVTB.
 *  2. `-shortest` truncated the whole export to the AUDIO length when
 *     the music ended before the video (39.5 s timeline + 24 s music
 *     exported as 24.0 s). The audio is now silence-padded/trimmed to
 *     the video duration and `-shortest` is gone.
 * Project: red 2 s + green 2 s (concat) + blue 2 s with a 0.5 s fade
 * (xfade AFTER the concat) + a 2 s tone. Expected output: 5.5 s of
 * video, mid-fade frame a green/blue blend, audio stream present.
 * Run: npm run build && node scripts/verify-export-phase10.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');

let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-phase10-'));
const outDir = path.join(__dirname, '..', 'samples', 'out');
fs.mkdirSync(outDir, { recursive: true });
const output = path.join(outDir, 'phase10-export.mp4');

const mkClip = (id, color, dur) => {
  const f = path.join(work, `${id}.mp4`);
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=640x360:r=30:d=${dur}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', f]);
  return f;
};
const tone = path.join(work, 'tone.mp3');
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:d=2', '-c:a', 'libmp3lame', tone]);

const asset = (id, name, kind, p, duration) => ({ id, name, kind, sourcePath: p, storedPath: '', duration, width: 640, height: 360, sizeBytes: fs.statSync(p).size, thumbnail: null, mime: 'mp4' });
const project = createEmptyProject('Phase 10 Regression Project');
project.assets = [
  asset('a1', 'red.mp4', 'video', mkClip('red', 'red', 2), 2),
  asset('a2', 'green.mp4', 'video', mkClip('green', 'green', 2), 2),
  asset('a3', 'blue.mp4', 'video', mkClip('blue', 'blue', 2), 2),
  { ...asset('a4', 'tone.mp3', 'audio', tone, 2), width: 0, height: 0 },
];
const vclip = (id, assetId, start, transitionIn = null) => ({
  id, trackId: 'track-video', assetId, name: assetId, type: 'video', start, duration: 2, in: 0, out: 2,
  properties: defaultProperties(), keyframes: [], transitionIn,
});
project.clips = [
  vclip('c1', 'a1', 0),
  vclip('c2', 'a2', 2),
  vclip('c3', 'a3', 4, { type: 'fade', duration: 0.5 }),
  { id: 'c4', trackId: 'track-audio', assetId: 'a4', name: 'tone', type: 'audio', start: 0, duration: 2, in: 0, out: 2, properties: defaultProperties(), keyframes: [] },
];

const { args } = buildExportArgs(project, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: output }, work);
check('graph carries no -shortest', !args.includes('-shortest'));
const run = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
check('FFmpeg render succeeds (xfade after concat configures)', run.status === 0,
  run.status === 0 ? '' : (run.stderr || '').split('\n').filter(l => /xfade|Error/i.test(l)).slice(0, 2).join(' | '));
if (run.status !== 0) { console.log('PHASE 10 EXPORT REGRESSION: ABORTED'); process.exit(1); }

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', output], { encoding: 'utf8' }));
const dur = parseFloat(probe.format.duration);
check('duration ≈ 5.5 s (2+2+2 − 0.5 fade), NOT truncated to the 2 s audio', dur > 5.2 && dur < 5.8, `${dur.toFixed(2)}s`);
const vStream = probe.streams.find(s => s.codec_type === 'video');
const aStream = probe.streams.find(s => s.codec_type === 'audio');
check('video + audio streams present', !!vStream && !!aStream, probe.streams.map(s => s.codec_name).join('+'));
check('audio stream padded to the video length', !!aStream && parseFloat(aStream.duration) > 5.2, aStream ? `${parseFloat(aStream.duration).toFixed(2)}s` : 'none');

function pixelAt(t) {
  const r = spawnSync('ffmpeg', ['-v', 'error', '-ss', String(t), '-i', output, '-frames:v', '1', '-vf', 'scale=2:2', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 });
  if (r.status !== 0 || r.stdout.length < 3) return null;
  return { r: r.stdout[0], g: r.stdout[1], b: r.stdout[2] };
}
const mid = pixelAt(3.75); // fade runs 3.5–4.0 between green and blue
// A true blend: BOTH g and b strongly present (pure green has b≈0, pure
// blue has g≈0). Measured rgb(0,58,136) vs the ideal 50/50 (0,64,127).
check('mid-fade frame blends green and blue', !!mid && mid.g > 45 && mid.b > 90 && mid.r < 90, mid ? `rgb(${mid.r},${mid.g},${mid.b})` : 'no frame');
const early = pixelAt(1);
check('first segment is red', !!early && early.r > 150 && early.g < 90, early ? `rgb(${early.r},${early.g},${early.b})` : '');
const late = pixelAt(5.2);
check('last segment is blue (render reached the third clip)', !!late && late.b > 120 && late.r < 90, late ? `rgb(${late.r},${late.g},${late.b})` : '');

console.log(failures === 0 ? 'PHASE 10 EXPORT REGRESSION VERIFIED ✓' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
