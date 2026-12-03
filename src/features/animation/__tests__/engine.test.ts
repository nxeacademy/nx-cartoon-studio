import { describe, expect, it } from 'vitest';
import { EASINGS } from '../easing';
import {
  interpolateTrack, mergePresets, normalizeKeyframes, presetToClipKeyframes, samplePose,
} from '../engine';
import { getPresetById } from '../presets';
import type { AnimationPreset, PropertyTrack } from '../types';

describe('easing functions', () => {
  it('all easings pass through the endpoints 0→0 and 1→1', () => {
    for (const [name, fn] of Object.entries(EASINGS)) {
      expect(fn(0), name).toBeCloseTo(0, 6);
      expect(fn(1), name).toBeCloseTo(1, 6);
    }
  });
  it('easeIn is below linear mid-way, easeOut above', () => {
    expect(EASINGS.easeIn(0.5)).toBeLessThan(0.5);
    expect(EASINGS.easeOut(0.5)).toBeGreaterThan(0.5);
    expect(EASINGS.easeInOut(0.5)).toBeCloseTo(0.5, 6);
  });
  it('overshoot exceeds 1 mid-segment (anticipation snap)', () => {
    expect(EASINGS.overshoot(0.8)).toBeGreaterThan(1);
  });
});

describe('interpolateTrack', () => {
  const linear: PropertyTrack = {
    bone: 'head', property: 'rotation',
    keyframes: [{ time: 0, value: 0, easing: 'linear' }, { time: 2, value: 10, easing: 'linear' }],
  };
  it('linear midpoint is exact', () => {
    expect(interpolateTrack(linear, 1)).toBeCloseTo(5, 9);
    expect(interpolateTrack(linear, 0.5)).toBeCloseTo(2.5, 9);
  });
  it('holds end values outside the keyframe range', () => {
    expect(interpolateTrack(linear, -1)).toBe(0);
    expect(interpolateTrack(linear, 99)).toBe(10);
  });
  it('respects segment easing', () => {
    const eased: PropertyTrack = {
      bone: 'head', property: 'rotation',
      keyframes: [{ time: 0, value: 0, easing: 'easeIn' }, { time: 1, value: 100 }],
    };
    expect(interpolateTrack(eased, 0.5)).toBeCloseTo(25, 6); // easeIn(0.5)=0.25
  });
  it('empty track interpolates to 0', () => {
    expect(interpolateTrack({ bone: 'head', property: 'x', keyframes: [] }, 1)).toBe(0);
  });
});

describe('normalizeKeyframes', () => {
  it('sorts by time and lets the last duplicate win', () => {
    const out = normalizeKeyframes([
      { time: 2, value: 5 }, { time: 0, value: 1 }, { time: 2, value: 9 },
    ]);
    expect(out.map((k) => [k.time, k.value])).toEqual([[0, 1], [2, 9]]);
  });
});

describe('samplePose', () => {
  it('returns the neutral pose for a trackless preset', () => {
    const empty: AnimationPreset = {
      id: 'x', name: 'x', category: 'body', description: '', duration: 1, loop: false, tracks: [],
    };
    const pose = samplePose(empty, 0.5);
    expect(pose['eye.L']?.scaleY).toBe(1);
    expect(pose.mouth?.scaleY).toBeCloseTo(0.12);
  });
  it('looping presets wrap time', () => {
    const walk = getPresetById('walking')!;
    const a = samplePose(walk, 0.2);
    const b = samplePose(walk, 0.2 + walk.duration * 3);
    expect(b['upperLeg.L']?.rotation).toBeCloseTo(a['upperLeg.L']?.rotation ?? 0, 6);
  });
  it('non-looping presets clamp time', () => {
    const sit = getPresetById('sitting')!;
    const end = samplePose(sit, 999);
    expect(end.root?.y).toBeCloseTo(38, 6);
  });
  it('walking legs swing in opposite phases', () => {
    const walk = getPresetById('walking')!;
    const pose = samplePose(walk, 0.2); // quarter cycle
    expect(pose['upperLeg.L']?.rotation).toBeGreaterThan(15);
    expect(pose['upperLeg.R']?.rotation).toBeLessThan(-15);
  });
});

describe('mergePresets + clip conversion', () => {
  it('merging layers a body preset with an expression', () => {
    const merged = mergePresets('m', 'Walk + Happy', [getPresetById('walking')!, getPresetById('expr-happy')!]);
    const bones = new Set(merged.tracks.map((t) => t.bone));
    expect(bones.has('upperLeg.L')).toBe(true);
    expect(bones.has('mouth')).toBe(true);
    expect(merged.duration).toBeCloseTo(1.6);
  });
  it('presetToClipKeyframes emits shared-format keyframes with offset', () => {
    const kfs = presetToClipKeyframes(getPresetById('head-nod')!, 5);
    expect(kfs.length).toBeGreaterThan(0);
    expect(kfs.every((k) => k.time >= 5)).toBe(true);
    expect(kfs.some((k) => k.property === 'head.y')).toBe(true);
    expect(kfs.every((k) => typeof k.id === 'string' && typeof k.easing === 'string')).toBe(true);
  });
});
