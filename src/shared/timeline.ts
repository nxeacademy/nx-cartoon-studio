import { Clip, Project, uid } from './types';

/** Pure timeline engine — no Electron/DOM dependencies, fully unit-tested. */

export function projectDuration(p: Project): number {
  return p.clips.reduce((max, c) => Math.max(max, c.start + c.duration), 0);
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
  const left: Clip = { ...clip, duration: local, out: clip.in + local, keyframes: clip.keyframes.filter(k => k.time < local) };
  const right: Clip = {
    ...clip, id: uid(), start: atTime, duration: clip.duration - local,
    in: clip.in + local, keyframes: clip.keyframes.filter(k => k.time >= local).map(k => ({ ...k, time: k.time - local })),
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
