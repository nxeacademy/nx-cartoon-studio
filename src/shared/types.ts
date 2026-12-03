export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'character' | 'effect';
export type TrackKind = 'video' | 'character' | 'text' | 'audio' | 'effect';
export type AssetKind = 'video' | 'image' | 'audio' | 'model' | 'unknown';

export interface ClipProperties {
  x: number; y: number; scale: number; rotation: number; opacity: number;
  volume: number; text: string; fontSize: number; color: string; fontFamily: string;
  flipX?: boolean;
  /* Phase 8 audio mixing (audio clips; surfaced in the Audio Studio):
   * fadeIn/fadeOut in seconds (0 = no fade), pan -1 (full left) .. 1
   * (full right). Applied in the preview (gain ramps) and in export
   * (afade / stereotools). Absent = defaults (0 / 0 / 0). */
  fadeIn?: number;
  fadeOut?: number;
  pan?: number;
}

/* ---------------- Phase 8: clip effects, transitions, groups ----------------
 * Effects live ON the clip (Clip.effects) so they persist in the .nxcs
 * file and are read identically by the preview (CSS/Pixi approximations)
 * and the FFmpeg export graph (the exact filters). clipEffectsOf() in
 * shared/effects.ts normalises absent/legacy values to the defaults. */

export interface ClipChromaKey {
  enabled: boolean;
  /** Key colour as #RRGGBB. */
  color: string;
  /** 0..100 — higher keys a wider band around the colour. */
  tolerance: number;
}

export interface ClipMask {
  shape: 'rectangle' | 'ellipse';
  /** Geometry as % of the frame: x/y = top-left, width/height = size. */
  x: number; y: number; width: number; height: number;
}

export interface ClipEffects {
  /** -1..1, default 0. */
  brightness: number;
  /** 0..2, default 1. */
  contrast: number;
  /** 0..3, default 1. */
  saturation: number;
  /** Gaussian blur sigma 0..40, default 0 (off). */
  blur: number;
  chromaKey: ClipChromaKey | null;
  /** 0.25..4, default 1. */
  speed: number;
  reverse: boolean;
  mask: ClipMask | null;
}

export type TransitionType = 'fade' | 'dissolve' | 'slide-left' | 'wipe';

/** A transition INTO a clip from the previous clip in the video sequence,
 * stored on the FOLLOWING clip (Clip.transitionIn). Duration in seconds. */
export interface ClipTransition {
  type: TransitionType;
  duration: number;
}

export interface Keyframe { id: string; time: number; property: string; value: number; easing: string; }

/** Phase 11: one face anchor — centre + width as fractions (0..1) of the
 * character sprite box. Height derives from width via the overlay aspect. */
export interface FaceAnchor { x: number; y: number; size: number }
export interface FaceAnchors { mouth: FaceAnchor; eyeL: FaceAnchor; eyeR: FaceAnchor }

/** Phase 11: lip-sync lives on its own FACIAL CHANNEL (a clip-local viseme
 * timeline), never as pose keyframes — applying lip-sync can no longer move
 * rig joints or flood the keyframe chart. Times are clip-local seconds. */
export interface LipSyncData {
  dialogue: string;
  duration: number;
  visemeTimeline: { time: number; viseme: string }[];
}

export interface Clip {
  id: string; trackId: string; assetId: string | null; name: string; type: ClipType;
  start: number; duration: number; in: number; out: number;
  properties: ClipProperties; keyframes: Keyframe[];
  /** Character Studio identity link (Phase 4): when set, this clip is an
   * instance of the CharacterProfile with this id. The profile lives in
   * project.characters, so the same character keeps one identity (palette,
   * views, expressions, versions) across every scene/clip that references it. */
  characterId?: string | null;
  /** Phase 8: per-clip effects (see ClipEffects). Absent = all defaults. */
  effects?: ClipEffects | null;
  /** Phase 8: transition into this clip from the previous clip in the
   * video sequence (export: FFmpeg xfade; preview: composited blend). */
  transitionIn?: ClipTransition | null;
  /** Phase 8: compound/group id — clips sharing a groupId move, trim
   * (block edges) and delete as one unit. Absent/null = ungrouped. */
  groupId?: string | null;
  /** Phase 11: facial channel — viseme timeline rendered as a mouth overlay
   * on the character's face in preview AND export (see shared/facial.ts). */
  lipSync?: LipSyncData | null;
  /** Phase 11: per-clip face anchor override. Absent = the character
   * profile's anchors, else rig-suggested defaults. */
  faceAnchors?: FaceAnchors | null;
}

