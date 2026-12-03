import type { Keyframe, PropertyTrack } from './types';

export interface BlinkOptions {
  /** Total span to generate blinks for, seconds. */
  duration: number;
  /** Average seconds between blinks. Default 3.4 (natural adult rate). */
  interval?: number;
  /** 0..1 — how much each gap varies around the interval. Default 0.3. */
  randomness?: number;
  /** Seed for reproducible randomness. Default 42. */
  seed?: number;
  /** How far the eyelid closes (eye.scaleY). Default 0.06. */
  closedValue?: number;
  /** Seconds to close. Default 0.07. */
  closeTime?: number;
  /** Seconds to reopen. Default 0.12. */
  openTime?: number;
}

/** Small deterministic PRNG (mulberry32) so generated tracks are reproducible. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Compute the start time of every blink in the span. */
export function blinkTimes(options: BlinkOptions): number[] {
  const interval = options.interval ?? 3.4;
  const randomness = Math.min(1, Math.max(0, options.randomness ?? 0.3));
  const rand = mulberry32(options.seed ?? 42);
  const times: number[] = [];
  let t = interval * (1 + (rand() * 2 - 1) * randomness);
  while (t < options.duration - 0.25) {
    times.push(t);
    t += interval * (1 + (rand() * 2 - 1) * randomness);
  }
  return times;
}

/**
 * Generate automatic blink keyframes (eye.L + eye.R scaleY tracks) for a
 * span of `duration` seconds. Output is plain editable keyframes.
 */
export function generateBlinkTracks(options: BlinkOptions): PropertyTrack[] {
  const closed = options.closedValue ?? 0.06;
  const closeTime = options.closeTime ?? 0.07;
  const openTime = options.openTime ?? 0.12;
  const keyframes: Keyframe[] = [{ time: 0, value: 1, easing: 'linear' }];
  for (const at of blinkTimes(options)) {
    keyframes.push(
      { time: at, value: 1, easing: 'easeIn' },
      { time: at + closeTime, value: closed, easing: 'easeOut' },
      { time: at + closeTime + openTime, value: 1, easing: 'easeInOut' },
    );
  }
  keyframes.push({ time: options.duration, value: 1, easing: 'linear' });
  return [
    { bone: 'eye.L', property: 'scaleY', keyframes: keyframes.map((k) => ({ ...k })) },
    { bone: 'eye.R', property: 'scaleY', keyframes: keyframes.map((k) => ({ ...k })) },
  ];
}
