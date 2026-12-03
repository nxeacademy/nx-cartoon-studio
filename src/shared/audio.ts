import type { Clip } from './types';

/**
 * Phase 8 — audio helpers shared by the Audio Studio, the preview and the
 * export graph. Pure functions only (the WebAudio decoding itself lives
 * in the renderer; the peak math it feeds is here and unit-tested).
 */

/**
 * Reduce interleaved or per-channel PCM samples to `buckets` peak values
 * in 0..1 (max absolute amplitude per bucket). This is the real waveform
 * data the Audio Studio draws — computed from the decoded audio buffer,
 * never faked. Empty input → all-zero peaks.
 */
export function computePeaks(channels: Float32Array[], buckets: number): number[] {
  const n = Math.max(1, Math.floor(buckets));
  const out = new Array<number>(n).fill(0);
  const len = channels.length ? Math.min(...channels.map(c => c.length)) : 0;
  if (!len) return out;
  const per = len / n;
  for (let b = 0; b < n; b++) {
    const start = Math.floor(b * per);
    const end = Math.max(start + 1, Math.floor((b + 1) * per));
    let peak = 0;
    for (const ch of channels) {
      for (let i = start; i < end && i < len; i++) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
      }
    }
    out[b] = Math.min(1, peak);
  }
  return out;
}

/** Normalise peaks for display so quiet recordings still read clearly
 * (scales the loudest bucket to 1; all-silent stays all-zero). */
export function normalizePeaks(peaks: number[]): number[] {
  const max = peaks.reduce((m, p) => Math.max(m, p), 0);
  if (max <= 0) return peaks.slice();
  return peaks.map(p => p / max);
}

/**
 * The fade gain multiplier at a clip-local time: ramps 0→1 across the
 * fade-in, 1→0 across the fade-out (whichever is smaller wins in the
 * overlap). The preview multiplies the element volume by this every
 * playhead tick; export uses the matching afade filters.
 */
export function fadeGainAt(clip: Clip, localTime: number, effectiveDur?: number): number {
  const dur = effectiveDur ?? clip.duration;
  const fi = Math.max(0, clip.properties.fadeIn || 0);
  const fo = Math.max(0, clip.properties.fadeOut || 0);
  let g = 1;
  if (fi > 0 && localTime < fi) g = Math.min(g, Math.max(0, localTime / fi));
  if (fo > 0 && localTime > dur - fo) g = Math.min(g, Math.max(0, (dur - localTime) / fo));
  if (localTime < 0 || localTime > dur) return 0;
  return g;
}

export function clampPan(v: unknown): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0;
}

/**
 * Rough spoken-duration estimate for narration text: ~150 words/minute
 * for English; Bangla text is counted by characters (~800 chars/min is a
 * typical narration pace). Used ONLY where no real audio exists yet, and
 * always labelled as an estimate in the UI.
 */
export function estimateSpeechDuration(text: string): number {
  const t = (text || '').trim();
  if (!t) return 0;
  const words = t.split(/\s+/).filter(Boolean).length;
  const byWords = words / 2.5; // 150 wpm
  const byChars = t.length / 13.3; // ≈800 chars/min
  return Math.max(1.5, Math.min(byWords, byChars) || byWords);
}
