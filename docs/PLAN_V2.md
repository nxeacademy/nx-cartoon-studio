# NX Cartoon Studio — V2 Upgrade Plan ("Power Editor")

Boss's brief (2026-12-03, voice): make the editor far more powerful. AI Edit so strong
that the user records a voice and the studio builds everything clip-by-clip from it —
sound effects, transitions, effects, subtitles — A to Z. Subtitles resizable
(small ↔ big, full control). Character image in → background removed → animate and
use that character. Close-ups, background zoom, character zoom. Talking characters.
Total features, properly planned.

Rule carried over from v1: nothing fake. Every feature ships only when it works,
is tested, and passes two consecutive clean verification cycles. Per-phase EXE
releases continue (v1.1.0, v1.2.0, …).

---

## Workstream A — Voice-First AI Edit ("Voice Director") — the headline

The user records (or imports) ONE voiceover; the studio builds the whole cartoon
under it, clip by clip, everything editable afterwards.

1. **Voice in**: mic recording (Audio Studio path) or imported audio file.
2. **Transcription with word timings**: speech-to-text through a configurable
   provider — NVIDIA ASR model when present in the live `/models` list, else a
   Whisper-compatible endpoint the user configures (same adapter pattern as TTS).
   Honestly blocked when no ASR provider is configured; never fake a transcript.
3. **Auto scene split**: transcript split into scenes by sentence + pause gaps;
   each scene gets its own segment on the timeline, exactly under its words.
4. **Per-scene auto-build** (via the existing AI Director machinery + per-task
   models): background chosen/generated-placeholder per scene description,
   character(s) placed, an animation preset matched to the narration
   (talking/gesture/emotion), camera shot chosen (Workstream C).