export interface Track {
  id: string; name: string; kind: TrackKind; locked: boolean; visible: boolean; muted: boolean;
}

export interface Asset {
  id: string; name: string; kind: AssetKind; sourcePath: string; storedPath: string;
  duration: number; width: number; height: number; sizeBytes: number;
  thumbnail: string | null; mime: string;
}

/* ---------------- Character Studio (Phase 4) ----------------
 * A CharacterProfile is the persistent identity of one character inside a
 * project. It is stored in project.characters (inside the .nxcs file), and
 * timeline clips reference it via Clip.characterId — so the same character
 * keeps the same palette, turnaround views, expressions and version history
 * in every scene. Older projects may carry the legacy minimal shape
 * (id/name/description/colorPalette/expressions/assetIds only);
 * normalizeCharacter() in shared/characters.ts upgrades those on load. */

export type CharacterViewSlot = 'front' | 'side' | 'back' | 'threeQuarter';
export const CHARACTER_VIEW_SLOTS: CharacterViewSlot[] = ['front', 'side', 'back', 'threeQuarter'];

/** Turnaround view slots — each holds an asset id (image) or null. */
export interface CharacterViews {
  front: string | null; side: string | null; back: string | null; threeQuarter: string | null;
}

export interface CharacterProportions {
  /** Stature in cm (60–220). */
  heightCm: number;
  /** Build 0 (slim) – 100 (heavy). */
  build: number;
  /** Head size 0 (small) – 100 (large/chibi). */
  headSize: number;
}

export interface CharacterFace {
  eyes: string; mouth: string; hair: string;
}

/** Immutable snapshot of a character's appearance fields + image refs. */
export interface CharacterSnapshot {
  name: string; description: string; clothing: string;
  colorPalette: string[];
  proportions: CharacterProportions;
  face: CharacterFace;
  voiceProfile: string;
  expressions: string[];
  defaultExpressionPresetId: string | null;
  defaultPosePresetId: string | null;
  views: CharacterViews;
  primaryAssetId: string | null;
  cutoutAssetId: string | null;
  assetIds: string[];
}

export interface CharacterVersion {
  id: string; at: string; note: string; snapshot: CharacterSnapshot;
}

export interface CharacterProfile {
  id: string; name: string; description: string; colorPalette: string[];
  expressions: string[]; assetIds: string[];
  /* Phase 4 fields (optional in the type so legacy .nxcs profiles still
   * type-check; normalizeCharacter fills them with real defaults). */
  clothing?: string;
  proportions?: CharacterProportions;
  face?: CharacterFace;
  /** Voice assignment only — speech synthesis is a later provider phase. */
  voiceProfile?: string;
  views?: CharacterViews;
  primaryAssetId?: string | null;
  /** Asset id of the chroma-keyed cutout PNG, when one has been saved. */
  cutoutAssetId?: string | null;
  defaultExpressionPresetId?: string | null;
  defaultPosePresetId?: string | null;
  versions?: CharacterVersion[];
  /** Phase 11: face anchors (fractions of the sprite box) so mouth/eyelid
   * overlays land on this character's face in every clip. */
  faceAnchors?: FaceAnchors | null;
}

export interface ProjectSettings {
  aspectRatio: string; resolutionLabel: string; exportFormat: string;
  exportQuality: string; autoOpenFolder: boolean;
  exportAudioBitrate?: string;
  /** Phase 8: project master volume 0..1.5 (Audio Studio mixer).
   * Applied in the preview and as a final gain stage in export. */
  masterVolume?: number;
}

/* ---------------- AI Director (Phase 7) ----------------
 * The Director session is the staged pipeline state (idea → story →
 * screenplay → characters → storyboard → built timeline). It lives INSIDE
 * the project as an extension field of project.json in the .nxcs file, so
 * save/open restores the pipeline exactly where the user left it. Every
 * stage's data is structured and user-editable; nothing here is a rendered
 * blob. The logic (validation, prompts, timeline building) lives in
 * src/shared/director.ts. */

export type DirectorStageId = 'story' | 'screenplay' | 'characters' | 'storyboard';

export interface DirectorStory {
  title: string;
  logline: string;
  synopsis: string;
}

export interface DirectorDialogueLine {
  character: string;
  line: string;
}

export interface DirectorScreenplayScene {
  id: string;
  heading: string;
  action: string;
  dialogue: DirectorDialogueLine[];
}

