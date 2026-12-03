import { describe, expect, it } from 'vitest';
import {
  clipKeyframeTimes, clipKeyframesToTracks, neighborKeyframeTimes, poseToClipKeyframes,
  presetToClipKeyframes, removeClipKeyframesAt, sampleClipPose, setClipKeyframesEasing,
  samplePose, upsertClipKeyframes,
} from '../engine';
import { getPresetById } from '../presets';
import type { Keyframe as ClipKeyframe } from '../../../shared/types';

const kf = (time: number, property: string, value: number, easing = 'linear'): ClipKeyframe =>
  ({ id: `t-${time}-${property}-${value}`, time, property, value, easing });

describe('clipKeyframesToTracks', () => {
  it('groups bone.property keyframes and converts to clip-local times', () => {
    const tracks = clipKeyframesToTracks([
      kf(12.5, 'upperArm.L.rotation', -40),
      kf(12, 'upperArm.L.rotation', 0),
      kf(12.25, 'mouth.scaleY', 0.6),
      kf(12.1, 'x', 30), // transform prop — not a rig channel, ignored
    ], 10);
    expect(tracks).toHaveLength(2);
    const arm = tracks.find((t) => t.bone === 'upperArm.L')!;
    expect(arm.keyframes.map((k) => k.time)).toEqual([2, 2.5]); // sorted, local
    expect(arm.keyframes[1].value).toBe(-40);
  });
  it('round-trip: preset → clip keyframes → sampled clip pose equals samplePose', () => {
    const walk = getPresetById('walking')!;
    const clip = { start: 7, keyframes: presetToClipKeyframes(walk, 7) };
    for (const t of [0, 0.2, 0.39, 0.6, 0.79]) {
      const fromClip = sampleClipPose(clip, 7 + t);
      const direct = samplePose(walk, t);
      expect(fromClip['upperLeg.L']?.rotation).toBeCloseTo(direct['upperLeg.L']?.rotation ?? 0, 5);
      expect(fromClip['upperArm.R']?.rotation).toBeCloseTo(direct['upperArm.R']?.rotation ?? 0, 5);
    }
  });
});

describe('pose keyframe editing helpers', () => {
  it('poseToClipKeyframes writes a complete pose (every neutral channel)', () => {
    const keys = poseToClipKeyframes({ head: { rotation: 15 } }, 4.5, 'easeOut');
    const head = keys.find((k) => k.property === 'head.rotation');
    expect(head?.value).toBe(15);
    expect(head?.time).toBe(4.5);
    expect(head?.easing).toBe('easeOut');
    // completeness: eye and mouth channels are present so segments interpolate fully
    expect(keys.some((k) => k.property === 'eye.L.scaleY')).toBe(true);
    expect(keys.some((k) => k.property === 'mouth.scaleY')).toBe(true);
    expect(keys.length).toBeGreaterThan(30);
  });
  it('upsert replaces same-property keyframes at the same time only', () => {
    const existing = [kf(2, 'head.rotation', 0), kf(2, 'head.y', 1), kf(3, 'head.rotation', 5)];
    const added = [kf(2.01, 'head.rotation', 20)];
    const out = upsertClipKeyframes(existing, added);
    expect(out.filter((k) => k.property === 'head.rotation').map((k) => k.value)).toEqual([20, 5]);
    expect(out.some((k) => k.property === 'head.y')).toBe(true);
  });
  it('removeClipKeyframesAt clears a whole pose keyframe stamp', () => {
    const keys = [...poseToClipKeyframes({}, 5), kf(6, 'head.rotation', 3)];
    const out = removeClipKeyframesAt(keys, 5);
    expect(out).toHaveLength(1);
    expect(out[0].time).toBe(6);
  });
  it('setClipKeyframesEasing retimes only the targeted stamp', () => {
    const keys = [kf(2, 'head.rotation', 0, 'linear'), kf(2, 'mouth.scaleY', 0.5, 'linear'), kf(3, 'head.rotation', 4, 'linear')];
    const out = setClipKeyframesEasing(keys, 2, 'bounce');
    expect(out.filter((k) => k.time === 2).every((k) => k.easing === 'bounce')).toBe(true);
    expect(out.find((k) => k.time === 3)?.easing).toBe('linear');
  });
  it('clipKeyframeTimes + neighborKeyframeTimes drive onion skin', () => {
    const keys = [kf(1, 'head.rotation', 0), kf(2.5, 'head.rotation', 3), kf(2.5, 'mouth.scaleY', 1), kf(4, 'head.rotation', 0)];
    expect(clipKeyframeTimes(keys)).toEqual([1, 2.5, 4]);
    expect(neighborKeyframeTimes(keys, 3)).toEqual({ prev: 2.5, next: 4 });
    expect(neighborKeyframeTimes(keys, 0.5)).toEqual({ prev: null, next: 1 });
    expect(neighborKeyframeTimes(keys, 2.5)).toEqual({ prev: 1, next: 4 });
  });
});
