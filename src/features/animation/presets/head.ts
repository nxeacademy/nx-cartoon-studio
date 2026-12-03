import type { AnimationPreset } from '../types';
import { sineTrack, tr } from './helpers';

const PI = Math.PI;

/** Head motion presets (nod / shake / tilt). */
export const HEAD_PRESETS: AnimationPreset[] = [
  {
    id: 'head-nod', name: 'Head nod (yes)', category: 'head', duration: 1.2, loop: false,
    description: 'Two friendly nods: head dips down-forward and returns.',
    tracks: [
      tr('head', 'y', [[0, 0], [0.25, 4.5], [0.5, 0], [0.75, 4.5], [1, 0], [1.2, 0]]),
      tr('head', 'rotation', [[0, 0], [0.25, 5], [0.5, 0], [0.75, 5], [1, 0], [1.2, 0]]),
    ],
  },
  {
    id: 'head-shake', name: 'Head shake (no)', category: 'head', duration: 1, loop: false,
    description: 'Side-to-side shake, two full swings that settle in the middle.',
    tracks: [
      sineTrack('head', 'rotation', { duration: 1, cycles: 2, amplitude: 11 }),
      sineTrack('head', 'x', { duration: 1, cycles: 2, amplitude: 3 }),
    ],
  },
  {
    id: 'head-tilt', name: 'Head tilt (curious)', category: 'head', duration: 1.4, loop: false,
    description: 'Tilts the head to one side with a small brow raise — curiosity / listening.',
    tracks: [
      tr('head', 'rotation', [[0, 0], [0.4, 14, 'overshoot'], [1.05, 14], [1.4, 0]]),
      tr('brow.L', 'y', [[0, 0], [0.4, -3], [1.05, -3], [1.4, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.4, -3], [1.05, -3], [1.4, 0]]),
    ],
  },
  {
    id: 'head-bob', name: 'Head bob (to music)', category: 'head', duration: 1.6, loop: true,
    description: 'Rhythmic bobbing loop, pairs well with the dancing preset.',
    tracks: [
      sineTrack('head', 'y', { duration: 1.6, cycles: 2, amplitude: 3, phase: -PI / 2 }),
      sineTrack('head', 'rotation', { duration: 1.6, cycles: 2, amplitude: 3.5 }),
    ],
  },
];
