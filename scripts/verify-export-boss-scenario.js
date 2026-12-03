/**
 * Boss's exact failing scenario from his v0.4.0 EXE session, end to end:
 * image clips whose file names contain SPACES (and one Bangla name with a
 * '#'), a text clip, and an audio clip — exported to MP4 through the SHIPPED
 * graph builder (dist/main/exportGraph.js) with real FFmpeg, with the
 * drawtext temp dir shaped like his Windows path (drive colon + spaces).
 * Validates with ffprobe: ~10 s duration, video + audio streams, and a
 * non-black frame pulled from the second image's segment.
 *
 * Run: npm run build:main && node scripts/verify-export-boss-scenario.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-boss-'));
// Media folder AND export temp dir both carry the hostile shapes: spaces,
// a drive-colon segment, and a Bangla file name with '#'.
const mediaDir = path.join(work, 'C:', 'Users', 'pc', 'My Pictures');
const tmpDir = path.join(work, 'C:', 'Users', 'pc', 'AppData', 'Local', 'Temp', 'nx-export-boss');
fs.mkdirSync(mediaDir, { recursive: true });
fs.mkdirSync(tmpDir, { recursive: true });

const img1 = path.join(mediaDir, 'Our Village_ A Peaceful Village.png'); // Boss's exact file name
const img2 = path.join(mediaDir, 'আমার ছবি #2.png');
const music = path.join(mediaDir, 'background music.mp3');
const output = path.join(work, 'boss-scenario-export.mp4');

execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0x2E7D32:s=800x450:d=1', '-frames:v', '1', img1]);
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=0xEF6C00:s=800x450:d=1', '-frames:v', '1', img2]);
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:d=10', '-c:a', 'libmp3lame', music]);

const asset = (id, name, kind, p, duration) => ({ id, name, kind, sourcePath: p, storedPath: '', duration, width: 800, height: 450, sizeBytes: fs.statSync(p).size, thumbnail: null, mime: 'png' });
const project = createEmptyProject('Boss Scenario Project');
project.assets = [
  asset('a1', 'Our Village_ A Peaceful Village.png', 'image', img1, 0),
  asset('a2', 'আমার ছবি #2.png', 'image', img2, 0),
  { ...asset('a3', 'background music.mp3', 'audio', music, 10), width: 0, height: 0, mime: 'mp3' },
];
const iclip = (id, assetId, name, start) => ({ id, trackId: 'track-video', assetId, name, type: 'image', start, duration: 5, in: 0, out: 5, properties: defaultProperties(), keyframes: [] });
project.clips = [
  iclip('c1', 'a1', 'Our Village_ A Peaceful Village.png', 0),
  iclip('c2', 'a2', 'আমার ছবি #2.png', 5),
  { id: 'c3', trackId: 'track-audio', assetId: 'a3', name: 'background music.mp3', type: 'audio', start: 0, duration: 10, in: 0, out: 10, properties: defaultProperties(), keyframes: [] },
  { id: 'c4', trackId: 'track-text', assetId: null, name: 'title', type: 'text', start: 0, duration: 10, in: 0, out: 10, properties: defaultProperties({ text: 'Our Village — A Peaceful Village' }), keyframes: [] },
];

const { args } = buildExportArgs(project, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: output }, tmpDir);
const run = spawnSync('ffmpeg', args, { encoding: 'utf8' });
if (run.status !== 0) { console.error('FFMPEG FAILED\n', (run.stderr || '').slice(-2500)); process.exit(1); }

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', output], { encoding: 'utf8' }));
const dur = parseFloat(probe.format.duration);
const kinds = probe.streams.map(s => s.codec_type);

// Pull a frame from the SECOND image's segment (t=7.5, orange) and confirm
// it actually rendered (a real, non-trivial PNG — not a black fallback).
const frame = path.join(work, 'frame-7.5.png');
execFileSync('ffmpeg', ['-y', '-ss', '7.5', '-i', output, '-frames:v', '1', frame]);
const frameBytes = fs.statSync(frame).size;

console.log(JSON.stringify({ output, durationSec: dur, streams: probe.streams.map(s => `${s.codec_type}:${s.codec_name}`), sizeBytes: fs.statSync(output).size, frameBytes }, null, 2));
if (!(dur > 9.4 && dur < 10.6)) { console.error('FAIL: unexpected duration'); process.exit(1); }
if (!kinds.includes('video') || !kinds.includes('audio')) { console.error('FAIL: missing streams'); process.exit(1); }
if (frameBytes < 4000) { console.error('FAIL: second-segment frame looks blank'); process.exit(1); }
console.log('BOSS SCENARIO EXPORT VERIFIED ✓');
