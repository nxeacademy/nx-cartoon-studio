import type { Clip, ClipEffects, ClipTransition, TransitionType } from './types';

/**
 * Phase 8 — clip effects / transitions model.
 *
 * One source of truth read by BOTH the preview (CSS filters + clip-path
 * masks + Pixi filters — visual approximations) and the FFmpeg export
 * graph (exact filters: eq, gblur, chromakey, setpts/reverse, xfade).
 * Everything here is pure and unit-tested; clamping lives in
 * normalizeClipEffects so a hand-edited .nxcs file can never push an
 * out-of-range value into a filter string.
 */

export const TRANSITION_TYPES: { id: TransitionType; label: string; xfade: string }[] = [
  { id: 'fade', label: 'Fade (crossfade)', xfade: 'fade' },
  { id: 'dissolve', label: 'Dissolve', xfade: 'dissolve' },
  { id: 'slide-left', label: 'Slide left', xfade: 'slideleft' },
  { id: 'wipe', label: 'Wipe', xfade: 'wipeleft' },
];

export function xfadeName(type: TransitionType): string {
  return TRANSITION_TYPES.find(t => t.id === type)?.xfade || 'fade';
}

export function defaultClipEffects(): ClipEffects {
  return {
    brightness: 0, contrast: 1, saturation: 1, blur: 0,
    chromaKey: null, speed: 1, reverse: false, mask: null,
  };
}

const clamp = (v: unknown, min: number, max: number, fallback: number): number => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

const HEX = /^#[0-9a-fA-F]{6}$/;

/** Normalise an arbitrary stored value into a safe ClipEffects. */
export function normalizeClipEffects(raw: Partial<ClipEffects> | null | undefined): ClipEffects {
  const d = defaultClipEffects();
  if (!raw || typeof raw !== 'object') return d;
  const out: ClipEffects = {
    brightness: clamp(raw.brightness, -1, 1, 0),
    contrast: clamp(raw.contrast, 0, 2, 1),
    saturation: clamp(raw.saturation, 0, 3, 1),
    blur: clamp(raw.blur, 0, 40, 0),
    chromaKey: null,
    speed: clamp(raw.speed, 0.25, 4, 1),
    reverse: raw.reverse === true,
    mask: null,
  };
  const ck = raw.chromaKey;
  if (ck && typeof ck === 'object') {
    out.chromaKey = {
      enabled: ck.enabled === true,
      color: typeof ck.color === 'string' && HEX.test(ck.color) ? ck.color : '#00ff00',
      tolerance: clamp(ck.tolerance, 0, 100, 30),
    };
  }
  const m = raw.mask;
  if (m && typeof m === 'object' && (m.shape === 'rectangle' || m.shape === 'ellipse')) {
    out.mask = {
      shape: m.shape,
      x: clamp(m.x, 0, 95, 10), y: clamp(m.y, 0, 95, 10),
      width: clamp(m.width, 5, 100, 80), height: clamp(m.height, 5, 100, 80),
    };
  }
  return out;
}

/** The clip's effects with defaults filled in (never mutates the clip). */
export function clipEffectsOf(clip: Clip): ClipEffects {
  return normalizeClipEffects(clip.effects);
}

/** True when every field is at its default (no filter work needed). */
export function effectsAreDefault(fx: ClipEffects): boolean {
  return fx.brightness === 0 && fx.contrast === 1 && fx.saturation === 1 && fx.blur === 0
    && !(fx.chromaKey?.enabled) && fx.speed === 1 && !fx.reverse && !fx.mask;
}

/**
 * The clip's duration ON THE OUTPUT TIMELINE after speed is applied.
 * The editor model stores `duration` as the amount of source media the
 * clip consumes (export trims `-t duration` from the source); playing it
 * at `speed` makes the rendered segment duration / speed long. Reverse
 * does not change duration.
 */
export function effectiveDuration(clip: Clip): number {
  const fx = clipEffectsOf(clip);
  return clip.duration / fx.speed;
}

/** CSS filter string approximating the eq/blur effects for DOM preview
 * layers (video / image / character <img>). '' when nothing to apply. */
export function cssFilterFor(fx: ClipEffects): string {
  const parts: string[] = [];
  if (fx.brightness !== 0) parts.push(`brightness(${(1 + fx.brightness).toFixed(3)})`);
  if (fx.contrast !== 1) parts.push(`contrast(${fx.contrast.toFixed(3)})`);
  if (fx.saturation !== 1) parts.push(`saturate(${fx.saturation.toFixed(3)})`);
  if (fx.blur > 0) parts.push(`blur(${(fx.blur / 4).toFixed(2)}px)`);
  return parts.join(' ');
}

/** CSS clip-path for a shape mask (preview compositing), '' when none.
 * Rectangle: inset(top right bottom left). Ellipse: centred ellipse with
 * radii from the mask's width/height. */
export function cssClipPathFor(fx: ClipEffects): string {
  const m = fx.mask;
  if (!m) return '';
  if (m.shape === 'ellipse') {
    return `ellipse(${(m.width / 2).toFixed(2)}% ${(m.height / 2).toFixed(2)}% at ${(m.x + m.width / 2).toFixed(2)}% ${(m.y + m.height / 2).toFixed(2)}%)`;
  }
  return `inset(${m.y.toFixed(2)}% ${(100 - m.x - m.width).toFixed(2)}% ${(100 - m.y - m.height).toFixed(2)}% ${m.x.toFixed(2)}%)`;
}

/**
 * FFmpeg atempo only accepts 0.5..100 per instance, so out-of-range
 * speeds are built as a chain (0.25 = 0.5 × 0.5). Returns the filter
 * chain (comma-separated) or '' for speed 1.
 */
export function atempoChain(speed: number): string {
  const s = clamp(speed, 0.25, 4, 1);
  if (s === 1) return '';
  const parts: number[] = [];
  let rest = s;
  while (rest < 0.5) { parts.push(0.5); rest /= 0.5; }
  while (rest > 100) { parts.push(100); rest /= 100; }
  parts.push(rest);
  return parts.map(p => `atempo=${trimNum(p)}`).join(',');
}

/** Format a number for a filter string: no trailing zeros, never NaN. */
export function trimNum(n: number): string {
  if (!Number.isFinite(n)) return '0';
  const s = String(Math.round(n * 10000) / 10000);
  return s;
}

/** Clamp a transition's duration so xfade stays valid: at least 0.1 s and
 * never longer than 90% of the shorter neighbouring segment (xfade fails
 * when offset+duration exceeds the first stream's length). */
export function clampTransitionDuration(duration: number, prevSegDur: number, nextSegDur: number): number {
  const maxD = Math.max(0.1, Math.min(prevSegDur, nextSegDur) * 0.9);
  return Math.min(maxD, Math.max(0.1, Number.isFinite(duration) ? duration : 0.5));
}

export function normalizeTransition(raw: Partial<ClipTransition> | null | undefined): ClipTransition | null {
  if (!raw || typeof raw !== 'object') return null;
  const type = TRANSITION_TYPES.some(t => t.id === raw.type) ? (raw.type as TransitionType) : 'fade';
  return { type, duration: clamp(raw.duration, 0.1, 10, 0.5) };
}
