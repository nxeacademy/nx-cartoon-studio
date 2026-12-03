import { NEUTRAL_POSE, type AnimProperty, type BoneId, type Pose } from './types';

/**
 * Rig geometry: forward kinematics for the 21-bone rig in a 220×220
 * design space (the same proportions StickFigurePreview draws with),
 * plus the inverse mapping used by the visual rig editor — dragging a
 * joint on the character art produces the bone rotation that puts the
 * joint under the pointer. Everything here is pure and unit-tested.
 *
 * Angle convention (shared with StickFigurePreview): 0° points UP,
 * positive angles rotate clockwise; a point at angle a and distance len
 * from (cx, cy) is (cx + len·sin a, cy − len·cos a).
 */

export type JointId =
  | 'hip' | 'shoulder' | 'neck' | 'head'
  | 'elbow.L' | 'wrist.L' | 'handTip.L'
  | 'elbow.R' | 'wrist.R' | 'handTip.R'
  | 'knee.L' | 'ankle.L' | 'footTip.L'
  | 'knee.R' | 'ankle.R' | 'footTip.R'
  | 'eye.L' | 'eye.R' | 'brow.L' | 'brow.R' | 'mouth';

export interface JointPoint { x: number; y: number; }
export type JointMap = Record<JointId, JointPoint>;

/** Design-space anchor of the hip joint at rest. */
export const RIG_ORIGIN = { x: 110, y: 132 };
export const RIG_SIZE = 220;

const SEG = { torso: 52, neck: 10, head: 13, upperArm: 30, lowerArm: 26, hand: 9, upperLeg: 40, lowerLeg: 38, foot: 9 };

function v(pose: Pose, bone: BoneId, prop: AnimProperty, fallback = 0): number {
  return pose[bone]?.[prop] ?? fallback;
}

function polar(cx: number, cy: number, len: number, angleDeg: number): JointPoint {
  const rad = (angleDeg * Math.PI) / 180;
  return { x: cx + len * Math.sin(rad), y: cy - len * Math.cos(rad) };
}

/** Inverse of polar: the angle whose direction from `from` hits `to`. */
export function angleTowards(from: JointPoint, to: JointPoint): number {
  return (Math.atan2(to.x - from.x, -(to.y - from.y)) * 180) / Math.PI;
}

function limbJoints(pose: Pose, side: 'L' | 'R', kind: 'Arm' | 'Leg', from: JointPoint, baseAng: number) {
  const upper = v(pose, `upper${kind}.${side}` as BoneId, 'rotation');
  const lower = v(pose, `lower${kind}.${side}` as BoneId, 'rotation');
  const end = v(pose, (kind === 'Arm' ? `hand.${side}` : `foot.${side}`) as BoneId, 'rotation');
  const mid = polar(from.x, from.y, kind === 'Arm' ? SEG.upperArm : SEG.upperLeg, baseAng + upper);
  const tip = polar(mid.x, mid.y, kind === 'Arm' ? SEG.lowerArm : SEG.lowerLeg, baseAng + upper + lower);
  const endTip = polar(tip.x, tip.y, SEG.hand, baseAng + upper + lower + end);
  return { mid, tip, endTip };
}

