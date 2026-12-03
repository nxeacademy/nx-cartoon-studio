import { describe, expect, it } from 'vitest';
import { ALL_PRESETS, getPresetById } from '../presets';
import { samplePose } from '../engine';
import type { AnimationPreset } from '../types';

/**
 * Phase 5 preset audit — SAMPLED checks (poses, not just keyframe data):
 * every preset must actually move something meaningful, locomotion loops
 * must alternate limbs in anti-phase, and the swimming torso regression
 * (root 90° + torso offset 90° = folded in half) must stay fixed.
 */
function trackRange(p: AnimationPreset, bone: string, prop: string): number {
  const tr = p.tracks.find((t) => t.bone === bone && t.property === prop);
  if (!tr) return 0;
  const vals = tr.keyframes.map((k) => k.value);
  return Math.max(...vals) - Math.min(...vals);
}

describe('preset audit — sampled motion', () => {
  it('library is exactly 51 presets (43 originals + 8 Phase 5 additions)', () => {
    expect(ALL_PRESETS.length).toBe(51);
    for (const id of ['bow', 'cheer', 'wave-both', 'shrug', 'beckon', 'yawn', 'salute', 'tiptoe']) {
      expect(getPresetById(id), id).toBeDefined();
    }
  });

  it('every preset moves at least one channel meaningfully when sampled', () => {
    for (const p of ALL_PRESETS) {
      let best = 0;
      for (let i = 0; i <= 24; i++) {
        const a = samplePose(p, (i / 24) * p.duration);
        const b = samplePose(p, ((i + 1) / 24) * p.duration);
        for (const bone of Object.keys(a) as Array<keyof typeof a>) {
          for (const [prop, val] of Object.entries(a[bone] ?? {})) {
            const other = (b[bone] as Record<string, number> | undefined)?.[prop];
            if (typeof val === 'number' && typeof other === 'number') best = Math.max(best, Math.abs(other - val));
          }
        }
      }
      // Even the subtlest preset (blink-single) moves eye.scaleY by ~0.9
      // across its span; a per-step delta threshold of 0.02 catches statics
      // without false-positiving on gentle loops like idle/sleeping.
      expect(best, `${p.id} appears static when sampled`).toBeGreaterThan(0.02);
    }
  });

  it('walk/run cycles alternate legs AND arms in anti-phase', () => {
    // Pearson correlation over a full sampled cycle: anti-phase pairs
    // (leg L vs leg R, arm L vs same-side leg L) must correlate ≈ −1.
    const corr = (xs: number[], ys: number[]) => {
      const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
      const my = ys.reduce((a, b) => a + b, 0) / ys.length;
      let num = 0, dx = 0, dy = 0;
      xs.forEach((x, i) => { num += (x - mx) * (ys[i] - my); dx += (x - mx) ** 2; dy += (ys[i] - my) ** 2; });
      return num / Math.sqrt(dx * dy);
    };
    for (const id of ['walking', 'running']) {
      const p = getPresetById(id)!;
      const legL: number[] = [], legR: number[] = [], armL: number[] = [];
      for (let i = 0; i < 40; i++) {
        const pose = samplePose(p, (i / 40) * p.duration);
        legL.push(pose['upperLeg.L']?.rotation ?? 0);
        legR.push(pose['upperLeg.R']?.rotation ?? 0);
        armL.push(pose['upperArm.L']?.rotation ?? 0);
      }
      expect(corr(legL, legR), `${id} legs anti-phase`).toBeLessThan(-0.95);
      expect(corr(legL, armL), `${id} arm L vs leg L anti-phase`).toBeLessThan(-0.95);
      // and the legs genuinely swing (range ≈ 2 × amplitude)
      expect(Math.max(...legL) - Math.min(...legL)).toBeGreaterThan(40);
    }
  });

  it('swimming: torso stays near-horizontal (root 90°) — no double-applied offset', () => {
    const swim = getPresetById('swimming')!;
    for (let i = 0; i <= 16; i++) {
      const pose = samplePose(swim, (i / 16) * swim.duration);
      const total = (pose.root?.rotation ?? 0) + (pose.torso?.rotation ?? 0);
      expect(Math.abs(total - 90), `swim torso at step ${i}`).toBeLessThan(25);
    }
    expect(trackRange(swim, 'torso', 'rotation')).toBeCloseTo(20, 0); // ±10 roll
  });

  it('climbing alternates arms and legs around their offsets', () => {
    const p = getPresetById('climbing')!;
    for (let i = 0; i <= 12; i++) {
      const pose = samplePose(p, (i / 12) * p.duration);
      const legSum = (pose['upperLeg.L']?.rotation ?? 0) + (pose['upperLeg.R']?.rotation ?? 0);
      expect(Math.abs(legSum - -44), `climb legs step ${i}`).toBeLessThan(1.5); // 2 × −22 offset
    }
  });

  it('the 8 new presets have plausible signature motion', () => {
    expect(trackRange(getPresetById('bow')!, 'torso', 'rotation')).toBeGreaterThan(30);
    expect(trackRange(getPresetById('yawn')!, 'mouth', 'scaleY')).toBeGreaterThan(0.7);
    expect(trackRange(getPresetById('cheer')!, 'root', 'y')).toBeGreaterThan(8);
    expect(trackRange(getPresetById('wave-both')!, 'lowerArm.L', 'rotation')).toBeGreaterThan(25);
    expect(trackRange(getPresetById('shrug')!, 'lowerArm.R', 'rotation')).toBeGreaterThan(40);
    expect(trackRange(getPresetById('salute')!, 'lowerArm.R', 'rotation')).toBeGreaterThan(100);
    expect(trackRange(getPresetById('beckon')!, 'hand.R', 'rotation')).toBeGreaterThan(30);
    expect(trackRange(getPresetById('tiptoe')!, 'upperLeg.L', 'rotation')).toBeGreaterThan(25);
  });
});
