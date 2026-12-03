# NX Cartoon Studio — Roadmap & Task List

## Phase 1 — Foundation ✅ (this build)
- [x] Electron + React + TS + Vite + Tailwind + Zustand scaffold
- [x] Secure main/preload (contextIsolation, no nodeIntegration, validated IPC)
- [x] App shell matching reference UI (top nav, icon rail, dark design tokens)
- [x] Routed views for all nav items; later-phase modules behind feature flags
- [x] Custom-generated icon set (51 PNGs in src/assets/icons) wired across the whole UI
- [x] electron-builder NSIS + portable config

## Phase 2 — Project Engine ✅ (this build)
- [x] Typed Project/Clip/Track/Asset model
- [x] .nxcs ZIP save/open (project.json + assets), exact timeline restore
- [x] Recent-projects index (JSON — see ARCHITECTURE.md), 30s autosave + recovery prompt
- [x] Media import (dialog + drag-drop), extension validation, ffprobe metadata, video thumbnails
- [x] Media library search + All/Video/Image/Audio filters

## Phase 3 — Video Engine (core) ✅ (this build)
- [x] 5-track timeline: drag move, edge trim, split at playhead, delete, duplicate, copy/paste
- [x] Undo/redo, snapping, zoom, playhead scrub, track lock/visibility
- [x] Preview: video/image/text compositing synced to playhead, playback controls, timecode,
      aspect + resolution selectors, fullscreen
- [x] Properties panel: transform, opacity, volume, text editing — live in preview
- [x] FFmpeg export (concat + drawtext + audio mix), progress IPC, cancel, ffprobe validation
- [x] NVIDIA panel: safeStorage key, real /models connection test, honest status
- [x] AI Auto Edit: blocked honestly without a key; real scene-plan generation with a key

## Phase 4 — Character Studio ✅ (this build, feature flag: characterStudio — enabled)
- [x] Character profiles CRUD (create / duplicate / delete / rename) with description,
      clothing, editable colour palette, body proportions (height/build/head-size),
      face details (eyes/mouth/hair) and voice-profile assignment (assignment only —
      speech synthesis arrives with the TTS provider phase; nothing is faked)
- [x] Reference images via the existing media import: primary reference + turnaround
      slots (Front / Side / Back / 3-4 view), each importable or chosen from project
      image assets, shown side by side as a turnaround sheet
- [x] Image-to-character: import a reference, remove its background with the built-in
      chroma-key tool (click-to-pick key colour, tolerance, soft edge — honestly
      labelled chroma-key, not AI segmentation) and save the transparent result as
      the character's cutout asset (the layer-separation deliverable for this phase)
- [x] Expressions & poses: each character stores a default expression preset and a
      default pose/motion preset from the animation module's 43 presets, with a live
      rig (stick-figure) preview sampled from the real keyframe data
- [x] Character library grid with search; version history — "Save version" snapshots
      appearance fields + image refs, restore (with confirmation) writes a snapshot
      back and appends its own history entry (append-only)
- [x] "Add to Timeline": creates a Character-track clip at the playhead with
      Clip.characterId + the character's primary image (cutout first, then front
      view), so the docked Animation panel animates that exact profile
- [x] Identity/consistency model: a character is ONE profile in project.characters
      (persisted in the .nxcs file); every clip referencing its id shares the same
      palette/views/expressions/versions across all scenes. Legacy pre-Phase-4
      profiles are upgraded on load by normalizeCharacter()
- [x] Sample project: Rafi (boy) and Mitu (girl) are full profiles (palettes,
      clothing, face, proportions, happy/talking expressions, front views);
      side/back/3-4 slots are empty and importable — not fake-filled
- [x] Tests: 15 new Vitest tests (CRUD, palette/proportion persistence through a
      project JSON round-trip, version save/restore, primary-image priority,
      characterId clip building, chroma-key core, store integration) — suite 182/182

## Scope decision — 2D ONLY (Boss, 2026-12-03) ✅ applied
Boss removed 3D from the studio entirely: "3D টা বাদ দিয়ে দাও — only 2D থাকবে,
2D-তে focus দাও, 2D best করে বানাও।" Applied in this pass:
- Removed the "Scene Builder" nav entry and its placeholder view, the
  sceneBuilder3d feature flag, and GLB/glTF from media import validation
  (main-process extension map + browser bridge accept list + supported-formats
  text). No Babylon.js dependency was ever installed (checked package.json),
  so there was nothing to uninstall.
- 3D is OUT of the v1.0.0 completion criteria — no 3D workspace, no GLB/glTF
  viewport anywhere in the remaining phases.
- Reallocated focus — 2D best-in-class (upcoming 2D deepening work):
  rig/skeleton editing on real character art, refined animation presets,
  frame-by-frame tools, stronger lip-sync, a PixiJS 2D preview stage, and
  baking 2D animation (transforms/keyframes) into FFmpeg export renders
  (today the export graph renders the video track; character compositing in
  export is tracked there, not hidden).

