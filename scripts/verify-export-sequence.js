/**
 * Phase 10 — PNG image-sequence export verification (graph level).
 * Builds a 1 s red clip project, runs the SHIPPED export graph with
 * format 'PNG' and a frame pattern (the same pattern the main process
 * prepares inside the "<name>-frames" folder), and proves FFmpeg writes
 * one real PNG per frame at the export frame rate.
 * Run: npm run build && node scripts/verify-export-sequence.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject, defaultProperties } = require('../dist/shared/types.js');

let failures = 0;
const check = (name, ok, extra = '') => { console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`); if (!ok) failures++; };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-seq-'));
const framesDir = path.join(work, 'clip-frames');
fs.mkdirSync(framesDir, { recursive: true });
const clipFile = path.join(work, 'red.mp4');
execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=320x180:r=30:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', clipFile]);

const project = createEmptyProject('Sequence Export Project');
project.assets = [{ id: 'a1', name: 'red.mp4', kind: 'video', sourcePath: clipFile, storedPath: '', duration: 1, width: 320, height: 180, sizeBytes: fs.statSync(clipFile).size, thumbnail: null, mime: 'mp4' }];
project.clips = [{ id: 'c1', trackId: 'track-video', assetId: 'a1', name: 'red', type: 'video', start: 0, duration: 1, in: 0, out: 1, properties: defaultProperties(), keyframes: [] }];

const pattern = path.join(framesDir, 'frame-%04d.png');
const { args } = buildExportArgs(project, { format: 'PNG', width: 320, height: 180, fps: 30, quality: 'High', outputPath: pattern }, work);
const run = spawnSync('ffmpeg', args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
check('FFmpeg sequence render succeeds', run.status === 0, run.status === 0 ? '' : (run.stderr || '').slice(-400));
const frames = fs.readdirSync(framesDir).filter(f => /^frame-\d+\.png$/.test(f)).sort();
check('one PNG per frame at 30 fps for 1 s', frames.length === 30, `${frames.length} frames`);
check('first frame is named frame-0001.png', frames[0] === 'frame-0001.png', frames[0] || 'none');
if (frames.length > 0) {
  const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_streams', path.join(framesDir, frames[0])], { encoding: 'utf8' }));
  const v = probe.streams.find(s => s.codec_type === 'video');
  check('frames probe as 320×180 PNG images', !!v && v.codec_name === 'png' && v.width === 320 && v.height === 180,
    v ? `${v.codec_name} ${v.width}×${v.height}` : 'no stream');
}
console.log(failures === 0 ? 'PNG SEQUENCE EXPORT VERIFIED ✓' : `${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
