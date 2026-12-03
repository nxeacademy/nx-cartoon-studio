import { describe, expect, it } from 'vitest';
import { blinkTimes, generateBlinkTracks } from '../blink';
import { interpolateTrack } from '../engine';

describe('blink generator', () => {
  it('with zero randomness, blinks land exactly on the interval', () => {
    const times = blinkTimes({ duration: 10, interval: 2, randomness: 0 });
    expect(times).toEqual([2, 4, 6, 8]);
  });
  it('produces left+right eyelid tracks that actually close', () => {
    const tracks = generateBlinkTracks({ duration: 10, interval: 2, randomness: 0 });
    expect(tracks.map((t) => t.bone)).toEqual(['eye.L', 'eye.R']);
    const left = tracks[0];
    expect(interpolateTrack(left, 2.07)).toBeCloseTo(0.06, 6); // mid-blink: closed
    expect(interpolateTrack(left, 3)).toBeCloseTo(1, 6); // between blinks: open
    expect(interpolateTrack(left, 0)).toBe(1);
    expect(interpolateTrack(left, 10)).toBe(1);
  });
  it('blink count scales with duration/interval', () => {
    const few = blinkTimes({ duration: 9, interval: 3, randomness: 0 });
    const many = blinkTimes({ duration: 9, interval: 1.5, randomness: 0 });
    expect(few.length).toBe(2);
    expect(many.length).toBe(5);
  });
  it('randomness is reproducible for the same seed', () => {
    const a = blinkTimes({ duration: 30, interval: 3, randomness: 0.5, seed: 7 });
    const b = blinkTimes({ duration: 30, interval: 3, randomness: 0.5, seed: 7 });
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(5);
    // gaps stay within ±50% of the interval
    for (let i = 1; i < a.length; i++) {
      const gap = a[i] - a[i - 1];
      expect(gap).toBeGreaterThan(1.4);
      expect(gap).toBeLessThan(4.6);
    }
  });
});
