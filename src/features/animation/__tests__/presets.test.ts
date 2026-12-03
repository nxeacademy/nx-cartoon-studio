import { describe, expect, it } from 'vitest';
import { interpolateTrack } from '../engine';
import { ALL_PRESETS, getPresetById, presetsByCategory, searchPresets } from '../presets';
import { ALL_BONES, ANIM_PROPERTIES } from '../types';

describe('preset library integrity — every stored preset', () => {
  it('has a substantial library (≥ 40 presets)', () => {
    expect(ALL_PRESETS.length).toBeGreaterThanOrEqual(40);
  });
  it('ids are unique', () => {
    expect(new Set(ALL_PRESETS.map((p) => p.id)).size).toBe(ALL_PRESETS.length);
  });

  for (const preset of ALL_PRESETS) {
    describe(preset.id, () => {
      it('has duration > 0 and at least one track', () => {
        expect(preset.duration).toBeGreaterThan(0);
        expect(preset.tracks.length).toBeGreaterThanOrEqual(1);
      });
      it('all tracks use real bones/properties, keyframes sorted, in range, finite', () => {
        for (const track of preset.tracks) {
          expect(ALL_BONES).toContain(track.bone);
          expect(ANIM_PROPERTIES).toContain(track.property);
          expect(track.keyframes.length).toBeGreaterThanOrEqual(1);
          let prev = -Infinity;
          for (const kf of track.keyframes) {
            expect(kf.time).toBeGreaterThanOrEqual(0);
            expect(kf.time).toBeLessThanOrEqual(preset.duration + 1e-9);
            expect(kf.time).toBeGreaterThanOrEqual(prev - 1e-9);
            expect(Number.isFinite(kf.value)).toBe(true);
            prev = kf.time;
          }
        }
      });
      if (preset.loop) {
        it('loop wraps cleanly: pose at t=0 matches pose at t=duration on every track', () => {
          for (const track of preset.tracks) {
            const start = interpolateTrack(track, 0);
            const end = interpolateTrack(track, preset.duration);
            expect(
              Math.abs(end - start),
              `${preset.id} ${track.bone}.${track.property}: start ${start} vs end ${end}`,
            ).toBeLessThanOrEqual(0.75);
          }
        });
      }
    });
  }
});

describe('required presets exist', () => {
  const required = [
    // body / locomotion / actions
    'idle', 'walking', 'running', 'jumping', 'sitting', 'standing-up', 'waving',
    'pointing', 'gesture-clapping', 'gesture-open-palms', 'gesture-counting',
    'falling', 'sleeping', 'dancing', 'punching', 'kicking', 'picking-up',
    'throwing', 'climbing', 'swimming', 'eating', 'drinking', 'phone-talking',
    // head
    'head-nod', 'head-shake', 'head-tilt',
    // expressions
    'expr-happy', 'expr-sad', 'expr-angry', 'expr-surprised', 'expr-thinking',
    'expr-crying', 'expr-laughing', 'expr-talking',
    // facial components
    'look-left', 'look-right', 'look-up', 'look-down',
    'brow-raise', 'brow-lower', 'brow-sad', 'blink-single',
  ];
  it('every required preset id is stored in the library', () => {
    for (const id of required) expect(getPresetById(id), id).toBeDefined();
  });
  it('categories are queryable and search works', () => {
    expect(presetsByCategory('expression').length).toBe(8);
    expect(searchPresets('walk').map((p) => p.id)).toContain('walking');
    expect(searchPresets('zzzz').length).toBe(0);
  });
});

describe('preset quality spot-checks', () => {
  it('running is faster and bigger than walking', () => {
    const walk = getPresetById('walking')!;
    const run = getPresetById('running')!;
    expect(run.duration).toBeLessThan(walk.duration);
    const legAmp = (p: typeof walk) =>
      Math.max(...p.tracks.find((t) => t.bone === 'upperLeg.L')!.keyframes.map((k) => Math.abs(k.value)));
    expect(legAmp(run)).toBeGreaterThan(legAmp(walk));
  });
  it('jumping leaves the ground and comes back', () => {
    const jump = getPresetById('jumping')!;
    const rootY = jump.tracks.find((t) => t.bone === 'root' && t.property === 'y')!;
    const min = Math.min(...rootY.keyframes.map((k) => k.value));
    expect(min).toBeLessThan(-40); // airborne
    expect(interpolateTrack(rootY, jump.duration)).toBeCloseTo(0, 6); // landed
  });
  it('sleeping keeps eyes closed', () => {
    const sleep = getPresetById('sleeping')!;
    const eye = sleep.tracks.find((t) => t.bone === 'eye.L')!;
    expect(interpolateTrack(eye, 2)).toBeLessThan(0.1);
  });
});
