import { create } from 'zustand';
import type { Asset, CharacterProfile, Clip, ClipEffects, ClipTransition, FaceAnchors, LipSyncData, Project, TrackKind } from '@shared/types';
import { createEmptyProject, defaultProperties, uid } from '@shared/types';
import { History, clampTrim, groupBounds, groupMembers, moveClip, projectDuration, splitClip } from '@shared/timeline';
import { clipEffectsOf } from '@shared/effects';
import {
  applyCharacterPatch, buildCharacterClip, createCharacterProfile, duplicateCharacter as duplicateCharacterShared,
  normalizeCharacter, restoreCharacterVersion as restoreCharacterShared, saveCharacterVersion as saveCharacterVersionShared,
} from '@shared/characters';
import { parseSrt, subtitleClipsFromCues, toSrt } from '@shared/subtitles';
import { bridge } from './bridge';
import { createSampleProject } from './sampleProject';

export type ViewKey = 'home' | 'ai-director' | 'characters' | 'animation' | 'editor' | 'audio' | 'documentary' | 'assets' | 'templates' | 'export' | 'nvidia' | 'settings';

/** Floating panels — FINAL scope (Boss, 2026-12-03, correction #2): ONLY
 * NVIDIA AI and Export float over a blurred backdrop. Everything else —
 * Media Library, Clip Properties, sidebars, Animation panel, Timeline,
 * Preview — is DOCKED in the main layout. See FloatingPanel.tsx. */
export type PanelId = 'nvidia' | 'export';

export interface ExportHistoryEntry {
  id: string; at: string; format: string; durationSec: number; outputPath: string; probeSummary: string;
}

/** Phase 9: preview render-quality (proxy) modes. The factor scales
 * the preview stage's internal raster size — the project and exports
 * are never touched. Persisted per user (localStorage), NOT per
 * project: it is a machine/comfort setting, not document data. */
export type PreviewQuality = 'full' | 'half' | 'quarter';
export const PREVIEW_QUALITY_FACTORS: Record<PreviewQuality, number> = { full: 1, half: 0.5, quarter: 0.25 };
const LS_PREVIEW_QUALITY = 'nx-preview-quality';
export function loadPreviewQuality(): PreviewQuality {
  try {
    const v = localStorage.getItem(LS_PREVIEW_QUALITY);
    return v === 'half' || v === 'quarter' ? v : 'full';
  } catch { return 'full'; }
}

export interface ExportRuntime {
  status: 'idle' | 'rendering' | 'done' | 'error' | 'cancelled';
  progress: number; stage: string; startedAt: number | null; elapsedSec: number;
  message: string | null; outputPath: string | null;
  /** Raw technical detail for the render log (Phase 11 F8) — the
   * headline `message` stays plain-language. */
  log: string | null;
  history: ExportHistoryEntry[];
}

/** Render queue (Phase 10): a job snapshots the project + export settings
 * at enqueue time and renders AFTER any current/earlier jobs finish —
 * jobs run strictly one at a time through the same performExport path as
 * the single Start Export button. */
export interface ExportQueueItem {
  id: string;
  projectName: string;
  format: string; width: number; height: number; fps: number;
  quality: string; audioBitrate: string;
  outputPath: string;
  status: 'queued' | 'rendering' | 'done' | 'error' | 'cancelled';
  message: string | null;
  enqueuedAt: string;
  /** Deep snapshot taken at enqueue time — later edits never change a
   * queued job. Internal: not persisted anywhere. */
  project: Project;
}

