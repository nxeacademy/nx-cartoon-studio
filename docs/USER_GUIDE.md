# NX Cartoon Studio — User Guide

This guide covers the five main workflows. Everything described here is
real, working functionality in v1.0.0; where a feature has a genuine
limit, the app says so in its own UI and this guide repeats it.

---

## 1. Your first cartoon with the AI Director

The Director turns one idea into a finished, editable timeline in stages.
It needs an NVIDIA cloud API key (no NVIDIA GPU — it is a cloud API).

1. **Add your key.** Click **NVIDIA AI** (top bar) → paste your API key →
   **Save** → **Test Connection**. The test performs a real request to
   the API and reports the real result. The key is stored encrypted on
   this machine only (OS credential mechanism) and is never written into
   project files.
2. **Open AI Director** and type your idea (English or Bangla), pick a
   style and language, then step through the stages:
   - **Story** — title, logline, synopsis.
   - **Screenplay** — scenes with action and dialogue.
   - **Characters** — proposed characters; approving this stage creates
     real profiles in the Character Studio.
   - **Storyboard** — per scene: background, characters present, action,
     dialogue, duration, suggested animation preset.
   
   Every stage is **editable** — change any field before approving.
   **Approve & continue** unlocks the next stage. **Regenerate** re-runs
   one stage (downstream stages reset, since they were derived from it).
   If the model returns malformed output, the app asks it once to repair
   its answer; if that fails too, you get a clear error — never invented
   content.
3. **Build Timeline.** Each scene becomes separate, editable clips:
   background (a matching project asset, or a clearly labelled
   *Placeholder* image), one character clip per character, one text clip
   per dialogue line, and the scene's preset as keyframes when it names
   a real one. A build report lists everything it created, including
   placeholders and skipped presets.
4. **Regenerate a scene** from the storyboard at any time. If you have
   hand-edited that scene, the new version waits as a **proposal** —
   choose **Replace** or **Keep mine**. Nothing of yours is overwritten
   silently. **Rebuild scene clips** swaps just that scene's timeline
   segment.
5. The whole Director session is saved inside your `.nxcs` project file,
   so closing and reopening the project keeps your pipeline.

Characters created this way have no artwork yet — they get a labelled
placeholder stand-in. Give them real art in the Character Studio (§3).

The **AI Auto Edit** panel in the editor uses the same staged data when
a Director storyboard is approved; for projects without one it can run a
one-shot plan generation instead (also key-required).

---

## 2. Manual editing (Video Editor)

- **Import** media with the Media Library's Import button or by dragging
  files onto it (MP4, MOV, WebM, MP3, WAV, OGG, PNG, JPG, GIF, SVG —
  file names with spaces and non-English characters are fine). Click an
  asset to add it to the timeline.
- **Timeline basics:** drag clips to move them, drag their edges to
  trim, park the playhead and press **S** or Split to cut, **Delete** to
  remove. Right-click a clip for Split / Duplicate / Copy / Cut /
  Delete / Properties. Double-click a clip to jump to its Properties.
- **Keyboard:** Space play/pause · Ctrl+Z / Ctrl+Y undo/redo ·
  Ctrl+C / Ctrl+X / Ctrl+V copy/cut/paste · Delete · ←/→ step one frame
  (Shift = 1 second) · Home/End jump.
- **Tracks:** the eye hides a track in the preview, the lock genuinely
  blocks every edit on that track, the speaker mutes audio tracks.
  **+ Add track** adds video/audio/text tracks. Hidden character tracks
  are also excluded from exports.
- **Multi-select & compound clips:** Ctrl/Cmd+click several clips →
  right-click → **Group**. A compound group moves, trims (at its block
  edges), duplicates and deletes as one unit; **Ungroup** restores the
  exact original clips.
- **Properties panel** (docked, right): start/duration, position, scale,
  rotation, opacity, volume, and for text clips the text itself, font
  size and colour — everything updates the preview live.
- **Transitions:** select a clip and open the **Transitions** tab. Each
  row is a junction between neighbouring clips in the video sequence;
  choose fade / dissolve / slide-left / wipe and a duration. The preview
  blends it live and the export renders the same join (the output gets
  shorter by the transition length, like other editors).
