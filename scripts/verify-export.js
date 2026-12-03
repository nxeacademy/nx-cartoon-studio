/**
 * End-to-end sample export verification.
 * Generates two short color clips + a tone with FFmpeg, builds a project,
 * runs the SHIPPED export graph builder (dist/main/exportGraph.js) through
 * FFmpeg, then validates the MP4 with ffprobe (duration + streams).
 * Run: npm run build:main && node scripts/verify-export.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-sample-'));
const outDir = path.join(__dirname, '..', 'samples', 'out');
fs.mkdirSync(outDir, { recursive: true });
const clipA = path.join(work, 'clipA.mp4');
const clipB = path.join(work, 'clipB.mp4');
const tone = path.join(work, 'tone.mp3');
const output = path.join(outDir, 'sample-export.mp4');

execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipA]);
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipB]);
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:d=4', '-c:a', 'libmp3lame', tone]);

const asset = (id, name, kind, p, duration) => ({ id, name, kind, sourcePath: p, storedPath: '', duration, width: 640, height: 360, sizeBytes: fs.statSync(p).size, thumbnail: null, mime: 'mp4' });
const project = createEmptyProject('Sample Export Project');
project.assets = [asset('a1', 'clipA.mp4', 'video', clipA, 2), asset('a2', 'clipB.mp4', 'video', clipB, 2), { ...asset('a3', 'tone.mp3', 'audio', tone, 4), width: 0, height: 0 }];
const vclip = (id, assetId, start) => ({ id, trackId: 'track-video', assetId, name: assetId, type: 'video', start, duration: 2, in: 0, out: 2, properties: defaultProperties(), keyframes: [] });
project.clips = [
  vclip('c1', 'a1', 0), vclip('c2', 'a2', 2),
  { id: 'c3', trackId: 'track-audio', assetId: 'a3', name: 'tone', type: 'audio', start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties(), keyframes: [] },
  { id: 'c4', trackId: 'track-text', assetId: null, name: 'title', type: 'text', start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties({ text: 'NX Sample' }), keyframes: [] },
];

const { args } = buildExportArgs(project, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: output }, work);
const run = spawnSync('ffmpeg', args, { encoding: 'utf8' });
if (run.status !== 0) { console.error('FFMPEG FAILED\n', (run.stderr || '').slice(-2000)); process.exit(1); }

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', output], { encoding: 'utf8' }));
const dur = parseFloat(probe.format.duration);
const kinds = probe.streams.map(s => s.codec_type).sort();
console.log(JSON.stringify({ output, durationSec: dur, streams: probe.streams.map(s => `${s.codec_type}:${s.codec_name}`), sizeBytes: fs.statSync(output).size }, null, 2));
if (!(dur > 3.4 && dur < 4.6)) { console.error('FAIL: unexpected duration'); process.exit(1); }
if (!kinds.includes('video') || !kinds.includes('audio')) { console.error('FAIL: missing streams'); process.exit(1); }
console.log('SAMPLE EXPORT VERIFIED ✓');
