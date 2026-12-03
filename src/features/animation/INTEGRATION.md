# Animation System — Integration Guide

Module: `src/features/animation/` — a self-contained 2D animation engine:
typed rig + keyframe interpolation, a stored preset library (43 presets),
a facial system (expressions, look directions, brows, auto-blink), and a
lip-sync generator (English + Bangla text, plus audio-amplitude mode).
Everything produced is **plain editable keyframe data** — no baked video.

> Note: this module was built in parallel with the Phase 1–3 core and does
> not modify any core files. Two wiring steps below touch core files
> (Animation view + vitest config) and are left for the main agent.

## 1. Exports (from `src/features/animation/index.ts`)

**Types** — `BoneId`, `AnimProperty`, `Keyframe`, `PropertyTrack`, `Pose`,
`AnimationPreset`, `PresetCategory`, `NEUTRAL_POSE`, `ALL_BONES`.

**Engine** (`engine.ts`)
- `samplePose(preset, tSeconds): Pose` — full pose at any time (loops wrap).
- `sampleTracks(tracks, t): Pose` — pose from loose tracks (lip-sync/blink).
- `interpolateTrack(track, t): number`
- `mergePresets(id, name, presets)` — layer e.g. body + expression + blink.
- `presetToClipKeyframes(preset, startOffset)` — convert to the shared
  timeline `Clip.keyframes` format (`property: "bone.property"`).
- `tracksToClipKeyframes(tracks, startOffset, tag)` — same for loose tracks.

**Preset library** (`presets/`)
- `ALL_PRESETS`, `getPresetById(id)`, `presetsByCategory(cat)`, `searchPresets(q)`
- Categories: `body`, `locomotion`, `gesture`, `head`, `expression`, `facial`.
- 43 presets: idle, walking, running, jumping, sitting, standing-up, waving,
  pointing, 3 hand-gesture presets, falling, sleeping, dancing, punching,
  kicking, picking-up, throwing, climbing, swimming, eating, drinking,
  phone-talking; head nod/shake/tilt/bob; expressions happy, sad, angry,
  surprised, thinking, crying, laughing, talking; look L/R/up/down,
  brow raise/lower/sad, single blink.

**Facial** (`blink.ts`)
- `generateBlinkTracks({ duration, interval?, randomness?, seed? })`
  → `eye.L/eye.R scaleY` tracks (deterministic for a given seed).
- `blinkTimes(options)` — just the blink start times.

**Lip-sync** (`lipsync/`)
- `generateLipSync(text, durationSeconds, options?)` →
  `{ tracks, visemeTimeline, duration, units }` — mouth `scaleY/scaleX/round`
  + `jaw.y` tracks. English + Bangla mapping documented in
  `lipsync/README.md`. Pauses at spaces/punctuation close the mouth.
- `generateLipSyncFromAmplitude(samples, duration, options?)` — mouth-open
  tracks following an audio volume envelope.
- `textToLipUnits(text)`, `VISEMES` — lower-level pieces.

**Components**
- `<AnimationPresetLibrary onApply onPoseChange />` — search/filter grid,
  live stick-figure preview with play + scrub, Apply button.
- `<StickFigurePreview pose size />` — FK stick figure from any `Pose`.
- `<LipSyncPanel onGenerate />`, `<BlinkPanel onGenerate />` — generator UIs.

## 2. Wiring into the Animation Studio view

Replace the Phase-5 placeholder in the Animation view with:

```tsx
import {
  AnimationPresetLibrary, LipSyncPanel, BlinkPanel,
  presetToClipKeyframes, tracksToClipKeyframes,
} from '../features/animation'; // adjust relative path to the view

<AnimationPresetLibrary
  onApply={(preset) => {
    // put the preset's keyframes on the selected Character-track clip
    const clip = getSelectedCharacterClip();
    if (clip) addKeyframesToClip(clip.id, presetToClipKeyframes(preset, clip.start));
  }}
/>
<LipSyncPanel onGenerate={(tracks) =>
  addKeyframesToClip(selectedClipId, tracksToClipKeyframes(tracks, clipStart, 'lipsync'))} />
<BlinkPanel onGenerate={(tracks) =>
  addKeyframesToClip(selectedClipId, tracksToClipKeyframes(tracks, clipStart, 'blink'))} />
```

The shared `Clip.keyframes` entries use `property: "bone.property"`
(e.g. `"upperArm.L.rotation"`, `"mouth.scaleY"`), `easing` as the easing
name string — exactly what `presetToClipKeyframes` emits.

## 3. Rendering a character with a Pose (preview / PixiJS stage)

```ts
import { samplePose, getPresetById } from '../features/animation';
const pose = samplePose(getPresetById('walking')!, playheadSeconds);
// pose['upperArm.L'].rotation → apply to the character sprite's bone node,
// pose['eye.L'].scaleY → eyelid scale, pose['mouth'].scaleY → mouth open, etc.
```

Layering example (walk + happy + auto-blink over 10 s of timeline):
convert each piece with `presetToClipKeyframes` / `tracksToClipKeyframes`
at the right offsets and concatenate onto the clip.

## 4. Feature flag

`src/shared/types.ts` has `FEATURE_FLAGS.animationEngine` (phase 5,
currently `enabled: false`). Once the Animation view is wired as above,
flip it to `enabled: true`.

## 5. Tests

This module's tests live in `__tests__/` (the root `vitest.config.ts`
only includes `tests/**`, so they are not picked up by `npm test` yet).
Run them with the bundled local config:

```bash
npx vitest run --config src/features/animation/vitest.config.ts
```

To fold them into `npm test`, add
`'src/features/animation/__tests__/**/*.test.ts'` to the `include` array
in the root `vitest.config.ts` (one-line change, main agent's file).

Type-check the module standalone:

```bash
npx tsc -p src/features/animation/tsconfig.json
```