/** Forward kinematics: every joint's design-space position for a pose. */
export function computeJoints(pose: Pose): JointMap {
  const rootRot = v(pose, 'root', 'rotation');
  const hip: JointPoint = { x: RIG_ORIGIN.x + v(pose, 'root', 'x'), y: RIG_ORIGIN.y + v(pose, 'root', 'y') };
  const torsoAng = rootRot + v(pose, 'torso', 'rotation');
  const shoulder = polar(hip.x, hip.y, SEG.torso, torsoAng);
  const headAng = torsoAng + v(pose, 'head', 'rotation');
  const neck = polar(shoulder.x, shoulder.y, SEG.neck, headAng);
  const head = polar(neck.x, neck.y, SEG.head, headAng);

  const armL = limbJoints(pose, 'L', 'Arm', shoulder, 180 + torsoAng);
  const armR = limbJoints(pose, 'R', 'Arm', shoulder, 180 + torsoAng);
  const legL = limbJoints(pose, 'L', 'Leg', hip, 180 + rootRot);
  const legR = limbJoints(pose, 'R', 'Leg', hip, 180 + rootRot);

  const face = (dx: number, dy: number, bone: BoneId): JointPoint => ({
    x: head.x + dx + v(pose, bone, 'x'),
    y: head.y + dy + v(pose, bone, 'y') + (bone === 'mouth' ? v(pose, 'jaw', 'y') : 0),
  });

  return {
    hip, shoulder, neck, head,
    'elbow.L': armL.mid, 'wrist.L': armL.tip, 'handTip.L': armL.endTip,
    'elbow.R': armR.mid, 'wrist.R': armR.tip, 'handTip.R': armR.endTip,
    'knee.L': legL.mid, 'ankle.L': legL.tip, 'footTip.L': legL.endTip,
    'knee.R': legR.mid, 'ankle.R': legR.tip, 'footTip.R': legR.endTip,
    'eye.L': face(-4.5, -2, 'eye.L'), 'eye.R': face(4.5, -2, 'eye.R'),
    'brow.L': face(-5, -7.5, 'brow.L'), 'brow.R': face(5, -7.5, 'brow.R'),
    mouth: face(0, 5.5, 'mouth'),
  };
}

/** Bone segments as joint pairs, for drawing the skeleton overlay. */
export const RIG_SEGMENTS: Array<[JointId, JointId]> = [
  ['hip', 'shoulder'], ['shoulder', 'neck'], ['neck', 'head'],
  ['shoulder', 'elbow.L'], ['elbow.L', 'wrist.L'], ['wrist.L', 'handTip.L'],
  ['shoulder', 'elbow.R'], ['elbow.R', 'wrist.R'], ['wrist.R', 'handTip.R'],
  ['hip', 'knee.L'], ['knee.L', 'ankle.L'], ['ankle.L', 'footTip.L'],
  ['hip', 'knee.R'], ['knee.R', 'ankle.R'], ['ankle.R', 'footTip.R'],
];

/** Which bone+property a joint drag drives (for labels and the editor). */
export const JOINT_DRAG_TARGET: Record<JointId, { bone: BoneId; label: string }> = {
  hip: { bone: 'root', label: 'Root (move body)' },
  shoulder: { bone: 'torso', label: 'Torso rotation' },
  neck: { bone: 'head', label: 'Head rotation' },
  head: { bone: 'head', label: 'Head rotation' },
  'elbow.L': { bone: 'upperArm.L', label: 'Upper arm L' },
  'wrist.L': { bone: 'lowerArm.L', label: 'Forearm L' },
  'handTip.L': { bone: 'hand.L', label: 'Hand L' },
  'elbow.R': { bone: 'upperArm.R', label: 'Upper arm R' },
  'wrist.R': { bone: 'lowerArm.R', label: 'Forearm R' },
  'handTip.R': { bone: 'hand.R', label: 'Hand R' },
  'knee.L': { bone: 'upperLeg.L', label: 'Thigh L' },
  'ankle.L': { bone: 'lowerLeg.L', label: 'Shin L' },
  'footTip.L': { bone: 'foot.L', label: 'Foot L' },
  'knee.R': { bone: 'upperLeg.R', label: 'Thigh R' },
  'ankle.R': { bone: 'lowerLeg.R', label: 'Shin R' },
  'footTip.R': { bone: 'foot.R', label: 'Foot R' },
  'eye.L': { bone: 'eye.L', label: 'Eye L position' },
  'eye.R': { bone: 'eye.R', label: 'Eye R position' },
  'brow.L': { bone: 'brow.L', label: 'Brow L height' },
  'brow.R': { bone: 'brow.R', label: 'Brow R height' },
  mouth: { bone: 'jaw', label: 'Jaw drop' },
};

