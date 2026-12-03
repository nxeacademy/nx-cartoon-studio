import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as zlib from 'node:zlib';

// Store tests need the same browser-global stubs as editor-hardening.
(globalThis as Record<string, unknown>).window = { nx: undefined };
(globalThis as Record<string, unknown>).localStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};
(globalThis as Record<string, unknown>).sessionStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};

import { characterLeftPct, clampTrim, moveClip } from '../src/shared/timeline';
import { createEmptyProject, defaultProperties, type Asset, type Clip } from '../src/shared/types';
import {
  RIG_FACE_ANCHORS, eyeOpenAt, faceAnchorsFor, mouthPngBytes, eyelidPngBytes,
  mouthStateAt, normalizeFaceAnchors, visemeAt,
} from '../src/features/animation/facial';
import { VISEMES } from '../src/features/animation/lipsync/visemes';
import { buildExportArgs } from '../src/main/exportGraph';

function clip(partial: Partial<Clip>): Clip {
  return {
    id: 'c1', trackId: 'track-character', assetId: 'a1', name: 'Char', type: 'character',
    start: 0, duration: 4, in: 0, out: 4, properties: defaultProperties(), keyframes: [],
    characterId: null, ...partial,
  };
}
const kf = (time: number, property: string, value: number) => ({ id: `${property}@${time}`, time, property, value, easing: 'linear' });

/* ---------- D1: character stage slot is identity-based ---------- */
describe('characterLeftPct (movement bug D1 — teleport on clip move)', () => {
  it('does not depend on clip start or clip id when a characterId exists', () => {
    const a = characterLeftPct({ characterId: 'rafi', id: 'clip-1' });
    const b = characterLeftPct({ characterId: 'rafi', id: 'clip-99' });
    expect(a).toBe(b);
  });
  it('gives the two sample characters different slots', () => {
    expect(characterLeftPct({ characterId: 'sample-char-boy', id: 'x' }))
      .not.toBe(characterLeftPct({ characterId: 'sample-char-girl', id: 'y' }));
  });
  it('stays inside the stage band', () => {
    for (const id of ['a', 'bb', 'ccc', 'dddd', 'eeeee', 'someone-else']) {
      const v = characterLeftPct({ characterId: id, id: 'z' });
      expect(v).toBeGreaterThanOrEqual(13);
      expect(v).toBeLessThanOrEqual(51);
    }
  });
});

/* ---------- D2: keyframes travel with a moved clip ---------- */
describe('moveClip keyframe shifting (movement bug D2)', () => {
  it('shifts keyframes by the move delta', () => {
    const c = clip({ start: 2, keyframes: [kf(2.5, 'x', 10), kf(3.5, 'root.x', 4)] });
    const moved = moveClip(c, 5);
    expect(moved.start).toBe(5);
    expect(moved.keyframes.map(k => k.time)).toEqual([5.5, 6.5]);
  });
  it('clamping at 0 shifts by the clamped delta only', () => {
    const c = clip({ start: 2, keyframes: [kf(3, 'x', 1)] });
    const moved = moveClip(c, -4);
    expect(moved.start).toBe(0);
    expect(moved.keyframes[0].time).toBe(1);
  });
  it('trim-start does NOT shift (content points keep absolute time)', () => {
    const c = clip({ start: 2, duration: 4, keyframes: [kf(3, 'x', 1)] });
    const t = clampTrim(c, 'start', 2.5, 0);
    expect(t.start).toBe(2.5);
    expect(t.keyframes[0].time).toBe(3);
  });
});

/* ---------- facial channel ---------- */
describe('face anchors resolution', () => {
  it('clip override beats profile beats rig defaults', () => {
    const profile = { id: 'p1', faceAnchors: { mouth: { x: 0.4, y: 0.4, size: 0.2 }, eyeL: { x: 0.4, y: 0.3, size: 0.08 }, eyeR: { x: 0.6, y: 0.3, size: 0.08 } } };
    expect(faceAnchorsFor(clip({ characterId: 'p1' }), [profile]).mouth.x).toBe(0.4);
    const withClip = clip({ characterId: 'p1', faceAnchors: { mouth: { x: 0.7, y: 0.7, size: 0.2 }, eyeL: { x: 0.4, y: 0.3, size: 0.08 }, eyeR: { x: 0.6, y: 0.3, size: 0.08 } } });
    expect(faceAnchorsFor(withClip, [profile]).mouth.x).toBe(0.7);
    expect(faceAnchorsFor(clip({}), []).mouth).toEqual(RIG_FACE_ANCHORS.mouth);
  });
  it('normalizes out-of-range values', () => {
    const n = normalizeFaceAnchors({ mouth: { x: 2, y: -1, size: 5 } });
    expect(n.mouth.x).toBe(1); expect(n.mouth.y).toBe(0); expect(n.mouth.size).toBe(0.6);
  });
});

