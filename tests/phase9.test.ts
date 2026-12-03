import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createEmptyProject, defaultProperties, type Asset, type Clip } from '../src/shared/types';
import {
  buildExportArgs, characterGeometryAt, characterSegmentBounds,
  CHAR_SEGMENT_SECONDS, MAX_CHAR_SEGMENTS,
} from '../src/main/exportGraph';
import { fpsFromSamples, formatBytes, formatDuration, summarizeProject } from '../src/shared/perf';
import { characterLeftPct } from '../src/shared/timeline';

/* Phase 9 — character-layer bake (graph builder + sampling helpers),
 * preview quality-mode state math and the performance dashboard's
 * measured-metrics helpers. The render-level pixel proof lives in
 * scripts/verify-export-phase9.js. */

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-p9-'));
const img = (id: string, w = 200, h = 100): Asset => ({
  id, name: `${id}.png`, kind: 'image', sourcePath: `/tmp/${id}.png`, storedPath: '',
  duration: 0, width: w, height: h, sizeBytes: 1, thumbnail: null, mime: 'png',
});
const charClip = (partial: Partial<Clip>): Clip => ({
  id: 'ch', trackId: 'track-character', assetId: 'hero', name: 'Hero', type: 'character',
  start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties(), keyframes: [], ...partial,
});
const kf = (time: number, property: string, value: number) => ({ id: `k${time}${property}`, time, property, value, easing: 'linear' });

describe('characterSegmentBounds', () => {
  it('a keyframe-free clip is cut on the uniform grid only', () => {
    const segs = characterSegmentBounds(charClip({ duration: 4 }));
    expect(segs).toHaveLength(4 / CHAR_SEGMENT_SECONDS);
    expect(segs[0]).toEqual([0, CHAR_SEGMENT_SECONDS]);
    expect(segs[segs.length - 1][1]).toBe(4);
  });
  it('interior keyframe times become boundaries', () => {
    const segs = characterSegmentBounds(charClip({ keyframes: [kf(1.3, 'x', 10), kf(2.7, 'opacity', 0.5)] }));
    const bounds = [segs[0][0], ...segs.map(s => s[1])];
    expect(bounds).toContain(1.3);
    expect(bounds).toContain(2.7);
  });
  it('edge-only keyframes still segment (motion between sparse keys is captured)', () => {
    const segs = characterSegmentBounds(charClip({ duration: 6, keyframes: [kf(0, 'x', 0), kf(6, 'x', 300)] }));
    expect(segs.length).toBeGreaterThan(1);
    expect(segs[0][0]).toBe(0);
    expect(segs[segs.length - 1][1]).toBe(6);
  });
  it('long clips stay within the segment cap and still cover the clip', () => {
    const segs = characterSegmentBounds(charClip({ duration: 120, keyframes: Array.from({ length: 60 }, (_, i) => kf(i * 2, 'x', i)) }));
    expect(segs.length).toBeLessThanOrEqual(MAX_CHAR_SEGMENTS);
    expect(segs[0][0]).toBe(0);
    expect(segs[segs.length - 1][1]).toBe(120);
  });
  it('segments are contiguous and respect a non-zero clip start', () => {
    const segs = characterSegmentBounds(charClip({ start: 2, duration: 2 }));
    expect(segs[0][0]).toBe(2);
    for (let i = 1; i < segs.length; i++) expect(segs[i][0]).toBe(segs[i - 1][1]);
    expect(segs[segs.length - 1][1]).toBe(4);
  });
});

