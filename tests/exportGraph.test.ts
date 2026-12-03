import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createEmptyProject, defaultProperties, type Clip } from '../src/shared/types';
import { buildExportArgs, escapeFilterPath } from '../src/main/exportGraph';
import { describeSpawnError, spawnErrorDetail } from '../src/main/spawnErrors';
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
    const { args, filterGraph } = buildExportArgs(p, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: '/tmp/out.mp4' }, tmp, () => true);
    const joined = (args.join(' ') + ' ' + filterGraph);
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
    const { args, cleanup, filterGraph } = buildExportArgs(p, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: '/tmp/out.mp4' }, tmp, fs.existsSync);
    const materialised = path.join(tmp, 'asset-ph1.png');
    expect(args).toContain(materialised); // ffmpeg input is the decoded file…
    expect(fs.existsSync(materialised)).toBe(true); // …which really exists
    expect(fs.readFileSync(materialised).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4E, 0x47]));
    expect(cleanup).toContain(materialised);
    // Phase 8: a single clip needs no concat — its chain reaches [vcat]
    // directly and the graph still terminates at [vout].
    expect((args.join(' ') + ' ' + filterGraph)).toContain('[v0]null[vcat]');
    expect((args.join(' ') + ' ' + filterGraph)).toContain('[vcat]null[vout]');
  });
  it('MOV uses libx264 + aac with faststart', () => {
    const p = createEmptyProject();
    const { args, filterGraph } = buildExportArgs(p, { format: 'MOV', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mov' }, tmp, () => true);
    const joined = (args.join(' ') + ' ' + filterGraph);
    expect(joined).toContain('libx264');
    expect(joined).toContain('aac');
    expect(joined).toContain('+faststart');
    expect(args[args.length - 1]).toBe('/tmp/o.mov');
  });
  it('WebM uses libvpx-vp9 + libopus', () => {
    const p = createEmptyProject();
    const { args, filterGraph } = buildExportArgs(p, { format: 'WebM', width: 640, height: 360, fps: 30, quality: 'Medium', outputPath: '/tmp/o.webm' }, tmp, () => true);
    const joined = (args.join(' ') + ' ' + filterGraph);
    expect(joined).toContain('libvpx-vp9');
    expect(joined).toContain('libopus');
    expect(joined).not.toContain('libx264');
  });
  it('GIF is video-only: gif codec, no audio map, no silent-track input', () => {
    const p = createEmptyProject();
    const { args, filterGraph } = buildExportArgs(p, { format: 'GIF', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.gif' }, tmp, () => true);
    const joined = (args.join(' ') + ' ' + filterGraph);
    expect(joined).toContain('-c:v gif');
    expect(joined).not.toContain('anullsrc');
    expect(joined).not.toContain('aac');
    expect(args.filter(a => a === '-map')).toHaveLength(1);
    expect(args[args.length - 1]).toBe('/tmp/o.gif');
  });
  it('honours a custom audio bitrate', () => {
    const p = createEmptyProject();
    const { args, filterGraph } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4', audioBitrate: '256k' }, tmp, () => true);
    expect((args.join(' ') + ' ' + filterGraph)).toContain('-b:a 256k');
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
      const { args, filterGraph } = buildExportArgs(p, { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: '/tmp/out.mp4' }, winTmp, () => true);
      const graph = filterGraph;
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
      const { args, filterGraph } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4' }, tmp, () => true);
      const graph = filterGraph;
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
      const { args, filterGraph } = buildExportArgs(p, { format: 'PNG', width: 640, height: 360, fps: 30, quality: 'High', outputPath: pattern }, tmp, () => true);
      expect(args[args.length - 1]).toBe(pattern);
      expect(args).not.toContain('aac');
      expect((args.join(' ') + ' ' + filterGraph)).not.toContain('amix');
      expect((args.join(' ') + ' ' + filterGraph)).not.toContain('[aout]');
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
      const { args, filterGraph } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4' }, tmp, () => true);
      const graph = filterGraph;
      // 2 s of music under a 6 s video must NOT truncate the export:
      // the mix is silence-padded to the 6 s video duration instead.
      expect(graph).toContain('apad,atrim=0:6');
      expect(args).not.toContain('-shortest');
    });
  });
  it('falls back to a color background + silent audio when the timeline has no media', () => {
    const p = createEmptyProject();
    const { args, filterGraph } = buildExportArgs(p, { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'Medium', outputPath: '/tmp/o.mp4' }, tmp, () => true);
    const joined = (args.join(' ') + ' ' + filterGraph);
    expect(joined).toContain('color=c=0x141038');
    expect(joined).toContain('anullsrc');
  });
});

