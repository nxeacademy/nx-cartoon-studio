import type { AnimProperty, BoneId, Pose } from '../types';

/**
 * Lightweight live preview: draws a 2D stick figure from a sampled Pose
 * using simple forward kinematics, so users can scrub a preset and see
 * the motion before applying it. (The production viewport renders the
 * real character artwork with the same pose data.)
 */
function v(pose: Pose, bone: BoneId, prop: AnimProperty, fallback = 0): number {
  return pose[bone]?.[prop] ?? fallback;
}

/** Point at distance `len` from (cx, cy); angle 0 = up, positive = clockwise. */
function polar(cx: number, cy: number, len: number, angleDeg: number): [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [cx + len * Math.sin(rad), cy - len * Math.cos(rad)];
}

export function StickFigurePreview({ pose, size = 220 }: { pose: Pose; size?: number }) {
  const rootRot = v(pose, 'root', 'rotation');
  const hip: [number, number] = [110 + v(pose, 'root', 'x'), 132 + v(pose, 'root', 'y')];
  const torsoAng = rootRot + v(pose, 'torso', 'rotation');
  const shoulder = polar(hip[0], hip[1], 52, torsoAng);
  const headAng = torsoAng + v(pose, 'head', 'rotation');
  const neck = polar(shoulder[0], shoulder[1], 10, headAng);
  const headC = polar(neck[0], neck[1], 13, headAng);
  const headR = 13;

  const limb = (side: 'L' | 'R', kind: 'Arm' | 'Leg', from: [number, number], baseAng: number) => {
    const upper = v(pose, `upper${kind}.${side}` as BoneId, 'rotation');
    const lower = v(pose, `lower${kind}.${side}` as BoneId, 'rotation');
    const end = v(pose, (kind === 'Arm' ? `hand.${side}` : `foot.${side}`) as BoneId, 'rotation');
    const mid = polar(from[0], from[1], kind === 'Arm' ? 30 : 40, baseAng + upper);
    const tip = polar(mid[0], mid[1], kind === 'Arm' ? 26 : 38, baseAng + upper + lower);
    const endTip = polar(tip[0], tip[1], 9, baseAng + upper + lower + end);
    return { mid, tip, endTip };
  };

  const armL = limb('L', 'Arm', shoulder, 180 + torsoAng);
  const armR = limb('R', 'Arm', shoulder, 180 + torsoAng);
  const legL = limb('L', 'Leg', hip, 180 + rootRot);
  const legR = limb('R', 'Leg', hip, 180 + rootRot);

  const eyeOpen = (v(pose, 'eye.L', 'scaleY', 1) + v(pose, 'eye.R', 'scaleY', 1)) / 2;
  const mouthOpen = v(pose, 'mouth', 'scaleY', 0.12);
  const mouthWidth = v(pose, 'mouth', 'scaleX', 1);
  const line = { stroke: '#c4b5fd', strokeWidth: 4, strokeLinecap: 'round' as const };

  return (
    <svg width={size} height={size} viewBox="0 0 220 220" role="img" aria-label="Animation pose preview">
      <rect width="220" height="220" fill="#0d1030" rx="10" />
      <line x1="10" y1="196" x2="210" y2="196" stroke="#2b2f5c" strokeWidth="2" />
      {/* legs */}
      <line x1={hip[0]} y1={hip[1]} x2={legL.mid[0]} y2={legL.mid[1]} {...line} />
      <line x1={legL.mid[0]} y1={legL.mid[1]} x2={legL.tip[0]} y2={legL.tip[1]} {...line} />
      <line x1={legL.tip[0]} y1={legL.tip[1]} x2={legL.endTip[0]} y2={legL.endTip[1]} {...line} />
      <line x1={hip[0]} y1={hip[1]} x2={legR.mid[0]} y2={legR.mid[1]} {...line} stroke="#a78bfa" />
      <line x1={legR.mid[0]} y1={legR.mid[1]} x2={legR.tip[0]} y2={legR.tip[1]} {...line} stroke="#a78bfa" />
      <line x1={legR.tip[0]} y1={legR.tip[1]} x2={legR.endTip[0]} y2={legR.endTip[1]} {...line} stroke="#a78bfa" />
      {/* torso */}
      <line x1={hip[0]} y1={hip[1]} x2={shoulder[0]} y2={shoulder[1]} {...line} strokeWidth={6} />
      {/* arms */}
      <line x1={shoulder[0]} y1={shoulder[1]} x2={armL.mid[0]} y2={armL.mid[1]} {...line} />
      <line x1={armL.mid[0]} y1={armL.mid[1]} x2={armL.tip[0]} y2={armL.tip[1]} {...line} />
      <line x1={shoulder[0]} y1={shoulder[1]} x2={armR.mid[0]} y2={armR.mid[1]} {...line} stroke="#a78bfa" />
      <line x1={armR.mid[0]} y1={armR.mid[1]} x2={armR.tip[0]} y2={armR.tip[1]} {...line} stroke="#a78bfa" />
      {/* head */}
      <circle cx={headC[0]} cy={headC[1]} r={headR} fill="#fcd9b8" stroke="#c4b5fd" strokeWidth="2" />
      <ellipse cx={headC[0] - 4.5} cy={headC[1] - 2} rx={1.6} ry={Math.max(0.2, 1.8 * eyeOpen)} fill="#1e1b3a" />
      <ellipse cx={headC[0] + 4.5} cy={headC[1] - 2} rx={1.6} ry={Math.max(0.2, 1.8 * eyeOpen)} fill="#1e1b3a" />
      <ellipse
        cx={headC[0]} cy={headC[1] + 5.5}
        rx={Math.max(0.8, 3.4 * mouthWidth)} ry={Math.max(0.4, 4.2 * mouthOpen)}
        fill="#7f1d2d"
      />
    </svg>
  );
}
