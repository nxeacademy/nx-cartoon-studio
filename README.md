# NX Cartoon Studio

**Create. Animate. Edit. Produce.** — a complete 2D cartoon production
desktop app for Windows 10/11 (x64): write an idea, let the AI Director
draft the story, animate characters on a multitrack timeline, and export a
real, playable cartoon video — all inside one app.

## Download (Windows)

Get the latest build from the
[**Releases page**](https://github.com/nxeacademy/nx-cartoon-studio/releases):

- **NX-Cartoon-Studio-Setup.exe** — installer (Start Menu + desktop shortcut)
- **NX-Cartoon-Studio-Portable.exe** — portable, no installation needed

Windows 10/11, 64-bit. **No NVIDIA GPU is required** — AI features use the
NVIDIA *cloud* API with your own API key.

> **SmartScreen:** the EXEs are not code-signed yet, so Windows may warn on
> first run. Click **“More info” → “Run anyway”**. See
> `docs/TROUBLESHOOTING.md` for details.

## What it does

- **Projects** — save/open `.nxcs` project files (ZIP: `project.json` +
  assets), recent-projects list, 30-second autosave with crash recovery.
- **AI Director** — idea → story → screenplay → characters → storyboard →
  an editable timeline. Every stage is editable and must be approved by
  you; regenerating a scene you edited never overwrites your edit (it
  arrives as a Replace / Keep-mine proposal). Needs your NVIDIA API key.
- **Video Editor** — multitrack timeline (video / character / text /
  audio / effects) with drag, trim, split, duplicate, copy/paste,
  undo/redo, snapping, zoom, track lock / hide / mute, right-click menu
  and keyboard shortcuts. Import MP4, MOV, WebM, MP3, WAV, OGG, PNG,
  JPG, GIF, SVG.
- **Character Studio** — character profiles with palettes, clothing, face
  details, proportions, turnaround slots, a chroma-key background-removal
  tool (colour keying, honestly labelled — not AI segmentation), version
  history, and “Add to Timeline”.
- **Animation** — 51 motion presets, a visual skeleton/rig editor over
  your real character art, frame-by-frame tools with onion skin,
  automatic eye blinking, and Bangla + English lip-sync (dictionary +
  grapheme rules, 11 visemes). Poses and transforms are editable
  keyframes — and they are baked into exports.
- **Effects & transitions** — fade / dissolve / slide / wipe transitions
  (preview + FFmpeg `xfade` export), per-clip brightness / contrast /
  saturation, blur, chroma key, speed (0.25×–4×), reverse, compound
  (grouped) clips.
- **Audio Studio** — microphone recording straight into the project,
  waveform display from the real audio, per-clip volume / fades / pan,
  master volume, and a bring-your-own-provider TTS adapter
  (OpenAI-compatible `/audio/speech`). No voice is ever faked.
- **Documentary mode** — narration script → scenes → B-roll + lower
  thirds → timeline; scenes missing narration are reported by name.
- **Templates** — a built-in, fully local template library (episode
  starter, storyboard, documentary, slideshow, blank canvas). Every
  template creates a real, editable project.
- **NVIDIA AI panel** — live model discovery from the API, a separate
  model / temperature / token config per task (story, script, dialogue,
  translation, …), streaming chat with a working Stop button, timeout +
  smart-retry settings, and a local usage history. Your key is stored
  encrypted with the OS credential mechanism (Electron `safeStorage`).
- **Export Studio** — MP4 / MOV / WebM / GIF and PNG image sequences at
  480p–4K, 24–60 fps, with live progress, cancel and a **render queue**
  (snapshot jobs, rendered one at a time). Character animation,
  transitions, effects, text and the full audio mix are rendered in;
  success is shown only after the output is validated.
- **Subtitles** — import a SubRip `.srt` file as editable text clips at
  the exact cue times; export the text track back to `.srt`.
- **Performance dashboard** — measured preview FPS, project statistics
  and last-export details (Settings view), plus preview quality modes
  (Full / ½ / ¼) for weaker PCs.

Icons: the full UI icon set (51 PNGs) was custom-generated for this app in
`src/assets/icons/`.

## Honest limitations

- **Unsigned installers** — SmartScreen warning on first run (above).
- **Shape masks are preview-only** — the panel badges them as such;
  exports ignore masks.
- **Reverse is export-only** — a browser media element cannot play
  backwards, so the preview does not fake it; the export reverses for
  real.
- **Video chroma key** renders in exports; in the preview, chroma keying
  is live for stills/characters and labelled export-only for video.
- **Effect-track clips** are timeline markers — they do not composite in
  the preview or the export.
- **Character animation in exports is segmented** — keyframed motion is
  sampled in steps of at most 0.5 s (exact at segment midpoints), while
  the preview interpolates continuously.
- **Placeholder art is placeholder art** — when the AI Director (or a
  template) has no real background/character art, it inserts clearly
  labelled placeholder images for you to replace.
- **AI and TTS need your own keys** — NVIDIA cloud for AI; any
  OpenAI-compatible speech endpoint for TTS. Without them those features
  are blocked with an explanation, never simulated.
- **PixiJS preview stage** — character sprites render on a WebGL canvas;
  if WebGL or texture loading fails on a machine, the app automatically
  falls back to the DOM renderer (same picture, slightly slower).

## Quick start

1. Install and launch the app — a sample cartoon project opens so you
   can press Play and explore the timeline right away.
2. To make your own: **Templates → Village Friends** for a ready-made
   scene, or open **AI Director**, paste your NVIDIA API key in the
   NVIDIA panel (Test Connection first), type an idea, and walk the
   stages to **Build Timeline**.
3. Edit on the timeline, animate from the Animation panel, then
   **Export** (top bar) → choose format/quality → Start Export.

More detail: `docs/USER_GUIDE.md` · Problems: `docs/TROUBLESHOOTING.md` ·
Architecture: `docs/ARCHITECTURE.md` · Roadmap & phase history:
`docs/ROADMAP.md` · v1.0.0 criteria & evidence: `docs/FINAL_CRITERIA.md`.

## Development

```bash
npm install
npm run dev        # Electron app with Vite dev server
npm run dev:web    # browser preview only (export/secure storage need the desktop app)
npm test           # Vitest suite (timeline, store, AI, Director, export graph, …)
npm run build      # typecheck + build main & renderer into dist/
node scripts/verify-export.js          # real sample MP4 render + ffprobe check
node scripts/verify-export-phase10.js  # transition-after-concat + short-audio regressions
node scripts/verify-export-sequence.js # PNG image-sequence render (30 frames for 1 s @30 fps)
npm run dist:win   # Windows only: NSIS installer + portable exe into release/
```