describe('visemeAt + mouthStateAt', () => {
  const data = { dialogue: 'hi', duration: 2, visemeTimeline: [{ time: 0.25, viseme: 'A' }, { time: 0.75, viseme: 'O' }, { time: 1.25, viseme: 'pause' }] };
  it('picks the last entry at or before t; pauses read as rest', () => {
    expect(visemeAt(data, 0)).toBe('A');
    expect(visemeAt(data, 0.5)).toBe('A');
    expect(visemeAt(data, 0.8)).toBe('O');
    expect(visemeAt(data, 1.9)).toBe('rest');
  });
  it('mouth state comes from the facial channel while it runs, then stops', () => {
    const c = clip({ lipSync: data });
    expect(mouthStateAt(c, 0.5)?.viseme).toBe('A');
    expect(mouthStateAt(c, 0.8)?.open).toBeCloseTo(VISEMES.O.open, 5);
    expect(mouthStateAt(c, 2.5)).toBeNull();
  });
  it('falls back to pose mouth keyframes when there is no lip-sync', () => {
    const c = clip({ start: 1, keyframes: [kf(1, 'mouth.scaleY', 0.9), kf(1, 'mouth.scaleX', 1), kf(1, 'mouth.round', 0)] });
    const st = mouthStateAt(c, 0);
    expect(st?.open).toBeCloseTo(0.9, 5);
    expect(mouthStateAt(clip({}), 0)).toBeNull();
  });
});

describe('eyeOpenAt (blink channel)', () => {
  it('dips at a blink and is null without eye keyframes', () => {
    const c = clip({
      start: 0,
      keyframes: [
        kf(0, 'eye.L.scaleY', 1), kf(0, 'eye.R.scaleY', 1),
        kf(1, 'eye.L.scaleY', 0.05), kf(1, 'eye.R.scaleY', 0.05),
        kf(1.2, 'eye.L.scaleY', 1), kf(1.2, 'eye.R.scaleY', 1),
      ],
    });
    expect(eyeOpenAt(c, 0)).toBeCloseTo(1, 5);
    expect(eyeOpenAt(c, 1)).toBeLessThan(0.2);
    expect(eyeOpenAt(clip({}), 0)).toBeNull();
  });
});

/* ---------- PNG rasterisers (decoded for real) ---------- */
function decodeRgba(bytes: Uint8Array): { w: number; h: number; px: (x: number, y: number) => [number, number, number, number] } {
  let off = 8;
  let w = 0, h = 0;
  const idat: Buffer[] = [];
  while (off < bytes.length) {
    const len = new DataView(bytes.buffer, bytes.byteOffset + off, 4).getUint32(0);
    const type = String.fromCharCode(...bytes.slice(off + 4, off + 8));
    const data = bytes.slice(off + 8, off + 8 + len);
    if (type === 'IHDR') { const dv = new DataView(data.buffer, data.byteOffset, 8); w = dv.getUint32(0); h = dv.getUint32(4); }
    if (type === 'IDAT') idat.push(Buffer.from(data));
    off += 12 + len;
  }
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = 1 + w * 4;
  return { w, h, px: (x, y) => { const o = y * stride + 1 + x * 4; return [raw[o], raw[o + 1], raw[o + 2], raw[o + 3]]; } };
}
function opaqueCount(bytes: Uint8Array): number {
  const { w, h, px } = decodeRgba(bytes);
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (px(x, y)[3] > 10) n++;
  return n;
}
describe('mouth/eyelid PNG rasterisers', () => {
  it('an open mouth paints far more than a closed one; corners stay transparent', () => {
    const open = mouthPngBytes(VISEMES.A);
    const closed = mouthPngBytes(VISEMES.rest);
    expect(opaqueCount(open)).toBeGreaterThan(opaqueCount(closed) * 3);
    const { px } = decodeRgba(open);
    expect(px(2, 2)[3]).toBe(0);
    expect(px(96, 64)[3]).toBeGreaterThan(200);
  });
  it('the eyelid has a dark lash line and transparent corners', () => {
    const lid = eyelidPngBytes();
    const { px } = decodeRgba(lid);
    expect(px(1, 1)[3]).toBe(0);
    expect(opaqueCount(lid)).toBeGreaterThan(200);
  });
});