interface State {
  view: ViewKey;
  project: Project;
  selectedClipId: string | null;
  clipboard: Clip | null;
  playhead: number;
  playing: boolean;
  pxPerSec: number;
  dirty: boolean;
  notice: string | null;
  canUndo: boolean; canRedo: boolean;
  openPanel: PanelId | null;
  setOpenPanel(p: PanelId | null): void;
  keyframeRecord: boolean;
  setKeyframeRecord(b: boolean): void;
  /** Onion skin (Phase 5): ghost the poses at the neighbouring keyframe
   * stamps in the preview + rig editor. UI state only — not saved. */
  onionSkin: boolean;
  setOnionSkin(b: boolean): void;
  sidePanelTab: 'animate' | 'properties' | 'effects' | 'transitions';
  setSidePanelTab(t: 'animate' | 'properties' | 'effects' | 'transitions'): void;
  /* Phase 8: multi-selection (Ctrl+click) for compound grouping, and the
   * Phase 8 clip actions. selectedIds always contains selectedClipId. */
  selectedIds: string[];
  toggleSelectClip(id: string): void;
  updateClipEffects(id: string, patch: Partial<ClipEffects>): void;
  setClipTransition(id: string, t: ClipTransition | null): void;
  groupSelected(): void;
  ungroupSelected(): void;
  setClipProps(id: string, patch: Partial<Clip['properties']>, commit?: boolean): void;
  addTransformKeyframes(clipId: string, props: Partial<Record<'x' | 'y' | 'scale' | 'rotation' | 'opacity', number>>, atTime: number, commit?: boolean): void;
  deleteKeyframe(clipId: string, keyframeId: string): void;
  exportRt: ExportRuntime;
  /* Phase 9: preview quality (per-user) + measured preview FPS. */
  previewQuality: PreviewQuality;
  setPreviewQuality(q: PreviewQuality): void;
  previewFps: number;
  setPreviewFps(n: number): void;
  exportOutputPath: string | null;
  setExportOutputPath(p: string | null): void;
  startExport(): Promise<void>;
  cancelExport(): Promise<void>;
  exportQueue: ExportQueueItem[];
  enqueueExport(): Promise<void>;
  processExportQueue(): Promise<void>;
  removeQueueItem(id: string): void;
  clearFinishedQueue(): void;
  /** Phase 10: import a .srt file as text clips / export text clips as .srt. */
  importSubtitles(): Promise<void>;
  exportSubtitles(): Promise<void>;
  setView(v: ViewKey): void;
  setNotice(n: string | null): void;
  loadProject(p: Project): void;
  newProject(): void;
  renameProject(name: string): void;
  setProjectSettings(patch: Partial<Project>): void;
  addAssets(assets: Asset[]): void;
  /* Character Studio (Phase 4) */
  addCharacter(partial?: Partial<CharacterProfile>): string;
  updateCharacter(id: string, patch: Partial<CharacterProfile>, commit?: boolean): void;
  saveCharacterVersion(id: string, note?: string): void;
  restoreCharacterVersion(id: string, versionId: string): void;
  duplicateCharacter(id: string): void;
  deleteCharacter(id: string): void;
  addCharacterToTimeline(id: string): void;
  addClipFromAsset(asset: Asset): void;
  /** Phase 11: drag-and-drop landing — place a clip for `asset` on a
   * specific track at a specific time. Returns false (with a notice)
   * when the track kind cannot hold the asset. */
  addClipFromAssetAt(asset: Asset, trackId: string, start: number): boolean;
  /** Phase 11: drag-and-drop landing for a Character Studio character. */
  addCharacterToTimelineAt(id: string, trackId: string, start: number): boolean;
  /** Phase 11: facial channel — lip-sync data on the clip itself (never
   * pose keyframes). */
  applyLipSync(id: string, data: LipSyncData): void;
  clearLipSync(id: string): void;
  setClipFaceAnchors(id: string, anchors: FaceAnchors, commit?: boolean): void;
  addTextClip(): void;
  updateClip(id: string, patch: Partial<Clip>, commit?: boolean): void;
  updateClipProps(id: string, patch: Partial<Clip['properties']>): void;
  moveClipTo(id: string, start: number, commit?: boolean): void;
  trimClipTo(id: string, edge: 'start' | 'end', time: number, commit?: boolean): void;
  splitAtPlayhead(): void;
  deleteSelected(): void;
  duplicateSelected(): void;
  copySelected(): void;
  cutSelected(): void;
  paste(): void;
  select(id: string | null): void;
  selectedTrackId: string | null;
  selectTrack(id: string | null): void;
  addTrack(kind: TrackKind): void;
  beginHistory(): void;
  toggleTrack(id: string, field: 'locked' | 'visible' | 'muted'): void;
  setPlayhead(t: number): void;
  setPlaying(b: boolean): void;
  setZoom(px: number): void;
  undo(): void; redo(): void;
}

const history = new History<Project>(100);
const snapshot = (p: Project): Project => JSON.parse(JSON.stringify(p)) as Project;

/** One real render through the bridge (FFmpeg + ffprobe validation in the
 * main process), driving exportRt exactly like the original Start Export.
 * Shared by startExport and the render queue (Phase 10) so both paths have
 * identical progress, history and cancel semantics. `optsOverride` lets a
 * queued job render with its enqueue-time settings instead of the live
 * project's. Resolves when the render settles (done / error / cancelled —
 * read exportRt.status for the outcome). */
async function performExport(
  get: () => State,
  set: (partial: Partial<State>) => void,
  project: Project,
  outputPath: string,
  optsOverride?: { format: string; width: number; height: number; fps: number; quality: string; audioBitrate: string },
): Promise<void> {
  const fmt = optsOverride?.format ?? (project.settings.exportFormat || 'MP4').toUpperCase();
  const startedAt = Date.now();
  set({ exportRt: { ...get().exportRt, status: 'rendering', progress: 0, stage: 'Rendering', startedAt, elapsedSec: 0, message: null, outputPath: null } });
  const timer = setInterval(() => {
    const rt = get().exportRt;
    if (rt.status !== 'rendering' || !rt.startedAt) { clearInterval(timer); return; }
    set({ exportRt: { ...rt, elapsedSec: (Date.now() - rt.startedAt) / 1000 } });
  }, 250);
  const r = await bridge().exportStart(project, {
    format: fmt, width: optsOverride?.width ?? project.width, height: optsOverride?.height ?? project.height,
    fps: optsOverride?.fps ?? project.fps,
    quality: optsOverride?.quality ?? project.settings.exportQuality, outputPath,
    audioBitrate: optsOverride?.audioBitrate ?? project.settings.exportAudioBitrate ?? '160k',
  });
  clearInterval(timer);
  const rt = get().exportRt;
  if (rt.status === 'cancelled') return; // cancelExport already recorded the outcome
  if (r.ok) {
    const probe = r.probe as { duration?: number } | undefined;
    const dur = typeof probe?.duration === 'number' ? probe.duration : 0;
    set({
      exportRt: {
        ...rt, status: 'done', progress: 100, stage: 'Done',
        message: r.message, outputPath: r.outputPath || outputPath,
        history: [{
          id: uid(), at: new Date().toISOString(), format: fmt, durationSec: dur,
          outputPath: r.outputPath || outputPath, probeSummary: r.message,
        }, ...rt.history],
      },
      notice: 'Export finished and validated with ffprobe.',
    });
    if (project.settings.autoOpenFolder && r.outputPath) void bridge().shellOpenFolder(r.outputPath);
  } else {
    set({ exportRt: { ...rt, status: 'error', progress: 0, message: r.message, log: (r as { log?: string }).log ?? rt.log } });
  }
}

