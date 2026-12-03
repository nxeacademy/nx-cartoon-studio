# NX Cartoon Studio — Architecture

## Overview
Electron desktop app. Renderer (React + TypeScript + Vite + Tailwind + Zustand) talks to the
main process only through a sandboxed preload bridge (`window.nx`) with a fixed, validated IPC
channel list. `contextIsolation: true`, `nodeIntegration: false`, `sandbox: true`, external
navigation denied.

## Layout
```
src/
  shared/   types.ts (Project/Clip/Track/Asset models, feature flags)
            timeline.ts (pure timeline engine: split/trim/move/snap/duration/History)
  main/     main.ts (window, IPC: project/media/ai/export/perf, safeStorage key store)
            preload.ts (contextBridge API)
            ffmpegPath.ts (bundled ffmpeg-static/ffprobe-static, PATH fallback)
            exportGraph.ts (pure FFmpeg filter-graph builder — shared by app + verifier)
  renderer/ App.tsx (shell, editor, timeline, preview, panels, routed views)
            store.ts (Zustand store + undo/redo history + 30s autosave)
            bridge.ts (Electron bridge + honest browser-preview shim)
tests/      Vitest: timeline engine + export graph builder
scripts/    verify-export.js — end-to-end sample render validated with ffprobe
```

## Project format (.nxcs)
A `.nxcs` file is a ZIP (JSZip) containing `project.json` plus `assets/<id>-<name>` copies of
every imported media file. Opening extracts assets to the app-data `opened/<projectId>/` folder
and rewrites asset paths, so the timeline reopens exactly as saved.

## Storage decisions (honest notes)
- **Recent projects index:** JSON file in `userData`. The spec suggested SQLite via
  `node:sqlite`; that API is experimental and its availability varies across Electron 33's
  bundled Node builds, so for a ≤20-row index a JSON file is the reliable choice. The project
  data itself lives in the `.nxcs` file, not the index.
- **API key:** encrypted with Electron `safeStorage` (OS-backed: DPAPI on Windows) into
  `userData/nvidia-key.enc`. Never written to project files, source, or logs. If OS encryption
  is unavailable, the fallback is a plain file in `userData` — the settings UI states the key is
  stored by the OS credential mechanism where available.
- **Crash recovery:** dirty projects are autosaved as JSON to `userData/recovery.json` every
  30 s; on next launch the user is offered restore/discard.

## AI
Cloud-only via an OpenAI-compatible endpoint (default NVIDIA integrate API,
`https://integrate.api.nvidia.com/v1`). "Test Connection" performs a real `GET /models`.
AI Director generation performs a real `POST /chat/completions` asking for a JSON scene plan
and builds editable text clips from it. No GPU/CUDA/local model is ever required. Without a
key, generation is disabled with an explanation — nothing is simulated.

## Rendering
`exportGraph.ts` builds one FFmpeg filter graph: video/image clips are scaled/padded to the
output resolution and assembled in timeline order (concat, or `xfade` where a transition is
stored — Phase 8), with per-clip effects (eq/gblur/chromakey/setpts/reverse); character-track
clips are then baked in as overlay layers (Phase 9 — geometry sampled from the same
`sampleTransformProps`/`sampleClipPose` code the preview uses, in ≤0.5 s segments); text
clips are burned in last with `drawtext` (temp text files); ALL audio-track clips are mixed
(trim, gain, fades, pan, delay, `amix` under the master volume); silent stereo is generated
when there is no audio. Progress is parsed from FFmpeg stderr `time=` and streamed over IPC;
cancel kills the process. Success is shown only after ffprobe validates the output's streams.

Known pipeline limits: effect-track clips are timeline markers (they do not composite in
preview or export); shape masks are preview-only; the video sequence is a gapless
concatenation in start order, so overlay/text timing assumes clips butt against each other
(the model the editor's sample projects and builders produce).
Preview compositing is DOM layers (video/image/text) plus a PixiJS WebGL stage for character
sprites (Phase 5), synced to the playhead; a per-user proxy quality setting (Phase 9) can
scale the stage's internal raster to 1/2 or 1/4 without touching the project.

## Character Studio (Phase 4)
`src/shared/characters.ts` holds the pure profile logic (create / patch /
version snapshot+restore / duplicate / primary-image resolution /
timeline-clip building) and `src/shared/chromaKey.ts` the colour-key core;
the docked view is `src/renderer/CharacterStudio.tsx`. A character is one
`CharacterProfile` in `project.characters` — persisted inside the `.nxcs`
project.json — and timeline clips link to it with `Clip.characterId`, which
is how one identity stays consistent across scenes. Cutout PNGs produced by
the chroma-key tool are stored as data-URL image assets: the save path skips
file copying for `data:` sources and the data URL itself round-trips inside
project.json. Legacy profiles (pre-Phase-4 shape) are upgraded on project
load by `normalizeCharacter()`.

## 2D only
The studio is 2D-only by Boss's decision (2026-12-03): no Babylon.js, no
3D viewport, and GLB/glTF are not accepted media types.

## Icon set
All UI icons are custom-generated images (52 generations, 51 final PNGs in
`src/assets/icons/`): neon purple→blue glow on a solid very-dark navy tile matching the
panel color, generated one by one and wired through `src/renderer/icons.tsx`. No icon
font/library is used. One icon (rail-backgrounds) was regenerated after contact-sheet QA.

## Animation module integration
`src/features/animation/` is a separately developed module (keyframe engine, motion
presets, facial/blink system, Bangla+English lip-sync; 138 tests in its own Vitest suite).
It is integrated — not modified — through its public `index.ts` exports: the Animation
Studio view hosts `AnimationPresetLibrary`, `LipSyncPanel` and `BlinkPanel`, and converts
their `PropertyTrack[]` output into editable keyframes on the selected clip, or a new
Character-track clip at the playhead. Note: the module's INTEGRATION.md had not landed at
integration time; wiring follows the documented public API in `index.ts` (whose header
references INTEGRATION.md).

## Packaging
`electron-builder.yml`: NSIS installer (`NX-Cartoon-Studio-Setup-<version>.exe`) + portable
(`NX-Cartoon-Studio-Portable-<version>.exe`), win x64, ffmpeg/ffprobe static binaries bundled
as extraResources. The .exe build must run on Windows (or a Windows CI runner); it is not
produced on this Linux dev VM.
