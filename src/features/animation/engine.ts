import { applyEasing } from './easing';
import {
  NEUTRAL_POSE, type AnimationPreset, type Keyframe, type Pose, type PropertyTrack,
} from './types';
import type { Keyframe as ClipKeyframe } from '../../shared/types';

/** Sort keyframes by time and drop exact duplicates (last one wins). */
export function normalizeKeyframes(keyframes: Keyframe[]): Keyframe[] {
  const sorted = [...keyframes].sort((a, b) => a.time - b.time);
  const out: Keyframe[] = [];
  for (const kf of sorted) {
    if (out.length && Math.abs(out[out.length - 1].time - kf.time) < 1e-9) out[out.length - 1] = kf;
    else out.push(kf);
  }
  return out;
}

export function normalizeTrack(track: PropertyTrack): PropertyTrack {
  return { ...track, keyframes: normalizeKeyframes(track.keyframes) };
}

/**
 * Interpolate one property track at time `t`.
 * Before the first / after the last keyframe the end values are held.
 */
export function interpolateTrack(track: PropertyTrack, t: number): number {
  const kfs = track.keyframes;
  if (kfs.length === 0) return 0;
  if (t <= kfs[0].time) return kfs[0].value;
  if (t >= kfs[kfs.length - 1].time) return kfs[kfs.length - 1].value;
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1];
    if (t >= a.time && t <= b.time) {
      const span = b.time - a.time;
      if (span <= 0) return b.value;
      const eased = applyEasing(a.easing, (t - a.time) / span);
      return a.value + (b.value - a.value) * eased;
    }
  }
  return kfs[kfs.length - 1].value;
}

/**
 * Sample the full pose of a preset at time `t` (seconds).
 * Looping presets wrap time into [0, duration); others clamp.
 * Starts from NEUTRAL_POSE, then applies every track.
 */
export function samplePose(preset: AnimationPreset, t: number): Pose {
  let time = t;
  if (preset.loop && preset.duration > 0) {
    time = ((t % preset.duration) + preset.duration) % preset.duration;
  } else {
    time = Math.min(Math.max(t, 0), preset.duration);
  }
  const pose: Pose = {};
  for (const [bone, props] of Object.entries(NEUTRAL_POSE)) {
    pose[bone as keyof Pose] = { ...props };
  }
  for (const track of preset.tracks) {
    const bonePose = (pose[track.bone] ??= {});
    bonePose[track.property] = interpolateTrack(track, time);
  }
  return pose;
}

/** Sample a loose list of tracks (e.g. lip-sync + blink) over a neutral pose. */
export function sampleTracks(tracks: PropertyTrack[], t: number): Pose {
  const pose: Pose = {};
  for (const [bone, props] of Object.entries(NEUTRAL_POSE)) {
    pose[bone as keyof Pose] = { ...props };
  }
  for (const track of tracks) {
    const bonePose = (pose[track.bone] ??= {});
    bonePose[track.property] = interpolateTrack(track, t);
  }
  return pose;
}

/**
 * Merge several presets into one (later presets win per bone+property).
 * Useful for layering: body preset + expression + blink track.
 * Duration = max of inputs; loop = all inputs loop.
 */
export function mergePresets(id: string, name: string, presets: AnimationPreset[]): AnimationPreset {
  const byKey = new Map<string, PropertyTrack>();
  for (const p of presets) {
    for (const tr of p.tracks) byKey.set(`${tr.bone}|${tr.property}`, normalizeTrack(tr));
  }
  return {
    id, name,
    category: presets[0]?.category ?? 'body',
    description: `Merged: ${presets.map((p) => p.name).join(' + ')}`,
    duration: Math.max(0, ...presets.map((p) => p.duration)),
    loop: presets.length > 0 && presets.every((p) => p.loop),
    tracks: [...byKey.values()],
  };
}

let kfSeq = 0;

/**
 * Convert a preset into the shared timeline Clip keyframe format
 * (property = "bone.property", time offset by the clip's start), so the
 * main timeline editor can store the result on a Character-track clip
 * and the user can keep editing every keyframe there.
 */
export function presetToClipKeyframes(preset: AnimationPreset, startOffset = 0): ClipKeyframe[] {
  const out: ClipKeyframe[] = [];
  for (const track of preset.tracks) {
    for (const kf of track.keyframes) {
      out.push({
        id: `anim-${preset.id}-${kfSeq++}`,
        time: startOffset + kf.time,
        property: `${track.bone}.${track.property}`,
        value: kf.value,
        easing: kf.easing ?? 'linear',
      });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Convert loose tracks (lip-sync / blink output) to clip keyframes too. */
export function tracksToClipKeyframes(tracks: PropertyTrack[], startOffset = 0, tag = 'tracks'): ClipKeyframe[] {
  const out: ClipKeyframe[] = [];
  for (const track of tracks) {
    for (const kf of track.keyframes) {
      out.push({
        id: `anim-${tag}-${kfSeq++}`,
        time: startOffset + kf.time,
        property: `${track.bone}.${track.property}`,
        value: kf.value,
        easing: kf.easing ?? 'linear',
      });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}
