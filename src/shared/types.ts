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
}

export interface Track {
  id: string; name: string; kind: TrackKind; locked: boolean; visible: boolean; muted: boolean;
}

export interface Asset {
  id: string; name: string; kind: AssetKind; sourcePath: string; storedPath: string;
  duration: number; width: number; height: number; sizeBytes: number;
  thumbnail: string | null; mime: string;
}

export interface CharacterProfile {
  id: string; name: string; description: string; colorPalette: string[];
  expressions: string[]; assetIds: string[];
}

export interface ProjectSettings {
  aspectRatio: string; resolutionLabel: string; exportFormat: string;
  exportQuality: string; autoOpenFolder: boolean;
  exportAudioBitrate?: string;
}

export interface Project {
  id: string; name: string; width: number; height: number; fps: number;
  tracks: Track[]; clips: Clip[]; assets: Asset[]; characters: CharacterProfile[];
  settings: ProjectSettings; createdAt: string; updatedAt: string; filePath: string | null;
}

export interface RecentProject { id: string; name: string; filePath: string; updatedAt: string; }

export interface ProbeResult { duration: number; width: number; height: number; hasAudio: boolean; hasVideo: boolean; format: string; }

export interface AiSettings {
  baseUrl: string; model: string; hasKey: boolean;
  toggles: Record<string, boolean>; lastTest: { ok: boolean; message: string; at: string } | null;
  timeoutMs: number; retries: number;
}

export interface ExportOptions {
  format: string; width: number; height: number; fps: number; quality: string; outputPath: string;
  audioBitrate?: string;
}

export interface ExportProgress { percent: number; stage: string; timeSec: number; }

export const FEATURE_FLAGS = {
  characterStudio: { phase: 4, enabled: false, label: 'Character Studio' },
  animationEngine: { phase: 5, enabled: true, label: 'Animation Engine (keyframes, presets, facial, lip-sync) — delivered by src/features/animation' },
  sceneBuilder3d: { phase: 8, enabled: false, label: '3D Scene Builder (Babylon.js)' },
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
