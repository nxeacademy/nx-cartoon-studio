# NX Cartoon Studio

**Create. Animate. Edit. Produce.** — AI-powered cartoon production desktop app for Windows 10/11 (x64).

Phase 1–3 core build: Electron shell, .nxcs project engine, multitrack video editor,
NVIDIA cloud-AI connection, and a real FFmpeg rendering pipeline. See
`docs/ARCHITECTURE.md` and `docs/ROADMAP.md`.

## Download (Windows)

Get the latest Windows build from the
[**Releases page**](https://github.com/nxeacademy/nx-cartoon-studio/releases):

- **NX-Cartoon-Studio-Setup.exe** — installer (Start Menu + desktop shortcut)
- **NX-Cartoon-Studio-Portable.exe** — portable, no installation needed

Windows 10/11, 64-bit. No NVIDIA GPU required — AI features use the NVIDIA cloud API.
The EXEs are not code-signed yet, so Windows SmartScreen may warn on first run
("More info → Run anyway").

## Run it

```bash
npm install
npm run dev        # Electron app with Vite dev server
npm run dev:web    # browser preview only (export/secure storage need the desktop app)
npm test           # Vitest: timeline engine + export graph
npm run build      # typecheck + build main & renderer into dist/
node scripts/verify-export.js   # after `npm run build`: real sample MP4 render + ffprobe check
npm run dist:win   # Windows only: NSIS installer + portable exe into release/
```

## What works now
- Create/save/open `.nxcs` projects (ZIP: project.json + assets), recent projects, 30s autosave + crash recovery
- Import MP4/MOV/WebM/MP3/WAV/OGG/PNG/JPG/GIF/SVG/GLB/glTF with ffprobe metadata + thumbnails
- 5-track timeline: move, trim, split, duplicate, copy/paste, delete, undo/redo, snapping, zoom, lock/visibility
- Preview with playback, timecode, aspect/resolution switching, fullscreen; live properties panel
- NVIDIA AI: encrypted key storage, real connection test against `{baseUrl}/models`, scene-plan generation
- Export MP4 (H.264/AAC) via FFmpeg with progress + cancel, validated by ffprobe before success is shown

Icons: the full UI icon set (51 PNGs) was custom-generated for this app in `src/assets/icons/`.
The Animation Studio integrates the keyframe/preset/lip-sync module in `src/features/animation/`.

No NVIDIA GPU is required — all AI runs through the cloud API. Phases 4–10 modules are behind
feature flags and labelled in-app (see `src/shared/types.ts` → `FEATURE_FLAGS`).
