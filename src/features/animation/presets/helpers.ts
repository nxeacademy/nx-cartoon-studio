import type {
  AnimProperty, BoneId, EasingName, Keyframe, PropertyTrack,
} from '../types';

/** Shorthand keyframe. */
export const k = (time: number, value: number, easing: EasingName = 'easeInOut'): Keyframe =>
  ({ time, value, easing });

/** Build a track from [time, value] or [time, value, easing] tuples. */
export function tr(
  bone: BoneId,
  property: AnimProperty,
  keys: Array<[number, number] | [number, number, EasingName]>,
): PropertyTrack {
  return {
    bone, property,
    keyframes: keys.map(([time, value, easing]) => ({ time, value, easing: easing ?? 'easeInOut' })),
  };
}

export interface SineOptions {
  duration: number;
  /** Whole cycles across the duration (integer ⇒ loop endpoints match). */
  cycles: number;
  amplitude: number;
  offset?: number;
  /** Phase in radians. */
  phase?: number;
  keysPerCycle?: number;
}

/**
 * Smooth sinusoidal track — the workhorse for loops (walk cycles,
 * breathing, flutter kicks). With an integer cycle count the value at
 * t=0 equals the value at t=duration, so loops wrap seamlessly.
 */
export function sineTrack(bone: BoneId, property: AnimProperty, o: SineOptions): PropertyTrack {
  const keysPerCycle = o.keysPerCycle ?? 8;
  const total = Math.max(2, Math.round(o.cycles * keysPerCycle));
  const keyframes: Keyframe[] = [];
  for (let i = 0; i <= total; i++) {
    const time = (i / total) * o.duration;
    const angle = 2 * Math.PI * o.cycles * (time / o.duration) + (o.phase ?? 0);
    keyframes.push({ time, value: (o.offset ?? 0) + o.amplitude * Math.sin(angle), easing: 'easeInOut' });
  }
  return { bone, property, keyframes };
}

/** Constant-value track (holds one value for the whole preset). */
export function holdTrack(bone: BoneId, property: AnimProperty, value: number, duration: number): PropertyTrack {
  return { bone, property, keyframes: [{ time: 0, value, easing: 'linear' }, { time: duration, value, easing: 'linear' }] };
}

/** A standard blink (close+open) stamped at time `at` on both eyes. */
export function blinkKeys(at: number): Array<[number, number, EasingName]> {
  return [
    [at, 1, 'easeIn'], [at + 0.07, 0.06, 'easeOut'], [at + 0.18, 1, 'easeInOut'],
  ];
}

export function blinkTracks(at: number, duration: number): PropertyTrack[] {
  const keys: Array<[number, number, EasingName]> = [[0, 1, 'linear'], ...blinkKeys(at), [duration, 1, 'linear']];
  return [tr('eye.L', 'scaleY', keys), tr('eye.R', 'scaleY', keys)];
}