export interface DirectorCharacterProposal {
  id: string;
  name: string;
  description: string;
  clothing: string;
  personality: string;
  /** Hex colours (#RRGGBB) proposed for the character's palette. */
  colors: string[];
  /** Animation preset ids (must exist in the preset library to be used). */
  expressionPresetId: string;
  posePresetId: string;
  /** Character Studio profile id once the Characters stage is approved
   * and the profile has been created in project.characters. */
  profileId: string | null;
}

export interface DirectorScene {
  id: string;
  name: string;
  backgroundDescription: string;
  /** Character NAMES (matching DirectorCharacterProposal.name). */
  characterNames: string[];
  action: string;
  /** One dialogue line per entry, "Name: line" or plain narration text. */
  dialogue: string[];
  durationSec: number;
  /** Animation preset id or name proposed for the scene's first character
   * clip; applied only when it resolves to a real preset. '' = none. */
  animationPreset: string;
  /** True once the user has hand-edited this scene after generation —
   * regeneration then produces a proposal instead of overwriting. */
  modified: boolean;
  /** Clip ids this scene produced at the last timeline build/rebuild. */
  builtClipIds: string[];
  /** A regenerated alternative waiting for the user's Replace/Keep call. */
  proposal: DirectorSceneProposal | null;
}

/** The replaceable payload of a DirectorScene (what regeneration returns). */
export interface DirectorSceneProposal {
  name: string;
  backgroundDescription: string;
  characterNames: string[];
  action: string;
  dialogue: string[];
  durationSec: number;
  animationPreset: string;
}

export interface DirectorSession {
  idea: string;
  style: string;
  /** 'English' | 'Bangla' | 'Mixed (Bangla + English)' */
  language: string;
  story: DirectorStory | null;
  screenplay: DirectorScreenplayScene[] | null;
  characters: DirectorCharacterProposal[] | null;
  scenes: DirectorScene[] | null;
  /** Stage approvals keyed by DirectorStageId. */
  approvals: Partial<Record<DirectorStageId, boolean>>;
  /** Set when Build Timeline has run at least once. */
  builtAt: string | null;
  updatedAt: string;
}

/* ---------------- Documentary mode (Phase 8) ----------------
 * The Documentary session lives inside the project (same extension-field
 * pattern as the Director session): a narration script split into scenes,
 * each scene carrying a narration audio asset, a B-roll asset and a
 * lower-third caption. "Build timeline" turns it into ordinary editable
 * clips (video + audio + text tracks, layers separate). The logic lives
 * in src/shared/documentary.ts. */

export interface DocumentaryScene {
  id: string;
  title: string;
  /** This scene's narration text (a segment of the script). */
  narration: string;
  /** Audio asset id of the placed narration (recorded or TTS-generated),
   * or null — a scene without one still builds B-roll + lower-third and
   * is reported, never silently given a fake voice. */
  narrationAssetId: string | null;
  /** Image/video asset id for the B-roll slot, or null. */
  brollAssetId: string | null;
  /** Lower-third caption text ('' = fall back to the scene title). */
  lowerThird: string;
  /** Scene duration in seconds. When a narration asset is placed this is
   * its real duration; otherwise an estimate from the narration text
   * (estimateSpeechDuration) — the UI labels estimates as estimates. */
  durationSec: number;
  /** Clip ids this scene produced at the last build. */
  builtClipIds: string[];
}

export interface DocumentarySession {
  /** The full narration script (source of truth for "split into scenes"). */
  script: string;
  scenes: DocumentaryScene[];
  /** Set when Build Timeline has run at least once. */
  builtAt: string | null;
  updatedAt: string;
}

/* ---------------- TTS provider (Phase 8) ----------------
 * Consent-based text-to-speech via a user-configured OpenAI-compatible
 * /audio/speech endpoint. The API key is stored exactly like the NVIDIA
 * key (safeStorage in the desktop app) and NEVER inside project files.
 * Until baseUrl + key + model + voice are all set, generation is blocked
 * with setup instructions — the app never synthesises a fake voice. */

export interface TtsSettings {
  baseUrl: string;
  model: string;
  voice: string;
  /** 'wav' | 'mp3' | 'opus' — sent as response_format. */
  format: string;
  hasKey: boolean;
}

export interface Project {
  id: string; name: string; width: number; height: number; fps: number;
  tracks: Track[]; clips: Clip[]; assets: Asset[]; characters: CharacterProfile[];
  settings: ProjectSettings; createdAt: string; updatedAt: string; filePath: string | null;
  /** AI Director pipeline session (Phase 7) — extension field persisted in
   * project.json inside the .nxcs file. Absent/null in pre-Phase-7 files. */
  director?: DirectorSession | null;
  /** Documentary session (Phase 8) — extension field, same pattern.
   * Absent/null in pre-Phase-8 files. */
  documentary?: DocumentarySession | null;
}

