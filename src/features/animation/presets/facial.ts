import type { AnimationPreset } from '../types';
import { blinkTracks, holdTrack, sineTrack, tr } from './helpers';

const PI = Math.PI;

/**
 * Facial presets: expressions/emotions plus small facial components
 * (look directions, brow moves, a single blink). Brow convention:
 * brow.y negative = raised, positive = lowered; brow rotation moves the
 * inner end — brow.L negative / brow.R positive raises the inner ends
 * (sad), the opposite presses them down (angry).
 * Mouth: scaleY = openness, scaleX = width, round = lip rounding.
 */
export const FACIAL_PRESETS: AnimationPreset[] = [
  {
    id: 'expr-happy', name: 'Happy', category: 'expression', duration: 1.6, loop: false,
    description: 'Big smile, happy squinting eyes, brows lightly raised.',
    tracks: [
      tr('mouth', 'scaleX', [[0, 1], [0.35, 1.3, 'overshoot'], [1.3, 1.3], [1.6, 1]]),
      tr('mouth', 'scaleY', [[0, 0.12], [0.35, 0.5], [1.3, 0.5], [1.6, 0.12]]),
      tr('eye.L', 'scaleY', [[0, 1], [0.35, 0.72], [1.3, 0.72], [1.6, 1]]),
      tr('eye.R', 'scaleY', [[0, 1], [0.35, 0.72], [1.3, 0.72], [1.6, 1]]),
      tr('brow.L', 'y', [[0, 0], [0.35, -3], [1.3, -3], [1.6, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.35, -3], [1.3, -3], [1.6, 0]]),
      tr('head', 'rotation', [[0, 0], [0.35, -2], [1.6, 0]]),
    ],
  },
  {
    id: 'expr-sad', name: 'Sad', category: 'expression', duration: 1.8, loop: false,
    description: 'Inner brows raised, drooping eyes, small closed mouth, head lowered.',
    tracks: [
      tr('brow.L', 'rotation', [[0, 0], [0.4, -18], [1.5, -18], [1.8, 0]]),
      tr('brow.R', 'rotation', [[0, 0], [0.4, 18], [1.5, 18], [1.8, 0]]),
      tr('brow.L', 'y', [[0, 0], [0.4, -2], [1.8, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.4, -2], [1.8, 0]]),
      tr('eye.L', 'scaleY', [[0, 1], [0.4, 0.68], [1.5, 0.68], [1.8, 1]]),
      tr('eye.R', 'scaleY', [[0, 1], [0.4, 0.68], [1.5, 0.68], [1.8, 1]]),
      tr('mouth', 'scaleY', [[0, 0.12], [0.4, 0.07], [1.8, 0.12]]),
      tr('mouth', 'scaleX', [[0, 1], [0.4, 0.8], [1.8, 1]]),
      tr('head', 'y', [[0, 0], [0.4, 3.5], [1.8, 0]]),
      tr('head', 'rotation', [[0, 0], [0.4, 4], [1.8, 0]]),
    ],
  },
  {
    id: 'expr-angry', name: 'Angry', category: 'expression', duration: 1.4, loop: false,
    description: 'Brows pressed down and in, narrowed eyes, tight mouth, head pushed forward.',
    tracks: [
      tr('brow.L', 'rotation', [[0, 0], [0.3, 17, 'easeIn'], [1.1, 17], [1.4, 0]]),
      tr('brow.R', 'rotation', [[0, 0], [0.3, -17, 'easeIn'], [1.1, -17], [1.4, 0]]),
      tr('brow.L', 'y', [[0, 0], [0.3, 4], [1.4, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.3, 4], [1.4, 0]]),
      tr('eye.L', 'scaleY', [[0, 1], [0.3, 0.58], [1.1, 0.58], [1.4, 1]]),
      tr('eye.R', 'scaleY', [[0, 1], [0.3, 0.58], [1.1, 0.58], [1.4, 1]]),
      tr('mouth', 'scaleX', [[0, 1], [0.3, 0.74], [1.4, 1]]),
      tr('mouth', 'scaleY', [[0, 0.12], [0.3, 0.09], [1.4, 0.12]]),
      tr('head', 'y', [[0, 0], [0.3, 2.5], [1.4, 0]]),
    ],
  },
  {
    id: 'expr-surprised', name: 'Surprised', category: 'expression', duration: 1.3, loop: false,
    description: 'Brows shoot up, eyes wide, round "O" mouth, head pulls back.',
    tracks: [
      tr('brow.L', 'y', [[0, 0], [0.22, -7, 'overshoot'], [1, -7], [1.3, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.22, -7, 'overshoot'], [1, -7], [1.3, 0]]),
      tr('eye.L', 'scaleY', [[0, 1], [0.22, 1.22], [1, 1.22], [1.3, 1]]),
      tr('eye.R', 'scaleY', [[0, 1], [0.22, 1.22], [1, 1.22], [1.3, 1]]),
      tr('mouth', 'scaleY', [[0, 0.12], [0.22, 0.85], [1, 0.85], [1.3, 0.12]]),
      tr('mouth', 'scaleX', [[0, 1], [0.22, 0.68], [1.3, 1]]),
      tr('mouth', 'round', [[0, 0], [0.22, 0.85], [1, 0.85], [1.3, 0]]),
      tr('head', 'y', [[0, 0], [0.22, -3], [1.3, 0]]),
    ],
  },
  {
    id: 'expr-thinking', name: 'Thinking', category: 'expression', duration: 2, loop: false,
    description: 'One brow up, one down, eyes glance up, head tilts — working something out.',
    tracks: [
      tr('brow.L', 'y', [[0, 0], [0.4, -5], [1.7, -5], [2, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.4, 2.5], [1.7, 2.5], [2, 0]]),
      tr('eye.L', 'y', [[0, 0], [0.4, -2.6], [1.7, -2.6], [2, 0]]),
      tr('eye.R', 'y', [[0, 0], [0.4, -2.6], [1.7, -2.6], [2, 0]]),
      tr('eye.L', 'x', [[0, 0], [0.4, 1.8], [1.7, 1.8], [2, 0]]),
      tr('eye.R', 'x', [[0, 0], [0.4, 1.8], [1.7, 1.8], [2, 0]]),
      tr('mouth', 'scaleX', [[0, 1], [0.4, 0.82], [2, 1]]),
      tr('head', 'rotation', [[0, 0], [0.4, 8], [1.7, 8], [2, 0]]),
    ],
  },
  {
    id: 'expr-crying', name: 'Crying', category: 'expression', duration: 2, loop: true,
    description: 'Sobbing loop: sad brows, squeezed eyes, wailing mouth and shaking shoulders.',
    tracks: [
      holdTrack('brow.L', 'rotation', -18, 2),
      holdTrack('brow.R', 'rotation', 18, 2),
      sineTrack('eye.L', 'scaleY', { duration: 2, cycles: 2, amplitude: 0.14, offset: 0.3 }),
      sineTrack('eye.R', 'scaleY', { duration: 2, cycles: 2, amplitude: 0.14, offset: 0.3 }),
      sineTrack('mouth', 'scaleY', { duration: 2, cycles: 2, amplitude: 0.22, offset: 0.5 }),
      sineTrack('mouth', 'scaleX', { duration: 2, cycles: 2, amplitude: 0.08, offset: 0.9, phase: PI }),
      sineTrack('torso', 'y', { duration: 2, cycles: 4, amplitude: 1.6 }),
      sineTrack('head', 'y', { duration: 2, cycles: 2, amplitude: 2, offset: 3 }),
      holdTrack('head', 'rotation', 5, 2),
    ],
  },
  {
    id: 'expr-laughing', name: 'Laughing', category: 'expression', duration: 1.6, loop: true,
    description: 'Belly-laugh loop: eyes squeezed shut, mouth wide open, head and torso shaking.',
    tracks: [
      holdTrack('eye.L', 'scaleY', 0.12, 1.6),
      holdTrack('eye.R', 'scaleY', 0.12, 1.6),
      sineTrack('mouth', 'scaleY', { duration: 1.6, cycles: 3, amplitude: 0.25, offset: 0.65 }),
      holdTrack('mouth', 'scaleX', 1.3, 1.6),
      sineTrack('head', 'rotation', { duration: 1.6, cycles: 3, amplitude: 5, offset: -6 }),
      sineTrack('torso', 'y', { duration: 1.6, cycles: 3, amplitude: 2.2 }),
      sineTrack('upperArm.L', 'rotation', { duration: 1.6, cycles: 3, amplitude: 5, offset: 14 }),
      sineTrack('upperArm.R', 'rotation', { duration: 1.6, cycles: 3, amplitude: 5, offset: -14, phase: PI }),
      sineTrack('brow.L', 'y', { duration: 1.6, cycles: 1, amplitude: 1, offset: -3 }),
      sineTrack('brow.R', 'y', { duration: 1.6, cycles: 1, amplitude: 1, offset: -3 }),
    ],
  },
  {
    id: 'expr-talking', name: 'Talking', category: 'expression', duration: 2, loop: true,
    description: 'Generic speech loop: varied mouth opens, jaw movement, gentle head bob and a blink. For precise dialogue use the lip-sync generator instead.',
    tracks: [
      tr('mouth', 'scaleY', [
        [0, 0.12], [0.15, 0.6], [0.3, 0.25], [0.45, 0.7], [0.6, 0.3], [0.75, 0.55],
        [0.9, 0.15], [1.05, 0.65], [1.2, 0.35], [1.35, 0.7], [1.5, 0.2], [1.65, 0.5],
        [1.8, 0.28], [2, 0.12],
      ]),
      tr('mouth', 'scaleX', [
        [0, 1], [0.45, 1.12], [0.9, 0.92], [1.35, 1.1], [2, 1],
      ]),
      tr('jaw', 'y', [[0, 0], [0.15, 1.4], [0.45, 1.8], [0.9, 0.6], [1.35, 1.7], [2, 0]]),
      sineTrack('head', 'y', { duration: 2, cycles: 2, amplitude: 1.4 }),
      sineTrack('brow.L', 'y', { duration: 2, cycles: 1, amplitude: 1.2, offset: -1 }),
      sineTrack('brow.R', 'y', { duration: 2, cycles: 1, amplitude: 1.2, offset: -1 }),
      ...blinkTracks(1.25, 2),
    ],
  },
  // ---- Facial components -------------------------------------------------
  {
    id: 'look-left', name: 'Look left', category: 'facial', duration: 0.8, loop: false,
    description: 'Both pupils shift to the character’s left and hold.',
    tracks: [
      tr('eye.L', 'x', [[0, 0], [0.25, -4, 'easeOut'], [0.6, -4], [0.8, 0]]),
      tr('eye.R', 'x', [[0, 0], [0.25, -4, 'easeOut'], [0.6, -4], [0.8, 0]]),
    ],
  },
  {
    id: 'look-right', name: 'Look right', category: 'facial', duration: 0.8, loop: false,
    description: 'Both pupils shift to the character’s right and hold.',
    tracks: [
      tr('eye.L', 'x', [[0, 0], [0.25, 4, 'easeOut'], [0.6, 4], [0.8, 0]]),
      tr('eye.R', 'x', [[0, 0], [0.25, 4, 'easeOut'], [0.6, 4], [0.8, 0]]),
    ],
  },
  {
    id: 'look-up', name: 'Look up', category: 'facial', duration: 0.8, loop: false,
    description: 'Both pupils shift up and hold.',
    tracks: [
      tr('eye.L', 'y', [[0, 0], [0.25, -3.2, 'easeOut'], [0.6, -3.2], [0.8, 0]]),
      tr('eye.R', 'y', [[0, 0], [0.25, -3.2, 'easeOut'], [0.6, -3.2], [0.8, 0]]),
    ],
  },
  {
    id: 'look-down', name: 'Look down', category: 'facial', duration: 0.8, loop: false,
    description: 'Both pupils shift down, eyelids lower slightly.',
    tracks: [
      tr('eye.L', 'y', [[0, 0], [0.25, 3, 'easeOut'], [0.6, 3], [0.8, 0]]),
      tr('eye.R', 'y', [[0, 0], [0.25, 3, 'easeOut'], [0.6, 3], [0.8, 0]]),
      tr('eye.L', 'scaleY', [[0, 1], [0.25, 0.85], [0.6, 0.85], [0.8, 1]]),
      tr('eye.R', 'scaleY', [[0, 1], [0.25, 0.85], [0.6, 0.85], [0.8, 1]]),
    ],
  },
  {
    id: 'brow-raise', name: 'Brows raise', category: 'facial', duration: 0.9, loop: false,
    description: 'Both brows lift and hold — interest / mild surprise.',
    tracks: [
      tr('brow.L', 'y', [[0, 0], [0.3, -6, 'easeOut'], [0.65, -6], [0.9, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.3, -6, 'easeOut'], [0.65, -6], [0.9, 0]]),
    ],
  },
  {
    id: 'brow-lower', name: 'Brows lower', category: 'facial', duration: 0.9, loop: false,
    description: 'Both brows press down — stern / suspicious.',
    tracks: [
      tr('brow.L', 'y', [[0, 0], [0.3, 4.5, 'easeIn'], [0.65, 4.5], [0.9, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.3, 4.5, 'easeIn'], [0.65, 4.5], [0.9, 0]]),
    ],
  },
  {
    id: 'brow-sad', name: 'Brows inner-raise (sad brows)', category: 'facial', duration: 1, loop: false,
    description: 'Inner ends of the brows rise — worry, pleading, sadness.',
    tracks: [
      tr('brow.L', 'rotation', [[0, 0], [0.35, -17], [0.7, -17], [1, 0]]),
      tr('brow.R', 'rotation', [[0, 0], [0.35, 17], [0.7, 17], [1, 0]]),
      tr('brow.L', 'y', [[0, 0], [0.35, -2], [1, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.35, -2], [1, 0]]),
    ],
  },
  {
    id: 'blink-single', name: 'Blink (single)', category: 'facial', duration: 0.28, loop: false,
    description: 'One natural blink. For continuous blinking use generateBlinkTracks().',
    tracks: [
      tr('eye.L', 'scaleY', [[0, 1, 'easeIn'], [0.1, 0.06, 'easeOut'], [0.24, 1], [0.28, 1]]),
      tr('eye.R', 'scaleY', [[0, 1, 'easeIn'], [0.1, 0.06, 'easeOut'], [0.24, 1], [0.28, 1]]),
    ],
  },
];
