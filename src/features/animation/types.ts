/**
 * NX Cartoon Studio — 2D Animation System: core types.
 *
 * A character rig is a flat set of named bones/nodes. Every animatable
 * property of a bone is a plain number, animated by keyframes on a
 * PropertyTrack. Everything in this module is ordinary editable data:
 * presets, lip-sync output and blink tracks are all just keyframes a
 * user (or the AI director) can change afterwards.
 */

/** All rig nodes. `.L` / `.R` = character's left / right. */
export type BoneId =
  | 'root' | 'torso' | 'head'
  | 'upperArm.L' | 'lowerArm.L' | 'hand.L'
  | 'upperArm.R' | 'lowerArm.R' | 'hand.R'
  | 'upperLeg.L' | 'lowerLeg.L' | 'foot.L'
  | 'upperLeg.R' | 'lowerLeg.R' | 'foot.R'
  | 'eye.L' | 'eye.R' | 'brow.L' | 'brow.R'
  | 'jaw' | 'mouth';

export const ALL_BONES: BoneId[] = [
  'root', 'torso', 'head',
  'upperArm.L', 'lowerArm.L', 'hand.L',
  'upperArm.R', 'lowerArm.R', 'hand.R',
  'upperLeg.L', 'lowerLeg.L', 'foot.L',
  'upperLeg.R', 'lowerLeg.R', 'foot.R',
  'eye.L', 'eye.R', 'brow.L', 'brow.R', 'jaw', 'mouth',
];

/**
 * Animatable numeric properties.
 * - rotation: degrees (2D, clockwise positive)
 * - x / y: pixels offset from the bone's rest position (y down)
 * - scale / scaleX / scaleY: 1 = rest size.
 *   Convention: eye.scaleY 1 = fully open, ~0.05 = closed (blinking);
 *   mouth.scaleY = mouth openness, mouth.scaleX = mouth width.
 * - opacity: 0..1
 * - round: 0..1 lip rounding (mouth node only, used by lip-sync "O"/"U")
 */
export type AnimProperty =
  | 'rotation' | 'x' | 'y' | 'scale' | 'scaleX' | 'scaleY' | 'opacity' | 'round';

export const ANIM_PROPERTIES: AnimProperty[] = [
  'rotation', 'x', 'y', 'scale', 'scaleX', 'scaleY', 'opacity', 'round',
];

export type EasingName =
  | 'linear' | 'easeIn' | 'easeOut' | 'easeInOut' | 'bounce' | 'overshoot';

export interface Keyframe {
  /** Seconds from the start of the preset/clip. */
  time: number;
  value: number;
  /** Easing applied to the segment FROM this keyframe to the next one. */
  easing?: EasingName;
}

/** One bone + one property + its keyframes (sorted by time). */
export interface PropertyTrack {
  bone: BoneId;
  property: AnimProperty;
  keyframes: Keyframe[];
}

/** A full pose: per-bone property values at one instant. */
export type Pose = Partial<Record<BoneId, Partial<Record<AnimProperty, number>>>>;

export type PresetCategory =
  | 'body' | 'locomotion' | 'head' | 'expression' | 'facial' | 'gesture';

export interface AnimationPreset {
  id: string;
  name: string;
  category: PresetCategory;
  description: string;
  /** Seconds. */
  duration: number;
  /** Looping presets must return to their start pose at `duration`. */
  loop: boolean;
  tracks: PropertyTrack[];
}

/** Rest pose every sampler starts from before tracks are applied. */
export const NEUTRAL_POSE: Pose = {
  root: { rotation: 0, x: 0, y: 0, scale: 1, opacity: 1 },
  torso: { rotation: 0, x: 0, y: 0 },
  head: { rotation: 0, x: 0, y: 0 },
  'upperArm.L': { rotation: 8 }, 'lowerArm.L': { rotation: 6 }, 'hand.L': { rotation: 0 },
  'upperArm.R': { rotation: -8 }, 'lowerArm.R': { rotation: -6 }, 'hand.R': { rotation: 0 },
  'upperLeg.L': { rotation: 0 }, 'lowerLeg.L': { rotation: 0 }, 'foot.L': { rotation: 0 },
  'upperLeg.R': { rotation: 0 }, 'lowerLeg.R': { rotation: 0 }, 'foot.R': { rotation: 0 },
  'eye.L': { scaleY: 1, x: 0, y: 0 }, 'eye.R': { scaleY: 1, x: 0, y: 0 },
  'brow.L': { y: 0, rotation: 0 }, 'brow.R': { y: 0, rotation: 0 },
  jaw: { rotation: 0, y: 0 },
  mouth: { scaleY: 0.12, scaleX: 1, round: 0 },
};