## Phase 5 — Animation Engine ✅ (delivered as src/features/animation, integrated)
Keyframe engine, 43 motion presets (body/locomotion/gestures/head/expressions/facial),
facial system with automatic blinking, Bangla+English lip-sync — integrated per
src/features/animation/INTEGRATION.md using presetToClipKeyframes/tracksToClipKeyframes;
its 138 tests are folded into the root `npm test` (154 total, all passing).

## Phase 6 — NVIDIA AI (full) 🔶 partial
Done: key management, model/base-URL config, connection test, scene-plan generation.
Todo: per-task model configs, usage/token history, streaming, model discovery UI.

## Phase 7 — Auto Edit (full) ⬜
Scene-duration planning, asset auto-assignment, camera moves, music/SFX placement.

## Phase 8 — Advanced Studio ⬜ (feature flags: documentaryMode, audioStudioAdvanced, templatesMarketplace)
Documentary mode, advanced effects/audio, template library. (The Babylon.js 3D
viewport was removed from scope by Boss's 2D-only decision, 2026-12-03.)

## Phase 9 — Optimization ⬜
Proxy preview resolutions, cache management, performance dashboard expansion, crash testing.

## Phase 10 — Release ⬜
Windows regression pass, NSIS + portable build on Windows, docs/manual, sample project.

## UI Rebuild Pass — 2026-12-03 ✅
Boss rejected the first UI (flat, muted, empty, wrong gradients). This pass:
- [x] Design tokens re-sampled from the reference image pixel data (docs/UI_TOKENS.md)
      and rebuilt: indigo gradient app background, lighter glowing panels, vivid
      gradient+glow buttons (Import/Generate/Export/Test Connection/nav pills)
- [x] Editor restructured to the reference layout: full-height right column with
      NVIDIA AI panel on top and Export Video + Export Settings below it (beside
      the timeline), Properties as a collapsible section
- [x] Timeline track colours from samples: violet Character, teal Text, deep-blue
      Audio with bright-cyan waveform, magenta-violet Effects with sparkles,
      Video filmstrip thumbnails, cyan playhead
- [x] Seeded real sample project ("MyCartoonProject — Sample") on first run:
      generated cartoon assets in src/renderer/public/sample-assets/ (village_bg,
      boy, girl, tree, scene, bg_music.mp3, effect.mp4) wired as editable clips
      across all 5 tracks (~30 s), playhead at 00:14
- [x] QA: side-by-side screenshot comparison vs reference in the goal QA folder

## UI structure — FINAL scope (Boss, 2026-12-03, correction #2) ✅

Boss corrected the float scope twice; this is the FINAL, authoritative version:

- **Floating panels: NVIDIA AI + Export only.** Both open as centered floats
  over a blurred backdrop (FloatingPanel system: focus trap, Esc/backdrop/X
  close, fade+scale animation, reduced-motion safe).
- **Everything else is DOCKED in the main layout, no exceptions:**
  - Media Library — docked left (Import, search, All/Video/Image/Audio tabs,
    thumbnails; always visible in the editor).
  - Clip Properties — docked in the right-side panel (Animation / Properties
    tabs); selecting a clip edits there; double-clicking a clip switches to
    the Properties tab.
  - Animation side panel — docked on the right: character clip selector,
    transform sliders (X/Y/scale/rotation/opacity/flip), drag-in-preview
    character movement, keyframe record + set/list/delete transform keyframes
    (interpolated in the preview via `sampleTransformProps`), background
    zoom/pan, the 43-preset library, lip-sync and auto-blink.
  - Sidebars, Timeline, Preview, AI Auto Edit — docked as in the reference.
  - Studio modules (Home/Welcome, AI Director, Animation Studio, Asset
    Library, Settings) are docked views switched from the top nav.
- **UI decisions rule:** Boss reviewed the extra-polish proposal categories on
  voice (2026-12-03) and approved ALL of them ("তুমি করো") — panel glass
  depth/top highlight, micro-animations, timeline polish, premium Welcome
  screen, splash screen, custom scrollbars/tooltips are implemented. Future
  NEW UI-improvement categories beyond these still require Boss's
  confirmation first.

## Master Prompt feature status (honest, 2026-12-03)
Done: app shell + module nav items, project engine (.nxcs, autosave,
recovery, recent index), media import/probe/thumbnails, multitrack timeline
editing, preview compositing, properties, FFmpeg export + ffprobe validation,
NVIDIA key storage + real connection test + scene-plan generation, animation
engine (43 presets, blink, lip-sync), Character Studio (Ph.4 — profiles,
turnaround, chroma-key cutout, versioning, characterId timeline clips),
custom icon set, sample project, v0.3.0 Windows EXE release.
In progress: NVIDIA full AI (per-task models, usage history, streaming),
Auto Edit full pipeline. Not started: Documentary mode, advanced audio/effects,
templates, optimization dashboard expansion (Ph.9), final release pass (Ph.10).
Removed from scope: all 3D (Boss, 2026-12-03 — studio is 2D-only).
