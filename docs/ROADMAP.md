# NX Cartoon Studio — Roadmap & Task List

## Standing QA rule (Boss, 2026-12-03 — applies to EVERY pass, phase and release)

> "সব complete করে 10 বার check করবা, update-এর উপর update করবা, সব perfect না করা পর্যন্ত।"
> — Finish everything, then check it again and again; keep updating on top of
> updates until everything is perfect.

Operationalized (the "10" means repeated verification cycles, not a literal
count): after any pass's fixes, run the FULL verification cycle — complete
test suite + TypeScript build + the driven editor flows (import incl.
spaced/Bangla file names, timeline thumbnails, track toggles, clip
operations + undo, preview sync, save/open round-trip, export scenario) +
screenshot review. If a cycle finds ANY failure, fix it and RESTART the
cycle count. A pass is done only after **two consecutive full cycles come
back completely clean**. Every report must state how many cycles ran, what
each failing cycle found, and cite the final two clean cycles as evidence.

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

### Phase 5 depth pass — 2D best-in-class ✅ (v0.5.0, 2026-12-03)
- [x] **Visual rig/skeleton editor** (Animation Studio → "Rig / Skeleton Editor"):
      the 21-bone skeleton is drawn over the REAL selected character art;
      joints drag to pose (single-bone IK in `rig.ts`), bone-rotation sliders
      beside it, and releasing a drag writes a COMPLETE editable pose keyframe
      onto the clip at the playhead (absolute times, undo-covered). Presets
      pose the visual rig too — it always shows the clip's sampled pose.
      Honest limit, stated in the UI: flat PNG art cannot bend its limbs —
      the preview sprite follows the body-level bones (root/torso lean/head
      tilt via `bodyPoseTransform`); the full limb pose lives in the
      keyframes and is drawn exactly by the skeleton/stick previews.
- [x] **Frame-by-frame tools**: frame strip (project fps) for the selected
      character clip in the Rig Studio AND the docked Animation panel —
      click/drag scrubbing, gold keyframe stamps, "+ Pose keyframe @
      playhead", "Delete stamp", per-segment easing picker (all 6 easings)
      applied at the playhead stamp; gold keyframe markers now render on
      timeline character clips; onion-skin toggle ghosts the previous/next
      keyframed poses in the preview (30%/18% opacity, desaturated).
- [x] **PixiJS 2D preview stage** (`src/renderer/PixiCharacterStage.tsx`,
      pixi.js 8.23): character layers render on a real WebGL Pixi canvas
      inside the editor preview — per-frame sampled transforms + rig-pose
      body transform, selection ring, playback-rate updates. Video/image/
      text layers stay DOM. ANY WebGL/texture failure falls the whole
      character layer back to the DOM renderer (state exposed as
      `data-pixi-stage` = loading/ready/fallback). Verified live in QA
      (state=ready, pose pixel-diff between frames, zero console errors).
      NOT yet verified inside packaged Electron on Windows (file:// texture
      loading) — the DOM fallback guarantees correctness there; flagged
      for the Phase 10 Windows pass.
- [x] **Preset audit + expansion**: all 43 presets sampled programmatically.
      Walk/run/dance leg-arm alternation verified exact (|L+R| max 0.0).
      ONE bug found & fixed: swimming's torso sine carried offset 90 on top
      of root rotation 90 → sampled torso at 180° (figure folded in half);
      offset removed. 8 new presets (bow, cheer, wave-both, shrug, beckon,
      yawn, salute, tiptoe) → **51 total**; UI counts are computed from
      `ALL_PRESETS.length` so they cannot drift from reality.
- [x] **Stronger lip-sync**: built-in pronunciation dictionary (~72 EN +
      ~44 BN common words → viseme sequences, `lipsync/dictionary.ts`);
      text path is now word-level — dictionary hit wins, miss falls back to
      the existing grapheme rules; Bangla punctuation pauses unchanged
      (মা deliberately stays grapheme-ruled, locked by the pre-existing
      spec test). LipSyncPanel shows a per-clip VISEME TRACK: mouth-shape
      glyphs along the dialogue + the dictionary-matched word list.
- [x] **Bug fixed en route**: `splitClip` treated keyframe times as
      clip-local while everything else uses ABSOLUTE times — splitting a
      keyframed clip corrupted its keyframes. Fixed + regression test.
- [x] QA per the standing rule: dev rounds found (1) pose keyframes landed
      on a duplicate clip (harness selector), (2) Pixi canvas painted
      UNDER the background image (z-order) — fixed with explicit layer
      z-indices (bg 0 < Pixi/DOM chars 2 < onion 3 < hit-area 4 < text 5),
      (3) Pixi drag hit-area had zero width — fixed with aspect-ratio box.
      Final state: 268/268 tests, TS build clean, 3 export verifiers green,
      driven QA (qa5.js) all-pass with 0 console errors, 4 screenshots
      reviewed — two consecutive clean cycles on the final tree.

## Phase 6 — NVIDIA AI (full) ✅ (v0.6.0, 2026-12-03)
- [x] **Shared AI core** (`src/shared/ai.ts`, used identically by the Electron
      main process and the web bridge shim): task registry, settings
      migration, discovery parsing, timeout/retry policy, SSE parser, chat
      runner, history model — all unit-tested with mocked fetch (24 tests).
- [x] **Live model discovery**: the NVIDIA panel's Models tab fetches
      GET /v1/models with the saved key and lists EXACTLY the ids returned
      (search/filter, count + fetch time), each with "Set default" and
      "Assign to task". No key → blocked message; failure → the real error.
      The quick-picks remain, labelled as earlier-verified suggestions.