- **Effects tab:** per-clip brightness / contrast / saturation, blur,
  chroma key, speed (0.25×–4×) and reverse. Two honest exceptions are
  badged in the panel: **shape masks are preview-only** (not in exports
  yet) and **reverse is export-only** (the preview cannot play media
  backwards, so it doesn't pretend to).
- **Preview quality:** if playback is heavy on your machine, set the
  Preview toolbar's quality to ½ or ¼ — it lowers only the preview
  raster, never your project or exports.
- **Subtitles:** *Import subtitles (.srt)* in the Media Library turns a
  SubRip file into ordinary text clips at the exact cue times (malformed
  blocks are reported and skipped, never guessed). Edit them like any
  text clip. *Export subtitles (.srt)* in the Export panel writes the
  project's text clips back to a standard `.srt` file.

Saving: **Save** writes a `.nxcs` file (project + a copy of every
asset). The app also autosaves a recovery snapshot every 30 seconds and
offers to restore it after a crash.

---

## 3. Characters & animation

**Character Studio**
- Create profiles with description, clothing, colour palette, face
  details, proportions and a voice *assignment* (a label for casting —
  speech itself comes from the Audio Studio's TTS provider, §4).
- **Turnaround slots** (Front / Side / Back / ¾) accept imported images
  or any project image asset.
- **Background removal:** import a reference drawn on a solid colour,
  open the chroma-key tool, click the background colour, tune tolerance
  and edge softness, and save the transparent cutout as the character's
  image. It is real colour keying — the UI labels it as such, not “AI”.
- **Version history:** *Save version* snapshots the appearance; restoring
  a version appends a new history entry (history is never rewritten).
- **Add to Timeline** places a Character-track clip linked to the
  profile, so every clip of that character shares one identity.

**Animation Studio & the docked Animation panel**
- **Presets:** 51 motion presets (body, locomotion, gestures, head,
  expressions, facial). Select a character clip, pick a preset, *Apply* —
  it becomes ordinary editable keyframes on that clip.
- **Rig / Skeleton Editor:** the 21-bone skeleton is drawn over the real
  character art. Drag joints to pose; releasing writes a pose keyframe
  at the playhead. Note the honest limit shown in the UI: flat PNG art
  cannot bend its limbs — the preview sprite follows the body-level
  bones (position, lean, head tilt), while the full pose lives in the
  keyframes and in the skeleton/stick previews.
- **Frame-by-frame:** the frame strip shows keyframe stamps; add/delete
  stamps at the playhead, pick the easing per segment, and turn on
  **onion skin** to ghost the neighbouring poses in the preview.
- **Transform keyframes:** in the Animation panel, move a character in
  the preview (drag it) or with the X/Y/scale/rotation/opacity sliders,
  then *Set keyframe*. The preview interpolates between keyframes — and
  so does the export (sampled in ≤0.5 s steps).
- **Lip-sync:** type or paste dialogue (English or Bangla) in the
  Lip-Sync panel and apply — a built-in pronunciation dictionary plus
  grapheme rules produce the 11-viseme track, shown as mouth shapes
  along the dialogue. **Auto-blink** adds natural eye blinks.

---

## 4. Audio Studio & Documentary mode

**Audio Studio**
- **Record:** press Record, allow microphone access, speak, stop — the
  take becomes a normal media asset you can place on the timeline.
  Permission problems are reported plainly.
- **Mixer:** per-clip volume, fade in/out and pan, plus a project
  **master volume**. *Audition* previews a clip with its fades and pan.
  Exports mix **all** audio clips with these settings.
- **Waveforms** are decoded from the real audio file; if a file cannot
  be decoded, the panel says so instead of drawing a fake waveform.
- **Text-to-speech (optional, bring-your-own-provider):** enter the base
  URL, model, voice and API key of any OpenAI-compatible
  `/audio/speech` endpoint (the key is stored like the NVIDIA key).
  Until every field is set, generation stays blocked and lists exactly
  which fields are missing. The app never synthesises a voice locally.

**Documentary mode**
1. Paste or write the narration script; **Split into scenes** cuts it on
   blank lines. Durations before narration is placed are labelled
   speech *estimates*.
2. Per scene: place a narration asset (recorded, imported or
   TTS-generated — placing it replaces the estimate with the real
   duration), pick B-roll (image/video), set the lower-third caption,
   or use *Generate with TTS* per scene.
3. **Build timeline** appends B-roll + narration + lower-third clips on
   their own tracks and reports — by name — any scene still missing
   narration or B-roll. Scenes are never given a fake voice.

---

## 5. Export

Click **Export** (top bar) — it opens as a floating panel.

- **Formats:** MP4, MOV, WebM, GIF (video only), and **PNG sequence**
  (one PNG per frame into a `<name>-frames` folder; no audio).
- **Resolution** 480p–4K or custom, **frame rate** 24–60 fps, **quality**
  Low/Medium/High, audio bitrate for video formats.
- **Start Export** renders with live progress and a working **Cancel**.
  Success is shown only after the output is validated (ffprobe for
  video; frame count + first-frame probe for PNG sequences). If your
  music ends before the video, the export still runs to the full video
  length — the audio is padded with silence, never the other way round.
- **Render queue:** *Add current settings to queue* snapshots the
  project + settings and asks where to save, up front. Jobs run one
  after another; each shows its status (queued / rendering / done /
  error / cancelled) and can be removed before it starts or cancelled
  while rendering. Finished jobs can be cleared as a group.
- **History** lists this session's completed exports with durations and
  an *Open folder* shortcut.
- What ends up in the render: the video sequence with transitions and
  per-clip effects, character clips with their keyframed animation,
  burned-in text clips, and the full audio mix. What does *not*:
  effect-track marker clips and shape masks (preview-only).

**Settings** also hosts the performance dashboard: measured preview
FPS, project statistics, and the last export's format, duration and
render time.