/* ---------- store: facial channel + drag landings ---------- */
type Store = typeof import('../src/renderer/store');
let useStore: Store['useStore'];
beforeAll(async () => { ({ useStore } = await import('../src/renderer/store')); });
const S = () => useStore.getState();
beforeEach(() => {
  const p = createEmptyProject();
  p.assets = [
    { id: 'img1', name: 'pic.png', kind: 'image', sourcePath: '/pic.png', storedPath: '', duration: 0, width: 100, height: 100, sizeBytes: 1, thumbnail: null, mime: 'png' },
    { id: 'au1', name: 'song.mp3', kind: 'audio', sourcePath: '/song.mp3', storedPath: '', duration: 12, width: 0, height: 0, sizeBytes: 1, thumbnail: null, mime: 'mp3' },
  ] as Asset[];
  useStore.setState({ project: p, selectedClipId: null, notice: null });
});

describe('store — Phase 11 actions', () => {
  it('applyLipSync writes the facial channel and NO keyframes', () => {
    const p = S().project;
    const c = clip({ id: 'ch1', keyframes: [kf(0, 'root.x', 0)] });
    useStore.setState({ project: { ...p, clips: [c] } });
    S().applyLipSync('ch1', { dialogue: 'hello', duration: 2, visemeTimeline: [{ time: 0.2, viseme: 'A' }] });
    const after = S().project.clips[0];
    expect(after.lipSync?.visemeTimeline).toHaveLength(1);
    expect(after.keyframes).toHaveLength(1); // only the pre-existing pose keyframe
    S().clearLipSync('ch1');
    expect(S().project.clips[0].lipSync).toBeNull();
  });
  it('addClipFromAssetAt lands on the dropped track/time and refuses wrong kinds', () => {
    const audio = S().project.assets[1];
    const videoTrack = S().project.tracks.find(t => t.kind === 'video')!;
    expect(S().addClipFromAssetAt(audio, videoTrack.id, 3)).toBe(false);
    expect(S().notice).toContain('audio');
    const img = S().project.assets[0];
    expect(S().addClipFromAssetAt(img, videoTrack.id, 3)).toBe(true);
    const landed = S().project.clips.find(c => c.assetId === 'img1');
    expect(landed?.start).toBe(3);
    expect(landed?.trackId).toBe(videoTrack.id);
  });
  it('addCharacterToTimelineAt refuses non-character tracks with a reason', () => {
    S().addCharacter({ name: 'Testy' });
    const charId = S().project.characters[0].id;
    const videoTrack = S().project.tracks.find(t => t.kind === 'video')!;
    expect(S().addCharacterToTimelineAt(charId, videoTrack.id, 1)).toBe(false);
    expect(S().notice).toContain('Character track');
  });
});

/* ---------- export bake: facial overlays in the graph ---------- */
describe('export graph — Phase 11 facial bake', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-p11-'));
  function project(withFacial: boolean) {
    const p = createEmptyProject();
    p.assets = [
      { id: 'bg', name: 'bg.png', kind: 'image', sourcePath: '/bg.png', storedPath: '', duration: 0, width: 200, height: 100, sizeBytes: 1, thumbnail: null, mime: 'png' },
      { id: 'hero', name: 'hero.png', kind: 'image', sourcePath: '/hero.png', storedPath: '', duration: 0, width: 200, height: 200, sizeBytes: 1, thumbnail: null, mime: 'png' },
    ] as Asset[];
    p.clips = [
      clip({ id: 'v1', trackId: 'track-video', assetId: 'bg', type: 'image', duration: 4, out: 4 }),
      clip({
        id: 'ch1', assetId: 'hero', duration: 4, out: 4,
        lipSync: withFacial ? { dialogue: 'hello world', duration: 3, visemeTimeline: [{ time: 0.25, viseme: 'A' }, { time: 0.75, viseme: 'O' }] } : null,
        keyframes: withFacial ? [kf(1, 'eye.L.scaleY', 0.05), kf(1, 'eye.R.scaleY', 0.05), kf(0, 'eye.L.scaleY', 1), kf(0, 'eye.R.scaleY', 1), kf(1.3, 'eye.L.scaleY', 1), kf(1.3, 'eye.R.scaleY', 1)] : [],
      }),
    ];
    return p;
  }
  it('a lip-sync + blink character produces mouth and eyelid overlay inputs', () => {
    const { args, filterGraph, cleanup } = buildExportArgs(project(true),
      { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4' }, tmp, () => true);
    const mouthInputs = args.filter(a => /mouth-\d+-/.test(a));
    expect(mouthInputs.length).toBeGreaterThanOrEqual(2); // A and O shapes
    expect(args.some(a => /eyelid-\d+\.png/.test(a))).toBe(true);
    expect(filterGraph).toContain('overlay=');
    for (const m of mouthInputs) { expect(fs.existsSync(m)).toBe(true); expect(cleanup).toContain(m); }
  });
  it('a plain character produces NO facial inputs (nothing invented)', () => {
    const { args } = buildExportArgs(project(false),
      { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/o.mp4' }, tmp, () => true);
    expect(args.some(a => /mouth-|eyelid-/.test(a))).toBe(false);
  });
});
