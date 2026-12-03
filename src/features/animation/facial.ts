/**
 * Phase 11 — facial channel: mouth + eyelid overlays.
 *
 * Boss's v1.0.0 report: lip-sync "Apply" moved rig joints in the chart but
 * the character's mouth never moved, and blink was a silent no-op — because
 * the preview and the export bake render characters as FLAT sprites and
 * never drew mouth/eye channels at all.
 *
 * This module is the single source of truth for the fix:
 *  - Lip-sync data lives on `clip.lipSync` (a clip-local viseme timeline),
 *    a SEPARATE facial channel — it can never write pose keyframes, so the
 *    rig chart can no longer jump when lip-sync is applied.
 *  - Face anchors (mouth / eye L / eye R) are fractions of the sprite box,
 *    resolved clip → character profile → rig-suggested defaults.
 *  - Mouth state at any local time comes from the viseme timeline first,
 *    then from pose mouth keyframes (presets/expressions that animate the
 *    mouth), else nothing is drawn.
 *  - Eye openness comes from the pose eye keyframes (blink writes those);
 *    eyelid overlays draw when openness drops.
 *  - The same state drives three renderers: DOM preview overlays (SVG),
 *    Pixi-mode overlays (DOM above the canvas) and the FFmpeg export bake
 *    (PNG overlays rasterised here via encodePng).
 */
import type { CharacterProfile, Clip, FaceAnchor, FaceAnchors, LipSyncData } from '../../shared/types';
import { encodePng, type Rgba } from '../../shared/placeholderArt';
import { sampleClipPose } from './engine';
import { VISEMES, type VisemeId, type VisemeShape } from './lipsync/visemes';

/* ---------------- anchors ---------------- */

/** Rig-suggested defaults, derived from the rig's face joints in the
 * 220-unit design space: head at (110, 57), eyes at (±4.5, −2) from head,
 * mouth at (0, +5.5). Correct for full-body rig-proportioned art; bust /
 * portrait art gets per-character anchors (the sample characters ship
 * with fitted ones, and the Face Anchor editor adjusts any character). */
export const RIG_FACE_ANCHORS: FaceAnchors = {
  mouth: { x: 0.5, y: 0.284, size: 0.16 },
  eyeL: { x: 0.4795, y: 0.25, size: 0.08 },
  eyeR: { x: 0.5205, y: 0.25, size: 0.08 },
};

const clamp01 = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, Number.isFinite(v) ? v : lo));

export function normalizeFaceAnchor(raw: Partial<FaceAnchor> | undefined | null, fallback: FaceAnchor): FaceAnchor {
  if (!raw) return { ...fallback };
  return {
    x: clamp01(raw.x ?? fallback.x),
    y: clamp01(raw.y ?? fallback.y),
    size: clamp01(raw.size ?? fallback.size, 0.02, 0.6),
  };
}

export function normalizeFaceAnchors(raw: Partial<FaceAnchors> | null | undefined): FaceAnchors {
  return {
    mouth: normalizeFaceAnchor(raw?.mouth, RIG_FACE_ANCHORS.mouth),
    eyeL: normalizeFaceAnchor(raw?.eyeL, RIG_FACE_ANCHORS.eyeL),
    eyeR: normalizeFaceAnchor(raw?.eyeR, RIG_FACE_ANCHORS.eyeR),
  };
}

/** Resolution order: per-clip override → character profile → rig defaults. */
export function faceAnchorsFor(
  clip: Pick<Clip, 'faceAnchors' | 'characterId'>,
  characters: Pick<CharacterProfile, 'id' | 'faceAnchors'>[],
): FaceAnchors {
  if (clip.faceAnchors) return normalizeFaceAnchors(clip.faceAnchors);
  const profile = clip.characterId ? characters.find(c => c.id === clip.characterId) : undefined;
  if (profile?.faceAnchors) return normalizeFaceAnchors(profile.faceAnchors);
  return normalizeFaceAnchors(null);
}

/* ---------------- mouth state ---------------- */

export interface MouthState extends VisemeShape { viseme: string | null }

/** The viseme active at a clip-local time: the last timeline entry at or
 * before t (entries sit at unit centres, so a shape holds until the next
 * centre — with the preview/bake sampling this reads as continuous speech). */
export function visemeAt(data: LipSyncData, localTime: number): VisemeId | null {
  const tl = data.visemeTimeline;
  if (!tl.length) return null;
  let current: string | null = null;
  for (const e of tl) {
    if (e.time <= localTime) current = e.viseme;
    else break;
  }
  const v = current ?? tl[0].viseme;
  if (v === 'pause') return 'rest';
  return (v in VISEMES ? v : 'rest') as VisemeId;
}

const hasProp = (clip: Pick<Clip, 'keyframes'>, prefix: string) =>
  clip.keyframes.some(k => k.property.startsWith(prefix));

/**
 * Mouth shape for a character clip at a clip-local time, or null when the
 * clip carries no mouth animation at all (nothing is drawn then — the
 * art's own painted mouth stays untouched).
 */