describe('characterGeometryAt (the preview sampling, reused)', () => {
  const asset = img('hero', 200, 100); // aspect 2
  it('static clip: preview layout constants (46% height, leftPct, 96% bottom)', () => {
    const g = characterGeometryAt(charClip({}), asset, 1, 1920, 1080, 1920, 1080);
    expect(g.dispH).toBeCloseTo(0.46 * 1080, 5);
    expect(g.dispW).toBeCloseTo(0.46 * 1080 * 2, 5);
    // centre = left edge (characterLeftPct) + half the sprite width —
    // the same convention as the DOM/Pixi preview (Phase 11 parity fix).
    expect(g.centerX).toBeCloseTo(1920 * (characterLeftPct(charClip({})) / 100) + (0.46 * 1080 * 2) / 2, 5);
    expect(g.centerY).toBeCloseTo(0.96 * 1080 - (0.46 * 1080) / 2, 5);
    expect(g.rotationDeg).toBe(0);
    expect(g.opacity).toBe(1);
  });
  it('transform keyframes interpolate (x 0→100 over 2 s ⇒ +50 at t=1)', () => {
    const c = charClip({ keyframes: [kf(0, 'x', 0), kf(2, 'x', 100)] });
    const g = characterGeometryAt(c, asset, 1, 1920, 1080, 1920, 1080);
    expect(g.centerX).toBeCloseTo(1920 * (characterLeftPct(c) / 100) + (0.46 * 1080 * 2) / 2 + 50, 4);
  });
  it('rig pose keyframes drive the same channel (root.x → dx · dispH/175)', () => {
    const c = charClip({ keyframes: [kf(0, 'root.x', 0), kf(2, 'root.x', 50)] });
    const g = characterGeometryAt(c, asset, 1, 1920, 1080, 1920, 1080);
    expect(g.centerX).toBeCloseTo(1920 * (characterLeftPct(c) / 100) + (0.46 * 1080 * 2) / 2 + 25 * ((0.46 * 1080) / 175), 3);
  });
  it('rig root rotation lands in rotationDeg; opacity keyframes in opacity', () => {
    const c = charClip({ keyframes: [kf(0, 'root.rotation', 90), kf(0, 'opacity', 1), kf(2, 'opacity', 0)] });
    const g = characterGeometryAt(c, asset, 1, 1920, 1080, 1920, 1080);
    expect(g.rotationDeg).toBeCloseTo(90, 4);
    expect(g.opacity).toBeCloseTo(0.5, 6);
  });
  it('clip x/y are project-space: they scale with the output size', () => {
    const c = charClip({ properties: defaultProperties({ x: 100, y: 50 }) });
    const full = characterGeometryAt(c, asset, 0, 1920, 1080, 1920, 1080);
    const half = characterGeometryAt(c, asset, 0, 960, 540, 1920, 1080);
    expect(full.centerX - 1920 * (characterLeftPct(c) / 100)).toBeCloseTo((0.46 * 1080 * 2) / 2 + 100, 5);
    expect(half.centerX - 960 * (characterLeftPct(c) / 100)).toBeCloseTo((0.46 * 540 * 2) / 2 + 50, 5);
  });
  it('an asset without dimensions falls back to a square sprite', () => {
    const g = characterGeometryAt(charClip({}), img('hero', 0, 0), 0, 1920, 1080, 1920, 1080);
    expect(g.dispW).toBeCloseTo(g.dispH, 5);
  });
});

