import { describe, expect, it } from 'vitest';
import { interpolateTrack } from '../engine';
import { generateLipSync, generateLipSyncFromAmplitude } from '../lipsync/generate';
import { textToLipUnits } from '../lipsync/mapping';

function mouthOpenAt(result: ReturnType<typeof generateLipSync>, t: number): number {
  const track = result.tracks.find((tr) => tr.bone === 'mouth' && tr.property === 'scaleY')!;
  return interpolateTrack(track, t);
}

describe('text → viseme mapping', () => {
  it('maps English phonemes sensibly', () => {
    const units = textToLipUnits('mama');
    const visemes = units.filter((u) => u.kind === 'viseme').map((u) => (u as { viseme: string }).viseme);
    expect(visemes).toEqual(['MBP', 'A', 'MBP', 'A']); // m→MBP, a→A, alternating
    // ...while repeated identical sounds collapse into one beat:
    const aa = textToLipUnits('aaa');
    expect(aa).toHaveLength(1);
  });
  it('maps Bangla consonant + matra (কা = A)', () => {
    const units = textToLipUnits('কা');
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ kind: 'viseme', viseme: 'A' });
  });
  it('maps Bangla labials to MBP and ফ to FV', () => {
    const visemesOf = (s: string) =>
      textToLipUnits(s).filter((u) => u.kind === 'viseme').map((u) => (u as { viseme: string }).viseme);
    expect(visemesOf('মা')).toEqual(['A']); // ম+া recoloured to A (matra wins)
    expect(visemesOf('বল')).toEqual(['MBP', 'L']);
    expect(visemesOf('ফুল')).toEqual(['U', 'L']); // ফ→FV recoloured by ু→U, ল→L
  });
  it('spaces and punctuation become pauses', () => {
    const units = textToLipUnits('hi, there!');
    expect(units.some((u) => u.kind === 'pause')).toBe(true);
    const danda = textToLipUnits('ভালো। হ্যাঁ');
    expect(danda.some((u) => u.kind === 'pause')).toBe(true);
  });
});

describe('generateLipSync (text mode)', () => {
  it('produces mouth tracks spanning exactly the requested duration', () => {
    const result = generateLipSync('Hello friend, how are you?', 4);
    expect(result.duration).toBe(4);
    expect(result.tracks.length).toBeGreaterThanOrEqual(3);
    for (const track of result.tracks) {
      expect(track.keyframes[0].time).toBe(0);
      expect(track.keyframes[track.keyframes.length - 1].time).toBeCloseTo(4, 9);
      for (const kf of track.keyframes) {
        expect(kf.time).toBeGreaterThanOrEqual(0);
        expect(kf.time).toBeLessThanOrEqual(4);
        expect(Number.isFinite(kf.value)).toBe(true);
      }
    }
    expect(result.visemeTimeline.length).toBe(result.units.length);
  });
  it('opens the mouth wide for an "A" syllable', () => {
    const result = generateLipSync('আ', 1); // single A unit, centre at 0.5
    expect(mouthOpenAt(result, 0.5)).toBeGreaterThan(0.85);
  });
  it('closes the mouth at punctuation pauses', () => {
    // 'আআ' → single A unit (collapsed), then pause, then another A.
    const result = generateLipSync('আ.আ', 3);
    const pause = result.visemeTimeline.find((v) => v.viseme === 'pause')!;
    expect(pause).toBeDefined();
    expect(mouthOpenAt(result, pause.time)).toBeLessThan(0.1);
  });
  it('works for a full Bangla sentence', () => {
    const result = generateLipSync('আমি আজ খুব খুশি', 3);
    expect(result.units.filter((u) => u.kind === 'viseme').length).toBeGreaterThanOrEqual(5);
    expect(result.visemeTimeline.every((v) => v.time > 0 && v.time < 3)).toBe(true);
  });
  it('mouth eases between shapes instead of snapping (co-articulation)', () => {
    const result = generateLipSync('আই', 1); // A then I
    const mid = mouthOpenAt(result, 0.5); // boundary between the two centres
    expect(mid).toBeGreaterThan(0.3);
    expect(mid).toBeLessThan(0.95);
  });
});

describe('generateLipSyncFromAmplitude', () => {
  it('mouth follows a loud/quiet envelope', () => {
    const samples = [0.02, 0.02, 0.95, 0.9, 0.03, 0.03];
    const tracks = generateLipSyncFromAmplitude(samples, 2.5);
    const open = tracks.find((t) => t.property === 'scaleY')!;
    expect(interpolateTrack(open, 0)).toBeLessThan(0.15); // quiet → closed
    expect(interpolateTrack(open, 1.0)).toBeGreaterThan(0.75); // loud sample at index 2 → t=1.0
    expect(interpolateTrack(open, 2.5)).toBeLessThan(0.15); // quiet again
    expect(open.keyframes).toHaveLength(samples.length);
  });
  it('handles empty samples with a closed-mouth track', () => {
    const tracks = generateLipSyncFromAmplitude([], 2);
    expect(tracks[0].keyframes.every((k) => k.value < 0.1)).toBe(true);
  });
  it('peak-normalises samples above 1', () => {
    const tracks = generateLipSyncFromAmplitude([0, 50, 0], 1);
    const open = tracks.find((t) => t.property === 'scaleY')!;
    expect(interpolateTrack(open, 0.5)).toBeGreaterThan(0.85);
  });
});