export interface RecentProject {
  id: string; name: string; filePath: string; updatedAt: string;
  /** Phase 11: welcome-screen card data — project length + a thumbnail
   * (real file path to an image asset inside the project, when one exists). */
  durationSec?: number;
  thumbnailPath?: string | null;
}

export interface ProbeResult { duration: number; width: number; height: number; hasAudio: boolean; hasVideo: boolean; format: string; }

/** Per-task AI configuration (Phase 6): every generation task in the studio
 * (story, script, storyboard, …) can run on its own model with its own
 * sampling parameters. Stored inside AiSettings.tasks. */
export interface AiTaskConfig {
  model: string;
  temperature: number;
  maxTokens: number;
}

export interface AiSettings {
  baseUrl: string; model: string; hasKey: boolean;
  toggles: Record<string, boolean>; lastTest: { ok: boolean; message: string; at: string } | null;
  timeoutMs: number; retries: number;
  /** Phase 6: per-task model configs, keyed by AiTaskId (src/shared/ai.ts).
   * Optional in the type so pre-Phase-6 settings files still parse;
   * normalizeAiSettings() fills it in (migration) on every load. */
  tasks?: Record<string, AiTaskConfig>;
}

/** Token usage as reported by the provider (fields optional — not every
 * model/endpoint returns all of them). */
export interface AiTokenUsage {
  promptTokens?: number;
  completionTokens?: number;
  totalTokens?: number;
}

/** One recorded AI request (Phase 6 usage history). Stored locally only
 * (userData/ai-history.json in the desktop app, localStorage in the web
 * shim). NEVER contains the API key; the prompt is a short summary only. */
export interface AiHistoryEntry {
  id: string;
  /** ISO timestamp. */
  at: string;
  /** AiTaskId, or 'connection' (test), 'models' (discovery). */
  task: string;
  model: string;
  promptSummary: string;
  status: 'ok' | 'error';
  latencyMs: number;
  usage?: AiTokenUsage;
  error?: string;
}

export interface ExportOptions {
  format: string; width: number; height: number; fps: number; quality: string; outputPath: string;
  audioBitrate?: string;
}

export interface ExportProgress { percent: number; stage: string; timeSec: number; }

export const FEATURE_FLAGS = {
  characterStudio: { phase: 4, enabled: true, label: 'Character Studio (profiles, turnaround views, chroma-key cutout, expressions/poses, version history)' },
  animationEngine: { phase: 5, enabled: true, label: 'Animation Engine (keyframes, presets, facial, lip-sync) — delivered by src/features/animation' },
  documentaryMode: { phase: 8, enabled: true, label: 'Documentary Mode (narration script, B-roll scenes, lower-thirds, build timeline)' },
  audioStudioAdvanced: { phase: 8, enabled: true, label: 'Audio Studio (recording, mixing, waveforms, TTS provider)' },
  templatesMarketplace: { phase: 10, enabled: true, label: 'Template Library (built-in local gallery — every template builds a real editable project; no network/marketplace)' },
} as const;

export function uid(): string {
  return Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
}

export function defaultProperties(partial: Partial<ClipProperties> = {}): ClipProperties {
  return {
    x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, volume: 1,
    text: '', fontSize: 48, color: '#ffffff', fontFamily: 'Inter, sans-serif', ...partial,
  };
}

export function defaultTracks(): Track[] {
  return [
    { id: 'track-video', name: 'Video 1', kind: 'video', locked: false, visible: true, muted: false },
    { id: 'track-character', name: 'Character', kind: 'character', locked: false, visible: true, muted: false },
    { id: 'track-text', name: 'Text', kind: 'text', locked: false, visible: true, muted: false },
    { id: 'track-audio', name: 'Audio', kind: 'audio', locked: false, visible: true, muted: false },
    { id: 'track-effects', name: 'Effects', kind: 'effect', locked: false, visible: true, muted: false },
  ];
}

export function createEmptyProject(name = 'Untitled Project'): Project {
  const now = new Date().toISOString();
  return {
    id: uid(), name, width: 1920, height: 1080, fps: 30,
    tracks: defaultTracks(), clips: [], assets: [], characters: [],
    settings: { aspectRatio: '16:9', resolutionLabel: '1080p', exportFormat: 'MP4', exportQuality: 'High', autoOpenFolder: true },
    createdAt: now, updatedAt: now, filePath: null,
  };
}
