/**
 * Phase 7 end-to-end export verification.
 * Builds a project the way the AI Director does — via the SHIPPED shared
 * builder (dist/shared/director.js): a keyword-matched real background
 * asset, a placeholder background (data-URI PNG), placeholder character
 * stand-ins, dialogue text clips — then runs the shipped export graph
 * (dist/main/exportGraph.js) through FFmpeg and validates with ffprobe.
 * Proves a Director-built project exports to a real, playable MP4 whose
 * duration covers both scenes (the placeholder background is materialised
 * from its data URI by the export graph, not skipped).
 * Run: npm run build && node scripts/verify-export-director.js
 */
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { buildExportArgs } = require('../dist/main/exportGraph.js');
const { createEmptyProject } = require('../dist/shared/types.js');
const {
  createDirectorSession, setStageData, approveStage, buildDirectorTimeline,
} = require('../dist/shared/director.js');
const { encodePng } = require('../dist/shared/placeholderArt.js');

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-director-'));
const outDir = path.join(__dirname, '..', 'samples', 'out');
fs.mkdirSync(outDir, { recursive: true });
const output = path.join(outDir, 'director-export.mp4');

// A real background image file (written by the shipped PNG encoder).
const villagePng = path.join(work, 'village_bg.png');
fs.writeFileSync(villagePng, encodePng(320, 180, (x, y) => (y < 110 ? [135, 206, 250, 255] : [86, 160, 80, 255])));

const project = createEmptyProject('Director Export Project');
project.assets = [{
  id: 'asset-village', name: 'village_bg.jpg', kind: 'image', sourcePath: villagePng,
  storedPath: '', duration: 30, width: 320, height: 180, sizeBytes: fs.statSync(villagePng).size, thumbnail: null, mime: 'png',
}];

let s = createDirectorSession('Two friends in a village', 'Cartoon Style', 'English');
s = setStageData(s, 'story', { title: 'Village Friends', logline: 'Two friends', synopsis: 'Rafi and Mitu play.' });
s = approveStage(s, 'story');
s = setStageData(s, 'screenplay', [{ id: 'sp1', heading: 'EXT. VILLAGE', action: 'They meet.', dialogue: [{ character: 'Rafi', line: 'Hello!' }] }]);
s = approveStage(s, 'screenplay');
s = setStageData(s, 'characters', [
  { id: 'c1', name: 'Rafi', description: 'Boy', clothing: 'Red hoodie', personality: 'Cheerful', colors: ['#D63A2F'], expressionPresetId: '', posePresetId: '', profileId: null },
]);
s = approveStage(s, 'characters');
s = setStageData(s, 'storyboard', [
  { id: 'sc1', name: 'Morning in the village', backgroundDescription: 'A peaceful village in the morning', characterNames: ['Rafi'], action: 'They meet', dialogue: ['Rafi: Hello Mitu!'], durationSec: 3, animationPreset: '', modified: false, builtClipIds: [], proposal: null },
  { id: 'sc2', name: 'Into the forest', backgroundDescription: 'A dark pine forest at night', characterNames: ['Rafi'], action: 'Rafi walks', dialogue: ['Rafi: It is dark here.'], durationSec: 3, animationPreset: '', modified: false, builtClipIds: [], proposal: null },
]);
s = approveStage(s, 'storyboard');
project.director = s;

const { project: built, report } = buildDirectorTimeline(project, {});
console.log('build report:', JSON.stringify(report));
if (report.placeholderBackgrounds.length !== 1) { console.error('FAIL: expected exactly 1 placeholder background'); process.exit(1); }
const placeholderAsset = built.assets.find(a => a.name.startsWith('Placeholder background'));
if (!placeholderAsset || !placeholderAsset.sourcePath.startsWith('data:image/png;base64,')) { console.error('FAIL: placeholder asset missing'); process.exit(1); }

const { args, cleanup } = buildExportArgs(built, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: output }, work);
const run = spawnSync('ffmpeg', args, { encoding: 'utf8' });
if (run.status !== 0) { console.error('FFMPEG FAILED\n', (run.stderr || '').slice(-2000)); process.exit(1); }

const probe = JSON.parse(execFileSync('ffprobe', ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', output], { encoding: 'utf8' }));
const dur = parseFloat(probe.format.duration);
const kinds = probe.streams.map(x => x.codec_type);
console.log(JSON.stringify({ output, durationSec: dur, streams: probe.streams.map(x => `${x.codec_type}:${x.codec_name}`), sizeBytes: fs.statSync(output).size }, null, 2));
if (!(dur > 5.3 && dur < 6.7)) { console.error('FAIL: expected ~6s (both scenes, incl. the placeholder-background scene)'); process.exit(1); }
if (!kinds.includes('video')) { console.error('FAIL: no video stream'); process.exit(1); }
// Extract a frame from the SECOND scene (placeholder background) and prove
// it is not blank — the placeholder really rendered.
const frame = path.join(work, 'frame5.png');
execFileSync('ffmpeg', ['-y', '-ss', '5', '-i', output, '-frames:v', '1', frame]);
const frameStat = fs.statSync(frame);
if (frameStat.size < 2000) { console.error('FAIL: second-scene frame looks blank', frameStat.size); process.exit(1); }
console.log('DIRECTOR EXPORT VERIFIED ✓ (cleanup files:', cleanup.length, ')');