function clonePose(pose: Pose): Pose {
  const out: Pose = {};
  for (const [bone, props] of Object.entries(pose)) out[bone as BoneId] = { ...props };
  return out;
}

function setProp(pose: Pose, bone: BoneId, prop: AnimProperty, value: number): Pose {
  const next = clonePose(pose);
  (next[bone] ??= {})[prop] = Math.round(value * 100) / 100;
  return next;
}

const clampRot = (deg: number): number => {
  let d = deg;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};

/**
 * Inverse kinematics (single-bone): return a new pose where dragging
 * `joint` to `target` (design-space) rotates the driving bone so the
 * joint lands on the pointer ray. Two-bone chains keep the parent bone
 * fixed and rotate the child bone — the joint follows the pointer's
 * direction from its parent joint, which is the direct-manipulation
 * behaviour of puppet tools. Hip drags move the root; face joints drag
 * their x/y offsets.
 */
export function applyJointDrag(pose: Pose, joint: JointId, target: JointPoint): Pose {
  const joints = computeJoints(pose);
  const rootRot = v(pose, 'root', 'rotation');
  const torsoAng = rootRot + v(pose, 'torso', 'rotation');

  switch (joint) {
    case 'hip':
      return setProp(setProp(pose, 'root', 'x', target.x - RIG_ORIGIN.x), 'root', 'y', target.y - RIG_ORIGIN.y);
    case 'shoulder':
      return setProp(pose, 'torso', 'rotation', clampRot(angleTowards(joints.hip, target) - rootRot));
    case 'neck':
    case 'head':
      // Neck and head joints are collinear with the shoulder (both
      // segments use headAng), so the head centre sits on the ray from
      // the SHOULDER at angle headAng — pivot there for an exact solve.
      return setProp(pose, 'head', 'rotation', clampRot(angleTowards(joints.shoulder, target) - torsoAng));
    case 'elbow.L': case 'elbow.R': {
      const bone = joint === 'elbow.L' ? 'upperArm.L' : 'upperArm.R';
      return setProp(pose, bone as BoneId, 'rotation', clampRot(angleTowards(joints.shoulder, target) - (180 + torsoAng)));
    }
    case 'wrist.L': case 'wrist.R': {
      const side = joint === 'wrist.L' ? 'L' : 'R';
      const base = 180 + torsoAng + v(pose, `upperArm.${side}` as BoneId, 'rotation');
      return setProp(pose, `lowerArm.${side}` as BoneId, 'rotation', clampRot(angleTowards(joints[`elbow.${side}` as JointId], target) - base));
    }
    case 'handTip.L': case 'handTip.R': {
      const side = joint === 'handTip.L' ? 'L' : 'R';
      const base = 180 + torsoAng + v(pose, `upperArm.${side}` as BoneId, 'rotation') + v(pose, `lowerArm.${side}` as BoneId, 'rotation');
      return setProp(pose, `hand.${side}` as BoneId, 'rotation', clampRot(angleTowards(joints[`wrist.${side}` as JointId], target) - base));
    }
    case 'knee.L': case 'knee.R': {
      const bone = joint === 'knee.L' ? 'upperLeg.L' : 'upperLeg.R';
      return setProp(pose, bone as BoneId, 'rotation', clampRot(angleTowards(joints.hip, target) - (180 + rootRot)));
    }
    case 'ankle.L': case 'ankle.R': {
      const side = joint === 'ankle.L' ? 'L' : 'R';
      const base = 180 + rootRot + v(pose, `upperLeg.${side}` as BoneId, 'rotation');
      return setProp(pose, `lowerLeg.${side}` as BoneId, 'rotation', clampRot(angleTowards(joints[`knee.${side}` as JointId], target) - base));
    }
    case 'footTip.L': case 'footTip.R': {
      const side = joint === 'footTip.L' ? 'L' : 'R';
      const base = 180 + rootRot + v(pose, `upperLeg.${side}` as BoneId, 'rotation') + v(pose, `lowerLeg.${side}` as BoneId, 'rotation');
      return setProp(pose, `foot.${side}` as BoneId, 'rotation', clampRot(angleTowards(joints[`ankle.${side}` as JointId], target) - base));
    }
    case 'eye.L': case 'eye.R': {
      const head = joints.head;
      const anchor = { x: head.x + (joint === 'eye.L' ? -4.5 : 4.5), y: head.y - 2 };
      const p1 = setProp(pose, joint, 'x', target.x - anchor.x);
      return setProp(p1, joint, 'y', target.y - anchor.y);
    }
    case 'brow.L': case 'brow.R':
      return setProp(pose, joint, 'y', target.y - (joints.head.y - 7.5));
    case 'mouth':
      return setProp(pose, 'jaw', 'y', target.y - (joints.head.y + 5.5));
    default:
      return pose;
  }
}