export function mouthStateAt(clip: Clip, localTime: number): MouthState | null {
  if (clip.lipSync && clip.lipSync.visemeTimeline.length > 0) {
    if (localTime < -0.05 || localTime > clip.lipSync.duration + 0.05) return null;
    const v = visemeAt(clip.lipSync, Math.max(0, localTime));
    if (!v) return null;
    return { ...VISEMES[v], viseme: v };
  }
  if (hasProp(clip, 'mouth.')) {
    const pose = sampleClipPose(clip, clip.start + localTime);
    return {
      open: clamp01(pose.mouth?.scaleY ?? VISEMES.rest.open, 0, 1),
      width: Math.min(1.4, Math.max(0.3, pose.mouth?.scaleX ?? 1)),
      round: clamp01(pose.mouth?.round ?? 0, 0, 1),
      viseme: null,
    };
  }
  return null;
}

/**
 * Eye openness 0 (shut) .. 1 (open) at a clip-local time, or null when the
 * clip has no eye animation (blink / expression keyframes).
 */
export function eyeOpenAt(clip: Clip, localTime: number): number | null {
  if (!hasProp(clip, 'eye.L.scaleY') && !hasProp(clip, 'eye.R.scaleY') && !hasProp(clip, 'eye.')) return null;
  const pose = sampleClipPose(clip, clip.start + localTime);
  const l = pose['eye.L']?.scaleY;
  const r = pose['eye.R']?.scaleY;
  if (l === undefined && r === undefined) return null;
  return clamp01(((l ?? 1) + (r ?? 1)) / 2, 0, 1);
}

/** True when the clip would draw ANY facial overlay at this local time. */
export function clipHasFacial(clip: Clip): boolean {
  return !!clip.lipSync || hasProp(clip, 'mouth.') || hasProp(clip, 'eye.');
}

export interface FacialState {
  anchors: FaceAnchors;
  mouth: MouthState | null;
  /** 0..1 openness; eyelids draw when < 0.98 AND the clip has eye animation. */
  eyeOpen: number | null;
}

export function facialStateAt(
  clip: Clip,
  characters: Pick<CharacterProfile, 'id' | 'faceAnchors'>[],
  localTime: number,
): FacialState {
  return {
    anchors: faceAnchorsFor(clip, characters),
    mouth: mouthStateAt(clip, localTime),
    eyeOpen: eyeOpenAt(clip, localTime),
  };
}

/* ---------------- PNG rasterisers (export bake) ---------------- */

export const MOUTH_PNG_W = 192;
export const MOUTH_PNG_H = 128;
export const MOUTH_ASPECT = MOUTH_PNG_H / MOUTH_PNG_W; // height per unit width
export const EYELID_PNG_W = 128;
export const EYELID_PNG_H = 80;
export const EYELID_ASPECT = EYELID_PNG_H / EYELID_PNG_W;

const TRANSPARENT: Rgba = [0, 0, 0, 0];
const LIP: Rgba = [156, 48, 73, 255];
const MOUTH_INNER: Rgba = [84, 14, 29, 255];
const TEETH: Rgba = [246, 241, 232, 255];
const TONGUE: Rgba = [198, 91, 116, 255];

/**
 * Rasterise one mouth shape to a transparent PNG. Geometry mirrors the
 * renderer's SVG mouth (FaceOverlays): an ellipse whose radii follow
 * open/width/round, a lip ring, an upper-teeth band when open, and a
 * tongue hint when wide open.
 */
export function mouthPngBytes(shape: VisemeShape, w = MOUTH_PNG_W, h = MOUTH_PNG_H): Uint8Array {
  const open = clamp01(shape.open, 0, 1);
  const width = Math.min(1.4, Math.max(0.3, shape.width));
  const round = clamp01(shape.round, 0, 1);
  let rx = 0.44 * (0.5 + 0.5 * width);
  rx *= 1 - 0.45 * round;
  const ry = Math.max(0.055, 0.06 + 0.72 * open * (1 - 0.25 * round));
  return encodePng(w, h, (x, y) => {
    const nx = ((x + 0.5) / w) * 2 - 1;
    const ny = ((y + 0.5) / h) * 2 - 1;
    const d = (nx / rx) * (nx / rx) + (ny / ry) * (ny / ry);
    if (d > 1) return TRANSPARENT;
    if (d > 0.72) return LIP;
    if (open > 0.22 && ny < -0.3) return TEETH;
    if (open > 0.5 && ny > 0.32) return TONGUE;
    return MOUTH_INNER;
  });
}

/** A closed-eye overlay: a soft shadow band + a curved lash line. Drawn
 * over the eye anchor; alpha scales with (1 − openness) in the bake and
 * in the preview. */
export function eyelidPngBytes(w = EYELID_PNG_W, h = EYELID_PNG_H): Uint8Array {
  return encodePng(w, h, (x, y) => {
    const nx = ((x + 0.5) / w) * 2 - 1;
    const ny = ((y + 0.5) / h) * 2 - 1;
    // A CLOSED eye must actually cover the eye: an opaque skin-toned
    // lid inside an elliptical patch, bounded below by a dark lash
    // line that dips at the centre (∪). The first version drew only a
    // 18%-alpha shadow + a hairline — present in the DOM but invisible
    // on a real face, in preview and export alike (Phase 11 buglog).
    const ellipse = (nx / 1.02) ** 2 + ((ny - 0.05) / 0.98) ** 2;
    if (ellipse > 1) return TRANSPARENT;
    const curve = 0.55 - 0.45 * nx * nx; // lash line height at this x
    if (ny > curve) return TRANSPARENT;
    if (curve - ny < 0.16) return [43, 24, 33, 255]; // lash line
    return [233, 178, 140, 255]; // lid skin
  });
}