5. **Sound design, automatic**: bundled local SFX library (see Workstream E)
   — the AI plan tags moments (door, footsteps, sparkle, pop, whoosh…) and the
   matching SFX clips land on the audio track at the right timestamps;
   background music auto-ducked under the voice (sidechain-style gain envelope
   computed from the voice's own waveform).
6. **Auto subtitles**: from the word timings, styled per Workstream B.
7. **Transitions + effects**: plan-level defaults (fade/dissolve between scenes,
   punch-in on emphasis words) applied as real transition/effect data.
8. **Always editable**: every generated piece is ordinary clips — nothing is
   flattened; any scene can be regenerated alone (Director rules) or hand-fixed.

## Workstream B — Subtitle Pro

1. **Full size control**: font-size slider + per-clip scale (tiny ↔ huge),
   plus line-height and letter spacing.
2. **Styles**: font family, text colour, outline width/colour, background box
   (none/solid/rounded), shadow; position presets (bottom/top/middle) + free
   drag position; alignment.
3. **Style presets**: Cartoon Pop, YouTube Clean, Cinematic, Bangla News —
   one click, then tweakable.
4. **Karaoke mode**: word-by-word highlight driven by word timings (from ASR or
   lip-sync timing data).
5. **Export parity**: subtitle burn-in moves from drawtext to an ASS (libass)
   track generated from the same style model, so size/outline/box/position in
   the export match the preview. SRT import/export keeps working; subtitles
   also exportable as a sidecar .srt/.ass.

## Workstream C — Character Pipeline + Camera

1. **Background removal, two real engines**:
   - *Improved chroma* (offline, instant): spill suppression, edge feathering,
     garbage-matte rectangle — fixes the current fringe problem.
   - *AI cutout* (optional, cloud): segmentation via a configurable vision
     endpoint (same adapter honesty rules — blocked until configured, labelled).
2. **One-click "Make Character"**: cutout → profile created, anchor/scale
   defaults set, default expression + the rig fitted to the image's aspect;
   straight into the Animation panel.
3. **Virtual camera per scene** (the close-up/zoom system):
   - Shot presets: **Close-Up, Medium, Wide** — one click reframes the scene
     (background crop + character scale/position together).
   - **Camera keyframes**: zoom in/out and pan over time (Ken Burns),
     independent **background zoom** and **character zoom** channels.
   - Preview shows the camera frame live; **export bakes it** (crop/scale/
     overlay expressions in the FFmpeg graph) — pixel-proof required like
     Phase 9 (frame at t1 vs t2 must show the zoom actually happening).

## Workstream D — Animation: talking & alive

1. **Talking from the real voice**: lip-sync driven by the recorded audio —
   viseme timing from the transcript (Workstream A) refined by the audio's
   amplitude envelope; mouth opens with loudness, closes in pauses.
2. **Alive while talking**: automatic idle motion — blinking (exists), subtle
   head bob/sway, gesture presets auto-inserted at sentence starts
   (throttled, editable, removable).
3. **Emotion presets pack**: +10 presets (excited talk, sad talk, angry point,
   laugh, cry, surprised jump, thinking, sleepy, proud, scared) — sampled and
   audited like Phase 5.
4. **Motion paths**: draw a path in the preview; the character follows it with
   keyframes generated from the path (walk preset auto-applied while moving).

## Workstream E — Editor power features

1. **Bundled SFX + music library**: locally generated, licence-clean SFX
   (≥40: whoosh, pop, sparkle, footsteps, door, rain, birds, cartoon boing…)
   and ≥8 loopable music beds, in a searchable panel; drag to timeline.
2. **Auto-ducking** for any music track under any voice track (toggle per
   project), computed gain envelope, export-parity via volume expressions.
3. **Markers & chapter points** on the timeline ruler (M key), jump-to-marker,
   exported as chapter metadata where the format supports it.
4. **One-click "Enhance plan"**: AI reviews the built timeline and proposes
   missing pieces (a scene with no SFX, a subtitle overflow, a silent gap) —
   proposals only; nothing changes without the user's click.

## Workstream F — Fix & Polish FIRST (Boss's corrections, 2026-12-03)

> **STATUS (2026-12-03): COMPLETE — shipped as Phase 11 / v1.1.0.**
> Every item below is implemented and gated on the new Electron-real
> rule: drag & drop rebuilt on `webUtils.getPathForFile`, lip-sync on a
> separate facial channel with mouth overlays (preview + export bake),
> blink as visible eyelid overlays, the no-silent-no-op rule across the
> Animation surface, the character-movement fixes (D1–D3), the welcome
> redesign and the media-library polish. Full buglog with root causes
> and proofs: `docs/ROADMAP.md`, Phase 11 section. Known residue: the
> export facial bake samples per ≤0.5 s segment (same class as the
> character bake), so a very short blink exports softer than the
> preview shows it.

Boss tested v1.0.0 and does not accept the current polish level ("আমি বাগ পছন্দ
করি না"). These fixes come BEFORE any new feature phase:

1. **Welcome screen redesign**: recent projects shown properly — real project
   cards with thumbnail, name, last-opened time, duration; hover actions
   (Open / Rename / Remove from list); a clean hero + "New Project" /
   template row. The current screen shows recents weakly and looks plain —
   full UI rebuild to the reference standard.
2. **Media Library polish**: today music/media items all look "average" and
   samey. Proper media cards: image/video thumbnails (exist), **audio items
   get a waveform thumbnail + duration + type badge**, category filter chips
   (All / Video / Image / Audio / Characters), sort, search, hover preview
   play for audio, selected-state clarity.
3. **Surrounding controls polish**: the panels and controls around the media
   area (toolbars, property controls, sliders) get the same design pass —
   consistent spacing, states, and labels; nothing half-styled.
4. **Character movement bug hunt**: Boss sees bugs when characters move.
   Dedicated driven pass over every movement path — preview drag, transform
   sliders, keyframe playback (DOM + Pixi), preset playback, onion skin,
   export bake — reproduce, log, and fix every glitch found (jumps, drift,
   wrong pivot, stale frames). Each fix gets a regression test; the pass
   closes only with the two-clean-cycle rule.
5. **Lip-sync that is actually VISIBLE** (Boss: "lip syncটা মোটামুটি হচ্ছে না"):
   root cause — visemes are computed and stored, but a flat character PNG has
   no mouth to move, so on screen nothing visibly syncs. Real fix:
   **mouth-overlay system** — a set of drawn mouth shapes (the 11 visemes) is
   composited on the character's face at a user-positionable mouth anchor
   (drag it onto the face once; saved per character), switching shape per
   viseme during preview playback AND in the export bake. Anchor auto-suggested
   from the rig's head position. Lip-sync panel gains a live mouth preview so
   the user sees the sync before exporting. Amplitude mode also drives the
   overlay. This makes lip-sync a visible, verifiable feature instead of data.
   Boss's exact symptoms to kill: Apply pressed → *no response at all*; the
   animation chart/stick preview *jumps* when lip-sync is applied (viseme data
   is landing in the pose channel and corrupting it) while the character
   itself shows nothing. Fixes: visemes go to a **separate facial channel**
   that can never overwrite pose keyframes; applying lip-sync targets the
   actually-selected clip and immediately shows the mouth moving in the
   preview; the chart preview renders the facial channel as mouth state,
   not as body pose (no jumping).
6. **Apply-path audit + NO SILENT NO-OPS (app-wide rule)**: Boss applied auto
   eye-blink and got *no response*; same class as the lip-sync Apply. Every
   Apply/Generate button in the Animation Studio (presets, blink, lip-sync,
   expressions) gets traced end-to-end — button → store write → preview
   render — and must produce an **immediate visible change** on the selected
   character plus a plain confirmation of what changed ("Blink added: 14
   keyframes on clip 'Rafi — talking'"). If an action cannot run (no clip
   selected, wrong track), the UI must say why — never silence. Blink becomes
   visible the same way as the mouth: **eyelid overlays at per-character eye
   anchors** (same anchor system), closing/opening on the flat art in preview
   and in the export bake. A driven QA script clicks every Apply in the
   studio and asserts a visible state change for each — a silent no-op fails
   the build.
7. **Drag & drop rebuilt + ELECTRON-REAL verification gate** (Boss, 2026-12-03:
   "ড্র্যাগ এন্ড ড্রপ কাজ করতেছে না — character বলো যাই বলো, কোন কিছুই কাজ
   করতেছে না"): on Boss's Windows PC, drag & drop fails across the app while
   it passed our Linux/web-shim QA — the same environment-gap class as the
   v0.4.0 Windows export bug. Two-part fix:
   - *Every drag path audited and driven*: OS file drop → media import (in
     modern Electron `File.path` is gone — dropped files must be resolved via
     `webUtils.getPathForFile()`; if the code still reads `.path`, import by
     drop is dead in the packaged app while looking fine in a browser),
     media → timeline drag, character drag in preview (DOM and Pixi
     hit-areas), clip drag/trim on the timeline, character → timeline drop.
     Each path gets a driven test that asserts the drop actually landed
     (asset imported / clip created / character moved), not just that events
     fired.
   - *The gate changes permanently*: from Phase 11 on, no feature counts as
     verified until it ALSO passes in a **real Electron run** (headless
     Electron under Xvfb on the packaged/dir build), in addition to the web
     build. The two-clean-cycle rule applies to the Electron run. This closes
     the "worked in our tests, broken on Boss's PC" class for good.

## Phasing & releases

| Phase | Contents | Release |
|---|---|---|
| 11 | **Fix & Polish First (F)** — welcome screen, media library, controls polish, character-movement bug hunt, visible lip-sync (mouth overlay) | v1.1.0 |
| 12 | Subtitle Pro (B) + Camera system (C3) | v1.2.0 |
| 13 | Character pipeline (C1–C2) + Talking animation (D1–D2) | v1.3.0 |
| 14 | Voice Director (A) + SFX/music library + auto-ducking (E1–E2) | v1.4.0 |
| 15 | Emotion pack + motion paths (D3–D4) + markers + Enhance plan (E3–E4) | v1.5.0 |
| 16 | Full regression vs this plan + docs + golden path #2 (voice → cartoon) | v2.0.0 |

## Golden path #2 (v2.0.0 proof)

Record/import a 30-second voiceover → Voice Director builds scenes, characters,
talking animation, SFX, music with ducking, styled subtitles, transitions →
hand-tweak one subtitle size + one camera close-up → export MP4 → frames at
three timestamps prove: character talking over the right background, subtitle
style/size as set, close-up framing applied.