describe('Phase 11 F8 — filter graph ships as a script file (ENAMETOOLONG)', () => {
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-test-long-'));
  /** A Boss-scale project: many keyframed character clips over
   * Windows-style paths — the shape whose inline graph blew past the
   * Windows command-line limit in v1.0.0 ("spawn ENAMETOOLONG"). */
  function hugeProject() {
    const p = createEmptyProject();
    const longDir = 'C:\\Users\\pc\\Downloads\\My Cartoon Project With A Very Long Name\\Assets\\Characters\\Scene One';
    p.assets = [];
    p.clips = [];
    for (let i = 0; i < 24; i++) {
      const id = `char${i}`;
      p.assets.push({
        id, name: `character-number-${i}-with-a-long-descriptive-file-name.png`, kind: 'image',
        sourcePath: `${longDir}\\character-number-${i}-with-a-long-descriptive-file-name.png`,
        storedPath: '', duration: 0, width: 200, height: 200, sizeBytes: 1, thumbnail: null, mime: 'png',
      });
      const keyframes = [];
      for (let t = 0; t <= 20; t += 2) {
        keyframes.push({ id: `k${i}-${t}-x`, time: t, property: 'x' as const, value: t * 10, easing: 'linear' as const });
        keyframes.push({ id: `k${i}-${t}-o`, time: t, property: 'opacity' as const, value: 0.5 + (t % 3) * 0.2, easing: 'linear' as const });
      }
      p.clips.push(clip({
        id: `cc${i}`, trackId: 'track-character', assetId: id, type: 'character',
        start: i * 2, duration: 20, out: 20, keyframes,
      }));
    }
    for (let i = 0; i < 12; i++) {
      p.clips.push(clip({
        id: `tx${i}`, trackId: 'track-text', type: 'text', start: i * 4, duration: 3, out: 3,
        properties: defaultProperties({ text: `Subtitle line number ${i} with a fair amount of dialogue text` }),
      }));
    }
    return p;
  }

  it('graph exceeds the Windows command-line limit but no argv entry does', () => {
    const { args, filterGraph, filterGraphPath, cleanup } = buildExportArgs(
      hugeProject(),
      { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: 'C:\\Users\\pc\\Downloads\\Three-Scene Storyboard.mp4' },
      tmp2, () => true);
    // The graph itself is far beyond what Windows accepts on a command line…
    expect(filterGraph.length).toBeGreaterThan(32767);
    // …yet it is NOT in argv: it is passed as a script file.
    expect(args).not.toContain('-filter_complex');
    const si = args.indexOf('-filter_complex_script');
    expect(si).toBeGreaterThan(-1);
    expect(args[si + 1]).toBe(filterGraphPath);
    expect(fs.existsSync(filterGraphPath)).toBe(true);
    expect(fs.readFileSync(filterGraphPath, 'utf8')).toBe(filterGraph);
    expect(cleanup).toContain(filterGraphPath);
    // Every single argv entry stays far below the Windows limit.
    for (const a of args) expect(a.length).toBeLessThan(2048);
  });

  it('spawn errors are described in plain language, never raw errno', () => {
    const msg = describeSpawnError({ code: 'ENAMETOOLONG', message: 'spawn ENAMETOOLONG' });
    expect(msg).not.toContain('ENAMETOOLONG');
    expect(msg.toLowerCase()).toContain('too long');
    expect(describeSpawnError({ code: 'ENOENT', message: 'spawn ffmpeg ENOENT' })).not.toContain('ENOENT');
    expect(describeSpawnError({ code: 'EACCES', message: 'spawn EACCES' }).toLowerCase()).toContain('permission');
    // …while the raw detail survives for the render log.
    expect(spawnErrorDetail({ code: 'ENAMETOOLONG', message: 'spawn ENAMETOOLONG' })).toContain('ENAMETOOLONG');
  });
});