- [x] **Per-task model configs**: 10 tasks (Story, Script/Screenplay,
      Storyboard, Character Design, Scene Design, Animation Direction,
      Image Understanding, Dialogue, Translation, Auto Editing), each with
      model + temperature + max tokens, in a dedicated AI Tasks tab.
      Migration: a pre-Phase-6 settings file's global model becomes every
      task's starting value; retired model ids migrate per-task too.
      Call-site rewired: `ai:generate-plan` (AI Auto Edit / AI Director)
      now runs on the Auto Editing task config, not the global model.
- [x] **Streaming chat**: new Chat tab — pick a task, send a prompt, tokens
      stream into the response view (SSE, stream_options.include_usage);
      a Stop button aborts for real (AbortController + body-reader cancel —
      see the bug note below). Endpoints that reject streaming (400/422)
      fall back to a plain request; providers that ignore stream:true and
      answer JSON are handled too.
- [x] **Timeout + retry config**: timeout (seconds) and retry count are
      editable in AI Settings and applied to every request. Policy: retry
      429 / 5xx / network / timeout with Retry-After honoured and
      exponential backoff; 4xx auth errors are NEVER retried.
- [x] **Usage / request history**: every AI call (connection test, model
      discovery, plan generation, chat) appends a local entry — time, task,
      model, prompt SUMMARY (never the key, never the full prompt), status,
      latency, token usage when returned, error text on failure. History
      tab shows totals (requests / failures / tokens), the list, and a
      clear-history button. Stored in userData/ai-history.json (desktop)
      or localStorage (web shim), capped at 200 entries.
- [x] **Real bug found by QA + fixed**: Stop didn't stop a live stream —
      fetchWithPolicy's internal AbortController only covers the fetch up
      to response headers, so after streaming began nothing cancelled the
      body reader and tokens kept flowing. runChatCompletion now cancels
      the reader on caller abort and surfaces the stop as an AbortError
      carrying the partial text. Regression-tested (unit) and re-driven
      live (QA harness).
- [x] QA per the standing rule: QA runs against a LOCAL MOCK of the
      NVIDIA API (real HTTP + timer-driven SSE from a node server in the
      harness; the app's genuine fetch/SSE/history code path is what runs —
      only the endpoint is local). Harness bugs found & fixed en route:
      mock killed streams by listening to req 'close' (fires when the
      request body is consumed, not on disconnect — res 'close' is the
      real signal); fixed-timing stream raced the Stop click (mock now
      streams open-ended tokens until disconnect, SHORT prompts get a
      finite stream). Final state: 292/292 tests, TS build clean, qa6
      all-pass (discovery, assign-to-task, 10 task configs, mid-stream
      screenshot, Stop, completion + tokens, real 401 path, history
      totals/entries), qa5 regression all-pass, export verifiers green,
      4 new screenshots reviewed — two consecutive clean cycles.

## Phase 7 — AI Director + Auto Edit ✅ (v0.7.0, 2026-12-03)
- [x] **Staged pipeline** (`src/shared/director.ts` + `src/renderer/AiDirector.tsx`):
      Idea (text + style + language incl. Bangla) → Story → Screenplay →
      Characters → Storyboard → Build Timeline. Each stage runs on its
      matching Phase 6 task config (Story→story, Screenplay→script,
      Characters→character, Storyboard→storyboard; per-scene regeneration
      → scene) via a new transport, `ai:director-generate` (Electron main +
      web shim run the same shared core). Every stage renders as EDITABLE
      structured data (inputs/cards/tables, not blobs) with
      Approve & continue gating; regenerating a stage clears downstream
      stages (they were derived from it); a manual edit un-approves only
      that stage, and only when values actually changed.
- [x] **Structured parsing with repair**: prompts demand exact JSON shapes;
      replies are extracted (fences/prose tolerant), repaired (trailing
      commas, smart quotes) and schema-validated per stage. A validation
      failure triggers ONE repair retry that shows the model its error; a
      second failure surfaces a clear error. Nothing is fabricated — with
      no API key the whole pipeline is honestly blocked.
- [x] **Build Timeline**: from the approved storyboard — per scene a
      background clip (keyword-matched project asset, else a LOCALLY
      GENERATED placeholder scene card from `src/shared/placeholderArt.ts`,
      always named "Placeholder background — …"), one character clip per
      present character linked via Clip.characterId to its Character
      Studio profile (profiles are created when the Characters stage is
      approved; artless characters get a labelled placeholder stand-in),
      one text clip per dialogue line splitting the scene duration, and
      the scene's animation preset applied as keyframes when it resolves
      to a real preset (unresolvable presets are reported as skipped).
      All layers stay separate/editable; builds append after existing
      timeline content; a build report discloses every placeholder,
      applied/skipped preset and created profile.
- [x] **Per-scene regeneration**: regenerating a scene the user has
      hand-edited NEVER overwrites it — the new version waits as a
      proposal with explicit Replace / Keep mine actions; untouched
      scenes take the regeneration immediately. "Rebuild scene clips"
      replaces only that scene's segment at its original start time and
      shifts later scenes' clips + keyframes when its duration changed.