describe('buildExportArgs — character bake', () => {
  const opts = { format: 'MP4', width: 1280, height: 720, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4' };
  const base = () => {
    const p = createEmptyProject();
    p.assets = [img('bg', 640, 360), img('hero')];
    p.clips = [
      { id: 'b', trackId: 'track-video', assetId: 'bg', name: 'bg', type: 'image', start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties(), keyframes: [] },
    ];
    return p;
  };
  it('a character clip becomes a looped input + overlay gated to its window', () => {
    const p = base();
    p.clips.push(charClip({ start: 1, duration: 2 }));
    const { args, filterGraph } = buildExportArgs(p, opts, tmp, () => true);
    const joined = (args.join(' ') + ' ' + filterGraph);
    expect(joined).toContain('-loop 1');
    expect(joined).toContain('overlay=');
    expect(joined).toContain("enable='between(t,1,1.5)'");
    // The overlay chain feeds the text stage: overlay output precedes drawtext consumers.
    expect(filterGraph.indexOf('overlay=')).toBeLessThan(filterGraph.indexOf('[vout]'));
  });
  it('character overlays sit BELOW text (drawtext consumes the overlay output)', () => {
    const p = base();
    p.clips.push(charClip({}));
    p.clips.push({ id: 't', trackId: 'track-text', assetId: null, name: 't', type: 'text', start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties({ text: 'Hi' }), keyframes: [] });
    const { args, filterGraph } = buildExportArgs(p, opts, tmp, () => true);
    const fc = filterGraph;
    const overlayAt = fc.indexOf('overlay=');
    const drawAt = fc.indexOf('drawtext=');
    expect(overlayAt).toBeGreaterThan(-1);
    expect(drawAt).toBeGreaterThan(overlayAt);
    expect(fc).toMatch(/\[vo0_\d+\]drawtext=/);
  });
  it('a hidden character track bakes nothing', () => {
    const p = base();
    p.tracks = p.tracks.map(t => (t.kind === 'character' ? { ...t, visible: false } : t));
    p.clips.push(charClip({}));
    const { args, filterGraph } = buildExportArgs(p, opts, tmp, () => true);
    expect((args.join(' ') + ' ' + filterGraph)).not.toContain('overlay=');
  });
  it('a fully transparent character (opacity 0) is skipped entirely', () => {
    const p = base();
    p.clips.push(charClip({ properties: defaultProperties({ opacity: 0 }) }));
    const { args, filterGraph } = buildExportArgs(p, opts, tmp, () => true);
    expect((args.join(' ') + ' ' + filterGraph)).not.toContain('overlay=');
    expect((args.join(' ') + ' ' + filterGraph)).not.toContain('/tmp/hero.png'); // no character input was added
  });
  it('keyframed motion produces multiple gated overlays with different x', () => {
    const p = base();
    p.clips.push(charClip({ duration: 4, keyframes: [kf(0, 'x', 0), kf(4, 'x', 200)] }));
    const { args, filterGraph } = buildExportArgs(p, opts, tmp, () => true);
    const fc = filterGraph;
    const overlays = [...fc.matchAll(/overlay=x=(-?\d+):y=(-?\d+)/g)];
    expect(overlays.length).toBeGreaterThan(2);
    const xs = overlays.map(m => Number(m[1]));
    expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(50);
  });
  it('character effects apply in the segment chain (eq + chromakey over the scene)', () => {
    const p = base();
    p.clips.push(charClip({
      effects: { brightness: 0.2, contrast: 1, saturation: 1, blur: 0, chromaKey: { enabled: true, color: '#00ff00', tolerance: 30 }, speed: 1, reverse: false, mask: null },
    }));
    const { args, filterGraph } = buildExportArgs(p, opts, tmp, () => true);
    const joined = (args.join(' ') + ' ' + filterGraph);
    expect(joined).toContain('eq=brightness=0.2');
    expect(joined).toContain('chromakey=0x00ff00');
  });
  it('rotation builds a rotate filter with an expanded canvas', () => {
    const p = base();
    p.clips.push(charClip({ properties: defaultProperties({ rotation: 90 }) }));
    const { args, filterGraph } = buildExportArgs(p, opts, tmp, () => true);
    expect((args.join(' ') + ' ' + filterGraph)).toMatch(/rotate=1\.5708:ow=\d+:oh=\d+/);
  });
});

describe('perf helpers (dashboard math)', () => {
  it('fpsFromSamples averages frame timestamps over the window', () => {
    // 61 frames spanning exactly 2 s ⇒ 30 fps.
    const samples = Array.from({ length: 61 }, (_, i) => i * (2000 / 60));
    expect(fpsFromSamples(samples)).toBeCloseTo(30, 5);
    expect(fpsFromSamples([])).toBe(0);
    expect(fpsFromSamples([100])).toBe(0);
  });
  it('formatBytes / formatDuration render human values', () => {
    expect(formatBytes(0)).toBe('0 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(331_000_000)).toContain('MB');
    expect(formatBytes(null)).toBe('n/a');
    expect(formatDuration(65.2)).toBe('1:05');
    expect(formatDuration(null)).toBe('n/a');
  });
  it('summarizeProject counts the real project contents', () => {
    const p = createEmptyProject();
    p.assets = [img('a'), img('b')];
    p.clips = [charClip({}), charClip({ id: 'c2', start: 5 })];
    const s = summarizeProject(p);
    expect(s.clips).toBe(2);
    expect(s.assets).toBe(2);
    expect(s.tracks).toBe(p.tracks.length);
    expect(s.characters).toBe(0);
    expect(s.durationSec).toBe(9);
    expect(s.keyframes).toBe(0);
  });
});
