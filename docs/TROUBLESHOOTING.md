# NX Cartoon Studio — Troubleshooting

## Windows SmartScreen blocks the installer

**Symptom:** “Windows protected your PC” when running
`NX-Cartoon-Studio-Setup.exe` or the portable EXE.

**Why:** the builds are not yet code-signed, so SmartScreen treats them
as unknown. **Fix:** click **More info → Run anyway**. This is expected
for now and is stated on the release page. (If your organisation's
policy removes the “Run anyway” option, use a machine where you control
the policy, or ask your admin to allow the file.)

## NVIDIA AI problems

### “AI is not configured” / generation is blocked
No API key is saved. Open the **NVIDIA AI** panel, paste your key from
[build.nvidia.com](https://build.nvidia.com), **Save**, then **Test
Connection**. Generation stays honestly blocked until a key exists —
nothing is simulated without one.

### Test Connection fails with 401
The key is wrong, revoked, or copied with extra spaces. Re-copy it and
try again. Auth failures (4xx) are never retried by the app, so a 401
always means “fix the key”, not “wait”.

### A model returns an error / “end of life” (HTTP 410)
Model ids retire over time. The app protects you two ways:

- **Automatic migration:** if your saved model is a known retired id
  (for example the old default `nvidia/llama-3.3-nemotron-super-49b-v1`),
  it is replaced with the current default
  (`nvidia/nemotron-3-ultra-550b-a55b`) when settings load.
- **Live discovery:** in the NVIDIA panel's **Models** tab, *Browse live
  models* fetches the catalogue your key can actually use right now —
  pick any model there (Set default, or Assign to a specific task under
  **AI Tasks**). The labelled quick-picks are suggestions; the Models
  tab is the live truth.

If a *chat/generation* call fails mid-work, the real error is shown and
also recorded in the panel's **History** tab (task, model, latency,
error text). Timeouts and 429/5xx responses are retried with backoff —
you can tune the timeout and retry count in AI Settings.

### Where AI data lives (Windows)
`%APPDATA%\NX Cartoon Studio\`

| File | Contents |
|---|---|
| `nvidia-key.enc` | Your NVIDIA key, encrypted by the OS credential mechanism (`safeStorage`/DPAPI). Never in project files or logs. |
| `ai-settings.json` | Base URL, per-task model configs, timeout/retry settings. |
| `ai-history.json` | Local usage history (time, task, model, prompt *summary*, status, latency, tokens). Capped at 200 entries; clear it from the History tab. |
| `tts-settings.json` / `tts-key.enc` | Same idea for the optional TTS provider. |
| `recovery.json` | The 30-second autosave snapshot used for crash recovery. |
| `recent-projects.json` | Recent-projects index (max 20). |

Deleting `nvidia-key.enc` signs you out of AI features (you'll be asked
for the key again). Deleting `ai-settings.json` resets model choices to
the defaults.

## Export problems

### Export fails immediately, or “FFmpeg exited with code …”
The error box shows the tail of FFmpeg's own message — read it first.
Common causes:

- **Output path not writable** (protected folder, or a file of the same
  name open in a player). Choose a different output file/folder.
- **A media file moved or was deleted** after import. Clips whose source
  file is missing are skipped by the render; re-import the file.
- **Very long projects at 4K on a low-RAM machine** — try a lower
  resolution or the Medium quality preset.

Success is only reported after validation (ffprobe checks the finished
file; PNG sequences check the frame count and probe the first frame),
so a “done” message always means a playable file exists.

### The exported video is shorter than my timeline
This was a real bug class in earlier builds (audio ending early could
truncate the render; a transition after a hard cut could fail the
render entirely). Both are fixed in v1.0.0 with regression tests — if
you still see it, check you are running the latest release, and note
that a transition legitimately shortens the output by its own length.

### Text in the export looks different from the preview
Export text is burned in with FFmpeg `drawtext` at the export
resolution; the preview uses the browser's text rendering. Wording,
position (bottom-centre) and colour match; exact glyph shapes can
differ slightly by font availability.

### No sound in the export
Check the audio track is not muted/hidden in the editor, the clips'
volume/fade settings in the Audio Studio, and that you didn't export a
GIF or PNG sequence (both are video-only by design). Exports mix **all**
audio clips; silence is padded to the video length, so a short music
clip never truncates the video.

## Preview problems

### Characters don't appear, or the preview feels slow
Character sprites render on a WebGL (PixiJS) canvas. If WebGL or a
texture fails to load on your machine, the app **automatically falls
back to the DOM renderer** — the same picture, drawn a different way.
You don't need to do anything; if the preview is still heavy, set the
Preview toolbar quality to **½** or **¼** (preview only — exports are
unaffected).

### Preview and export don't match
Known, labelled differences: shape **masks show in the preview only**;
**reverse** applies in the export only; character animation in exports
is sampled in ≤0.5 s steps (the preview interpolates continuously), so
very fast keyframed motion can look slightly steppier in the render.
Everything else — positions, timing, transitions, effects, text, audio
mix — uses the same data and is covered by automated render tests.

## Project problems

### The app offers a recovery project on launch
Your last session ended with unsaved changes (crash, power loss). The
recovery snapshot is the autosave from at most 30 seconds before the
interruption. **Restore** reopens it; **Discard** deletes the snapshot
and starts clean. Your last manually saved `.nxcs` file is never
touched by recovery.

### A `.nxcs` file won't open
The file is a ZIP containing `project.json` + assets. If it was renamed,
interrupted during a copy, or edited by hand, the open will fail with
an error rather than loading a half-broken project. Restore from your
own backup copy; autosave snapshots (above) may also hold a recent
version of the work.

### File names with spaces or non-English characters
Fully supported — imports, thumbnails, timeline filmstrips and exports
handle spaced and Bangla (and other Unicode) file names. If an old
build showed dark clips for such files, update: that was fixed in
v0.4.1.

## Still stuck?

Note the exact error text (the AI **History** tab and the export error
box keep the real messages), your Windows version, and what you were
doing, and check the
[GitHub issues](https://github.com/nxeacademy/nx-cartoon-studio/issues)
for the project.