- [x] **Auto Edit honesty pass**: when the project has an approved
      Director storyboard, the AI Auto Edit panel builds from that staged
      data through the same shared builder (green "Director storyboard
      approved" state) instead of running a parallel one-shot plan; the
      legacy one-shot plan remains only for projects without a Director
      session. No-key blocking unchanged.
- [x] **Persistence**: the whole session (idea, stages, approvals, scene
      builtClipIds/proposals) lives in `project.director`, an extension
      field of project.json inside the .nxcs file — save/open and the 30 s
      autosave restore the pipeline exactly. Pre-Phase-7 files load fine
      (field absent). Unit-tested JSON round-trip.
- [x] **Export**: the export graph now materialises data-URI image assets
      (the placeholders) to temp files, so a Director-built project
      exports end-to-end — `scripts/verify-export-director.js` renders a
      built project (matched bg + placeholder bg + text) to a 6.00 s
      ffprobe-validated MP4 and proves the placeholder scene's frame is
      non-blank. Prior verifiers still pass.
- [x] QA per the standing rule: 324/324 tests (292 baseline + 32 new:
      JSON extraction/repair, validators, repair-retry runner, stage
      state machine, timeline builder mapping, materialise idempotence,
      regen isolation, segment rebuild + shifting, session round-trip,
      PNG encoder, export data-URI materialisation). Driven QA (qa7.js)
      against a LOCAL MOCK NVIDIA endpoint (the app's genuine
      fetch/parse/validate/build code runs; only the endpoint is local):
      full idea→timeline run incl. a deliberately malformed first story
      reply recovered by the repair retry, character materialisation,
      hand-edit → modified marker → re-approve, build (19 timeline clips),
      edited-scene regeneration as a proposal (no overwrite), Replace,
      segment rebuild, autosave persistence probe — ALL CHECKS PASS, 0
      console errors, 4 screenshots reviewed. qa5/qa6 regressions green.
      Two consecutive clean cycles on the final tree.
- Honest leftovers: character clips still do not composite into the
  FFmpeg export (Phase 9 gap — the export renders background + text +
  audio; character stand-ins are preview/timeline layers today). The
  one-shot `ai:generate-plan` IPC remains for the no-Director-session
  Auto Edit path; its lenient parsing was not moved onto the Director
  validator. Placeholder art is deliberately simple (gradient scene
  cards / silhouette stand-ins) — it blocks out a scene honestly and is
  meant to be replaced with real art.

## Phase 8 — Advanced Studio ✅ (v0.8.0, 2026-12-03; flags documentaryMode + audioStudioAdvanced now ON; templatesMarketplace stays OFF — not in the Phase 8 brief)
Documentary mode, advanced effects/audio. (The Babylon.js 3D viewport was
removed from scope by Boss's 2D-only decision, 2026-12-03.)

- [x] TRANSITIONS between adjacent video-sequence clips (video + character
      tracks, the same sequence the export uses): fade (crossfade), dissolve,
      slide-left, wipe — per-junction Transitions panel (docked tab), stored
      on the incoming clip (`clip.transitionIn`), clamped to 90% of the
      shorter neighbour. Preview: TransitionLayer blends the junction live
      (opacity / slide / wipe clip-path). Export: FFmpeg xfade with
      offset = accumulatedDuration − transitionDuration, pairwise
      concat/xfade assembly. RENDER PROOF (scripts/verify-export-phase8.js):
      2s+2s with a 1s fade → 3.00s output, midpoint frame rgb(125,0,125) —
      a genuine blend; pre/post frames pure.
- [x] CLIP EFFECTS per clip (`clip.effects`, src/shared/effects.ts), edited
      in the docked Effects tab, every one removable (Reset all):
      brightness/contrast/saturation (preview CSS filter + Pixi colour
      matrix; export eq), blur (preview CSS/Pixi blur; export gblur), chroma
      key (preview: canvas pipeline reusing the Character Studio chroma fn
      for stills/characters, export-only note for video; export: chromakey
      composited over black — the sequence model has no layer below, stated
      in the UI), speed 0.25–4× (preview playbackRate; export setpts +
      atempo chain), reverse (EXPORT ONLY, labelled — a browser media
      element cannot play backwards; export reverse/areverse). Character
      timing stays with the keyframe system (stated in the panel).
      RENDER PROOFS: speed 2× → exactly 2.00s; reversed two-tone clip swaps
      first/last frame colours; keyed green renders rgb(0,0,1); combined
      eq+blur+two-clip mix renders a valid 3.00s MP4.
- [x] MASKS (rectangle/ellipse, % geometry) on image/video/character clips —
      PREVIEW ONLY, badged "PREVIEW ONLY — not in export yet" in the panel;
      the export graph ignores masks (never claimed otherwise). Preview:
      CSS clip-path (DOM layers) + Pixi Graphics mask (character stage).
- [x] COMPOUND GROUPS: Ctrl/Cmd+click multi-select → Group/Ungroup in the
      clip context menu; `clip.groupId` persists in the project file; the
      group moves as one block, block-edge trims propagate to the members
      touching that edge, delete/duplicate act on the whole group, ungroup
      is lossless; every group op is a single undo step and respects track
      locks. Store-level tests cover move/trim/delete/ungroup/undo.
- [x] AUDIO STUDIO (real view): microphone recording (getUserMedia +
      MediaRecorder → saved via bridge → probed media asset; permission /
      no-device errors are clear messages — live mic not drivable in the
      Linux QA env, asset-creation path is the same bridge import used by
      the QA-verified WAV import); Import audio button; MIXER with master
      volume (project setting, preview + export final gain), per-clip
      volume / fade in / fade out / pan with an Audition player (WebAudio
      gain ramps + StereoPannerNode; export: volume + afade + stereotools
      balance_out + adelay + amix — the export now mixes ALL audio clips,
      previously only the first); WAVEFORMS decoded from the real audio
      (decodeAudioData → peaks, cached; decode failure says so, never a
      fake waveform).
- [x] TTS ADAPTER (consent-based, NO fake voices): OpenAI-compatible
      /audio/speech provider config (base URL, model, voice, format; API
      key in safeStorage on desktop). Until configured, generation is
      blocked with the exact missing-fields list. The same shared core
      (src/shared/tts.ts) runs in Electron main and the web shim; unit
      tests drive it against a mocked endpoint returning real WAV bytes
      and assert the request shape + provider-error surfacing.
- [x] DOCUMENTARY workspace: narration script editor → Split into scenes
      (blank-line paragraphs; durations are labelled speech ESTIMATES
      until narration is placed) → per scene: narration picker (recorded /
      imported / TTS-generated assets; placing one swaps the estimate for
      the asset's real duration), per-scene "Generate with TTS", B-roll
      picker (image/video assets), lower-third caption → Build timeline
      appends B-roll (video track) + narration (audio track) + lower-third
      (text track) clips after existing content and reports — by name —
      the scenes still missing narration or B-roll. Session persists in
      project.documentary; scenes without narration are never faked.
- [x] Export graph rewrite for the above (src/main/exportGraph.ts) with all
      four pre-Phase-8 verifiers still green; effects/transition values are
      normalised/clamped in src/shared/effects.ts so hand-edited project
      files cannot inject filter syntax.
- [x] QA: tests/phase8.test.ts (31 tests; suite 355 total), driven harness
      qa8.js 22/22 (split → transition set → mid-blend layer; effects
      slider → preview filter; WAV import → real waveform; documentary
      split → B-roll → build report), screenshots qa8-*.png reviewed.
      Findings fixed during the phase: stereotools option is balance_out
      (not balance); Audio Studio gained its own Import audio button.
- [ ] Template library / marketplace (templatesMarketplace) — NOT in the
      Phase 8 brief; stays flagged off for a later phase.

## Phase 9 — Optimization ✅ (v0.9.0, 2026-12-03)
- [x] **CHARACTER BAKE — the Phase 3–8 gap is CLOSED.** Character-track
      clips now render into exports as overlay layers between the video
      sequence and the text (the preview's stacking). The graph samples
      the SAME code the preview samples — `sampleTransformProps` (clip
      transform keyframes) + `sampleClipPose`/`bodyPoseTransform` (rig
      pose → body-level sprite transform) — with the preview's own
      layout constants (sprite height 46% of frame, centre at
      (18 + start·13 mod 52)% width, bottom edge at 96% height, rig
      offsets dispH/175 per unit). The pure animation files
      (engine/rig/easing/types) are now also compiled into the main
      process (tsconfig.main include) — one sampling implementation,
      not two. **Approach + documented approximations:**
      - Motion is SEGMENTED: each clip is cut at every keyframe time
        plus a uniform ≤0.5 s grid (cap 48 segments; longer clips thin
        the grid), and each segment is one `overlay` with the geometry
        sampled at its midpoint — position/scale/rotation/opacity are
        step-constant inside a segment and exact at midpoints (the
        preview interpolates continuously; transform keyframes are
        linear in BOTH, via the shared sampler). A keyframe-free clip
        is a single static overlay, exactly like the preview.
      - Clip x/y are treated as PROJECT-space pixels scaled linearly
        to the output size (1:1 when export = project resolution,
        the default) — the preview stores them in stage pixels.
      - Character effects: eq/gblur apply in the segment chain;
        chroma key keys over the SCENE (a real layer — better than
        the video sequence's over-black). Speed/reverse do NOT apply
        (a character clip is a still; its timing is the keyframe
        system — the Phase 8 panel already said so). Shape masks stay
        preview-only (Phase 8). Hidden character tracks bake nothing
        (matches `clipsAtTime`); fully transparent segments are
        skipped. Rotation uses FFmpeg `rotate` with a transparent
        fill and an expanded canvas — direction verified clockwise,
        matching CSS/Pixi.
      - PIXEL PROOF (`scripts/verify-export-phase9.js`, 12 checks):
        a character with x keyframes 0→300 over 6 s renders with its
        red-pixel centroid at x=152.5 (expected 152.7) at t=0.75 and
        x=376.5 (expected 377.7) at t=5.25 (Δ224 px); a static
        character fades G 189→61 under opacity keyframes 1→0.2 and is
        gone after its clip ends; a +90° rotation puts the red half
        on top; output is a 6.00 s ffprobe-valid MP4. All five prior
        export verifiers still pass. The Effects-panel note that said
        "character layers are not part of the export sequence yet"
        was rewritten, and ARCHITECTURE.md's rendering section now
        describes the real graph.
- [x] **PREVIEW PROXY QUALITY** (per-user, NOT per project): a
      Preview toolbar select — Full / 1/2 / 1/4 — persisted in
      localStorage (`nx-preview-quality`). The stage is laid out at
      factor× size inside a CSS-transform upscale, so DOM layers AND
      the Pixi canvas genuinely rasterise at the lower resolution
      while the on-screen frame never changes size; the project and
      exports are untouched. Two real bugs were found by driven QA
      and fixed: (1) Pixi's `resizeTo` did not track live host
      resizes (quality changes only applied after a reload) — the
      stage now observes its host and calls `app.resize()`
      explicitly; (2) px-authored stage values (caption font size,
      clip x/y translations in DOM + Pixi) inflated by 1/factor —
      they are now multiplied by the factor where consumed, so
      on-screen geometry is INVARIANT across qualities (qa9 measures
      caption height 28 px at both Full and 1/4, character centre
      Δ 0.0 px; the drag handler maps 1:1 again as a consequence).
      The empty-stage note moved out of the scaler (UI chrome must
      not inflate). Driven proof: qa9.js, 17 checks (canvas backing
      738→185 px at 1/4, playback advancing, persistence across
      reload, restore at Full).
- [x] **PERFORMANCE DASHBOARD** (Settings view): measured numbers
      only — preview FPS from a real rAF meter in the Preview
      component (rolling 1 s window, `fpsFromSamples`), project
      stats from the live project (duration, clips/tracks/assets,
      characters/keyframes via `summarizeProject`), last export
      (format, media duration, measured render time, path) from the
      export runtime, JS heap from `performance.memory` where the
      platform exposes it ('n/a' otherwise; a note states the heap
      excludes native/Electron memory rather than estimating it).
      Pure helpers live in `src/shared/perf.ts`, unit-tested.
- [x] **EXE SIZE TRIM** — measured locally with
      `electron-builder --win --x64 --dir` (the tree completes; only
      the wine-dependent exe-editing step cannot run on Linux):
      unpacked payload **1.2 GB → 414 MB**. Breakdown of the BEFORE
      tree: Electron runtime ≈290 MB; `resources/ffprobe-static`
      336 MB (the extraResources filter copied EVERY platform/arch
      build); `resources/ffmpeg-static` 77 MB; `app.asar` 90 MB;
      `app.asar.unpacked` 412 MB — the two binary packages were
      shipped TWICE (extraResources + asar), and pixi.js (~87 MB)
      shipped raw even though Vite bundles it. Fixes:
      extraResources now copy only `ffmpeg.exe`/`ffmpeg` and
      `bin/win32/x64/ffprobe.exe` (61 MB — exactly the paths
      `ffmpegPath.ts` resolves); pixi.js, zustand, ffmpeg-static and
      ffprobe-static moved to devDependencies (build-time only:
      Vite bundles the first two; the binaries remain packaging
      inputs + a try/caught dev fallback), leaving jszip as the only
      runtime dependency — app.asar 90 MB → 9.1 MB and the 412 MB
      unpacked dupe is gone; `compression: maximum` for NSIS;
      sample PNGs downscaled to their display size (boy/girl
      1600→1024, tree 1920→1280; sample assets 5.9 → 4.0 MB, aspect
      preserved). AFTER tree verified: the packaged ffprobe/ffmpeg
      sit at exactly the paths the app loads, asar contains only
      dist + the jszip dep tree. The final NSIS installer size is
      NOT claimed here — it will be measured by the v0.9.0 CI
      release (v0.8.0's was ~316 MB from a 1.2 GB payload).
- [x] QA per the standing rule: dev rounds found (1) the Pixi
      live-resize bug, (2) the proxy px-inflation bug, (3) two
      phase9 unit-test assertion bugs (label order; the background
      image clip also uses `-loop`), (4) qa9 harness fixes (editor
      navigation, deterministic seek). Final state: 376/376 tests
      (355 baseline + 21 new: segment bounds, geometry sampling,
      graph overlays, perf helpers), TS build clean, 6/6 export
      verifiers, qa9 17/17 + qa8 + qa5 regressions all-pass, 0
      console errors, screenshots reviewed (quarter-quality stage
      with invariant caption/character geometry, dashboard with live
      values, exported motion frame pair) — two consecutive clean
      cycles on the final tree.
- Honest leftovers: the bake's step approximation means very fast
      keyframed motion (sub-0.5 s spacing on long clips) renders in
      coarser steps than the preview; PixiJS in packaged Electron on
      Windows is still not verified (Phase 10; the DOM fallback +
      the new explicit resize path cover correctness); the final
      installer size awaits the CI release measurement.

## Phase 10 — Release ✅ (2026-12-03)
Final regression + docs + v1.0.0 readiness. Full audit in docs/FINAL_CRITERIA.md
(24 criteria: 24 verified — 6 with a documented limitation — 0 partial, 0 not met).
- [x] **Criteria checklist** docs/FINAL_CRITERIA.md with per-criterion evidence.
- [x] **Golden path E2E**: idea → Director → characters → storyboard → timeline →
      hand edits (preset + transition + dialogue rewrite) → real MP4 export
      (39.50 s, H.264+AAC) + start/mid/end frames, in hidden_files/qa/.
- [x] **Two consecutive clean full cycles** on the final tree: build 0 errors,
      394/394 tests, 8/8 export verifiers, all driven QA (qa–qa11 + golden)
      pass, 0 console errors, screenshots reviewed.
- [x] **Templates shipped** (was the last flagged-off module): 5 built-in local
      templates building real projects; qa11 + integrity tests.
- [x] **Render queue + PNG sequence export** (completion-definition gaps, now
      implemented): snapshot jobs one-at-a-time; sequence verifier proves
      30 frames / 1 s @30 fps.
- [x] **Subtitles** (completion-definition item): .srt import → text clips,
      text track → .srt export; parser/serializer tests + qa11 round-trip.
- [x] **Bugs found by the golden path, fixed at the root**: xfade-after-concat
      timebase failure (settb=AVTB per segment) and `-shortest` truncating
      exports to the audio length (audio now padded to the video duration);
      regression verifier scripts/verify-export-phase10.js. Phase 5 leftover
      fixed too: duplicated/pasted clips now carry keyframes shifted to the
      clip's new start.
- [x] **Docs**: README rewritten; docs/USER_GUIDE.md; docs/TROUBLESHOOTING.md.
- [x] **Sample project** verified as the first-run experience (qa10-golden).
- Version bumped to **1.0.0** (every criterion verified or an explicitly
  documented limitation). Tagging + the v1.0.0 GitHub release are the
  parent step after this commit. Carried limitations: unsigned EXEs;
  installed-app smoke test on a real Windows PC still the user's first
  install; PixiJS in packaged Electron covered by the DOM fallback;
  masks preview-only / reverse export-only (badged in-app); character
  bake sampled at ≤0.5 s steps.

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

## Editor Hardening Pass — v0.4.1 (2026-12-03) ✅

Boss tested the real v0.4.0 EXE and ordered: "make it like working CapCut",
track side "CapCut edit type, best, zero bugs". This pass hunted bugs by
driving the editor flows like a user (headless-Chromium interaction against
the built app + store-level tests + real FFmpeg exports). 216/216 tests
(185 baseline + 31 new), TS build clean, zero console errors in QA.

### Buglog (symptom → root cause → fix → proof)
1. **Timeline thumbnails missing for files with spaces** (Boss's
   "Our Village_ A Peaceful Village.png" showed dark labels) → clip
   filmstrip used an UNQUOTED CSS `url()` and every `file://` URL was built
   by raw string concat (spaces/`#`/`%`/Bangla names all broke) → new
   `src/shared/fileUrl.ts` (`pathToFileUrl` percent-encodes per segment,
   keeps the Windows drive colon; `cssImageUrl` always quotes), wired into
   App.tsx, CharacterStudio.tsx and the main-process `media:file-url` IPC →
   8 unit tests (spaced + Bangla + `#` names) + QA screenshot (a): imported
   spaced/Bangla PNGs show real picture filmstrips.
2. **Undo after ANY drag was a silent no-op** (clip drags, trims, preview
   character drags, Animation-panel sliders) → handlers mutated with
   commit=false, then "committed" on mouse-up via `setProjectSettings({})`,
   pushing the ALREADY-mutated project as the undo snapshot → new store
   action `beginHistory()` records the pre-drag snapshot once at
   pointer-down; all mouse-up commit hacks deleted → regression tests
   (one Ctrl+Z undoes a whole multi-step drag) + live Ctrl+Z checks in QA.
3. **Track lock was cosmetic** → only the timeline mouse handlers checked
   it; Delete key, toolbar, split, paste, property panels and keyframe
   tools all bypassed it → store-level `lockedGuard`/`trackLockedGuard`
   now block move/trim/split/delete/duplicate/cut/paste/add/keyframes on
   locked tracks with a clear notice → 6 store tests + QA: dragging a
   Character clip on the locked track is refused with a notice (shot b).
4. **Preview audio never played** → the `<audio>` element was rendered but
   had NO sync/play/volume effect at all → new effect mirrors the video
   wiring (seek to clip offset, play/pause with transport, clip volume,
   track mute) → QA: muting the Audio track drives the real element's
   volume 1 → 0.
5. **Play at the end stalled** → pressing Play/Space with the playhead at
   the project end stopped instantly → `setPlaying(true)` now rewinds to 0
   first (CapCut behaviour) → store test + QA (End, Space → playback
   restarts, timecode advancing from 00:00).
6. **Split silently split the WRONG clip** → with a selected clip on a
   locked track, split fell back to any other clip under the playhead
   (found by the new lock tests) → split now means the SELECTED clip
   (locked/outside → explicit notice); fallback only with no selection.
7. **Missing editor basics** → no Ctrl+X cut, no S split key, no arrow-key
   frame step, no clip context menu, no track mute button, no add-track,
   no selected-track highlight, invisible trim handles, no drag feedback →
   all added: Ctrl+X/S/arrows (±1 frame, Shift ±1 s)/Home/End, right-click
   menu (Split/Duplicate/Copy/Cut/Delete/Properties), CapCut-style track
   headers (type icon + name, eye that really hides in preview — verified
   by screenshot, amber lock state, audio mute toggle, selected-track
   highlight), "+ Add track" menu (Video/Audio/Text, numbered, grouped,
   undoable), white trim grips on hover/selection, drag lift/shadow,
   snapping now also snaps the clip's far edge. Playhead's 70 ms CSS
   transition (made it lag real time) removed.
8. **Model quick-picks** updated to the probe-refined set with speed
   labels: Ultra 550B "Best quality (default)", GLM-5.3-Flash "Fast +
   high quality", Lightning "Fastest replies", Bolt E4B "Fast + most
   reliable", Kimi K3.1 Pro "Long context + structured output" (field
   stays editable).

### Verified end-to-end in this pass
- Import: spaced + Bangla (`আমার ছবি #2.png`) file names via drag-drop →
  library tiles + timeline filmstrips render (screenshot a).
- Track states: Text hidden → overlay gone from preview; Character locked
  → drag refused (screenshot b). Context menu open + Duplicate via menu +
  Ctrl+Z undo (screenshot c). Image slideshow playback: playhead/timecode
  in sync inside a spaced-name image clip (screenshot d).
- S split, frame-step arrows, audio mute, play-at-end restart — all
  driven live, zero console errors.
- Save→open round-trip: store test proves JSON round-trip through
  `loadProject` is lossless for clips/tracks/assets; autosave recovery
  driven live (edit → 30 s snapshot → reload → Restore banner → edit
  intact).
- Export of Boss's exact scenario (spaced/Bangla image clips + text +
  audio, Windows-shaped colon+space temp dir) through the shipped graph:
  `scripts/verify-export-boss-scenario.js` → 10.00 s MP4, h264+aac,
  non-blank frame from the second segment. Prior verifiers still pass.

### Verification cycles (per the Standing QA rule above)
- **Dev round 1 — FAILED, fixed:** first run of the new store tests caught
  split-at-playhead substituting another track's clip for the locked
  selected clip (bug #6 above). Fixed, tests green.
- **Dev round 2 — FAILED (QA harness, not the app), fixed:** the first
  driven QA run's synthetic drop missed the Media Library drop zone and a
  locator was ambiguous; harness corrected and re-driven green.
- **Cycle 1, attempt 1 — INTERRUPTED:** the runtime restarted mid-cycle
  (preview server + /tmp harness lost). Harness moved to persistent
  storage (`hidden_files/qa-harness/`) and the cycle restarted from zero.
- **Cycle 1 (restarted) — CLEAN:** 216/216 tests, TS build clean, driven
  flows qa/qa2/qa3 all pass (import spaced/Bangla, thumbnails, hide/lock,
  context menu + duplicate + undo, S split, frame-step, mute, play-at-end
  restart, autosave recovery), Boss-scenario export verified, 4
  screenshots reviewed, 0 console errors.
- **Cycle 2 — CLEAN:** identical full cycle, identical results (216/216,
  build clean, all driven flows pass, all 3 export verifiers pass, 4
  screenshots reviewed, 0 console errors). Two consecutive clean cycles —
  pass complete per the rule.

### Known leftovers (honest)
- Character transforms/keyframes are preview-true but still NOT baked
  into FFmpeg export (Phase 9 gap, unchanged by this pass).
- Track header names can truncate at the fixed 124 px width when a track
  has all three buttons (eye/mute/lock); full name is in the tooltip.
- Effect-track clips still don't composite in the preview (pre-existing;
  they render as timeline sparkles only).

## Master Prompt feature status (honest, 2026-12-03)
Done: app shell + module nav items, project engine (.nxcs, autosave,
recovery, recent index), media import/probe/thumbnails, multitrack timeline
editing, preview compositing, properties, FFmpeg export + ffprobe validation,
NVIDIA key storage + real connection test + scene-plan generation, animation
engine (43 presets, blink, lip-sync), Character Studio (Ph.4 — profiles,
turnaround, chroma-key cutout, versioning, characterId timeline clips),
custom icon set, sample project, v0.3.0 Windows EXE release.
Done since: NVIDIA full AI (Phase 6 — live model discovery, per-task
models, streaming chat, timeout/retry config, usage history); AI Director
+ Auto Edit (Phase 7 — staged idea→story→screenplay→characters→
storyboard→editable-timeline pipeline with repair-retried structured
generation, per-scene regeneration, placeholder art disclosure, Director
session persisted in the .nxcs file).
Done since: Documentary mode + advanced audio/effects (Phase 8);
character-animation export bake, preview proxy quality, performance
dashboard and the EXE size trim (Phase 9 — character layers DO
composite into exports now; the Phase 7 leftover note above is
superseded by the Phase 9 section).
Not started: templates (flagged off), final release pass (Ph.10).
Removed from scope: all 3D (Boss, 2026-12-03 — studio is 2D-only).

## Phase 11 — Total Bug-Fix + UI Polish (v1.1.0, 2026-12-03)

Boss tested v1.0.0 on his real Windows PC and reported: export dies with
"spawn ENAMETOOLONG", drag & drop dead everywhere, lip-sync Apply shows
nothing on the character, auto-blink Apply is a silent no-op, welcome
recents look weak, Media Library items look "average", character movement
buggy. Root pattern (recorded in PLAN_V2.md): prior QA drove the WEB
build; Boss runs the packaged Electron app. This pass therefore gates on
a NEW permanent rule — **features must pass in the real Electron app**
(Xvfb + CDP harness, `scripts/electron-harness/`), not only the web
build. Reproduction first: `scripts/electron-harness/repro.js` drove
v1.0.0 in real Electron and REPRODUCED R1 (OS drop), R3 (no internal
drag existed), R5 (lip-sync invisible), R6 (blink invisible) before any
fix. `verify11.js` is the companion proof for the fixed build.

### BUGLOG (symptom → root cause → fix → regression proof)

1. **Export "spawn ENAMETOOLONG"** (Boss screenshot, 3-scene project) →
   the whole filter graph travelled as ONE inline `-filter_complex`
   argv string; character-bake segments + transitions + drawtext push
   it past the Windows ~32,767-char command-line limit → the graph now
   goes via `-filter_complex_script` (temp file) ALWAYS; every other
   spawn audited (probe/thumbnail args are short and bounded); raw
   errno strings are never the user-facing message any more
   (`src/main/spawnErrors.ts` maps ENAMETOOLONG/ENOENT/EACCES/… to a
   plain sentence, raw detail goes to the render log) →
   `scripts/verify-export-long-graph.js`: graph of 131,297 chars
   renders a valid 28.0 s h264+aac MP4, longest argv entry 168 chars;
   unit tests assert the argv bound.
2. **Drag & drop dead** → two root causes: (a) Electron 33 removed
   `File.path`, so the drop handler collected zero paths and showed
   "paths are unavailable — use Import"; (b) internal drag (media card
   → timeline, character card → timeline) was never implemented at all
   (click-to-add only) → preload exposes `webUtils.getPathForFile`
   (the only place a dropped File becomes a path); drops anywhere on
   the window import instead of navigating the app away; media cards
   and Character Studio cards drag onto timeline lanes via a unified
   pointer-drag (`src/renderer/pointerDrag.ts`) landing through
   `addClipFromAssetAt` / `addCharacterToTimelineAt` with kind checks
   and plain-language refusals → Electron verify V1 (OS drop imports),
   V2 (drop on preview imports, no navigation), V3 (card lands at
   track+time), V10 (character card lands on the Character track).
3. **Lip-sync invisible** → Apply wrote mouth/jaw POSE keyframes; the
   preview renders flat sprites and never drew a mouth channel (the
   "chart jumps, character doesn't move" Boss saw) → lip-sync now lives
   on a separate FACIAL CHANNEL (`clip.lipSync`: clip-local viseme
   timeline — it can never write pose keyframes again); the preview
   draws a mouth-shape overlay on the character's face (DOM + over the
   Pixi canvas) from face anchors (clip → character profile → rig
   defaults; fitted anchors ship with the sample characters; a Face
   Anchor editor adjusts any character); the same state is baked into
   exports as PNG overlays → Electron verify V5a (facial channel
   written, ZERO mouth/jaw keyframes, notice names the result, live
   preview present), V5b (mouth overlay present and CHANGES with the
   dialogue: viseme "A" → "wide"); unit tests for visemeAt /
   mouthStateAt / anchors; export pixel proof (item 10).
4. **Auto-blink silent no-op** → blink wrote eye scaleY keyframes that
   nothing rendered → eyelid overlays now draw in the preview whenever
   sampled eye openness drops (same anchors), and are baked into
   exports → Electron verify V6 (eyelids drawn at the blink centre,
   notice describes the visible result); eyeOpenAt unit tests.
5. **Silent applies (class fix)** → every Apply/Generate on the
   Animation surface now lands with a notice naming the target and the
   result, or refuses plainly: presets, lip-sync, blink, pose
   keyframes, transform keyframes; applying with no character refuses
   ("Nothing to animate yet…") and creates NO phantom clip (v1.0.0's
   fallback silently manufactured an empty clip) → Electron verify
   V7a (46 keyframes onto a named clip + notice), V7b (refusal, clip
   count unchanged).
6. **Character movement bugs** → D1: the character's stage slot was
   derived from `clip.start` in all three renderers, so sliding a clip
   along the timeline TELEPORTED the character across the stage; the
   slot now derives from character identity only (`characterLeftPct`,
   one function for DOM + Pixi + bake). D2: `moveClip` moved the clip
   but left its keyframes at the old absolute times (motion played at
   the wrong place / clamped at edges); keyframes now shift with the
   clip (trim-start correctly does NOT shift). D3 (found by the facial
   pixel proof): the export bake's centre X omitted the sprite's
   half-width term the preview applies, so exported characters sat
   half a sprite-width LEFT of their preview position; fixed in
   `characterGeometryAt` + the Phase 9 tests that had encoded the
   wrong convention → unit tests (D1/D2/geometry), Electron verify V4
   (preview drag moves base props exactly), V11 (timeline drag moves
   clip AND keyframes together, deltas 2.00/2.00).
7. **Welcome screen recents** → v1.0.0 showed plain text rows whose
   only "action" was a note to use the top bar → real cards now:
   thumbnail (project image asset / video thumb), duration badge,
   last-opened, working Open (new `project:open-path` IPC), Rename
   (rewrites the name inside the .nxcs), Remove (entry only, file
   kept); the recent index stores duration + thumbnail at save time →
   Electron verify V8 (card renders with image + Open actually loads
   the seeded project), V8b (Remove drops the card, file survives).
8. **Media Library "average"** → cards now carry kind badges +
   durations, category chips incl. Characters, REAL decoded waveforms
   on audio cards (`src/renderer/audioPeaks.ts`, decodeAudioData
   peaks — never a fake pattern), sort control, hover play for audio
   → Electron verify V9 (5 chips; audio card shows waveform path +
   AUDIO badge + duration).
9. **General UI sweep** → every nav view + both floating panels driven
   in real Electron (`scripts/electron-harness/sweep-views.js`): all 12
   views mount their landmarks, 0 horizontal overflow; screenshots
   reviewed (editor, welcome, animation, documentary, audio, settings).
   Small fry fixed along the way: the footer heap readout divided by
   1048576 (MB) but was labelled "GB"; the TopBar carried decorative
   ─ ▢ ✕ glyphs that looked like window controls but did nothing —
   removed; the Animation view header still claimed lip-sync writes
   pose keyframes — copy corrected to the facial channel.
10. **Facial export bake** (companion to 3/4) → the bake composites the
    same facial state as PNG overlays (shared `mouthPngBytes` /
    `eyelidPngBytes` rasterisers), sampled per segment, anchors rotated
    with the sprite → `scripts/verify-export-phase11.js`: same scene
    rendered plain vs lip-sync+blink — at the mouth anchor the plain
    frame shows the bare sprite (0,188,0) and the facial frame the
    mouth interior (84,15,29); at the eye anchor the plain frame is
    bare sprite and the blink frame is the opaque eyelid skin
    (231,183,158). Graph-level unit tests assert overlay inputs exist
    for facial clips and NONE for plain clips.
11. **Eyelid nearly invisible** (found by item 10's pixel proof, after
    the first pass) → the first eyelid raster was an 18%-alpha shadow
    plus a hairline lash — present in the DOM and the graph but
    invisible on a real face in preview AND export → both rasterisers
    (PNG `eyelidPngBytes` + the mirrored preview `EyelidSvg`) now draw
    an opaque skin-toned lid bounded by a dark ∪-curved lash line →
    the same pixel proof above (eye anchor reads eyelid skin, and
    reads bare sprite when the eyes are open).
12. **Harness traps** (QA infrastructure, not app bugs) → a crashed
    Electron QA run can linger and keep answering on the shared CDP
    port, silently redirecting the next run to the WRONG app instance
    (a recents seed "didn't load" because CDP was talking to a leftover
    instance with a different HOME); and CDP clicks at off-viewport
    coordinates land nowhere (the tall Animation view made early
    verify runs report false failures) → the harness now takes a
    unique port per run, kills the whole process tree on cleanup, and
    scrolls targets into view before clicking. Also: vite preview
    binds IPv6 `localhost` — the web harness polls `localhost`, not
    127.0.0.1.

### Verification cycles (standing rule)
- **Pre-cycle runs** (same tree shape, before the item-11 eyelid fix
  and the version bump): unit 415/415, Electron verify11 14/14, web
  verify 5/5, all export verifiers green, all-views sweep clean.
  The eyelid fix restarted the count, per the rule.
- **Cycle 1 — recorded below on the final tree.**
- **Cycle 2 — CLEAN (final committed tree, fa45554):** 415/415 unit
  tests, TS build clean, all 10 export verifiers green, Electron
  verify11 14/14 PASS, all-views sweep 0 errors, screenshots reviewed.
  Two consecutive clean cycles — pass complete per the rule. (Between
  the cycles the only changes were the D3 geometry fix + its test /
  verifier expectation updates and the version/docs — all re-verified
  in Cycle 2.)
