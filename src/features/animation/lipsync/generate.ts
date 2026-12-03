import type { Keyframe, PropertyTrack } from '../types';
import { textToLipUnits, type LipUnit } from './mapping';
import { VISEMES, type VisemeId } from './visemes';

export interface LipSyncOptions {
  /**
   * Seconds per pause unit relative to a spoken unit. Default 0.7.
   * Punctuation pauses read slightly longer than spaces because the
   * mapper merges runs of pause characters into one unit each.
   */
  pauseWeight?: number;
  /** Also emit a gentle jaw track following mouth openness. Default true. */
  includeJaw?: boolean;
}

export interface LipSyncResult {
  /** Phase 11: the source dialogue (stored on the clip's facial channel). */
  dialogue: string;
  /** Editable mouth keyframe tracks: mouth.scaleY, mouth.scaleX, mouth.round (+ jaw.y). */
  tracks: PropertyTrack[];
  /** Which viseme sits at which time — handy for UI labels/manual correction. */
  visemeTimeline: Array<{ time: number; viseme: VisemeId | 'pause'; source: string }>;
  duration: number;
  units: LipUnit[];
  /** Words that were matched by the pronunciation dictionary (Phase 5). */
  dictionaryWords: string[];
}

const REST = VISEMES.rest;

/**
 * Generate an editable lip-sync mouth track from dialogue text.
 *
 * Timing: the text is split into units (visemes + pauses); every spoken
 * unit gets an equal share of the duration, pauses get `pauseWeight` of
 * a share. Each unit's shape is keyframed at its centre with easeInOut
 * segments, which gives natural co-articulation smoothing instead of
 * per-frame snapping. Pauses keyframe the closed "rest" shape.
 */
export function generateLipSync(
  dialogueText: string,
  durationSeconds: number,
  options: LipSyncOptions = {},
): LipSyncResult {
  const duration = Math.max(0.1, durationSeconds);
  const pauseWeight = options.pauseWeight ?? 0.7;
  const units = textToLipUnits(dialogueText);

  const totalWeight = units.reduce(
    (sum, u) => sum + (u.kind === 'pause' ? pauseWeight : 1), 0,
  ) || 1;
  const unitTime = duration / totalWeight;

  const openKeys: Keyframe[] = [{ time: 0, value: REST.open, easing: 'easeInOut' }];
  const widthKeys: Keyframe[] = [{ time: 0, value: REST.width, easing: 'easeInOut' }];
  const roundKeys: Keyframe[] = [{ time: 0, value: REST.round, easing: 'easeInOut' }];
  const jawKeys: Keyframe[] = [{ time: 0, value: 0, easing: 'easeInOut' }];
  const visemeTimeline: LipSyncResult['visemeTimeline'] = [];

  let cursor = 0;
  for (const unit of units) {
    const span = unitTime * (unit.kind === 'pause' ? pauseWeight : 1);
    const centre = cursor + span / 2;
    const shape = unit.kind === 'pause' ? REST : VISEMES[unit.viseme];
    openKeys.push({ time: centre, value: shape.open, easing: 'easeInOut' });
    widthKeys.push({ time: centre, value: shape.width, easing: 'easeInOut' });
    roundKeys.push({ time: centre, value: shape.round, easing: 'easeInOut' });
    jawKeys.push({ time: centre, value: shape.open * 2.2, easing: 'easeInOut' });
    visemeTimeline.push({
      time: centre,
      viseme: unit.kind === 'pause' ? 'pause' : unit.viseme,
      source: unit.source,
    });
    cursor += span;
  }

  openKeys.push({ time: duration, value: REST.open, easing: 'linear' });
  widthKeys.push({ time: duration, value: REST.width, easing: 'linear' });
  roundKeys.push({ time: duration, value: REST.round, easing: 'linear' });
  jawKeys.push({ time: duration, value: 0, easing: 'linear' });

  const tracks: PropertyTrack[] = [
    { bone: 'mouth', property: 'scaleY', keyframes: openKeys },
    { bone: 'mouth', property: 'scaleX', keyframes: widthKeys },
    { bone: 'mouth', property: 'round', keyframes: roundKeys },
  ];
  if (options.includeJaw ?? true) {
    tracks.push({ bone: 'jaw', property: 'y', keyframes: jawKeys });
  }
  const dictionaryWords = [...new Set(
    units.filter((u) => u.kind === 'viseme' && u.dict).map((u) => (u as { source: string }).source),
  )];
  return { dialogue: dialogueText, tracks, visemeTimeline, duration, units, dictionaryWords };
}

export interface AmplitudeOptions {
  /** Amplitude at/below which the mouth is closed. Default 0.05. */
  threshold?: number;
  /** Extra opening gain. Default 1. */
  gain?: number;
}

/**
 * Generate mouth-open keyframes from an audio amplitude envelope.
 * `samples` are amplitude values (0..1 ideal; larger values are treated
 * as dB-ish and normalised by the peak) evenly spaced over `duration`.
 */
export function generateLipSyncFromAmplitude(
  samples: number[],
  durationSeconds: number,
  options: AmplitudeOptions = {},
): PropertyTrack[] {
  const duration = Math.max(0.1, durationSeconds);
  const threshold = options.threshold ?? 0.05;
  const gain = options.gain ?? 1;
  if (samples.length === 0) {
    return [{ bone: 'mouth', property: 'scaleY', keyframes: [
      { time: 0, value: REST.open }, { time: duration, value: REST.open },
    ] }];
  }
  const peak = Math.max(...samples.map((s) => Math.abs(s)), 1e-6);
  const norm = peak > 1 ? samples.map((s) => Math.abs(s) / peak) : samples.map((s) => Math.abs(s));

  const openKeys: Keyframe[] = [];
  const widthKeys: Keyframe[] = [];
  norm.forEach((amp, i) => {
    const time = samples.length === 1 ? 0 : (i / (samples.length - 1)) * duration;
    const open = Math.min(1, Math.max(0, (amp - threshold) / (1 - threshold)) * gain);
    openKeys.push({ time, value: 0.04 + open * 0.9, easing: 'easeInOut' });
    widthKeys.push({ time, value: 1.08 - open * 0.18, easing: 'easeInOut' });
  });
  return [
    { bone: 'mouth', property: 'scaleY', keyframes: openKeys },
    { bone: 'mouth', property: 'scaleX', keyframes: widthKeys },
  ];
}
