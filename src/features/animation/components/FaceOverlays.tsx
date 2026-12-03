import type { CharacterProfile, Clip } from '../../../shared/types';
import { facialStateAt, MOUTH_ASPECT, EYELID_ASPECT, type MouthState } from '../facial';

/**
 * Phase 11 (F5/F6) — the visible face: mouth + eyelid overlays drawn
 * INSIDE the character sprite's box (the parent must exactly cover the
 * sprite). The SVG mouth mirrors the export bake's PNG rasteriser
 * (facial.ts mouthPngBytes) so preview and export show the same shape.
 * Before this component existed, lip-sync and blink wrote keyframe data
 * that no renderer ever drew on the flat character art — Boss's
 * "Apply → nothing happens" bug.
 */

function MouthSvg({ state }: { state: MouthState }) {
  const open = Math.min(1, Math.max(0, state.open));
  const width = Math.min(1.4, Math.max(0.3, state.width));
  const round = Math.min(1, Math.max(0, state.round));
  let rx = 0.44 * (0.5 + 0.5 * width);
  rx *= 1 - 0.45 * round;
  const ry = Math.max(0.055, 0.06 + 0.72 * open * (1 - 0.25 * round));
  const cx = 96, cy = 64;
  const rxPx = rx * 96, ryPx = ry * 64;
  return (
    <svg viewBox="0 0 192 128" width="100%" height="100%" aria-hidden>
      <ellipse cx={cx} cy={cy} rx={rxPx} ry={ryPx} fill="#540E1D" stroke="#9C3049" strokeWidth={Math.max(2, rxPx * 0.16)} />
      {open > 0.22 && <path d={`M ${cx - rxPx * 0.82} ${cy - ryPx * 0.28} A ${rxPx} ${ryPx} 0 0 1 ${cx + rxPx * 0.82} ${cy - ryPx * 0.28} L ${cx + rxPx * 0.62} ${cy - ryPx * 0.62} A ${rxPx * 0.78} ${ryPx * 0.8} 0 0 0 ${cx - rxPx * 0.62} ${cy - ryPx * 0.62} Z`} fill="#F6F1E8" />}
      {open > 0.5 && <ellipse cx={cx} cy={cy + ryPx * 0.48} rx={rxPx * 0.5} ry={ryPx * 0.3} fill="#C65B74" />}
    </svg>
  );
}

function EyelidSvg() {
  // Mirrors eyelidPngBytes: an opaque skin lid covering the eye,
  // bounded by a dark lash line that dips at the centre.
  return (
    <svg viewBox="0 0 128 80" width="100%" height="100%" aria-hidden>
      <path d="M 2 44 Q 64 80 126 44 L 126 8 Q 64 -12 2 8 Z" fill="#E9B28C" />
      <path d="M 2 44 Q 64 80 126 44" fill="none" stroke="#2B1821" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

export interface FaceOverlaysProps {
  clip: Clip;
  characters: Pick<CharacterProfile, 'id' | 'faceAnchors'>[];
  /** Clip-local time (seconds since the clip's start). */
  localTime: number;
  /** Editor mode: also draw the anchor handles (mouth/eyes). */
  showAnchors?: boolean;
}

export function FaceOverlays({ clip, characters, localTime, showAnchors }: FaceOverlaysProps) {
  const st = facialStateAt(clip, characters, localTime);
  const { anchors, mouth, eyeOpen } = st;
  const lidOpacity = eyeOpen !== null && eyeOpen < 0.98 ? Math.min(1, (1 - eyeOpen) / 0.6) : 0;
  if (!mouth && lidOpacity <= 0 && !showAnchors) return null;
  const box = (a: { x: number; y: number; size: number }, aspect: number): React.CSSProperties => ({
    position: 'absolute',
    left: `${a.x * 100}%`, top: `${a.y * 100}%`,
    width: `${a.size * 100}%`, aspectRatio: `${1 / aspect}`,
    transform: 'translate(-50%, -50%)',
    pointerEvents: 'none',
  });
  return (
    <div data-face-overlays={clip.id} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {lidOpacity > 0 && (
        <>
          <div data-eyelid="L" style={{ ...box(anchors.eyeL, EYELID_ASPECT), opacity: lidOpacity }}><EyelidSvg /></div>
          <div data-eyelid="R" style={{ ...box(anchors.eyeR, EYELID_ASPECT), opacity: lidOpacity }}><EyelidSvg /></div>
        </>
      )}
      {mouth && (
        <div data-mouth={mouth.viseme || 'pose'} style={box(anchors.mouth, MOUTH_ASPECT)}><MouthSvg state={mouth} /></div>
      )}
      {showAnchors && (
        <>
          {([['mouth', anchors.mouth, '#F472B6'], ['eyeL', anchors.eyeL, '#38BDF8'], ['eyeR', anchors.eyeR, '#38BDF8']] as const).map(([name, a, color]) => (
            <div key={name} data-anchor={name} style={{
              position: 'absolute', left: `${a.x * 100}%`, top: `${a.y * 100}%`,
              width: `${a.size * 100}%`, aspectRatio: '1', transform: 'translate(-50%, -50%)',
              border: `1.5px dashed ${color}`, borderRadius: name === 'mouth' ? '50%' : '40%',
              pointerEvents: 'none',
            }}>
              <span style={{ position: 'absolute', left: '50%', top: '50%', width: 5, height: 5, marginLeft: -2.5, marginTop: -2.5, borderRadius: '50%', background: color }} />
            </div>
          ))}
        </>
      )}
    </div>
  );
}
