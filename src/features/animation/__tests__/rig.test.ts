import { describe, expect, it } from 'vitest';
import { NEUTRAL_POSE, type Pose } from '../types';
import {
  RIG_ORIGIN, angleTowards, applyJointDrag, bodyPoseTransform, completePose, computeJoints,
} from '../rig';

describe('computeJoints (forward kinematics)', () => {
  it('neutral pose: hip at the rig origin, head above, feet below', () => {
    const j = computeJoints(NEUTRAL_POSE);
    expect(j.hip.x).toBeCloseTo(RIG_ORIGIN.x);
    expect(j.hip.y).toBeCloseTo(RIG_ORIGIN.y);
    expect(j.head.y).toBeLessThan(j.hip.y); // head is up (y down)
    expect(j['ankle.L'].y).toBeGreaterThan(j.hip.y); // feet below hip
    expect(j['elbow.L'].x).not.toBeCloseTo(j['elbow.R'].x); // arms on both sides
  });
  it('root x/y offsets move the whole skeleton', () => {
    const pose: Pose = { ...NEUTRAL_POSE, root: { ...NEUTRAL_POSE.root, x: 20, y: -10 } };
    const j = computeJoints(pose);
    expect(j.hip.x).toBeCloseTo(RIG_ORIGIN.x + 20);
    expect(j.hip.y).toBeCloseTo(RIG_ORIGIN.y - 10);
    expect(j.head.x).toBeCloseTo(RIG_ORIGIN.x + 20);
  });
  it('angleTowards inverts the polar convention', () => {
    // angle 0 = up, 90 = right, -90 = left, 180 = down
    expect(angleTowards({ x: 0, y: 0 }, { x: 0, y: -5 })).toBeCloseTo(0);
    expect(angleTowards({ x: 0, y: 0 }, { x: 5, y: 0 })).toBeCloseTo(90);
    expect(angleTowards({ x: 0, y: 0 }, { x: -5, y: 0 })).toBeCloseTo(-90);
    expect(Math.abs(angleTowards({ x: 0, y: 0 }, { x: 0, y: 5 }))).toBeCloseTo(180);
  });
});

describe('applyJointDrag (inverse kinematics)', () => {
  it('dragging the elbow recovers the upper-arm rotation that produced it', () => {
    const posed: Pose = { ...NEUTRAL_POSE, 'upperArm.R': { rotation: -95 } };
    const target = computeJoints(posed)['elbow.R'];
    const out = applyJointDrag(NEUTRAL_POSE, 'elbow.R', target);
    expect(out['upperArm.R']?.rotation).toBeCloseTo(-95, 0);
    // and the resulting FK elbow lands on the target
    const landed = computeJoints({ ...NEUTRAL_POSE, ...out })['elbow.R'];
    expect(landed.x).toBeCloseTo(target.x, 0);
    expect(landed.y).toBeCloseTo(target.y, 0);
  });
  it('dragging the wrist rotates only the forearm, elbow stays put', () => {
    const posed: Pose = { ...NEUTRAL_POSE, 'lowerArm.L': { rotation: 48 } };
    const target = computeJoints(posed)['wrist.L'];
    const out = applyJointDrag(NEUTRAL_POSE, 'wrist.L', target);
    expect(out['lowerArm.L']?.rotation).toBeCloseTo(48, 0);
    expect(out['upperArm.L']?.rotation).toBe(8); // unchanged (neutral value)
  });
  it('dragging the knee/ankle drives thigh/shin rotations', () => {
    const posed: Pose = { ...NEUTRAL_POSE, 'upperLeg.L': { rotation: -60 }, 'lowerLeg.L': { rotation: 40 } };
    const joints = computeJoints(posed);
    const outKnee = applyJointDrag(NEUTRAL_POSE, 'knee.L', joints['knee.L']);
    expect(outKnee['upperLeg.L']?.rotation).toBeCloseTo(-60, 0);
    const base: Pose = { ...NEUTRAL_POSE, 'upperLeg.L': { rotation: -60 } };
    const outAnkle = applyJointDrag(base, 'ankle.L', joints['ankle.L']);
    expect(outAnkle['lowerLeg.L']?.rotation).toBeCloseTo(40, 0);
  });
  it('dragging the hip moves the root; dragging the head rotates the head', () => {
    const out = applyJointDrag(NEUTRAL_POSE, 'hip', { x: RIG_ORIGIN.x + 15, y: RIG_ORIGIN.y + 25 });
    expect(out.root?.x).toBeCloseTo(15);
    expect(out.root?.y).toBeCloseTo(25);
    const posed: Pose = { ...NEUTRAL_POSE, head: { rotation: 22 } };
    const target = computeJoints(posed).head;
    const outHead = applyJointDrag(NEUTRAL_POSE, 'head', target);
    expect(outHead.head?.rotation).toBeCloseTo(22, 0);
  });
  it('dragging an eye moves its x/y offsets; the mouth drags the jaw', () => {
    const out = applyJointDrag(NEUTRAL_POSE, 'eye.R', { x: 118, y: 58 });
    expect(out['eye.R']?.x).toBeDefined();
    expect(out['eye.R']?.y).toBeDefined();
    const jaw = applyJointDrag(NEUTRAL_POSE, 'mouth', { x: 110, y: 90 });
    expect(jaw.jaw?.y).toBeGreaterThan(0);
  });
  it('does not mutate the input pose', () => {
    const before = JSON.stringify(NEUTRAL_POSE);
    applyJointDrag(NEUTRAL_POSE, 'elbow.L', { x: 40, y: 40 });
    expect(JSON.stringify(NEUTRAL_POSE)).toBe(before);
  });
});

describe('bodyPoseTransform / completePose', () => {
  it('body transform: root in full, torso lean damped, head tilt damped more', () => {
    const pose: Pose = { root: { x: 10, y: 5, rotation: 4, scale: 1.2 }, torso: { rotation: 20 }, head: { rotation: 10 } };
    const t = bodyPoseTransform(pose);
    expect(t.dx).toBe(10); expect(t.dy).toBe(5); expect(t.scale).toBe(1.2);
    expect(t.rotation).toBeCloseTo(4 + 20 * 0.6 + 10 * 0.35);
  });
  it('completePose fills every neutral channel and keeps extras', () => {
    const full = completePose({ head: { rotation: 9 } });
    expect(full.head?.rotation).toBe(9);
    expect(full['eye.L']?.scaleY).toBe(1);
    expect(full.mouth?.round).toBe(0);
  });
});
