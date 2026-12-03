import { useRef, useState } from 'react';
import {
  ALL_BONES, NEUTRAL_POSE, type AnimProperty, type BoneId, type Pose,
} from '../types';
import {
  EDITABLE_PROPS, JOINT_DRAG_TARGET, PROP_RANGES, RIG_SEGMENTS,
  applyJointDrag, computeJoints, type JointId, type JointMap,
} from '../rig';

export interface RigEditorProps {
  /** Character art URL (cutout/reference image) the skeleton overlays. */
  imageUrl: string | null;
  /** width / height of the art, for the stage box. Default 1 (square). */
  imageAspect?: number;
  /** Effective pose to draw (sampled from the clip, or the live drag override). */
  pose: Pose;
  /** Onion-skin ghosts: poses at the neighbouring keyframe times. */
  prevPose?: Pose | null;
  nextPose?: Pose | null;
  onionSkin?: boolean;
  disabled?: boolean;
  /** Live updates while dragging a joint or moving a slider. */
  onPoseDrag: (pose: Pose) => void;
  /** Final pose on release — the caller writes it as keyframes (undoable). */
  onPoseCommit: (pose: Pose) => void;
}

const JOINTS = Object.keys(JOINT_DRAG_TARGET) as JointId[];
const FACE_JOINTS = new Set<JointId>(['eye.L', 'eye.R', 'brow.L', 'brow.R', 'mouth']);

function SkeletonLines({ joints, stroke, opacity }: { joints: JointMap; stroke: string; opacity: number }) {
  return (
    <g opacity={opacity} pointerEvents="none">
      {RIG_SEGMENTS.map(([a, b]) => (
        <line key={`${a}-${b}`} x1={joints[a].x} y1={joints[a].y} x2={joints[b].x} y2={joints[b].y}
          stroke={stroke} strokeWidth={2.4} strokeLinecap="round" />
      ))}
      <circle cx={joints.head.x} cy={joints.head.y} r={13} fill="none" stroke={stroke} strokeWidth={2} />
    </g>
  );
}

/**
 * Visual rig/skeleton editor: the 21-bone skeleton drawn over the real
 * character art. Dragging a joint rotates the driving bone (single-bone
 * IK in rig.ts); the caller stores the resulting pose as editable
 * keyframes on the character clip. Flat art cannot bend, so the art
 * layer itself only follows body-level bones (see bodyPoseTransform) —
 * the skeleton always shows the true stored pose.
 */
