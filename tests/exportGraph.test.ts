import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createEmptyProject, defaultProperties, type Clip } from '../src/shared/types';
import { buildExportArgs, escapeFilterPath } from '../src/main/exportGraph';
import { makeBackgroundPlaceholder } from '../src/shared/placeholderArt';

function clip(partial: Partial<Clip>): Clip {
  return { id: 'x', trackId: 'track-video', assetId: null, name: 'c', type: 'video', start: 0, duration: 3, in: 0, out: 3, properties: defaultProperties(), keyframes: [], ...partial };
}

describe('buildExportArgs', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-test-'));
  it('builds a concat graph for two video clips plus audio and text', () => {
    const p = createEmptyProject();
    p.assets = [
      { id: 'v1', name: 'a.mp4', kind: 'video', sourcePath: '/tmp/a.mp4', storedPath: '', duration: 3, width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'mp4' },
      { id: 'v2', name: 'b.mp4', kind: 'video', sourcePath: '/tmp/b.mp4', storedPath: '', duration: 3, width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'mp4' },
      { id: 'au', name: 't.mp3', kind: 'audio', sourcePath: '/tmp/t.mp3', storedPath: '', duration: 6, width: 0, height: 0, sizeBytes: 1, thumbnail: null, mime: 'mp3' },
    ];
    p.clips = [
      clip({ id: '1', assetId: 'v1', start: 0 }),
      clip({ id: '2', assetId: 'v2', start: 3 }),
      clip({ id: '3', trackId: 'track-audio', assetId: 'au', type: 'audio', duration: 6, out: 6 }),
      clip({ id: '4', trackId: 'track-text', type: 'text', duration: 6, out: 6, properties: defaultProperties({ text: 'Hello' }) }),
    ];
    const { args } = buildExportArgs(p, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: '/tmp/out.mp4' }, tmp, () => true);
    const joined = args.join(' ');
    expect(joined).toContain('concat=n=2');
    expect(joined).toContain('drawtext');
    expect(joined).toContain('libx264');
    expect(joined).toContain('aac');
    expect(args[args.length - 1]).toBe('/tmp/out.mp4');
  });
  it('materialises data-URI placeholder image assets to real temp files (Phase 7)', () => {
    const p = createEmptyProject();
    const { dataUri } = makeBackgroundPlaceholder('A river bank');
    p.assets = [
      { id: 'ph1', name: 'Placeholder background — River.png', kind: 'image', sourcePath: dataUri, storedPath: '', duration: 4, width: 480, height: 270, sizeBytes: 0, thumbnail: null, mime: 'png' },
    ];
    p.clips = [clip({ id: 'd1', assetId: 'ph1', type: 'image', duration: 4, out: 4 })];
    const { args, cleanup } = buildExportArgs(p, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: '/tmp/out.mp4' }, tmp, fs.existsSync);
    const materialised = path.join(tmp, 'asset-ph1.png');
    expect(args).toContain(materialised); // ffmpeg input is the decoded file…
    expect(fs.existsSync(materialised)).toBe(true); // …which really exists
    expect(fs.readFileSync(materialised).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4E, 0x47]));
    expect(cleanup).toContain(materialised);
    // Phase 8: a single clip needs no concat — its chain reaches [vcat]
    // directly and the graph still terminates at [vout].
    expect(args.join(' ')).toContain('[v0]null[vcat]');
    expect(args.join(' ')).toContain('[vcat]null[vout]');
  });
  it('MOV uses libx264 + aac with faststart', () => {
    const p = createEmptyProject();
    const { args } = buildExportArgs(p, { format: 'MOV', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mov' }, tmp, () => true);
    const joined = args.join(' ');
    expect(joined).toContain('libx264');
    expect(joined).toContain('aac');
    expect(joined).toContain('+faststart');
    expect(args[args.length - 1]).toBe('/tmp/o.mov');
  });
  it('WebM uses libvpx-vp9 + libopus', () => {
    const p = createEmptyProject();
    const { args } = buildExportArgs(p, { format: 'WebM', width: 640, height: 360, fps: 30, quality: 'Medium', outputPath: '/tmp/o.webm' }, tmp, () => true);
    const joined = args.join(' ');
    expect(joined).toContain('libvpx-vp9');
    expect(joined).toContain('libopus');
    expect(joined).not.toContain('libx264');
  });
  it('GIF is video-only: gif codec, no audio map, no silent-track input', () => {
    const p = createEmptyProject();
    const { args } = buildExportArgs(p, { format: 'GIF', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.gif' }, tmp, () => true);
    const joined = args.join(' ');
    expect(joined).toContain('-c:v gif');
    expect(joined).not.toContain('anullsrc');
    expect(joined).not.toContain('aac');
    expect(args.filter(a => a === '-map')).toHaveLength(1);
    expect(args[args.length - 1]).toBe('/tmp/o.gif');
  });
  it('honours a custom audio bitrate', () => {
    const p = createEmptyProject();
    const { args } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4', audioBitrate: '256k' }, tmp, () => true);
    expect(args.join(' ')).toContain('-b:a 256k');
  });
  // Regression: v0.3.0 Windows export failure (Boss, real EXE) — drawtext
  // textfile carried an unescaped Windows temp path; FFmpeg's option parser
  // read the drive colon as an option separator and aborted the whole graph.
  describe('Windows path escaping (v0.3.0 export bug regression)', () => {
    it('escapeFilterPath escapes a literal Windows backslash path', () => {
      expect(escapeFilterPath('C:\\Users\\pc\\AppData\\Local\\Temp\\nx-export-xyz\\text-0.txt'))
        .toBe('C\\:/Users/pc/AppData/Local/Temp/nx-export-xyz/text-0.txt');
    });
    it('escapeFilterPath leaves a plain POSIX path untouched except its colons', () => {
      expect(escapeFilterPath('/tmp/nx-export-xyz/text-0.txt')).toBe('/tmp/nx-export-xyz/text-0.txt');
      expect(escapeFilterPath("/tmp/o'brien/text.txt")).toBe("/tmp/o\\'brien/text.txt");
    });
    it('graph built with a Windows-shaped (drive-colon) temp path escapes textfile', () => {
      // Mirror the Windows path shape on POSIX: a real directory named "C:".
      const winTmp = path.join(tmp, 'C:', 'Users', 'pc', 'AppData', 'Local', 'Temp', 'nx-export-xyz');
      fs.mkdirSync(winTmp, { recursive: true });
      const p = createEmptyProject();
      p.assets = [
        { id: 'v1', name: 'a.mp4', kind: 'video', sourcePath: '/tmp/a.mp4', storedPath: '', duration: 3, width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'mp4' },
        { id: 'v2', name: 'b.mp4', kind: 'video', sourcePath: '/tmp/b.mp4', storedPath: '', duration: 3, width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'mp4' },
      ];
      p.clips = [
        clip({ id: '1', assetId: 'v1', start: 0 }),
        clip({ id: '2', assetId: 'v2', start: 3 }),
        clip({ id: '4', trackId: 'track-text', type: 'text', duration: 6, out: 6, properties: defaultProperties({ text: 'Hello' }) }),
      ];
      const { args } = buildExportArgs(p, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: '/tmp/out.mp4' }, winTmp, () => true);
      const graph = args[args.indexOf('-filter_complex') + 1];
      const m = graph.match(/textfile='([^']*)'/);
      expect(m, 'drawtext textfile present').toBeTruthy();
      // The drive colon inside the quoted value must be escaped…
      expect(m![1]).toContain('C\\:/');
      // …and there must be NO unescaped drive colon left in the value.
      expect(m![1]).not.toContain('C:/');
      expect(m![1].replace(/\\:/g, '')).not.toContain(':');
      // Label chain stays well-formed on a multi-clip + text graph:
      // concat → drawtext → null → [vout].
      expect(graph).toContain('[vcat]drawtext=');
      expect(graph).toContain('[vt0]null[vout]');
    });
  });
  describe('Phase 10 golden-path regressions', () => {
    it('transition after a concat junction: segments are timebase-normalised for xfade', () => {
      const p = createEmptyProject();
      const img = (id: string) => ({ id, name: `${id}.png`, kind: 'image' as const, sourcePath: `/tmp/${id}.png`, storedPath: '', duration: 2, width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'png' });
      p.assets = [img('i1'), img('i2'), img('i3')];
      p.clips = [
        clip({ id: '1', assetId: 'i1', type: 'image', start: 0, duration: 2, out: 2 }),
        clip({ id: '2', assetId: 'i2', type: 'image', start: 2, duration: 2, out: 2 }),
        clip({ id: '3', assetId: 'i3', type: 'image', start: 4, duration: 2, out: 2, transitionIn: { type: 'fade', duration: 0.5 } }),
      ];
      const { args } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4' }, tmp, () => true);
      const graph = args[args.indexOf('-filter_complex') + 1];
      // Every segment carries settb=AVTB — concat re-bases to AVTB while a
      // fresh segment keeps 1/fps, and xfade refuses mismatched timebases.
      expect(graph.match(/settb=AVTB/g)?.length).toBe(3);
      expect(graph).toContain('concat=n=2');
      expect(graph).toContain('xfade=transition=fade:duration=0.5:offset=3.5');
    });

    it('PNG sequence: pattern output, video only, no audio chain', () => {
      const p = createEmptyProject();
      p.assets = [
        { id: 'v1', name: 'a.mp4', kind: 'video', sourcePath: '/tmp/a.mp4', storedPath: '', duration: 2, width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'mp4' },
        { id: 'au', name: 't.mp3', kind: 'audio', sourcePath: '/tmp/t.mp3', storedPath: '', duration: 2, width: 0, height: 0, sizeBytes: 1, thumbnail: null, mime: 'mp3' },
      ];
      p.clips = [
        clip({ id: '1', assetId: 'v1', start: 0, duration: 2, out: 2 }),
        clip({ id: '2', trackId: 'track-audio', assetId: 'au', type: 'audio', duration: 2, out: 2 }),
      ];
      const pattern = '/tmp/frames/frame-%04d.png';
      const { args } = buildExportArgs(p, { format: 'PNG', width: 640, height: 360, fps: 30, quality: 'High', outputPath: pattern }, tmp, () => true);
      expect(args[args.length - 1]).toBe(pattern);
      expect(args).not.toContain('aac');
      expect(args.join(' ')).not.toContain('amix');
      expect(args.join(' ')).not.toContain('[aout]');
    });

    it('audio is padded/trimmed to the video duration and -shortest is gone', () => {
      const p = createEmptyProject();
      p.assets = [
        { id: 'v1', name: 'a.mp4', kind: 'video', sourcePath: '/tmp/a.mp4', storedPath: '', duration: 6, width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'mp4' },
        { id: 'au', name: 't.mp3', kind: 'audio', sourcePath: '/tmp/t.mp3', storedPath: '', duration: 2, width: 0, height: 0, sizeBytes: 1, thumbnail: null, mime: 'mp3' },
      ];
      p.clips = [
        clip({ id: '1', assetId: 'v1', start: 0, duration: 6, out: 6 }),
        clip({ id: '2', trackId: 'track-audio', assetId: 'au', type: 'audio', duration: 2, out: 2 }),
      ];
      const { args } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4' }, tmp, () => true);
      const graph = args[args.indexOf('-filter_complex') + 1];
      // 2 s of music under a 6 s video must NOT truncate the export:
      // the mix is silence-padded to the 6 s video duration instead.
      expect(graph).toContain('apad,atrim=0:6');
      expect(args).not.toContain('-shortest');
    });
  });
  it('falls back to a color background + silent audio when the timeline has no media', () => {
    const p = createEmptyProject();
    const { args } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'Medium', outputPath: '/tmp/o.mp4' }, tmp, () => true);
    const joined = args.join(' ');
    expect(joined).toContain('color=c=0x141038');
    expect(joined).toContain('anullsrc');
  });
});