/** Properties worth offering as sliders per bone in the rig editor. */
export const EDITABLE_PROPS: Record<BoneId, AnimProperty[]> = {
  root: ['rotation', 'x', 'y', 'scale'],
  torso: ['rotation', 'x', 'y'],
  head: ['rotation', 'x', 'y'],
  'upperArm.L': ['rotation'], 'lowerArm.L': ['rotation'], 'hand.L': ['rotation', 'x', 'y'],
  'upperArm.R': ['rotation'], 'lowerArm.R': ['rotation'], 'hand.R': ['rotation', 'x', 'y'],
  'upperLeg.L': ['rotation'], 'lowerLeg.L': ['rotation'], 'foot.L': ['rotation'],
  'upperLeg.R': ['rotation'], 'lowerLeg.R': ['rotation'], 'foot.R': ['rotation'],
  'eye.L': ['scaleY', 'x', 'y'], 'eye.R': ['scaleY', 'x', 'y'],
  'brow.L': ['y', 'rotation'], 'brow.R': ['y', 'rotation'],
  jaw: ['y', 'rotation'],
  mouth: ['scaleY', 'scaleX', 'round'],
};

export const PROP_RANGES: Record<AnimProperty, { min: number; max: number; step: number }> = {
  rotation: { min: -180, max: 180, step: 1 },
  x: { min: -80, max: 80, step: 0.5 },
  y: { min: -80, max: 80, step: 0.5 },
  scale: { min: 0.2, max: 3, step: 0.05 },
  scaleX: { min: 0.3, max: 1.8, step: 0.02 },
  scaleY: { min: 0, max: 1.4, step: 0.02 },
  opacity: { min: 0, max: 1, step: 0.05 },
  round: { min: 0, max: 1, step: 0.02 },
};

/**
 * Whole-sprite transform derived from a pose, for flat (single-image)
 * character art: a single PNG cannot bend its limbs, so the body-level
 * bones drive the sprite — root offset/scale/rotation in full, torso
 * lean at 60% and head tilt at 35% (the head is part of the same image,
 * so it contributes less). Limb/facial pose stays fully stored as
 * keyframes and is drawn exactly by the skeleton overlay and the stick
 * preview; the export bake (Phase 9) consumes the same pose data.
 */
export function bodyPoseTransform(pose: Pose): { dx: number; dy: number; rotation: number; scale: number } {
  return {
    dx: v(pose, 'root', 'x'),
    dy: v(pose, 'root', 'y'),
    rotation: v(pose, 'root', 'rotation') + v(pose, 'torso', 'rotation') * 0.6 + v(pose, 'head', 'rotation') * 0.35,
    scale: v(pose, 'root', 'scale', 1),
  };
}

/** A pose with every NEUTRAL prop present (for full-pose keyframes). */
export function completePose(pose: Pose): Pose {
  const out: Pose = {};
  for (const [bone, props] of Object.entries(NEUTRAL_POSE)) {
    out[bone as BoneId] = { ...props, ...(pose[bone as BoneId] ?? {}) };
  }
  for (const [bone, props] of Object.entries(pose)) {
    if (!out[bone as BoneId]) out[bone as BoneId] = { ...props };
  }
  return out;
}
