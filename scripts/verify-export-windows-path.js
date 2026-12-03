/**
 * Regression proof for the v0.3.0 WINDOWS export failure.
 *
 * Boss's EXE failed because drawtext's textfile argument carried an
 * unescaped Windows temp path (C:\Users\…\nx-export-…\text-0.txt) — FFmpeg's
 * option parser treated the drive colon as an option separator and aborted
 * the graph. POSIX temp paths have no drive colon, so Linux CI never saw it.
 *
 * This script mirrors the Windows path shape on POSIX — a real directory
 * literally named "C:" — builds a project with video + text + audio (the
 * same graph shape as the failing export), runs the SHIPPED graph builder
 * (dist/main/exportGraph.js) with that colon temp dir, renders with real
 * FFmpeg, and validates the MP4 with ffprobe.
 *
 * Run: npm run build:main && node scripts/verify-export-windows-path.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-winpath-'));
// The Windows-shaped temp dir: …/C:/Users/pc/AppData/Local/Temp/nx-export-xyz
const colonTmp = path.join(work, 'C:', 'Users', 'pc', 'AppData', 'Local', 'Temp', 'nx-export-xyz');
fs.mkdirSync(colonTmp, { recursive: true });

const clipA = path.join(work, 'clipA.mp4');
const tone = path.join(work, 'tone.mp3');
const output = path.join(work, 'winpath-export.mp4');
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipA]);
execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:d=4', '-c:a', 'libmp3lame', tone]);

const asset = (id, name, kind, p, duration) => ({ id, name, kind, sourcePath: p, storedPath: '', duration, width: 640, height: 360, sizeBytes: fs.statSync(p).size, thumbnail: null, mime: 'mp4' });
const project = createEmptyProject('Windows Path Export Project');
project.assets = [asset('a1', 'clipA.mp4', 'video', clipA, 4), { ...asset('a3', 'tone.mp3', 'audio', tone, 4), width: 0, height: 0 }];
project.clips = [
  { id: 'c1', trackId: 'track-video', assetId: 'a1', name: 'clipA', type: 'video', start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties(), keyframes: [] },
  { id: 'c3', trackId: 'track-audio', assetId: 'a3', name: 'tone', type: 'audio', start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties(), keyframes: [] },
  { id: 'c4', trackId: 'track-text', assetId: null, name: 'title', type: 'text', start: 1, duration: 3, in: 0, out: 3, properties: defaultProperties({ text: 'Windows Path OK' }), keyframes: [] },
];

const { args } = buildExportArgs(project, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: output }, colonTmp);
const graph = args[args.indexOf('-filter_complex') + 1];
console.log('textfile arg:', graph.match(/textfile='[^']*'/)?.[0]);
if (!graph.includes('C\\:/')) { console.error('FAIL: drive colon not escaped in graph'); process.exit(1); }

const run = spawnSync('ffmpeg', args, { encoding: 'utf8' });
if (run.status !== 0) { console.error('FFMPEG FAILED\n', (run.stderr || '').slice(-2000)); process.exit(1); }

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', output], { encoding: 'utf8' }));
const dur = parseFloat(probe.format.duration);
const kinds = probe.streams.map(s => s.codec_type).sort();
console.log(JSON.stringify({ output, durationSec: dur, streams: probe.streams.map(s => `${s.codec_type}:${s.codec_name}`), sizeBytes: fs.statSync(output).size }, null, 2));
if (!(dur > 3.4 && dur < 4.6)) { console.error('FAIL: unexpected duration'); process.exit(1); }
if (!kinds.includes('video') || !kinds.includes('audio')) { console.error('FAIL: missing streams'); process.exit(1); }
console.log('WINDOWS-PATH EXPORT VERIFIED ✓ (escaped textfile parsed, real MP4 rendered)');