export function RigEditor({
  imageUrl, imageAspect = 1, pose, prevPose, nextPose, onionSkin = false,
  disabled = false, onPoseDrag, onPoseCommit,
}: RigEditorProps) {
  const [selectedJoint, setSelectedJoint] = useState<JointId>('elbow.R');
  const boxRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ joint: JointId; base: Pose } | null>(null);
  const lastPoseRef = useRef<Pose>(pose);
  const committedRef = useRef<Pose | null>(null);

  /** Commit at most once per distinct pose object (pointer-up AND blur
   * both fire for sliders — a second identical commit would waste an
   * undo step). */
  const commitOnce = (p: Pose) => {
    if (committedRef.current === p) return;
    committedRef.current = p;
    onPoseCommit(p);
  };

  const joints = computeJoints(pose);
  const bone: BoneId = JOINT_DRAG_TARGET[selectedJoint].bone;

  const emit = (p: Pose, commit: boolean) => {
    lastPoseRef.current = p;
    onPoseDrag(p);
    if (commit) commitOnce(p);
  };

  const toRigSpace = (clientX: number, clientY: number) => {
    const rect = boxRef.current!.getBoundingClientRect();
    return {
      x: ((clientX - rect.left) / rect.width) * 220,
      y: ((clientY - rect.top) / rect.height) * 220,
    };
  };

  const onJointDown = (e: React.PointerEvent, joint: JointId) => {
    if (disabled) return;
    e.preventDefault(); e.stopPropagation();
    setSelectedJoint(joint);
    dragRef.current = { joint, base: pose };
    lastPoseRef.current = pose;
    const onMove = (ev: PointerEvent) => {
      const d = dragRef.current; if (!d) return;
      emit(applyJointDrag(d.base, d.joint, toRigSpace(ev.clientX, ev.clientY)), false);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (dragRef.current) { dragRef.current = null; commitOnce(lastPoseRef.current); }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const setBoneProp = (prop: AnimProperty, value: number, commit: boolean) => {
    const next: Pose = { ...pose, [bone]: { ...(pose[bone] ?? {}), [prop]: value } };
    emit(next, commit);
  };

  return (
    <div>
      <div className="relative rounded-xl overflow-hidden border border-[#2B2F5C] flex items-center justify-center"
        style={{ background: '#0D1030', height: 372 }}>
        <div ref={boxRef} className="relative h-full" style={{ aspectRatio: String(imageAspect || 1) }}>
          {imageUrl
            ? <img src={imageUrl} alt="Character art" className="absolute inset-0 w-full h-full object-contain pointer-events-none" draggable={false} />
            : <div className="absolute inset-0 flex items-center justify-center text-[12px] text-[#8B90C0] px-6 text-center">No character image on this clip — add one in Character Studio to pose over the art. The skeleton still edits the clip's pose keyframes.</div>}
          <svg className="absolute inset-0 w-full h-full" viewBox="0 0 220 220" preserveAspectRatio="none" data-testid="rig-svg">
            {onionSkin && prevPose && <SkeletonLines joints={computeJoints(prevPose)} stroke="#38BDF8" opacity={0.3} />}
            {onionSkin && nextPose && <SkeletonLines joints={computeJoints(nextPose)} stroke="#F472B6" opacity={0.22} />}
            <SkeletonLines joints={joints} stroke="#C4B5FD" opacity={0.95} />
            {JOINTS.map((j) => (
              <circle key={j} data-joint={j} cx={joints[j].x} cy={joints[j].y}
                r={FACE_JOINTS.has(j) ? 3.4 : 4.6}
                fill={selectedJoint === j ? '#7C3AED' : '#171D42'}
                stroke={selectedJoint === j ? '#fff' : '#C4B5FD'} strokeWidth={1.6}
                style={{ cursor: disabled ? 'not-allowed' : 'grab', pointerEvents: disabled ? 'none' : 'all' }}
                onPointerDown={(e) => onJointDown(e, j)}>
                <title>{JOINT_DRAG_TARGET[j].label} — drag to pose</title>
              </circle>
            ))}
          </svg>
        </div>
        {disabled && <div className="absolute top-2 right-2 text-[10.5px] bg-amber-500/20 border border-amber-400/50 text-amber-200 rounded px-2 py-0.5">Track locked — posing disabled</div>}
        <div className="absolute bottom-2 left-2 text-[10.5px] bg-black/55 rounded px-2 py-0.5 text-[#B9BDE0]">
          Drag a joint to pose · releasing writes a pose keyframe at the playhead
        </div>
      </div>

      <div className="flex items-center gap-2 mt-2.5 flex-wrap">
        <label className="text-[11.5px] text-[#9CA0CC]">Bone
          <select value={bone} onChange={(e) => {
            const b = e.target.value as BoneId;
            const j = (Object.keys(JOINT_DRAG_TARGET) as JointId[]).find((k) => JOINT_DRAG_TARGET[k].bone === b);
            if (j) setSelectedJoint(j);
          }} className="ml-1.5 bg-[#171A3D] border border-[#2B2F5C] rounded-md px-2 py-1 text-[12px] text-white">
            {ALL_BONES.map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        <span className="text-[11.5px] text-[#9CA0CC]">{JOINT_DRAG_TARGET[selectedJoint].label}</span>
      </div>
      <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-2">
        {EDITABLE_PROPS[bone].map((prop) => {
          const range = PROP_RANGES[prop];
          const value = pose[bone]?.[prop] ?? NEUTRAL_POSE[bone]?.[prop] ?? 0;
          return (
            <label key={prop} className="flex items-center gap-2 text-[11.5px] text-[#9CA0CC]">
              <span className="w-[52px] shrink-0">{prop}</span>
              <input type="range" min={range.min} max={range.max} step={range.step} value={value} disabled={disabled}
                onChange={(e) => setBoneProp(prop, parseFloat(e.target.value), false)}
                onPointerUp={() => commitOnce(lastPoseRef.current)}
                onBlur={() => commitOnce(lastPoseRef.current)}
                className="flex-1 accent-[#7C3AED] min-w-0" />
              <input type="number" min={range.min} max={range.max} step={range.step} value={Number(value.toFixed(2))} disabled={disabled}
                onChange={(e) => setBoneProp(prop, parseFloat(e.target.value) || 0, false)}
                onBlur={() => commitOnce(lastPoseRef.current)}
                className="w-[62px] bg-[#171A3D] border border-[#2B2F5C] rounded-md px-1.5 py-0.5 text-white text-[11.5px]" />
            </label>
          );
        })}
      </div>
    </div>
  );
}
