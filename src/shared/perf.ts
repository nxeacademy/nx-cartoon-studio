import type { Project } from './types';
import { projectDuration } from './timeline';

/**
 * Phase 9 — performance dashboard math.
 *
 * Everything the dashboard shows is MEASURED (the preview's real rAF
 * loop, the live project object, the export runtime's own records,
 * performance.memory where the platform exposes it). These helpers are
 * the pure, unit-tested core; anything a platform cannot measure is
 * rendered as 'n/a' by the callers, never invented.
 */

/** FPS from a rolling window of frame timestamps (ms, ascending):
 * (frames − 1) intervals over the window's span. */
export function fpsFromSamples(samplesMs: number[]): number {
  if (samplesMs.length < 2) return 0;
  const span = samplesMs[samplesMs.length - 1] - samplesMs[0];
  if (span <= 0) return 0;
  return ((samplesMs.length - 1) / span) * 1000;
}

export function formatBytes(n: number | null | undefined): string {
  if (n === null || n === undefined || !Number.isFinite(n) || n < 0) return 'n/a';
  if (n < 1024) return `${Math.round(n)} B`;
  const units = ['KB', 'MB', 'GB'];
  let v = n / 1024;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${v >= 100 ? Math.round(v) : Math.round(v * 10) / 10} ${units[u]}`;
}

/** Seconds → m:ss for dashboard readouts. */
export function formatDuration(sec: number | null | undefined): string {
  if (sec === null || sec === undefined || !Number.isFinite(sec) || sec < 0) return 'n/a';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface ProjectSummary {
  clips: number; assets: number; tracks: number; characters: number;
  keyframes: number; durationSec: number;
}

export function summarizeProject(p: Project): ProjectSummary {
  return {
    clips: p.clips.length,
    assets: p.assets.length,
    tracks: p.tracks.length,
    characters: p.characters.length,
    keyframes: p.clips.reduce((n, c) => n + c.keyframes.length, 0),
    durationSec: projectDuration(p),
  };
}
