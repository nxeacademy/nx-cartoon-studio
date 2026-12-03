import type { AnimationPreset } from '../types';
import { blinkTracks, holdTrack, sineTrack, tr } from './helpers';

const PI = Math.PI;

/**
 * Phase 5 preset expansion — eight new everyday cartoon actions that
 * were not in the original 43 (bow, cheer, two-handed wave, shrug,
 * beckon, yawn, salute, tiptoe). Same conventions as body.ts: rotation
 * 0 = hanging down, negative = forward/up; loops use integer-cycle
 * sine tracks so the endpoints match exactly.
 */
export const EXTRA_PRESETS: AnimationPreset[] = [
  {
    id: 'bow', name: 'Bowing', category: 'gesture', duration: 1.8, loop: false,
    description: 'Respectful bow: torso bends forward, arms sweep slightly back, head dips, then rises.',
    tracks: [
      tr('torso', 'rotation', [[0, 0], [0.6, 38, 'easeInOut'], [1.15, 38], [1.8, 0]]),
      tr('root', 'y', [[0, 0], [0.6, 7], [1.15, 7], [1.8, 0]]),
      tr('head', 'rotation', [[0, 0], [0.6, 16], [1.15, 16], [1.8, 0]]),
      tr('upperArm.L', 'rotation', [[0, 8], [0.6, 26], [1.15, 26], [1.8, 8]]),
      tr('upperArm.R', 'rotation', [[0, -8], [0.6, -26], [1.15, -26], [1.8, -8]]),
      tr('upperLeg.L', 'rotation', [[0, 0], [0.6, -6], [1.8, 0]]),
      tr('upperLeg.R', 'rotation', [[0, 0], [0.6, -6], [1.8, 0]]),
      tr('lowerLeg.L', 'rotation', [[0, 0], [0.6, 8], [1.8, 0]]),
      tr('lowerLeg.R', 'rotation', [[0, 0], [0.6, 8], [1.8, 0]]),
    ],
  },
  {
    id: 'cheer', name: 'Cheering', category: 'body', duration: 1.2, loop: true,
    description: 'Both arms punch the air with little victory hops and a big grin.',
    tracks: [
      holdTrack('upperArm.L', 'rotation', -168, 1.2),
      holdTrack('upperArm.R', 'rotation', 168, 1.2),
      sineTrack('lowerArm.L', 'rotation', { duration: 1.2, cycles: 2, amplitude: 12, offset: -8 }),
      sineTrack('lowerArm.R', 'rotation', { duration: 1.2, cycles: 2, amplitude: 12, offset: 8, phase: PI }),
      sineTrack('root', 'y', { duration: 1.2, cycles: 2, amplitude: 7, offset: -3 }),
      sineTrack('upperLeg.L', 'rotation', { duration: 1.2, cycles: 2, amplitude: 7 }),
      sineTrack('upperLeg.R', 'rotation', { duration: 1.2, cycles: 2, amplitude: 7, phase: PI }),
      holdTrack('mouth', 'scaleY', 0.62, 1.2),
      holdTrack('mouth', 'scaleX', 1.28, 1.2),
      sineTrack('head', 'rotation', { duration: 1.2, cycles: 2, amplitude: 3 }),
    ],
  },
  {
    id: 'wave-both', name: 'Waving (both hands)', category: 'gesture', duration: 1.6, loop: true,
    description: 'Both arms raised overhead, both forearms waving — the big hello/goodbye.',
    tracks: [
      holdTrack('upperArm.L', 'rotation', 158, 1.6),
      holdTrack('upperArm.R', 'rotation', -158, 1.6),
      sineTrack('lowerArm.L', 'rotation', { duration: 1.6, cycles: 2, amplitude: 20, offset: -8 }),
      sineTrack('lowerArm.R', 'rotation', { duration: 1.6, cycles: 2, amplitude: 20, offset: 8 }),
      sineTrack('hand.L', 'rotation', { duration: 1.6, cycles: 2, amplitude: 14 }),
      sineTrack('hand.R', 'rotation', { duration: 1.6, cycles: 2, amplitude: 14 }),
      sineTrack('torso', 'rotation', { duration: 1.6, cycles: 1, amplitude: 3 }),
      sineTrack('head', 'rotation', { duration: 1.6, cycles: 2, amplitude: 2.5 }),
    ],
  },
  {
    id: 'shrug', name: 'Shrugging', category: 'gesture', duration: 1.4, loop: false,
    description: 'Shoulders rise, elbows bend with palms turning up, head tilts — "I don\'t know!"',
    tracks: [
      tr('upperArm.L', 'rotation', [[0, 8], [0.4, 34, 'easeOut'], [1, 34], [1.4, 8]]),
      tr('upperArm.R', 'rotation', [[0, -8], [0.4, -34, 'easeOut'], [1, -34], [1.4, -8]]),
      tr('lowerArm.L', 'rotation', [[0, 6], [0.4, -52], [1, -52], [1.4, 6]]),
      tr('lowerArm.R', 'rotation', [[0, -6], [0.4, 52], [1, 52], [1.4, -6]]),
      tr('hand.L', 'rotation', [[0, 0], [0.4, -30], [1, -30], [1.4, 0]]),
      tr('hand.R', 'rotation', [[0, 0], [0.4, 30], [1, 30], [1.4, 0]]),
      tr('root', 'y', [[0, 0], [0.4, -3.5], [1, -3.5], [1.4, 0]]),
      tr('head', 'rotation', [[0, 0], [0.4, 9], [1, 9], [1.4, 0]]),
      tr('brow.L', 'y', [[0, 0], [0.4, -4], [1, -4], [1.4, 0]]),
      tr('brow.R', 'y', [[0, 0], [0.4, -4], [1, -4], [1.4, 0]]),
      tr('mouth', 'scaleX', [[0, 1], [0.4, 0.82], [1, 0.82], [1.4, 1]]),
    ],
  },
  {
    id: 'beckon', name: 'Beckoning (come here)', category: 'gesture', duration: 1.5, loop: true,
    description: 'Right arm out front, hand curls in twice per loop — "come here!"',
    tracks: [
      holdTrack('upperArm.R', 'rotation', -78, 1.5),
      holdTrack('lowerArm.R', 'rotation', -12, 1.5),
      sineTrack('hand.R', 'rotation', { duration: 1.5, cycles: 2, amplitude: 26, offset: -22 }),
      sineTrack('hand.R', 'y', { duration: 1.5, cycles: 2, amplitude: 2.5, offset: -1 }),
      tr('head', 'y', [[0, 0], [0.35, 2.6], [0.7, 0], [1.1, 2.6], [1.5, 0]]),
      sineTrack('upperArm.L', 'rotation', { duration: 1.5, cycles: 1, amplitude: 3, offset: 10 }),
    ],
  },
  {
    id: 'yawn', name: 'Yawning', category: 'body', duration: 2.4, loop: false,
    description: 'Head tips back, mouth opens wide, right hand rises to cover it, eyes squeeze shut.',
    tracks: [
      tr('head', 'rotation', [[0, 0], [0.7, -11], [1.7, -11], [2.4, 0]]),
      tr('mouth', 'scaleY', [[0, 0.12], [0.7, 0.95, 'easeInOut'], [1.6, 0.95], [2.4, 0.12]]),
      tr('jaw', 'y', [[0, 0], [0.7, 2.6], [1.6, 2.6], [2.4, 0]]),
      tr('eye.L', 'scaleY', [[0, 1], [0.7, 0.12], [1.7, 0.12], [2.4, 1]]),
      tr('eye.R', 'scaleY', [[0, 1], [0.7, 0.12], [1.7, 0.12], [2.4, 1]]),
      tr('lowerArm.R', 'rotation', [[0, -6], [0.8, 108, 'easeOut'], [1.7, 108], [2.4, -6]]),
      tr('upperArm.R', 'rotation', [[0, -8], [0.8, -30], [1.7, -30], [2.4, -8]]),
      sineTrack('torso', 'y', { duration: 2.4, cycles: 1, amplitude: 1.4 }),
    ],
  },
  {
    id: 'salute', name: 'Saluting', category: 'gesture', duration: 1.6, loop: false,
    description: 'Snaps to attention: right hand to the brow, back straight, holds, releases.',
    tracks: [
      tr('upperArm.R', 'rotation', [[0, -8], [0.35, -52, 'easeIn'], [1.25, -52], [1.6, -8]]),
      tr('lowerArm.R', 'rotation', [[0, -6], [0.35, -128, 'easeIn'], [1.25, -128], [1.6, -6]]),
      tr('hand.R', 'rotation', [[0, 0], [0.35, -12], [1.25, -12], [1.6, 0]]),
      tr('upperArm.L', 'rotation', [[0, 8], [0.35, 3], [1.25, 3], [1.6, 8]]),
      tr('torso', 'rotation', [[0, 0], [0.35, -2], [1.25, -2], [1.6, 0]]),
      tr('root', 'y', [[0, 0], [0.35, -2], [1.25, -2], [1.6, 0]]),
      tr('head', 'rotation', [[0, 0], [0.35, -2], [1.25, -2], [1.6, 0]]),
    ],
  },
  {
    id: 'tiptoe', name: 'Tiptoeing (sneaking)', category: 'locomotion', duration: 1.1, loop: true,
    description: 'Sneaky tiptoe loop: body low and leaned in, short careful steps, arms out for balance.',
    tracks: [
      holdTrack('torso', 'rotation', 13, 1.1),
      holdTrack('head', 'rotation', -8, 1.1),
      sineTrack('upperLeg.L', 'rotation', { duration: 1.1, cycles: 1, amplitude: 17, offset: -8 }),
      sineTrack('upperLeg.R', 'rotation', { duration: 1.1, cycles: 1, amplitude: 17, offset: -8, phase: PI }),
      sineTrack('lowerLeg.L', 'rotation', { duration: 1.1, cycles: 1, amplitude: 14, offset: 16, phase: -0.8 }),
      sineTrack('lowerLeg.R', 'rotation', { duration: 1.1, cycles: 1, amplitude: 14, offset: 16, phase: PI - 0.8 }),
      sineTrack('foot.L', 'rotation', { duration: 1.1, cycles: 1, amplitude: 12, offset: -14, phase: 0.5 }),
      sineTrack('foot.R', 'rotation', { duration: 1.1, cycles: 1, amplitude: 12, offset: -14, phase: PI + 0.5 }),
      sineTrack('upperArm.L', 'rotation', { duration: 1.1, cycles: 1, amplitude: 9, offset: 42 }),
      sineTrack('upperArm.R', 'rotation', { duration: 1.1, cycles: 1, amplitude: 9, offset: -42, phase: PI }),
      sineTrack('root', 'y', { duration: 1.1, cycles: 2, amplitude: 1.6, offset: 9 }),
      ...blinkTracks(0.55, 1.1),
    ],
  },
];
