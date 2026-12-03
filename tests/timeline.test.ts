import { describe, it, expect } from 'vitest';
import { createEmptyProject, defaultProperties, type Clip } from '../src/shared/types';
import { clampTrim, moveClip, splitClip, snapTime, projectDuration, clipsAtTime, formatTimecode, History } from '../src/shared/timeline';

function makeClip(partial: Partial<Clip> = {}): Clip {
  return {
    id: 'c1', trackId: 'track-video', assetId: 'a1', name: 'clip.mp4', type: 'video',
    start: 2, duration: 4, in: 1, out: 5, properties: defaultProperties(), keyframes: [], ...partial,
  };
}

describe('splitClip', () => {
  it('splits into two clips with correct in/out and durations', () => {
    const pair = splitClip(makeClip(), 4);
    expect(pair).not.toBeNull();
    const [l, r] = pair!;
    expect(l.duration).toBeCloseTo(2); expect(l.out).toBeCloseTo(3);
    expect(r.start).toBeCloseTo(4); expect(r.duration).toBeCloseTo(2); expect(r.in).toBeCloseTo(3);
    expect(r.id).not.toBe(l.id);
  });
  it('refuses to split at edges', () => {
    expect(splitClip(makeClip(), 2)).toBeNull();
    expect(splitClip(makeClip(), 6)).toBeNull();
    expect(splitClip(makeClip(), 10)).toBeNull();
  });
  it('keeps keyframes at their ABSOLUTE times on both halves (Phase 5 regression)', () => {
    // Everywhere else (sampleTransformProps, preset/lip-sync converters)
    // keyframe.time is an absolute timeline time. The old splitClip
    // filtered by clip-local time and re-based the right half, silently
    // corrupting animation after any split.
    const c = makeClip({
      keyframes: [
        { id: 'k1', time: 2.5, property: 'head.rotation', value: 5, easing: 'linear' },
        { id: 'k2', time: 3.9, property: 'head.rotation', value: 9, easing: 'linear' },
        { id: 'k3', time: 4.0, property: 'head.rotation', value: 12, easing: 'linear' },
        { id: 'k4', time: 5.5, property: 'mouth.scaleY', value: 0.7, easing: 'linear' },
      ],
    });
    const [l, r] = splitClip(c, 4)!;
    expect(l.keyframes.map(k => k.id)).toEqual(['k1', 'k2']);
    expect(r.keyframes.map(k => k.id)).toEqual(['k3', 'k4']);
    expect(r.keyframes.map(k => k.time)).toEqual([4.0, 5.5]); // unchanged absolute times
  });
});

describe('clampTrim', () => {
  it('trims start and shifts in-point', () => {
    const t = clampTrim(makeClip(), 'start', 3, 20);
    expect(t.start).toBeCloseTo(3); expect(t.in).toBeCloseTo(2); expect(t.duration).toBeCloseTo(3);
  });
  it('rejects trim that would go before asset start', () => {
    const c = makeClip();
    expect(clampTrim(c, 'start', 0.5, 20)).toEqual(c);
  });
  it('trims end within asset duration', () => {
    const t = clampTrim(makeClip(), 'end', 5, 20);
    expect(t.duration).toBeCloseTo(3); expect(t.out).toBeCloseTo(4);
  });
  it('rejects end trim beyond asset duration', () => {
    const c = makeClip();
    expect(clampTrim(c, 'end', 30, 10)).toEqual(c);
  });
  it('enforces minimum duration', () => {
    const c = makeClip();
    expect(clampTrim(c, 'end', 2.05, 20)).toEqual(c);
  });
});

describe('moveClip', () => {
  it('moves and clamps at zero', () => {
    expect(moveClip(makeClip(), 7).start).toBe(7);
    expect(moveClip(makeClip(), -3).start).toBe(0);
  });
});

describe('project math', () => {
  it('computes project duration from clip ends', () => {
    const p = createEmptyProject();
    p.clips = [makeClip(), makeClip({ id: 'c2', start: 10, duration: 5 })];
    expect(projectDuration(p)).toBe(15);
    expect(projectDuration(createEmptyProject())).toBe(0);
  });
  it('finds clips at time, respecting track visibility', () => {
    const p = createEmptyProject();
    p.clips = [makeClip()];
    expect(clipsAtTime(p, 3)).toHaveLength(1);
    expect(clipsAtTime(p, 9)).toHaveLength(0);
    p.tracks = p.tracks.map(t => t.id === 'track-video' ? { ...t, visible: false } : t);
    expect(clipsAtTime(p, 3)).toHaveLength(0);
  });
  it('snaps within threshold only', () => {
    expect(snapTime(4.9, [0, 5, 10], 0.25)).toBe(5);
    expect(snapTime(4.4, [0, 5, 10], 0.25)).toBeCloseTo(4.4);
  });
  it('formats timecode', () => {
    expect(formatTimecode(0)).toBe('00:00:00:00');
    expect(formatTimecode(3661.5)).toBe('01:01:01:50');
  });
});

describe('History (undo/redo)', () => {
  it('undoes and redoes in order', () => {
    const h = new History<number>();
    h.push(1); h.push(2);
    expect(h.undo(3)).toBe(2);
    expect(h.undo(2)).toBe(1);
    expect(h.undo(1)).toBeNull();
    expect(h.redo(1)).toBe(2);
    expect(h.canUndo).toBe(true);
  });
  it('clears redo stack on new push', () => {
    const h = new History<number>();
    h.push(1); h.undo(2);
    h.push(5);
    expect(h.canRedo).toBe(false);
  });
});
