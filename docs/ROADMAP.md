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

## Phase 4 — Character Engine ⬜ (feature flag: characterStudio)
Character editor, turnaround views, expressions, identity profiles, layer separation.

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

## Phase 8 — Advanced Studio ⬜ (feature flags: sceneBuilder3d, documentaryMode, audioStudioAdvanced, templatesMarketplace)
Babylon.js 3D viewport, documentary mode, advanced effects/audio, template library.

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

## Master Prompt feature status (honest, 2026-12-03)
Done: app shell + all 12 module nav items, project engine (.nxcs, autosave,
recovery, recent index), media import/probe/thumbnails, multitrack timeline
editing, preview compositing, properties, FFmpeg export + ffprobe validation,
NVIDIA key storage + real connection test + scene-plan generation, animation
engine (43 presets, blink, lip-sync), custom icon set, sample project.
In progress: NVIDIA full AI (per-task models, usage history, streaming),
Auto Edit full pipeline. Not started: Character Studio (Ph.4), 3D Scene
Builder, Documentary mode, advanced audio/effects, templates, optimization
dashboard expansion (Ph.9), Windows release build + manual (Ph.10).
