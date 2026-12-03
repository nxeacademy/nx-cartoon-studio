export type ClipType = 'video' | 'image' | 'audio' | 'text' | 'character' | 'effect';
export type TrackKind = 'video' | 'character' | 'text' | 'audio' | 'effect';
export type AssetKind = 'video' | 'image' | 'audio' | 'model' | 'unknown';

export interface ClipProperties {
  x: number; y: number; scale: number; rotation: number; opacity: number;
  volume: number; text: string; fontSize: number; color: string; fontFamily: string;
  flipX?: boolean;
}

export interface Keyframe { id: string; time: number; property: string; value: number; easing: string; }

export interface Clip {
  id: string; trackId: string; assetId: string | null; name: string; type: ClipType;
  start: number; duration: number; in: number; out: number;
  properties: ClipProperties; keyframes: Keyframe[];
  /** Character Studio identity link (Phase 4): when set, this clip is an
   * instance of the CharacterProfile with this id. The profile lives in
   * project.characters, so the same character keeps one identity (palette,
   * views, expressions, versions) across every scene/clip that references it. */
  characterId?: string | null;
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
}

export interface ProjectSettings {
  aspectRatio: string; resolutionLabel: string; exportFormat: string;
  exportQuality: string; autoOpenFolder: boolean;
  exportAudioBitrate?: string;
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

export interface Project {
  id: string; name: string; width: number; height: number; fps: number;
  tracks: Track[]; clips: Clip[]; assets: Asset[]; characters: CharacterProfile[];
  settings: ProjectSettings; createdAt: string; updatedAt: string; filePath: string | null;
  /** AI Director pipeline session (Phase 7) — extension field persisted in
   * project.json inside the .nxcs file. Absent/null in pre-Phase-7 files. */
  director?: DirectorSession | null;
}

export interface RecentProject { id: string; name: string; filePath: string; updatedAt: string; }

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
  documentaryMode: { phase: 8, enabled: false, label: 'Documentary Mode' },
  audioStudioAdvanced: { phase: 8, enabled: false, label: 'Advanced Audio Studio (EQ, TTS providers)' },
  templatesMarketplace: { phase: 8, enabled: false, label: 'Template Library' },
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
