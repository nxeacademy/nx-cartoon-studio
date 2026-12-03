import { Clip, Project, uid } from './types';

/** Pure timeline engine — no Electron/DOM dependencies, fully unit-tested. */

export const TRANSFORM_PROPS = ['x', 'y', 'scale', 'rotation', 'opacity'] as const;
export type TransformProp = (typeof TRANSFORM_PROPS)[number];

/**
 * Effective transform properties of a clip at an absolute timeline time:
 * the clip's base properties overridden by linearly interpolated transform
 * keyframes (properties 'x' | 'y' | 'scale' | 'rotation' | 'opacity',
 * keyframe.time is absolute timeline time). This is what makes transform
 * keyframes REAL in the preview — the Animation panel writes them, the
 * preview samples them.
 */
export function sampleTransformProps(clip: Clip, atTime: number): Clip['properties'] {
  const out = { ...clip.properties };
  for (const prop of TRANSFORM_PROPS) {
    const kfs = clip.keyframes.filter(k => k.property === prop).sort((a, b) => a.time - b.time);
    if (kfs.length === 0) continue;
    if (atTime <= kfs[0].time) { out[prop] = kfs[0].value; continue; }
    if (atTime >= kfs[kfs.length - 1].time) { out[prop] = kfs[kfs.length - 1].value; continue; }
    for (let i = 0; i < kfs.length - 1; i++) {
      const a = kfs[i]; const b = kfs[i + 1];
      if (atTime >= a.time && atTime <= b.time) {
        const f = b.time === a.time ? 0 : (atTime - a.time) / (b.time - a.time);
        out[prop] = a.value + (b.value - a.value) * f;
        break;
      }
    }
  }
  return out;
}

export function projectDuration(p: Project): number {
  return p.clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
}

/* ---------------- Phase 8: compound / group clips ----------------
 * Clips sharing a groupId form one compound unit: they move together,
 * delete together, and trimming a block EDGE (the earliest start or the
 * latest end of the whole group) trims the block — members touching the
 * edge are re-trimmed, members inside only shift on a start-edge trim.
 * Ungrouping just clears the id, so it is lossless by construction. */

export function groupMembers(clips: Clip[], groupId: string | null | undefined): Clip[] {
  if (!groupId) return [];
  return clips.filter(c => c.groupId === groupId);
}

export function groupBounds(clips: Clip[]): { start: number; end: number } {
  if (!clips.length) return { start: 0, end: 0 };
  return {
    start: Math.min(...clips.map(c => c.start)),
    end: Math.max(...clips.map(c => c.start + c.duration)),
  };
}

export function clampTrim(clip: Clip, edge: 'start' | 'end', newTime: number, assetDuration: number): Clip {
  const c = { ...clip };
  const MIN = 0.1;
  if (edge === 'start') {
    const delta = newTime - c.start;
    const newIn = c.in + delta;
    const newDuration = c.duration - delta;
    if (newIn < 0 || newDuration < MIN) return clip;
    c.start = Math.max(0, newTime); c.in = newIn; c.duration = newDuration;
  } else {
    const newOut = c.in + (newTime - c.start);
    const maxOut = assetDuration > 0 ? assetDuration : Number.POSITIVE_INFINITY;
    if (newOut - c.in < MIN || newOut > maxOut) return clip;
    c.duration = newOut - c.in; c.out = newOut;
  }
  c.out = c.in + c.duration;
  return c;
}

export function moveClip(clip: Clip, newStart: number): Clip {
  return { ...clip, start: Math.max(0, newStart) };
}

export function splitClip(clip: Clip, atTime: number): [Clip, Clip] | null {
  const local = atTime - clip.start;
  if (local <= 0.05 || local >= clip.duration - 0.05) return null;
  // Keyframe times are ABSOLUTE timeline times everywhere in the app
  // (sampleTransformProps, addTransformKeyframes and the animation
  // engine's converters all treat them that way). The old code filtered
  // and re-based them as if they were clip-local, which silently
  // corrupted every keyframe on the right-hand clip after a split.
  const left: Clip = { ...clip, duration: local, out: clip.in + local, keyframes: clip.keyframes.filter(k => k.time < atTime) };
  const right: Clip = {
    ...clip, id: uid(), start: atTime, duration: clip.duration - local,
    in: clip.in + local, keyframes: clip.keyframes.filter(k => k.time >= atTime),
  };
  return [left, right];
}

export function snapTime(time: number, points: number[], thresholdSec: number): number {
  let best = time; let bestDist = thresholdSec;
  for (const pt of points) {
    const d = Math.abs(pt - time);
    if (d < bestDist) { bestDist = d; best = pt; }
  }
  return best;
}

export function clipsAtTime(p: Project, time: number): Clip[] {
  const visibleTracks = new Set(p.tracks.filter(t => t.visible).map(t => t.id));
  return p.clips.filter(c => visibleTracks.has(c.trackId) && time >= c.start && time < c.start + c.duration);
}

export function formatTimecode(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600); const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60); const cs = Math.floor((sec % 1) * 100);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}:${pad(cs)}`;
}

/** Immutable history helper used by the Zustand store. */
export class History<T> {
  private past: T[] = []; private future: T[] = [];
  constructor(private limit = 100) {}
  push(state: T) { this.past.push(state); if (this.past.length > this.limit) this.past.shift(); this.future = []; }
  undo(current: T): T | null { const prev = this.past.pop(); if (prev === undefined) return null; this.future.push(current); return prev; }
  redo(current: T): T | null { const next = this.future.pop(); if (next === undefined) return null; this.past.push(current); return next; }
  get canUndo() { return this.past.length > 0; }
  get canRedo() { return this.future.length > 0; }
  clear() { this.past = []; this.future = []; }
}
