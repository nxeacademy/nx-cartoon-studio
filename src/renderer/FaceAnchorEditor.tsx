import React, { useRef } from 'react';
import type { FaceAnchor, FaceAnchors } from '@shared/types';
import { normalizeFaceAnchors } from '../features/animation/facial';

/**
 * Phase 11: drag-to-place face anchors. The mouth/eyelid overlays are
 * composited at these fractions of the character's sprite box, so this
 * editor is how a user lines the animated mouth up with the painted one
 * on ANY art (bust portraits, full-body, imported images). Dragging a dot
 * updates the anchors live (the preview overlay follows immediately);
 * history is one undo step per drag via the parent's beginHistory.
 */

type AnchorKey = 'mouth' | 'eyeL' | 'eyeR';

const DOT: Record<AnchorKey, { color: string; label: string }> = {
  mouth: { color: '#F87171', label: 'M' },
  eyeL: { color: '#38BDF8', label: 'L' },
  eyeR: { color: '#38BDF8', label: 'R' },
};

export default function FaceAnchorEditor({ imageUrl, aspect, anchors, onBegin, onChange }: {
  imageUrl: string | null;
  /** width / height of the character art. */
  aspect: number;
  anchors: FaceAnchors;
  onBegin: () => void;
  onChange: (a: FaceAnchors) => void;
}) {
  const boxRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<AnchorKey | null>(null);
  const value = normalizeFaceAnchors(anchors);

  const setAnchor = (key: AnchorKey, patch: Partial<FaceAnchor>) => {
    onChange(normalizeFaceAnchors({ ...value, [key]: { ...value[key], ...patch } }));
  };

  const onDotDown = (key: AnchorKey) => (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    onBegin();
    dragRef.current = key;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onDotMove = (key: AnchorKey) => (e: React.PointerEvent) => {
    if (dragRef.current !== key || !boxRef.current) return;
    const r = boxRef.current.getBoundingClientRect();
    setAnchor(key, {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    });
  };
  const onDotUp = (key: AnchorKey) => () => { if (dragRef.current === key) dragRef.current = null; };

  return (
    <div data-face-anchor-editor>
      <div ref={boxRef} className="relative w-full rounded-lg overflow-hidden border border-nx-border bg-[#232A5E] select-none"
        style={{ aspectRatio: `${aspect}` }}>
        {imageUrl
          ? <img src={imageUrl} alt="Character art for anchor placement" className="absolute inset-0 w-full h-full object-contain pointer-events-none" draggable={false} />
          : <div className="absolute inset-0 flex items-center justify-center text-[11px] text-nx-muted p-3 text-center">No character image — anchors use the rig defaults.</div>}
        {(Object.keys(DOT) as AnchorKey[]).map(key => {
          const a = value[key];
          const d = DOT[key];
          return (
            <div key={key}
              data-anchor-dot={key}
              onPointerDown={onDotDown(key)} onPointerMove={onDotMove(key)} onPointerUp={onDotUp(key)}
              title={key === 'mouth' ? 'Mouth anchor — drag onto the painted mouth' : `Eye anchor (${key === 'eyeL' ? 'left' : 'right'}) — drag onto the eye`}
              className="absolute flex items-center justify-center rounded-full text-[9px] font-bold text-white cursor-move shadow-[0_2px_8px_rgba(0,0,0,.6)]"
              style={{
                left: `${a.x * 100}%`, top: `${a.y * 100}%`,
                width: `${Math.max(9, a.size * 100)}%`, aspectRatio: key === 'mouth' ? '3/2' : '8/5',
                transform: 'translate(-50%, -50%)',
                background: `${d.color}33`, border: `2px solid ${d.color}`, zIndex: 3,
              }}>
              <span style={{ textShadow: '0 1px 3px rgba(0,0,0,.9)' }}>{d.label}</span>
            </div>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-2 mt-2">
        <label className="text-[11px] text-nx-muted flex flex-col gap-0.5">Mouth size
          <input type="range" min={0.06} max={0.4} step={0.01} value={value.mouth.size}
            onPointerDown={onBegin}
            onChange={e => setAnchor('mouth', { size: parseFloat(e.target.value) })} className="nx-range" />
        </label>
        <label className="text-[11px] text-nx-muted flex flex-col gap-0.5">Eye size
          <input type="range" min={0.03} max={0.2} step={0.005} value={value.eyeL.size}
            onPointerDown={onBegin}
            onChange={e => { const size = parseFloat(e.target.value); onChange(normalizeFaceAnchors({ ...value, eyeL: { ...value.eyeL, size }, eyeR: { ...value.eyeR, size } })); }} className="nx-range" />
        </label>
      </div>
      <p className="text-[10.5px] text-nx-muted leading-relaxed mt-1">Drag M onto the mouth and L/R onto the eyes. The animated mouth and eyelids are drawn exactly there — in the preview and in exports.</p>
    </div>
  );
}