export const useStore = create<State>((set, get) => {
  const commit = (p: Project) => {
    history.push(snapshot(get().project));
    set({ project: { ...p, updatedAt: new Date().toISOString() }, dirty: true, canUndo: history.canUndo, canRedo: history.canRedo });
  };
  /** CapCut rule: a locked track's clips cannot be moved, trimmed, split,
   * deleted, duplicated, pasted onto or re-keyframed — enforced HERE, in the
   * store, so toolbar buttons, keyboard shortcuts, the context menu and
   * panel controls are all blocked equally (previously only the timeline's
   * mouse-drag handler checked the lock, and Delete/Ctrl+V bypassed it). */
  const lockedGuard = (clipId: string | null): boolean => {
    if (!clipId) return false;
    const p = get().project;
    const clip = p.clips.find(c => c.id === clipId);
    const track = clip ? p.tracks.find(t => t.id === clip.trackId) : undefined;
    if (track?.locked) {
      set({ notice: `Track "${track.name}" is locked — unlock it to edit its clips.` });
      return true;
    }
    return false;
  };
  const trackLockedGuard = (trackId: string): boolean => {
    const track = get().project.tracks.find(t => t.id === trackId);
    if (track?.locked) {
      set({ notice: `Track "${track.name}" is locked — unlock it to add clips.` });
      return true;
    }
    return false;
  };
  return {
    view: 'home',
    project: createSampleProject(),
    selectedClipId: null, selectedIds: [], selectedTrackId: 'track-video', clipboard: null, playhead: 14, playing: false, pxPerSec: 28,
    dirty: false, notice: null, canUndo: false, canRedo: false,
    openPanel: null,
    setOpenPanel: p => set({ openPanel: p }),
    keyframeRecord: false,
    setKeyframeRecord: b => set({ keyframeRecord: b }),
    onionSkin: false,
    setOnionSkin: b => set({ onionSkin: b }),
    sidePanelTab: 'animate',
    setSidePanelTab: t => set({ sidePanelTab: t }),
    setClipProps: (id, patch, doCommit = true) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      const next = { ...p, clips: p.clips.map(c => c.id === id ? { ...c, properties: { ...c.properties, ...patch } } : c) };
      if (doCommit) commit(next); else set({ project: next, dirty: true });
    },
    addTransformKeyframes: (clipId, props, atTime, doCommit = true) => {
      if (lockedGuard(clipId)) return;
      const p = get().project;
      const clip = p.clips.find(c => c.id === clipId); if (!clip) return;
      const t = Math.round(atTime * 100) / 100;
      const kept = clip.keyframes.filter(k => !(Math.abs(k.time - t) < 0.001 && ['x', 'y', 'scale', 'rotation', 'opacity'].includes(k.property) && props[k.property as keyof typeof props] !== undefined));
      const added = (Object.entries(props) as [string, number][]).map(([property, value]) => ({ id: uid(), time: t, property, value, easing: 'linear' }));
      const next = { ...p, clips: p.clips.map(c => c.id === clipId ? { ...c, keyframes: [...kept, ...added].sort((a, b) => a.time - b.time) } : c) };
      // Phase 11: commit=false serves live preview drags (beginHistory
      // already captured the pre-drag snapshot — one undo step total).
      if (doCommit) commit(next); else set({ project: next, dirty: true });
    },
    deleteKeyframe: (clipId, keyframeId) => {
      if (lockedGuard(clipId)) return;
      const p = get().project;
      commit({ ...p, clips: p.clips.map(c => c.id === clipId ? { ...c, keyframes: c.keyframes.filter(k => k.id !== keyframeId) } : c) });
    },
    exportOutputPath: null,
    setExportOutputPath: p => set({ exportOutputPath: p }),
    previewQuality: loadPreviewQuality(),
    setPreviewQuality: q => {
      try { localStorage.setItem(LS_PREVIEW_QUALITY, q); } catch { /* persistence is best-effort */ }
      set({ previewQuality: q });
    },
    previewFps: 0,
    setPreviewFps: n => { if (Math.abs(get().previewFps - n) >= 1) set({ previewFps: Math.round(n) }); },
    exportRt: { status: 'idle', progress: 0, stage: '', startedAt: null, elapsedSec: 0, message: null, outputPath: null, log: null, history: [] },
    exportQueue: [],
    startExport: async () => {
      const s = get();
      if (s.exportRt.status === 'rendering') return;
      const project = s.project;
      const fmt = (project.settings.exportFormat || 'MP4').toUpperCase();
      let outputPath = s.exportOutputPath;
      if (!outputPath) {
        const pick = await bridge().exportPickOutput(project.name, fmt);
        if (!pick.ok || !pick.path) {
          if (!bridge().isElectron) {
            const r = await bridge().exportStart(project, {});
            set({ exportRt: { ...get().exportRt, status: 'error', message: r.message, log: (r as { log?: string }).log ?? null } });
          }
          return;
        }
        outputPath = pick.path;
        set({ exportOutputPath: outputPath });
      }
      await performExport(get, set, project, outputPath);
      void get().processExportQueue();
    },
    enqueueExport: async () => {
      const s = get();
      const project = s.project;
      if (project.clips.length === 0) { set({ notice: 'Timeline is empty — add clips before queueing an export.' }); return; }
      const fmt = (project.settings.exportFormat || 'MP4').toUpperCase();
      const pick = await bridge().exportPickOutput(project.name, fmt);
      if (!pick.ok || !pick.path) {
        if (!bridge().isElectron) set({ notice: 'Choosing an output file needs the desktop app — the render queue is unavailable in browser preview.' });
        return;
      }
      const item: ExportQueueItem = {
        id: uid(), projectName: project.name, format: fmt,
        width: project.width, height: project.height, fps: project.fps,
        quality: project.settings.exportQuality, audioBitrate: project.settings.exportAudioBitrate || '160k',
        outputPath: pick.path, status: 'queued', message: null,
        enqueuedAt: new Date().toISOString(),
        project: JSON.parse(JSON.stringify(project)) as Project,
      };
      set({ exportQueue: [...get().exportQueue, item], notice: `Queued export: ${fmt} → ${pick.path}` });
      void get().processExportQueue();
    },
    processExportQueue: async () => {
      // Strictly one render at a time: bail if a render (manual or queued)
      // is already running — its completion re-kicks this processor.
      if (get().exportRt.status === 'rendering') return;
      const next = get().exportQueue.find(q => q.status === 'queued');
      if (!next) return;
      set({ exportQueue: get().exportQueue.map(q => q.id === next.id ? { ...q, status: 'rendering' as const } : q) });
      await performExport(get, set, next.project, next.outputPath, {
        format: next.format, width: next.width, height: next.height, fps: next.fps,
        quality: next.quality, audioBitrate: next.audioBitrate,
      });
      const rt = get().exportRt;
      const finalStatus = rt.status === 'done' ? 'done' as const : rt.status === 'cancelled' ? 'cancelled' as const : 'error' as const;
      set({
        exportQueue: get().exportQueue.map(q => q.id === next.id
          ? { ...q, status: finalStatus, message: rt.message }
          : q),
      });
      void get().processExportQueue();
    },
    importSubtitles: async () => {
      let res: Awaited<ReturnType<ReturnType<typeof bridge>['subtitlesImport']>>;
      try { res = await bridge().subtitlesImport(); }
      catch (e) { set({ notice: `Subtitle import failed: ${(e as Error).message}` }); return; }
      if (!res.ok || res.text == null) {
        if (res.message && !/cancel|no file/i.test(res.message)) set({ notice: `Subtitle import failed: ${res.message}` });
        return;
      }
      const { cues, skipped } = parseSrt(res.text);
      if (cues.length === 0) { set({ notice: `No valid subtitle cues found in ${res.name || 'that file'} — nothing imported.` }); return; }
      const p = get().project;
      let tracks = p.tracks;
      let track = tracks.find(t => t.kind === 'text');
      if (!track) {
        track = { id: uid(), name: 'Subtitles', kind: 'text' as const, locked: false, visible: true, muted: false };
        tracks = [...tracks, track];
      }
      if (trackLockedGuard(track.id)) return;
      const clips = subtitleClipsFromCues(cues, track.id);
      commit({ ...p, tracks, clips: [...p.clips, ...clips] });
      set({ notice: `Imported ${clips.length} subtitle cue(s)${skipped ? ` — ${skipped} malformed block(s) skipped` : ''} onto “${track.name}”. Edit them like any text clip.` });
    },
    exportSubtitles: async () => {
      const p = get().project;
      const srt = toSrt(p.clips);
      if (!srt) { set({ notice: 'No text clips with content to export as subtitles.' }); return; }
      let res: Awaited<ReturnType<ReturnType<typeof bridge>['subtitlesExport']>>;
      try { res = await bridge().subtitlesExport(srt, p.name || 'subtitles'); }
      catch (e) { set({ notice: `Subtitle export failed: ${(e as Error).message}` }); return; }
      if (!res.ok) {
        if (res.message && !/cancel/i.test(res.message)) set({ notice: `Subtitle export failed: ${res.message}` });
        return;
      }
      set({ notice: `Subtitles exported${res.path ? ` to ${res.path}` : ''}.` });
    },
    removeQueueItem: id => {
      const item = get().exportQueue.find(q => q.id === id);
      if (!item || item.status === 'rendering') return;
      set({ exportQueue: get().exportQueue.filter(q => q.id !== id) });
    },
    clearFinishedQueue: () => {
      set({ exportQueue: get().exportQueue.filter(q => q.status === 'queued' || q.status === 'rendering') });
    },
    cancelExport: async () => {
      const r = await bridge().exportCancel();
      const rt = get().exportRt;
      set({ exportRt: { ...rt, status: r.ok ? 'cancelled' : rt.status, progress: 0, message: r.ok ? 'Export cancelled.' : (r.message || rt.message) } });
    },
    setView: v => set({ view: v }),
    setNotice: n => set({ notice: n }),
    loadProject: p => {
      history.clear();
      // Upgrade legacy character profiles (pre-Phase-4 .nxcs files) on load.
      const project = { ...p, characters: (p.characters || []).map(normalizeCharacter) };
      set({ project, selectedClipId: null, selectedIds: [], selectedTrackId: project.tracks[0]?.id ?? null, playhead: 0, dirty: false, canUndo: false, canRedo: false });
    },
    newProject: () => { const p = createEmptyProject('Untitled Project'); history.clear(); set({ project: p, selectedClipId: null, selectedIds: [], selectedTrackId: p.tracks[0]?.id ?? null, playhead: 0, dirty: false, canUndo: false, canRedo: false }); },
    renameProject: name => commit({ ...get().project, name }),
    setProjectSettings: patch => commit({ ...get().project, ...patch }),
    addAssets: assets => commit({ ...get().project, assets: [...get().project.assets, ...assets] }),
    addCharacter: partial => {
      const c = createCharacterProfile(partial);
      commit({ ...get().project, characters: [...get().project.characters, c] });
      return c.id;
    },
    updateCharacter: (id, patch, doCommit = true) => {
      const p = get().project;
      const next = { ...p, characters: p.characters.map(c => c.id === id ? applyCharacterPatch(c, patch) : c) };
      // Phase 11: commit=false for live drags (face-anchor editor) —
      // beginHistory at drag start keeps it one undo step.
      if (doCommit) commit(next); else set({ project: next, dirty: true });
    },
    saveCharacterVersion: (id, note) => {
      const p = get().project;
      commit({ ...p, characters: p.characters.map(c => c.id === id ? saveCharacterVersionShared(c, note) : c) });
      set({ notice: 'Character version saved.' });
    },
    restoreCharacterVersion: (id, versionId) => {
      const p = get().project;
      const target = p.characters.find(c => c.id === id);
      const restored = target ? restoreCharacterShared(target, versionId) : null;
      if (!restored) { set({ notice: 'That version no longer exists.' }); return; }
      commit({ ...p, characters: p.characters.map(c => c.id === id ? restored : c) });
      set({ notice: `Restored "${restored.name}" to the selected version.` });
    },
    duplicateCharacter: id => {
      const p = get().project;
      const src = p.characters.find(c => c.id === id); if (!src) return;
      commit({ ...p, characters: [...p.characters, duplicateCharacterShared(src)] });
    },
    deleteCharacter: id => {
      const p = get().project;
      commit({ ...p, characters: p.characters.filter(c => c.id !== id) });
    },
    addCharacterToTimeline: id => {
      const p = get().project;
      const c = p.characters.find(x => x.id === id); if (!c) return;
      const track = p.tracks.find(t => t.kind === 'character') || p.tracks[0];
      if (trackLockedGuard(track.id)) return;
      const clip = buildCharacterClip(normalizeCharacter(c), track.id, get().playhead, 4);
      if (!clip) { set({ notice: `"${c.name}" has no image yet — add a reference/front view in Character Studio first.` }); return; }
      commit({ ...p, clips: [...p.clips, clip] });
      set({ selectedClipId: clip.id, view: 'editor', sidePanelTab: 'animate', notice: `"${c.name}" added to the Character track at ${get().playhead.toFixed(1)}s — animate it from the Animation side panel.` });
    },
    addClipFromAsset: asset => {
      const p = get().project;
      const trackKind = asset.kind === 'video' ? 'video' : asset.kind === 'audio' ? 'audio' : asset.kind === 'image' ? 'video' : 'video';
      const track = p.tracks.find(t => t.kind === trackKind) || p.tracks[0];
      if (trackLockedGuard(track.id)) return;
      const end = p.clips.filter(c => c.trackId === track.id).reduce((m, c) => Math.max(m, c.start + c.duration), 0);
      const dur = asset.duration > 0 ? asset.duration : 5;
      const clip: Clip = {
        id: uid(), trackId: track.id, assetId: asset.id, name: asset.name,
        type: asset.kind === 'model' ? 'character' : (asset.kind as Clip['type']),
        start: end, duration: dur, in: 0, out: dur,
        properties: defaultProperties(), keyframes: [],
      };
      commit({ ...p, clips: [...p.clips, clip] });
      set({ selectedClipId: clip.id });
    },
    addClipFromAssetAt: (asset, trackId, start) => {
      const p = get().project;
      const track = p.tracks.find(t => t.id === trackId);
      if (!track) return false;
      if (trackLockedGuard(track.id)) return false;
      const clipType: Clip['type'] | null =
        asset.kind === 'audio' ? 'audio'
        : asset.kind === 'video' ? 'video'
        : asset.kind === 'image' ? 'image'
        : asset.kind === 'model' ? 'character' : null;
      const fits = clipType === 'audio' ? track.kind === 'audio'
        : clipType === 'character' ? track.kind === 'character'
        : clipType ? (track.kind === 'video' || track.kind === 'character') : false;
      if (!clipType || !fits) {
        set({ notice: `"${asset.name}" (${asset.kind}) can't go on the ${track.name} track — drop it on a ${clipType === 'audio' ? 'audio' : clipType === 'character' ? 'character' : 'video'} track.` });
        return false;
      }
      const dur = asset.duration > 0 ? asset.duration : 5;
      const clip: Clip = {
        id: uid(), trackId: track.id, assetId: asset.id, name: asset.name, type: clipType,
        start: Math.max(0, start), duration: dur, in: 0, out: dur,
        properties: defaultProperties(), keyframes: [],
      };
      commit({ ...p, clips: [...p.clips, clip] });
      set({ selectedClipId: clip.id, notice: `"${asset.name}" added to ${track.name} at ${clip.start.toFixed(1)}s.` });
      return true;
    },
    addCharacterToTimelineAt: (id, trackId, start) => {
      const p = get().project;
      const c = p.characters.find(x => x.id === id);
      const track = p.tracks.find(t => t.id === trackId);
      if (!c || !track) return false;
      if (track.kind !== 'character') { set({ notice: `"${c.name}" is a character — drop it on the Character track.` }); return false; }
      if (trackLockedGuard(track.id)) return false;
      const clip = buildCharacterClip(normalizeCharacter(c), track.id, Math.max(0, start), 4);
      if (!clip) { set({ notice: `"${c.name}" has no image yet — add a reference/front view in Character Studio first.` }); return false; }
      commit({ ...p, clips: [...p.clips, clip] });
      set({ selectedClipId: clip.id, sidePanelTab: 'animate', notice: `"${c.name}" added to the Character track at ${clip.start.toFixed(1)}s — animate it from the Animation side panel.` });
      return true;
    },
    applyLipSync: (id, data) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      commit({ ...p, clips: p.clips.map(c => c.id === id ? { ...c, lipSync: data } : c) });
    },
    clearLipSync: id => {
      if (lockedGuard(id)) return;
      const p = get().project;
      commit({ ...p, clips: p.clips.map(c => c.id === id ? { ...c, lipSync: null } : c) });
    },
    setClipFaceAnchors: (id, anchors, doCommit = true) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      const next = { ...p, clips: p.clips.map(c => c.id === id ? { ...c, faceAnchors: anchors } : c) };
      if (doCommit) commit(next); else set({ project: next, dirty: true });
    },
    addTextClip: () => {
      const p = get().project;
      const track = p.tracks.find(t => t.kind === 'text')!;
      if (trackLockedGuard(track.id)) return;
      const clip: Clip = {
        id: uid(), trackId: track.id, assetId: null, name: 'Text', type: 'text',
        start: get().playhead, duration: 4, in: 0, out: 4,
        properties: defaultProperties({ text: 'Best Friends Forever!', fontSize: 56 }), keyframes: [],
      };
      commit({ ...p, clips: [...p.clips, clip] });
      set({ selectedClipId: clip.id });
    },
    updateClip: (id, patch, doCommit = true) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      const next = { ...p, clips: p.clips.map(c => c.id === id ? { ...c, ...patch } : c) };
      if (doCommit) commit(next); else set({ project: next, dirty: true });
    },
    updateClipProps: (id, patch) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      commit({ ...p, clips: p.clips.map(c => c.id === id ? { ...c, properties: { ...c.properties, ...patch } } : c) });
    },
    moveClipTo: (id, start, doCommit = true) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      const clip = p.clips.find(c => c.id === id); if (!clip) return;
      // Phase 8: a grouped clip drags its whole compound unit with it.
      const members = groupMembers(p.clips, clip.groupId);
      if (members.length > 1) {
        if (members.some(m => lockedGuard(m.id))) return;
        const delta = Math.max(0, start) - clip.start;
        const minStart = Math.min(...members.map(m => m.start));
        const shift = Math.max(delta, -minStart); // never push the block before 0
        const ids = new Set(members.map(m => m.id));
        const next = { ...p, clips: p.clips.map(c => ids.has(c.id) ? moveClip(c, c.start + shift) : c) };
        if (doCommit) commit(next); else set({ project: next, dirty: true });
        return;
      }
      const next = { ...p, clips: p.clips.map(c => c.id === id ? moveClip(c, start) : c) };
      if (doCommit) commit(next); else set({ project: next, dirty: true });
    },
    trimClipTo: (id, edge, time, doCommit = true) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      const clip = p.clips.find(c => c.id === id); if (!clip) return;
      const assetDur = (c: Clip) => p.assets.find(a => a.id === c.assetId)?.duration || 0;
      // Phase 8: trimming a compound unit's block edge trims the block —
      // members touching that edge are re-trimmed; on a start-edge trim
      // the inner members shift with the block. Trimming an inner edge
      // stays an individual trim (the group link is kept).
      const members = groupMembers(p.clips, clip.groupId);
      if (members.length > 1) {
        const bounds = groupBounds(members);
        const EPS = 0.01;
        const touchesStart = Math.abs(clip.start - bounds.start) < EPS;
        const touchesEnd = Math.abs(clip.start + clip.duration - bounds.end) < EPS;
        if ((edge === 'start' && touchesStart) || (edge === 'end' && touchesEnd)) {
          if (members.some(m => lockedGuard(m.id))) return;
          const delta = edge === 'start' ? time - bounds.start : time - bounds.end;
          const ids = new Set(members.map(m => m.id));
          const nextClips = p.clips.map(c => {
            if (!ids.has(c.id)) return c;
            const cTouchesStart = Math.abs(c.start - bounds.start) < EPS;
            const cTouchesEnd = Math.abs(c.start + c.duration - bounds.end) < EPS;
            if (edge === 'start') {
              if (cTouchesStart) return clampTrim(c, 'start', c.start + delta, assetDur(c));
              return moveClip(c, c.start + delta);
            }
            if (cTouchesEnd) return clampTrim(c, 'end', c.start + c.duration + delta, assetDur(c));
            return c;
          });
          const next = { ...p, clips: nextClips };
          if (doCommit) commit(next); else set({ project: next, dirty: true });
          return;
        }
      }
      const trimmed = clampTrim(clip, edge, time, assetDur(clip));
      const next = { ...p, clips: p.clips.map(c => c.id === id ? trimmed : c) };
      if (doCommit) commit(next); else set({ project: next, dirty: true });
    },
    splitAtPlayhead: () => {
      const { project: p, selectedClipId, playhead } = get();
      const lockedIds = new Set(p.tracks.filter(t => t.locked).map(t => t.id));
      const inside = (c: Clip) => playhead > c.start && playhead < c.start + c.duration;
      // With a clip selected, split means THAT clip (CapCut semantics) —
      // never silently substitute another clip under the playhead. Only with
      // no selection do we fall back to a clip under the playhead.
      const selected = selectedClipId ? p.clips.find(c => c.id === selectedClipId) : undefined;
      let target: Clip | undefined;
      if (selected) {
        if (lockedIds.has(selected.trackId)) { set({ notice: 'That clip is on a locked track — unlock the track to split it.' }); return; }
        if (!inside(selected)) { set({ notice: 'Place the playhead inside the selected clip to split it.' }); return; }
        target = selected;
      } else {
        target = p.clips.find(c => inside(c) && !lockedIds.has(c.trackId));
        if (!target) {
          if (p.clips.some(c => inside(c))) { set({ notice: 'That clip is on a locked track — unlock the track to split it.' }); return; }
          set({ notice: 'Place the playhead inside a clip to split it.' }); return;
        }
      }
      const pair = splitClip(target, playhead);
      if (!pair) return;
      commit({ ...p, clips: p.clips.flatMap(c => c.id === target.id ? pair : [c]) });
      set({ selectedClipId: pair[1].id, notice: `Split "${target.name}" at ${playhead.toFixed(2)}s` });
    },
    deleteSelected: () => {
      const { project: p, selectedClipId } = get(); if (!selectedClipId) return;
      if (lockedGuard(selectedClipId)) return;
      const clip = p.clips.find(c => c.id === selectedClipId); if (!clip) return;
      // Phase 8: deleting a grouped clip deletes the whole compound unit.
      const members = groupMembers(p.clips, clip.groupId);
      if (members.length > 1) {
        if (members.some(m => lockedGuard(m.id))) return;
        const ids = new Set(members.map(m => m.id));
        commit({ ...p, clips: p.clips.filter(c => !ids.has(c.id)) });
        set({ selectedClipId: null, selectedIds: [], notice: `Deleted compound group (${members.length} clips).` });
        return;
      }
      commit({ ...p, clips: p.clips.filter(c => c.id !== selectedClipId) });
      set({ selectedClipId: null, selectedIds: [] });
    },
    duplicateSelected: () => {
      const { project: p, selectedClipId } = get();
      if (lockedGuard(selectedClipId)) return;
      const clip = p.clips.find(c => c.id === selectedClipId); if (!clip) return;
      // Phase 8: duplicating a grouped clip duplicates the whole unit,
      // offset by the group's span, under a fresh group id.
      const members = groupMembers(p.clips, clip.groupId);
      if (members.length > 1) {
        if (members.some(m => lockedGuard(m.id))) return;
        const bounds = groupBounds(members);
        const span = bounds.end - bounds.start;
        const newGroup = uid();
        const copies = members.map(m => ({
          ...m, id: uid(), start: m.start + span, groupId: newGroup,
          keyframes: m.keyframes.map(k => ({ ...k, id: uid(), time: k.time + span })),
        }));
        commit({ ...p, clips: [...p.clips, ...copies] });
        const firstCopy = copies.find(c => c.id !== undefined && members[0] && c.start === members[0].start + span) || copies[0];
        set({ selectedClipId: firstCopy.id, selectedIds: copies.map(c => c.id), notice: `Duplicated compound group (${copies.length} clips).` });
        return;
      }
      // Keyframe times are ABSOLUTE (Phase 5): the copy starts one duration
      // later, so its keyframes shift by the same amount — otherwise the
      // duplicate silently replays the original's animation timing.
      const copy: Clip = { ...clip, id: uid(), start: clip.start + clip.duration, keyframes: clip.keyframes.map(k => ({ ...k, id: uid(), time: k.time + clip.duration })) };
      commit({ ...p, clips: [...p.clips, copy] });
      set({ selectedClipId: copy.id, selectedIds: [copy.id] });
    },
    copySelected: () => {
      const clip = get().project.clips.find(c => c.id === get().selectedClipId);
      if (clip) set({ clipboard: snapshot(clip as unknown as Project) as unknown as Clip, notice: `Copied "${clip.name}"` });
    },
    cutSelected: () => {
      const { selectedClipId } = get(); if (!selectedClipId) return;
      if (lockedGuard(selectedClipId)) return;
      get().copySelected();
      get().deleteSelected();
      set({ notice: 'Cut to clipboard — Ctrl+V pastes at the playhead.' });
    },
    paste: () => {
      const { project: p, clipboard, playhead } = get(); if (!clipboard) return;
      if (trackLockedGuard(clipboard.trackId)) return;
      // Same absolute-time rule as duplicate: shift the clipboard clip's
      // keyframes by the paste offset and give them fresh ids.
      const shift = playhead - clipboard.start;
      const copy: Clip = { ...clipboard, id: uid(), start: playhead, keyframes: clipboard.keyframes.map(k => ({ ...k, id: uid(), time: k.time + shift })) };
      commit({ ...p, clips: [...p.clips, copy] });
      set({ selectedClipId: copy.id });
    },
    select: id => {
      const clip = id ? get().project.clips.find(c => c.id === id) : undefined;
      set({ selectedClipId: id, selectedIds: id ? [id] : [], ...(clip ? { selectedTrackId: clip.trackId } : {}) });
    },
    toggleSelectClip: id => {
      const s = get();
      const has = s.selectedIds.includes(id);
      const next = has ? s.selectedIds.filter(x => x !== id) : [...s.selectedIds, id];
      const clip = get().project.clips.find(c => c.id === id);
      set({
        selectedIds: next,
        selectedClipId: has ? (next[next.length - 1] ?? null) : id,
        ...(clip ? { selectedTrackId: clip.trackId } : {}),
      });
    },
    updateClipEffects: (id, patch) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      const clip = p.clips.find(c => c.id === id); if (!clip) return;
      const merged = { ...clipEffectsOf(clip), ...patch };
      commit({ ...p, clips: p.clips.map(c => c.id === id ? { ...c, effects: merged } : c) });
    },
    setClipTransition: (id, t) => {
      if (lockedGuard(id)) return;
      const p = get().project;
      commit({ ...p, clips: p.clips.map(c => c.id === id ? { ...c, transitionIn: t } : c) });
    },
    groupSelected: () => {
      const s = get();
      const p = s.project;
      // Trust the multi-selection only while it still contains the primary
      // selection; other actions (split, paste…) replace the selection
      // without maintaining the multi-select list.
      const ids = s.selectedClipId && s.selectedIds.includes(s.selectedClipId) ? s.selectedIds : (s.selectedClipId ? [s.selectedClipId] : s.selectedIds);
      const clips = ids.map(id => p.clips.find(c => c.id === id)).filter(Boolean) as Clip[];
      if (clips.length < 2) { set({ notice: 'Select at least two clips to make a compound group (Ctrl+click clips to multi-select).' }); return; }
      if (clips.some(c => lockedGuard(c.id))) return;
      const gid = uid();
      const idSet = new Set(clips.map(c => c.id));
      commit({ ...p, clips: p.clips.map(c => idSet.has(c.id) ? { ...c, groupId: gid } : c) });
      set({ notice: `Compound group created from ${clips.length} clips — they now move, trim (block edges) and delete as one. Ungroup from the clip menu.` });
    },
    ungroupSelected: () => {
      const s = get();
      const p = s.project;
      const clip = p.clips.find(c => c.id === s.selectedClipId);
      if (!clip?.groupId) { set({ notice: 'The selected clip is not part of a compound group.' }); return; }
      const members = groupMembers(p.clips, clip.groupId);
      if (members.some(m => lockedGuard(m.id))) return;
      const ids = new Set(members.map(m => m.id));
      commit({ ...p, clips: p.clips.map(c => ids.has(c.id) ? { ...c, groupId: null } : c) });
      set({ notice: `Ungrouped ${members.length} clips — every clip is back to an individual, editable clip (lossless).` });
    },
    selectTrack: id => set({ selectedTrackId: id }),
    addTrack: kind => {
      const p = get().project;
      const base: Record<TrackKind, string> = { video: 'Video', character: 'Character', text: 'Text', audio: 'Audio', effect: 'Effects' };
      let n = p.tracks.filter(t => t.kind === kind).length + 1;
      let name = `${base[kind]} ${n}`;
      while (p.tracks.some(t => t.name === name)) { n += 1; name = `${base[kind]} ${n}`; }
      const track = { id: uid(), kind, name, locked: false, visible: true, muted: false };
      // Insert right after the last track of the same kind (CapCut groups
      // tracks by type); fall back to appending at the end.
      const lastSameKind = p.tracks.map(t => t.kind).lastIndexOf(kind);
      const tracks = lastSameKind >= 0
        ? [...p.tracks.slice(0, lastSameKind + 1), track, ...p.tracks.slice(lastSameKind + 1)]
        : [...p.tracks, track];
      commit({ ...p, tracks });
      set({ selectedTrackId: track.id, notice: `Added track "${name}".` });
    },
    beginHistory: () => {
      // Drag-transaction support: pointer handlers mutate the project with
      // commit=false for live feedback; calling this ONCE at pointer-down
      // records the pre-drag snapshot so a single Ctrl+Z undoes the whole
      // drag. (The old code "committed" on pointer-UP via a dummy
      // setProjectSettings({}), which pushed the ALREADY-mutated project as
      // the undo snapshot — undo after any drag was a silent no-op.)
      history.push(snapshot(get().project));
      set({ canUndo: history.canUndo, canRedo: history.canRedo });
    },
    toggleTrack: (id, field) => {
      const p = get().project;
      commit({ ...p, tracks: p.tracks.map(t => t.id === id ? { ...t, [field]: !t[field] } : t) });
    },
    setPlayhead: t => set({ playhead: Math.max(0, t) }),
    setPlaying: b => {
      // Pressing Play with the playhead parked at the end used to stop
      // instantly (the rAF loop saw t >= duration and paused). CapCut
      // restarts from the beginning instead.
      if (b) {
        const dur = projectDuration(get().project);
        if (dur > 0 && get().playhead >= dur - 1e-6) set({ playhead: 0 });
      }
      set({ playing: b });
    },
    setZoom: px => set({ pxPerSec: Math.min(120, Math.max(6, px)) }),
    undo: () => {
      const prev = history.undo(snapshot(get().project));
      if (prev) set({ project: prev, dirty: true, canUndo: history.canUndo, canRedo: history.canRedo });
    },
    redo: () => {
      const next = history.redo(snapshot(get().project));
      if (next) set({ project: next, dirty: true, canUndo: history.canUndo, canRedo: history.canRedo });
    },
  };
});

// Single export-progress subscription feeding the store's export runtime —
// the floating Export dialog, the right-stack teaser and any future surface
// all read the same state (one pipeline, one source of truth).
if (typeof window !== 'undefined') {
  bridge().onExportProgress(p => {
    const rt = useStore.getState().exportRt;
    if (rt.status === 'rendering') {
      useStore.setState({ exportRt: { ...rt, progress: p.percent, stage: p.stage || rt.stage } });
    }
  });
}

// Phase 11: QA handle — the Electron/web verification harnesses drive and
// assert against the real store instead of scraping pixels for state.
if (typeof window !== 'undefined') {
  (window as unknown as { __nxStore?: typeof useStore }).__nxStore = useStore;
}

// Autosave recovery every 30s when dirty
if (typeof window !== 'undefined') {
  setInterval(() => {
    const s = useStore.getState();
    if (s.dirty) void bridge().projectAutosave(s.project);
  }, 30000);
}
