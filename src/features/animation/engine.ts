import { applyEasing } from './easing';
import {
  ALL_BONES, ANIM_PROPERTIES, NEUTRAL_POSE,
  type AnimationPreset, type AnimProperty, type BoneId, type EasingName, type Keyframe, type Pose, type PropertyTrack,
} from './types';
import { completePose } from './rig';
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

/* ------------------------------------------------------------------ *
 * Clip-keyframe ⇄ rig bridge (Phase 5). Clip keyframes store ABSOLUTE
 * timeline times and "bone.property" property names; the rig engine
 * works in clip-local times. These helpers convert and edit safely.
 * ------------------------------------------------------------------ */

/** Group a clip's "bone.property" keyframes into rig PropertyTracks
 * with clip-local times (absolute − clipStart). Non-rig keyframes
 * (transform props like "x") are ignored. */
export function clipKeyframesToTracks(keyframes: ClipKeyframe[], clipStart: number): PropertyTrack[] {
  const byKey = new Map<string, PropertyTrack>();
  for (const kf of keyframes) {
    const dot = kf.property.lastIndexOf('.');
    if (dot <= 0) continue;
    const bone = kf.property.slice(0, dot) as BoneId;
    const property = kf.property.slice(dot + 1) as AnimProperty;
    if (!ALL_BONES.includes(bone) || !ANIM_PROPERTIES.includes(property)) continue;
    const key = `${bone}|${property}`;
    let track = byKey.get(key);
    if (!track) { track = { bone, property, keyframes: [] }; byKey.set(key, track); }
    track.keyframes.push({ time: kf.time - clipStart, value: kf.value, easing: (kf.easing as EasingName) || 'linear' });
  }
  return [...byKey.values()].map(normalizeTrack);
}

/** Sample the rig pose stored on a clip at an absolute timeline time. */
export function sampleClipPose(
  clip: { keyframes: ClipKeyframe[]; start: number },
  atTime: number,
): Pose {
  return sampleTracks(clipKeyframesToTracks(clip.keyframes, clip.start), atTime - clip.start);
}

/**
 * Flatten a pose into clip keyframes at an absolute time. The pose is
 * completed against NEUTRAL_POSE first, so consecutive pose keyframes
 * interpolate every channel (a channel missing from a later pose
 * keyframe would otherwise hold its earlier value forever).
 * `extraProps` adds clip-specific "bone.property" channels already
 * present on the clip (e.g. lip-sync's mouth.round if it were ever
 * dropped from the neutral set) so they stay continuous too.
 */
export function poseToClipKeyframes(
  pose: Pose,
  absoluteTime: number,
  easing: EasingName = 'easeInOut',
  extraProps: string[] = [],
): ClipKeyframe[] {
  const full = completePose(pose);
  const out: ClipKeyframe[] = [];
  const seen = new Set<string>();
  for (const [bone, props] of Object.entries(full)) {
    for (const [prop, value] of Object.entries(props ?? {})) {
      if (typeof value !== 'number' || !Number.isFinite(value)) continue;
      const property = `${bone}.${prop}`;
      seen.add(property);
      out.push({ id: `pose-${kfSeq++}`, time: absoluteTime, property, value, easing });
    }
  }
  for (const property of extraProps) {
    if (seen.has(property)) continue;
    const dot = property.lastIndexOf('.');
    const bone = property.slice(0, dot) as BoneId;
    const prop = property.slice(dot + 1) as AnimProperty;
    const neutral = NEUTRAL_POSE[bone]?.[prop];
    if (typeof neutral === 'number') {
      out.push({ id: `pose-${kfSeq++}`, time: absoluteTime, property, value: neutral, easing });
    }
  }
  return out.sort((a, b) => a.time - b.time);
}

/** Replace keyframes that share a property and sit within `eps` seconds
 * of an added keyframe's time; returns a new sorted array. */
export function upsertClipKeyframes(existing: ClipKeyframe[], added: ClipKeyframe[], eps = 0.02): ClipKeyframe[] {
  const kept = existing.filter(
    (k) => !added.some((a) => a.property === k.property && Math.abs(a.time - k.time) <= eps),
  );
  return [...kept, ...added].sort((a, b) => a.time - b.time);
}

/** Remove every keyframe within `eps` seconds of `time`. */
export function removeClipKeyframesAt(keyframes: ClipKeyframe[], time: number, eps = 0.02): ClipKeyframe[] {
  return keyframes.filter((k) => Math.abs(k.time - time) > eps);
}

/** Set the segment easing on every keyframe at ~`time` (the easing stored
 * on a keyframe drives the segment FROM it to the next keyframe). */
export function setClipKeyframesEasing(keyframes: ClipKeyframe[], time: number, easing: EasingName, eps = 0.02): ClipKeyframe[] {
  return keyframes.map((k) => (Math.abs(k.time - time) <= eps ? { ...k, easing } : k));
}

/** Sorted unique keyframe times (rounded to centiseconds) on a clip. */
export function clipKeyframeTimes(keyframes: ClipKeyframe[]): number[] {
  const set = new Set<number>();
  for (const k of keyframes) set.add(Math.round(k.time * 100) / 100);
  return [...set].sort((a, b) => a - b);
}

/** Nearest keyframe times strictly before/after `time` (for onion skin). */
export function neighborKeyframeTimes(
  keyframes: ClipKeyframe[], time: number, eps = 0.02,
): { prev: number | null; next: number | null } {
  let prev: number | null = null;
  let next: number | null = null;
  for (const t of clipKeyframeTimes(keyframes)) {
    if (t < time - eps) prev = t;
    else if (t > time + eps && next === null) next = t;
  }
  return { prev, next };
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
