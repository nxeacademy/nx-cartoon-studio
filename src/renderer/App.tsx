import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, SkipBack, SkipForward, Scissors, Copy, ClipboardPaste, Trash2, Undo2, Redo2,
  Lock, LockOpen, Eye, EyeOff, Plus, Search, Upload, Home, Bot, User, Clapperboard,
  Music, FolderOpen, LayoutTemplate, Rocket, Settings, Cpu, Film, Type, Sparkles, Volume2, Maximize,
  FileVideo, FileAudio, FileImage, Box, Save, FolderPlus, X, Check, AlertTriangle, KeyRound, Gauge,
  LogoPlay, NavAnimationIcon, BackgroundsIcon, EffectsIcon, TransitionsIcon, StickersIcon,
  CameraIcon, SnapIcon, ZoomIcon, StatusCheckIcon, InfoIcon,
} from './icons';
import { useStore, type PanelId } from './store';
import CharacterStudio from './CharacterStudio';
import AiDirectorView, { directorBuildOptions } from './AiDirector';
import { buildDirectorTimeline } from '@shared/director';
import FloatingPanel, { type PanelVariant } from './FloatingPanel';
import { bridge, type AiChatHandle } from './bridge';
import { AI_TASKS, historyTotals, resolveTaskConfig, taskLabel, type AiTaskId } from '@shared/ai';
import type { AiHistoryEntry, AiTaskConfig } from '@shared/types';
import {
  ALL_PRESETS, AnimationPresetLibrary, LipSyncPanel, BlinkPanel, FrameStrip, RigEditor,
  bodyPoseTransform, clipKeyframeTimes, neighborKeyframeTimes, poseToClipKeyframes,
  presetToClipKeyframes, removeClipKeyframesAt, sampleClipPose, setClipKeyframesEasing,
  tracksToClipKeyframes, upsertClipKeyframes,
} from '../features/animation';
import type { AnimationPreset, EasingName, Pose, PropertyTrack } from '../features/animation';
import PixiCharacterStage, { type PixiStageState } from './PixiCharacterStage';
import type { AiSettings, Asset, Clip, Project } from '@shared/types';
import { TEMPLATES, buildTemplateProject } from './templates';
import { characterLeftPct, clipsAtTime, formatTimecode, projectDuration, sampleTransformProps } from '@shared/timeline';
import { faceAnchorsFor } from '../features/animation/facial';
import type { LipSyncResult } from '../features/animation';
import { FaceOverlays } from '../features/animation/components/FaceOverlays';
import FaceAnchorEditor from './FaceAnchorEditor';
import { startPointerDrag } from './pointerDrag';
import { useAudioPeaks, peaksPath } from './audioPeaks';
import { cssImageUrl, pathToFileUrl } from '@shared/fileUrl';
import { clipEffectsOf, cssClipPathFor, cssFilterFor, effectiveDuration, normalizeTransition, TRANSITION_TYPES } from '@shared/effects';
import { fadeGainAt } from '@shared/audio';
import { fpsFromSamples, formatBytes, formatDuration, summarizeProject } from '@shared/perf';
import { PREVIEW_QUALITY_FACTORS, type PreviewQuality } from './store';
import { useChromaUrl } from './chromaPreview';
import AudioStudio from './AudioStudio';
import DocumentaryStudio from './DocumentaryStudio';
import type { ClipEffects, TransitionType } from '@shared/types';

/** Top nav (Boss's FINAL float scope, 2026-12-03 correction #2): studio
 * modules are docked views; ONLY NVIDIA AI and Export open as floats. */
const NAV: { view?: string; panel?: PanelId; label: string; icon: React.ReactNode }[] = [
  { view: 'home', label: 'Home', icon: <Home size={15} /> },
  { view: 'ai-director', label: 'AI Director', icon: <Bot size={15} /> },
  { view: 'characters', label: 'Character Studio', icon: <User size={15} /> },
  { view: 'animation', label: 'Animation', icon: <NavAnimationIcon size={15} /> },
  { view: 'editor', label: 'Video Editor', icon: <Film size={15} /> },
  { view: 'audio', label: 'Audio', icon: <Music size={15} /> },
  { view: 'documentary', label: 'Documentary', icon: <Clapperboard size={15} /> },
  { view: 'assets', label: 'Asset Library', icon: <FolderOpen size={15} /> },
  { view: 'templates', label: 'Templates', icon: <LayoutTemplate size={15} /> },
  { panel: 'export', label: 'Export', icon: <Rocket size={15} /> },
];

/* All media URLs go through shared/fileUrl: raw paths with spaces, '#', '%'
 * or Bangla characters used to produce invalid file:// URLs (and one
 * unquoted CSS url() in the timeline) — clips rendered as dark labels. */
function assetUrl(asset: Asset): string {
  return pathToFileUrl(asset.sourcePath);
}
function thumbUrl(asset: Asset): string | null {
  return asset.thumbnail ? pathToFileUrl(asset.thumbnail) : null;
}

/* ---------------- Top bar ---------------- */
function TopBar() {
  const { view, setView, openPanel, setOpenPanel, project, dirty, newProject, loadProject, setNotice } = useStore();
  const [saving, setSaving] = useState(false);
  const save = async (saveAs: boolean) => {
    setSaving(true);
    const r = await bridge().projectSave(useStore.getState().project, saveAs);
    setSaving(false);
    if (r.ok && r.project) { loadProject(r.project); setNotice(`Project saved: ${r.project.filePath}`); }
    else if (r.message && r.message !== 'Save cancelled') setNotice(r.message);
  };
  const open = async () => {
    const r = await bridge().projectOpen();
    if (r.ok && r.project) { loadProject(r.project); setView('editor'); setNotice(`Opened ${r.project.name}`); }
    else if (r.message && r.message !== 'Open cancelled') setNotice(r.message);
  };
  return (
    <header className="flex items-center gap-1.5 px-2.5 h-[52px] shrink-0 border-b border-[#2E2A6E]" style={{ background: 'linear-gradient(180deg,#171D48,#10142F)' }}>
      <div className="flex items-center gap-2 pr-1">
        <LogoPlay size={32} />
        <div className="leading-tight">
          <div className="font-bold text-[15px]">NX Cartoon Studio</div>
          <div className="text-[10px] text-nx-muted">Create. Animate. Edit. Produce.</div>
        </div>
      </div>
      <nav className="flex items-center gap-1 flex-1 overflow-x-auto">
        {NAV.map(n => {
          const active = n.panel ? openPanel === n.panel : view === n.view;
          return (
            <button key={n.label} onClick={() => { if (n.panel) setOpenPanel(openPanel === n.panel ? null : n.panel); else if (n.view) setView(n.view as never); }}
              title={n.panel ? `${n.label} — opens as a floating panel` : n.label}
              className={`nx-stack-btn flex items-center gap-1 px-2.5 py-[7px] rounded-[9px] text-[11.8px] whitespace-nowrap ${active ? 'text-white font-semibold shadow-[0_4px_16px_rgba(124,58,237,.5)]' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`}
              style={active ? { background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' } : undefined}>
              {n.icon}{n.label}
            </button>
          );
        })}
        <button onClick={() => setOpenPanel(openPanel === 'nvidia' ? null : 'nvidia')} title="NVIDIA AI — opens as a floating panel" className={`nx-stack-btn flex items-center gap-1 px-2.5 py-[7px] rounded-[9px] text-[11.8px] whitespace-nowrap ${openPanel === 'nvidia' ? 'text-white font-semibold shadow-[0_4px_16px_rgba(124,58,237,.5)]' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`} style={openPanel === 'nvidia' ? { background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' } : undefined}><Cpu size={15} />NVIDIA AI</button>
        <button onClick={() => setView('settings')} title="Application Settings" className={`nx-stack-btn flex items-center px-2 py-[7px] rounded-[9px] whitespace-nowrap ${view === 'settings' ? 'text-white' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`} style={view === 'settings' ? { background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' } : undefined}><Settings size={17} /></button>
        {/* Phase 11 UI sweep: the decorative ─ ▢ ✕ glyphs that sat here
            were dead controls (the window has a real OS frame) — removed. */}
      </nav>
      <div className="flex items-center gap-1.5 shrink-0">
        {dirty && <span className="text-[11px] text-yellow-300" title="Unsaved changes">●</span>}
        <button className="px-2.5 py-1.5 rounded-lg bg-nx-panel3 text-[12px] flex items-center gap-1" onClick={() => { newProject(); setView('editor'); }}><FolderPlus size={13} />New</button>
        <button className="px-2.5 py-1.5 rounded-lg bg-nx-panel3 text-[12px] flex items-center gap-1" onClick={open}><FolderOpen size={13} />Open</button>
        <button className="nx-btn-primary px-2.5 py-1.5 rounded-lg text-white text-[12px] flex items-center gap-1" disabled={saving} onClick={() => save(false)}><Save size={13} />{saving ? 'Saving…' : 'Save'}</button>
        <button className="px-2.5 py-1.5 rounded-lg bg-nx-panel3 text-[12px]" onClick={() => save(true)}>Save As</button>
      </div>
    </header>
  );
}

/* ---------------- Media library ---------------- */

/**
 * Phase 11: import files dropped from the OS. In Electron the real path
 * comes from the preload's webUtils.getPathForFile — v1.0.0 read the
 * removed `File.path`, got `undefined` for every file, and told the user
 * to "use Import" (Boss: "drag & drop does not work at all"). In the web
 * shim the File objects themselves are imported as blob URLs.
 */
export async function importDroppedFiles(files: File[]): Promise<void> {
  const s = useStore.getState();
  if (!files.length) return;
  if (!bridge().isElectron) {
    const assets = await bridge().mediaImportFiles(files);
    if (assets.length) { s.addAssets(assets); s.setNotice(`Imported ${assets.length} asset(s) from drop.`); }
    else s.setNotice('None of the dropped files could be imported (supported: MP4, MOV, WebM, MP3, WAV, OGG, PNG, JPG, GIF, SVG).');
    return;
  }
  const paths = files.map(f => bridge().getPathForFile(f)).filter(Boolean);
  if (!paths.length) { s.setNotice('Could not read the dropped files\' paths — use Import instead.'); return; }
  const nx = window.nx as unknown as { mediaImportPaths: (p: string[]) => Promise<{ assets: Asset[] }> };
  const r = await nx.mediaImportPaths(paths);
  if (r.assets.length) s.addAssets(r.assets);
  if (paths.length < files.length || r.assets.length < paths.length) {
    s.setNotice(`Imported ${r.assets.length} of ${files.length} dropped file(s) — the rest were unsupported types or unreadable.`);
  } else if (r.assets.length) {
    s.setNotice(`Imported ${r.assets.length} asset(s) from drop.`);
  } else {
    s.setNotice('None of the dropped files could be imported (supported media types only).');
  }
}

const KIND_BADGE: Record<Asset['kind'], { label: string; bg: string }> = {
  video: { label: 'VIDEO', bg: '#2563EB' },
  image: { label: 'IMG', bg: '#7C3AED' },
  audio: { label: 'AUDIO', bg: '#0284C7' },
  model: { label: 'CHAR', bg: '#DB2777' },
  unknown: { label: 'FILE', bg: '#475569' },
};

/** Audio card face: the asset's REAL waveform (decoded peaks) + a hover
 * preview-play button. Falls back to the icon while decoding. */
function AudioThumb({ asset }: { asset: Asset }) {
  const url = assetUrl(asset);
  const peaks = useAudioPeaks(asset.id, url);
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const toggle = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current; if (!el) return;
    if (playing) { el.pause(); setPlaying(false); }
    else { void el.play().then(() => setPlaying(true)).catch(() => setPlaying(false)); }
  };
  return (
    <div className="relative w-full h-full group/audio">
      {peaks
        ? <svg viewBox="0 0 100 36" preserveAspectRatio="none" className="w-full h-full"><path d={peaksPath(peaks)} stroke="#38BDF8" strokeWidth="1.4" /></svg>
        : <div className="w-full h-full flex items-center justify-center"><FileAudio size={26} className="text-nx-cyan" /></div>}
      <span onClick={toggle} title={playing ? 'Stop preview' : 'Preview-play this audio'}
        className={`absolute inset-0 m-auto w-7 h-7 rounded-full bg-black/55 text-white items-center justify-center cursor-pointer ${playing ? 'flex' : 'hidden group-hover/audio:flex'}`}>
        {playing ? <Pause size={13} /> : <Play size={13} />}
      </span>
      <audio ref={audioRef} src={url} preload="metadata" onEnded={() => setPlaying(false)} onPause={() => setPlaying(false)} />
    </div>
  );
}

function MediaLibrary() {
  const { project, addAssets, addClipFromAsset, addClipFromAssetAt, addTextClip, setNotice } = useStore();
  const [tab, setTab] = useState<'all' | 'video' | 'image' | 'audio' | 'character'>('all');
  const [sort, setSort] = useState<'newest' | 'name' | 'duration'>('newest');
  const [q, setQ] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const importMedia = async () => {
    const r = await bridge().mediaPick();
    if (r.assets.length) { addAssets(r.assets); setNotice(`Imported ${r.assets.length} asset(s)`); }
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    await importDroppedFiles(Array.from(e.dataTransfer.files));
  };
  // Character filter: assets that belong to a character (profile art) or
  // back a character clip, plus 'model' assets.
  const charAssetIds = useMemo(() => {
    const ids = new Set<string>();
    for (const c of project.characters) {
      (c.assetIds || []).forEach(id => ids.add(id));
      if (c.primaryAssetId) ids.add(c.primaryAssetId);
      if (c.cutoutAssetId) ids.add(c.cutoutAssetId);
      if (c.views) Object.values(c.views).forEach(id => { if (id) ids.add(id); });
    }
    for (const cl of project.clips) if (cl.type === 'character' && cl.assetId) ids.add(cl.assetId);
    return ids;
  }, [project.characters, project.clips]);
  const isCharAsset = (a: Asset) => a.kind === 'model' || charAssetIds.has(a.id);
  const filtered = project.assets
    .filter(a => (tab === 'all' || (tab === 'character' ? isCharAsset(a) : a.kind === tab)) && a.name.toLowerCase().includes(q.toLowerCase()))
    .sort((x, y) => sort === 'name' ? x.name.localeCompare(y.name) : sort === 'duration' ? y.duration - x.duration : 0);
  const shown = sort === 'newest' ? [...filtered].reverse() : filtered;
  const usedCount = (id: string) => project.clips.filter(c => c.assetId === id).length;
  return (
    <div data-media-library className={`w-[218px] shrink-0 nx-panel m-1.5 mr-0 flex flex-col ${dragOver ? 'outline outline-2 outline-nx-primary' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
      <div className="p-2.5 pb-0 flex items-center justify-between">
        <span className="font-semibold text-[13px]">Media Library</span>
        <button onClick={addTextClip} className="text-[11px] px-2 py-1 rounded bg-nx-panel3 flex items-center gap-1" title="Add a text clip at the playhead"><Type size={12} />Text</button>
      </div>
      <div className="p-2.5 flex flex-col gap-2 overflow-y-auto">
        <button onClick={importMedia} className="nx-btn-primary w-full py-2 rounded-lg text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"><Upload size={14} /> Import</button>
        <button onClick={() => { void useStore.getState().importSubtitles(); }} className="w-full py-1.5 rounded-lg bg-nx-panel3 text-[12px] flex items-center justify-center gap-1.5 hover:bg-[#2C3570]" title="Import a SubRip (.srt) subtitle file as editable text clips on the text track"><Type size={13} /> Import subtitles (.srt)</button>
        <div className="flex items-center gap-1.5 bg-nx-panel2 rounded-lg px-2 border border-nx-border">
          <Search size={13} className="text-nx-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search media..." className="bg-transparent border-none text-[12px] py-1.5 w-full" />
        </div>
        <div className="flex gap-1 flex-wrap">
          {([['all', 'All'], ['video', 'Video'], ['image', 'Image'], ['audio', 'Audio'], ['character', 'Characters']] as const).map(([t, label]) => (
            <button key={t} onClick={() => setTab(t)} className={`px-2.5 py-1 rounded-md text-[11.5px] ${tab === t ? 'text-white font-semibold' : 'bg-nx-panel3 text-nx-muted'}`} style={tab === t ? { background: 'linear-gradient(135deg,#7C3AED,#5B21B6)' } : undefined}>{label}</button>
          ))}
          <select value={sort} onChange={e => setSort(e.target.value as typeof sort)} title="Sort media"
            className="ml-auto bg-nx-panel3 text-nx-muted rounded-md text-[11.5px] px-1.5 py-1 border-none">
            <option value="newest">Newest</option>
            <option value="name">Name A–Z</option>
            <option value="duration">Duration</option>
          </select>
        </div>
        {shown.length === 0 && <p className="text-[12px] text-nx-muted leading-relaxed">No media yet. Click Import or drag files here. Supported: MP4, MOV, WebM, MP3, WAV, OGG, PNG, JPG, GIF, SVG.</p>}
        <div className="grid grid-cols-2 gap-2">
          {shown.map(a => {
            const badge = KIND_BADGE[a.kind] || KIND_BADGE.unknown;
            const used = usedCount(a.id);
            return (
              <div key={a.id} role="button" tabIndex={0}
                onMouseDown={e => startPointerDrag(e, { label: a.name, thumbUrl: thumbUrl(a), onTimelineDrop: t => addClipFromAssetAt(a, t.trackId, t.time) })}
                onClick={() => addClipFromAsset(a)} onDoubleClick={() => addClipFromAsset(a)}
                title={`${a.name} — click to add to the timeline, or drag it onto a track (${a.duration ? a.duration.toFixed(1) + 's' : 'no duration'})`}
                className="nx-field rounded-[10px] overflow-hidden text-left hover:border-nx-primary transition-colors cursor-pointer select-none">
                <div className="h-[62px] bg-[#232A5E] flex items-center justify-center overflow-hidden relative">
                  {a.kind === 'audio' ? <AudioThumb asset={a} />
                    : thumbUrl(a) ? <img src={thumbUrl(a)!} alt={a.name} className="w-full h-full object-cover" draggable={false} />
                    : a.kind === 'video' ? <FileVideo size={26} className="text-nx-primary2" />
                    : a.kind === 'model' ? <Box size={26} className="text-nx-accent" /> : <FileImage size={26} className="text-nx-muted" />}
                  <span className="absolute top-1 left-1 text-[8px] font-bold tracking-wide text-white rounded px-1 py-px shadow" style={{ background: badge.bg }}>{isCharAsset(a) && a.kind !== 'model' ? 'CHAR' : badge.label}</span>
                  {a.duration > 0 && <span className="absolute bottom-1 right-1 text-[9px] font-semibold text-white bg-black/60 rounded px-1 py-px tabular-nums">{a.duration.toFixed(1)}s</span>}
                  {used > 0 && <span className="absolute bottom-1 left-1 text-[9px] font-semibold text-emerald-200 bg-emerald-900/70 rounded px-1 py-px" title="Clips on the timeline using this asset">✓ ×{used}</span>}
                </div>
                <div className="px-1.5 py-1 text-[10.5px] truncate">{a.name}</div>
              </div>
            );
          })}
        </div>
        <p className="text-[10.5px] text-nx-muted leading-relaxed">Tip: drag a card onto the timeline to place it exactly where you want — or click to append it.</p>
      </div>
    </div>
  );
}

/* ---------------- AI Auto Edit panel ---------------- */
function AiAutoEditPanel() {
  const { setOpenPanel, setNotice, project, addAssets, setView } = useStore();
  const [idea, setIdea] = useState('Create a funny Bangla cartoon about two friends in a village.');
  const [style, setStyle] = useState('Cartoon Style');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [ai, setAi] = useState<AiSettings | null>(null);
  useEffect(() => { void bridge().aiGetSettings().then(setAi); }, []);
  // Phase 7 honesty rule: when this project has an AI Director session with
  // an APPROVED storyboard, Auto Edit builds from that staged data through
  // the same shared builder — never a parallel one-shot path that would
  // ignore the user's reviewed stages.
  const director = project.director;
  const directorReady = !!(director?.scenes?.length && director.approvals?.storyboard);
  const buildFromDirector = () => {
    try {
      const built = buildDirectorTimeline(useStore.getState().project, directorBuildOptions);
      useStore.getState().setProjectSettings({
        clips: built.project.clips, assets: built.project.assets, characters: built.project.characters,
        tracks: built.project.tracks, director: built.project.director ?? null, name: built.project.name,
      });
      setResult(`Director timeline built: ${built.report.scenesBuilt} scenes, ${built.report.clipsCreated} clips added — backgrounds, characters and dialogue as separate editable clips${built.report.placeholderBackgrounds.length ? `; placeholder backgrounds for: ${built.report.placeholderBackgrounds.join(', ')}` : ''}.`);
    } catch (e) { setResult(`Error: ${(e as Error).message}`); }
  };
  const generate = async () => {
    if (!ai?.hasKey) { setResult(null); setNotice('NVIDIA AI is not configured — add an API key first.'); setOpenPanel('nvidia'); return; }
    setBusy(true); setResult(null);
    const r = await bridge().aiGeneratePlan(idea, style);
    setBusy(false);
    if (!r.ok || !r.plan) { setResult(`Error: ${r.message || 'Unknown error'}`); return; }
    // Build real timeline clips from the plan: one text clip per scene (dialogue),
    // placed sequentially. Media clips are only added when matching assets exist.
    const { addTextClip: _unused, ...rest } = useStore.getState();
    void _unused; void rest;
    let cursor = 0;
    const state = useStore.getState();
    const textTrack = state.project.tracks.find(t => t.kind === 'text')!;
    const newClips: Clip[] = r.plan.scenes.map(sc => {
      const clip: Clip = {
        id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
        trackId: textTrack.id, assetId: null, name: sc.name, type: 'text',
        start: cursor, duration: Math.max(2, sc.durationSec || 5), in: 0, out: Math.max(2, sc.durationSec || 5),
        properties: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, volume: 1, text: sc.dialogue || sc.name, fontSize: 44, color: '#ffffff', fontFamily: 'Inter, sans-serif' },
        keyframes: [],
      };
      cursor += clip.duration;
      return clip;
    });
    useStore.setState(s => ({ project: { ...s.project, name: r.plan!.title || s.project.name, clips: [...s.project.clips, ...newClips] }, dirty: true }));
    setResult(`Plan applied: "${r.plan.title}" — ${newClips.length} scene text clips added to the timeline (${cursor.toFixed(0)}s total). Add media assets and drag them in to complete the scenes.`);
    void addAssets; void project;
  };
  return (
    <div className="w-[218px] shrink-0 nx-panel m-1.5 mx-1 flex flex-col p-3 gap-2.5 overflow-y-auto">
      <div className="flex items-center gap-1.5 font-semibold text-[13.5px]"><Sparkles size={15} className="text-nx-primary2" /> AI Auto Edit</div>
      <label className="text-[12px] text-nx-muted">Enter Your Story Idea:</label>
      <textarea value={idea} onChange={e => setIdea(e.target.value)} rows={4} className="nx-field rounded-lg p-2 text-[12.5px] resize-none" />
      <label className="text-[12px] text-nx-muted">Select Style:</label>
      <select value={style} onChange={e => setStyle(e.target.value)} className="nx-field rounded-lg p-2 text-[12.5px]">
        {['Cartoon Style', 'Anime Mode', 'Comedy Mode', 'Cinematic Mode', 'Documentary Mode'].map(s => <option key={s}>{s}</option>)}
      </select>
      {directorReady ? (
        <div className="rounded-lg border border-green-500/40 bg-green-500/10 p-2.5 text-[12px] leading-relaxed">
          <span className="font-medium text-green-300">AI Director storyboard approved</span>
          <p className="text-nx-muted mt-1">This project has a reviewed Director pipeline ({director!.scenes!.length} scenes). Auto Edit builds from that staged data — the same builder the Director uses — instead of generating a separate one-shot plan.</p>
          <button onClick={buildFromDirector} className="nx-btn-primary w-full mt-2 py-2 rounded-lg text-white font-semibold text-[12.5px] flex items-center justify-center gap-1.5">
            <Sparkles size={14} /> Build Timeline from Director Storyboard
          </button>
          <button onClick={() => setView('ai-director')} className="w-full mt-1.5 py-1.5 rounded-lg bg-nx-panel3 text-[12px]">Review in AI Director</button>
        </div>
      ) : (
        <button onClick={generate} disabled={busy} className="nx-btn-primary w-full py-2.5 rounded-lg text-white font-semibold text-[13.5px] flex items-center justify-center gap-1.5">
          <Sparkles size={15} />{busy ? 'Generating…' : 'Generate Project'}
        </button>
      )}
      {!ai?.hasKey && (
        <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-2.5 text-[12px] leading-relaxed">
          <span className="flex items-center gap-1 font-medium text-yellow-300"><AlertTriangle size={13} /> AI is not configured</span>
          <p className="text-nx-muted mt-1">No NVIDIA API key is saved, so generation is disabled — nothing is faked. Add your key and test the connection to enable it.</p>
          <button onClick={() => setOpenPanel('nvidia')} className="mt-2 px-2.5 py-1.5 rounded bg-nx-primary text-white text-[12px] flex items-center gap-1"><KeyRound size={12} /> Open NVIDIA Settings</button>
        </div>
      )}
      {ai?.hasKey && ai.lastTest && (
        <div className={`rounded-lg border p-2.5 text-[12px] ${ai.lastTest.ok ? 'border-green-500/40 bg-green-500/10' : 'border-red-500/40 bg-red-500/10'}`}>
          Last connection test: {ai.lastTest.ok ? 'succeeded' : 'failed'} — {ai.lastTest.message}
        </div>
      )}
      {ai?.hasKey && !result && (
        <div className="flex flex-col gap-1.5 mt-1">
          {['Auto Script & Story', 'Auto Characters', 'Auto Scenes & BG', 'Auto Animation', 'Auto Edit & Sync'].map(f => (
            <span key={f} className="flex items-center gap-1.5 text-[12px] text-nx-muted"><Check size={13} />{f}</span>
          ))}
        </div>
      )}
      {result && <div className={`rounded-lg border p-2.5 text-[12px] leading-relaxed ${result.startsWith('Error') ? 'border-red-500/40 bg-red-500/10' : 'border-nx-border bg-nx-panel2'}`}>{result}</div>}
    </div>
  );
}

/* ---------------- Phase 8: FX-aware preview layers ----------------
 * The preview applies the SAME ClipEffects the export graph reads:
 * eq/blur via CSS filters (approximation of FFmpeg eq/gblur), shape
 * masks via clip-path (real compositing over the layers below), chroma
 * key via the canvas pipeline in chromaPreview.ts (stills + characters;
 * video chroma is rendered by the export graph and labelled as such in
 * the Effects panel), speed via playbackRate. Reverse cannot play in a
 * browser media element — the export renders it; the panel says so. */

/** An <img> layer with the clip's effects applied (chroma-processed
 * source when keying is on, CSS filter + mask clip-path otherwise). */
function FxImg({ clip, asset, className, style, onMouseDown, title, imgRef }: {
  clip: Clip; asset: Asset; className?: string; style?: React.CSSProperties;
  onMouseDown?: (e: React.MouseEvent) => void; title?: string; imgRef?: React.RefObject<HTMLImageElement>;
}) {
  const fx = clipEffectsOf(clip);
  const base = assetUrl(asset);
  const processed = useChromaUrl(base, fx);
  const fxFilter = cssFilterFor(fx);
  const clipPath = cssClipPathFor(fx);
  return (
    <img ref={imgRef} src={processed || base} alt={clip.name} className={className} title={title}
      onMouseDown={onMouseDown}
      style={{
        ...style,
        filter: [style?.filter, fxFilter].filter(Boolean).join(' ') || undefined,
        clipPath: clipPath || undefined,
      }} />
  );
}

/** The video-track sequence exactly as the export graph assembles it:
 * video/image clips on video+character tracks, sorted by start. */
export function videoSequence(project: Project): Clip[] {
  const trackIds = new Set(project.tracks.filter(t => t.kind === 'video' || t.kind === 'character').map(t => t.id));
  return project.clips
    .filter(c => trackIds.has(c.trackId) && (c.type === 'video' || c.type === 'image'))
    .sort((a, b) => a.start - b.start);
}

/** When the playhead sits inside a transition zone (the last T seconds
 * of clip A, where B's transitionIn lives), render B's layer over A with
 * the transition applied — the preview twin of the export's xfade. */
function TransitionLayer({ project, playhead, playing }: { project: Project; playhead: number; playing: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const seq = videoSequence(project);
  let a: Clip | undefined; let b: Clip | undefined; let progress = 0; let zoneStart = 0;
  for (let i = 1; i < seq.length; i++) {
    const tr = normalizeTransition(seq[i].transitionIn);
    if (!tr) continue;
    const prev = seq[i - 1];
    const end = prev.start + prev.duration;
    const t = Math.min(tr.duration, prev.duration * 0.9, seq[i].duration * 0.9);
    if (playhead >= end - t && playhead < end) { a = prev; b = seq[i]; progress = (playhead - (end - t)) / t; zoneStart = end - t; break; }
  }
  const bAsset = b ? project.assets.find(x => x.id === b.assetId) : undefined;
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !b || b.type !== 'video') return;
    const t = b.in + Math.max(0, playhead - zoneStart);
    if (Math.abs(v.currentTime - t) > (playing ? 0.35 : 0.04)) v.currentTime = t;
    if (playing && v.paused) void v.play().catch(() => undefined);
    if (!playing && !v.paused) v.pause();
    v.playbackRate = clipEffectsOf(b).speed;
  }, [playhead, playing, b, zoneStart]);
  if (!a || !b || !bAsset) return null;
  const tr = normalizeTransition(b.transitionIn)!;
  const layerStyle: React.CSSProperties = { zIndex: 1 };
  if (tr.type === 'fade' || tr.type === 'dissolve') layerStyle.opacity = progress;
  else if (tr.type === 'slide-left') layerStyle.transform = `translateX(${((1 - progress) * 100).toFixed(2)}%)`;
  else if (tr.type === 'wipe') layerStyle.clipPath = `inset(0 ${((1 - progress) * 100).toFixed(2)}% 0 0)`;
  return (
    <div data-transition-layer={tr.type} className="absolute inset-0 pointer-events-none" style={layerStyle} aria-hidden>
      {b.type === 'video'
        ? <video ref={videoRef} src={assetUrl(bAsset)} muted className="absolute inset-0 w-full h-full object-contain" style={{ filter: cssFilterFor(clipEffectsOf(b)) || undefined, clipPath: cssClipPathFor(clipEffectsOf(b)) || undefined }} />
        : <FxImg clip={b} asset={bAsset} className="absolute inset-0 w-full h-full object-cover" />}
    </div>
  );
}

/* ---------------- Preview ---------------- */
function Preview() {
  const { project, playhead, playing, setPlayhead, setPlaying, setProjectSettings, selectedClipId, onionSkin, previewQuality, setPreviewQuality } = useStore();
  const qualityFactor = PREVIEW_QUALITY_FACTORS[previewQuality];

  // Phase 9: preview FPS meter — a real rAF loop counting frames into a
  // rolling 1 s window; the result feeds the Performance dashboard.
  // Runs whenever the editor is mounted (playing or not), so the
  // number reflects the actual stage rendering cost.
  useEffect(() => {
    let raf = 0;
    const samples: number[] = [];
    const loop = (now: number) => {
      samples.push(now);
      while (samples.length > 2 && now - samples[0] > 1000) samples.shift();
      useStore.getState().setPreviewFps(fpsFromSamples(samples));
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
  const [pixiState, setPixiState] = useState<PixiStageState>('loading');
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const dur = Math.max(projectDuration(project), 0);
  const active = useMemo(() => clipsAtTime(project, playhead), [project, playhead]);
  const videoClip = active.find(c => c.type === 'video');
  const imageClip = active.find(c => c.type === 'image');
  const textClips = active.filter(c => c.type === 'text');
  const audioClip = active.find(c => c.type === 'audio');
  const assetOf = (c?: Clip) => project.assets.find(a => a.id === c?.assetId);

  useEffect(() => {
    const v = videoRef.current;
    if (v && videoClip) {
      const t = videoClip.in + (playhead - videoClip.start);
      // Frame-accurate scrubbing: while paused, correct even small drift;
      // while playing, keep the loose tolerance so playback is not jittery.
      if (Math.abs(v.currentTime - t) > (playing ? 0.35 : 0.04)) v.currentTime = t;
      if (playing && v.paused) void v.play().catch(() => undefined);
      if (!playing && !v.paused) v.pause();
      const vTrack = project.tracks.find(tr => tr.id === videoClip.trackId);
      v.volume = vTrack?.muted ? 0 : videoClip.properties.volume;
      v.style.opacity = String(videoClip.properties.opacity);
      // Phase 8: clip speed drives the element's playback rate (reverse
      // cannot play in a media element — export renders it; see panel).
      v.playbackRate = clipEffectsOf(videoClip).speed;
    }
  }, [playhead, playing, videoClip, project]);

  // Audio preview sync — the <audio> element used to be rendered but NEVER
  // driven: no seek, no play/pause, no volume, so timeline audio was silent
  // in the preview no matter what. Mirror the video wiring, honouring the
  // track's mute toggle and the clip's volume property.
  useEffect(() => {
    const a = audioRef.current;
    if (!a) return;
    if (!audioClip) { if (!a.paused) a.pause(); return; }
    const t = audioClip.in + (playhead - audioClip.start);
    if (Math.abs(a.currentTime - t) > (playing ? 0.35 : 0.04)) a.currentTime = t;
    if (playing && a.paused) void a.play().catch(() => undefined);
    if (!playing && !a.paused) a.pause();
    const aTrack = project.tracks.find(tr => tr.id === audioClip.trackId);
    // Phase 8 mixing in the preview: clip volume × master volume × the
    // fade gain ramp at the playhead (the export graph applies the same
    // numbers via volume/afade filters; pan is applied by the Audio
    // Studio's WebAudio audition player and exactly in export).
    const master = project.settings.masterVolume ?? 1;
    const gain = fadeGainAt(audioClip, playhead - audioClip.start, effectiveDuration(audioClip));
    a.volume = aTrack?.muted ? 0 : Math.min(1, Math.max(0, audioClip.properties.volume * master * gain));
    a.playbackRate = clipEffectsOf(audioClip).speed;
  }, [playhead, playing, audioClip, project]);

  useEffect(() => {
    if (!playing) { cancelAnimationFrame(rafRef.current); return; }
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000; last = now;
      const s = useStore.getState();
      const nd = projectDuration(s.project);
      const nt = s.playhead + dt;
      if (nt >= nd && nd > 0) { s.setPlaying(false); s.setPlayhead(nd); return; }
      s.setPlayhead(nt);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafRef.current);
  }, [playing]);

  // Drag a character directly in the preview: live transform update.
  // Phase 11 (movement bug D3): v1.0.0 always wrote the BASE properties
  // during the drag — on a clip WITH x/y keyframes the rendered position
  // comes from the keyframes, so the character ignored the pointer and
  // then jumped on drop. Now: when keyframe-record is ON, or the clip
  // already has x/y keyframes, the drag writes a keyframe at the playhead
  // (live, one undo step); otherwise it moves the base properties.
  const dragCharRef = useRef<{ clipId: string; startX: number; startY: number; origX: number; origY: number; keyframed: boolean; autoKeyframed: boolean } | null>(null);
  const onCharMouseDown = (e: React.MouseEvent, clip: Clip) => {
    e.stopPropagation();
    const cTrack = useStore.getState().project.tracks.find(t => t.id === clip.trackId);
    if (cTrack?.locked) { useStore.getState().setNotice(`Track "${cTrack.name}" is locked.`); return; }
    useStore.getState().select(clip.id);
    useStore.getState().beginHistory(); // pre-drag snapshot — undo must restore the pre-drag position
    const st = useStore.getState();
    const eff = sampleTransformProps(clip, st.playhead);
    const hasXY = clip.keyframes.some(k => k.property === 'x' || k.property === 'y');
    const keyframed = st.keyframeRecord || hasXY;
    dragCharRef.current = { clipId: clip.id, startX: e.clientX, startY: e.clientY, origX: eff.x, origY: eff.y, keyframed, autoKeyframed: !st.keyframeRecord && hasXY };
    const onMove = (ev: MouseEvent) => {
      const d = dragCharRef.current; if (!d) return;
      // vp.x/vp.y are full-stage px and the proxy scaler compensates
      // them by the quality factor at render time (charPoseStyle), so
      // a screen-space drag delta maps 1:1 onto vp at every quality.
      const x = Math.round(d.origX + (ev.clientX - d.startX));
      const y = Math.round(d.origY + (ev.clientY - d.startY));
      if (d.keyframed) useStore.getState().addTransformKeyframes(d.clipId, { x, y }, useStore.getState().playhead, false);
      else useStore.getState().setClipProps(d.clipId, { x, y }, false);
    };
    const onUp = () => {
      const d = dragCharRef.current; dragCharRef.current = null;
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp);
      if (!d) return;
      const s2 = useStore.getState();
      const c2 = s2.project.clips.find(c => c.id === d.clipId);
      if (d.keyframed && c2) {
        s2.setNotice(d.autoKeyframed
          ? `Moved "${c2.name}" — it has position keyframes, so the drag updated the keyframe at ${s2.playhead.toFixed(2)}s (the character follows keyframes, not the base position).`
          : `Keyframe recorded at ${s2.playhead.toFixed(2)}s — x/y on "${c2.name}".`);
      }
    };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  };

  // Character layer geometry + pose: the clip transform keyframes AND
  // the rig pose stored on the clip (Phase 5). The PixiJS stage renders
  // these sprites on WebGL when ready; the DOM layer below is both the
  // loading state and the permanent fallback if WebGL/textures fail —
  // and in Pixi mode it becomes the transparent drag hit-layer.
  const charClips = active.filter(c => c.type === 'character');
  const charPoseStyle = (c: Clip, atTime: number): React.CSSProperties => {
    const vp = sampleTransformProps(c, atTime);
    const bt = bodyPoseTransform(sampleClipPose(c, atTime));
    const a = assetOf(c);
    const aspect = a && a.width > 0 && a.height > 0 ? a.width / a.height : 1;
    return {
      height: '46%', aspectRatio: a && a.width > 0 && a.height > 0 ? `${a.width} / ${a.height}` : '1', left: `${characterLeftPct(c)}%`, bottom: '4%', opacity: vp.opacity,
      // Phase 9: vp.x/vp.y are FULL-stage px; inside the proxy scaler
      // (factor× layout) they are multiplied by the factor so the
      // character lands at the same spot at every quality.
      transform: `translate(${vp.x * qualityFactor}px, ${vp.y * qualityFactor}px) translate(${(bt.dx * 100) / (175 * aspect)}%, ${(bt.dy * 100) / 175}%) scale(${vp.scale * bt.scale})${vp.flipX ? ' scaleX(-1)' : ''} rotate(${vp.rotation + bt.rotation}deg)`,
    };
  };

  const fullscreen = () => { if (wrapRef.current) void wrapRef.current.requestFullscreen?.(); };
  const snapshot = () => {
    const v = videoRef.current;
    if (!v || v.videoWidth === 0) { useStore.getState().setNotice('Snapshot needs a video clip at the playhead — image/text-only frames are not captured.'); return; }
    const canvas = document.createElement('canvas');
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    const ctx = canvas.getContext('2d'); if (!ctx) return;
    ctx.drawImage(v, 0, 0);
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png'); a.download = `snapshot-${Math.round(playhead * 100)}.png`; a.click();
    useStore.getState().setNotice('Snapshot saved as PNG download.');
  };
  return (
    <div className="flex-1 min-w-[380px] flex flex-col nx-panel m-1.5 mx-1 overflow-hidden">
      <div className="flex items-center gap-2 px-3 py-2">
        <select value={project.settings.aspectRatio} onChange={e => {
          const [w, h] = e.target.value.split(':').map(Number);
          const base = project.height; setProjectSettings({ settings: { ...project.settings, aspectRatio: e.target.value }, width: Math.round(base * w / h), height: base });
        }} className="bg-nx-panel2 border border-nx-border rounded-md text-[12px] px-2 py-1">
          {['16:9', '9:16', '1:1', '4:5', '21:9'].map(r => <option key={r}>{r}</option>)}
        </select>
        <select value={project.settings.resolutionLabel} onChange={e => {
          const map: Record<string, [number, number]> = { '480p': [854, 480], '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160] };
          const [w, h] = map[e.target.value];
          const ratio = project.width / project.height;
          setProjectSettings({ settings: { ...project.settings, resolutionLabel: e.target.value }, width: ratio >= 1 ? w : Math.round(h * ratio), height: ratio >= 1 ? Math.round(w / ratio) : h });
        }} className="bg-nx-panel2 border border-nx-border rounded-md text-[12px] px-2 py-1">
          {['480p', '720p', '1080p', '1440p', '4K'].map(r => <option key={r}>{r}</option>)}
        </select>
        <span className="text-[11px] text-nx-muted">{project.width}×{project.height} · {project.fps} FPS</span>
        <select value={previewQuality} onChange={e => setPreviewQuality(e.target.value as PreviewQuality)} data-preview-quality-select
          className="bg-nx-panel2 border border-nx-border rounded-md text-[12px] px-2 py-1" title="Preview quality (proxy) — lowers the preview's internal render resolution to keep playback smooth on heavy projects. The project and exports are unaffected. Saved per user.">
          <option value="full">Preview: Full</option>
          <option value="half">Preview: 1/2</option>
          <option value="quarter">Preview: 1/4</option>
        </select>
        <button onClick={snapshot} className="p-1.5 rounded-md hover:bg-nx-panel3" title="Snapshot — save the current video frame as a PNG"><CameraIcon size={17} /></button>
        <div className="flex-1" />
        <span className="px-3 py-1.5 rounded-[9px] text-[12px] font-semibold text-white flex items-center gap-1.5 shadow-[0_4px_14px_rgba(124,58,237,.45)]" style={{ background: 'linear-gradient(135deg,#5B21B6,#3B0F8F)' }}><Play size={13} /> Preview</span>
        <button onClick={fullscreen} className="px-2.5 py-1.5 rounded-[9px] bg-nx-panel3 text-[12px] flex items-center gap-1 hover:bg-[#2C3570]"><Maximize size={15} /> Full Screen</button>
      </div>
      <div ref={wrapRef} className="flex-1 flex items-center justify-center bg-black/40 px-3 min-h-[220px]">
        <div data-preview-stage data-quality={previewQuality} className="relative bg-[#141038] overflow-hidden rounded-md shadow-2xl" style={{ aspectRatio: `${project.width}/${project.height}`, maxHeight: '100%', width: 'min(100%, calc((100vh - 430px) * 16 / 9))', minWidth: 320 }}>
          {/* Phase 9 proxy scaling: at Half/Quarter the whole stage is
              laid out at factor× size and upscaled by CSS transform, so
              every layer (DOM + the Pixi canvas, which sizes to its
              host) genuinely rasterises at the lower resolution while
              the on-screen frame size never changes. */}
          <div data-preview-scaler style={qualityFactor < 1
            ? { position: 'absolute', left: 0, top: 0, width: `${qualityFactor * 100}%`, height: `${qualityFactor * 100}%`, transform: `scale(${1 / qualityFactor})`, transformOrigin: '0 0' }
            : { position: 'absolute', inset: 0 }}>
          <PixiCharacterStage onStateChange={setPixiState} />
          {videoClip && assetOf(videoClip) && (() => { const vp = sampleTransformProps(videoClip, playhead); const fx = clipEffectsOf(videoClip); return (
            <video ref={videoRef} src={assetUrl(assetOf(videoClip)!)} className="absolute inset-0 w-full h-full object-contain"
              style={{ transform: `translate(${vp.x * qualityFactor}px, ${vp.y * qualityFactor}px) scale(${vp.scale}) rotate(${vp.rotation}deg)`, opacity: vp.opacity, filter: cssFilterFor(fx) || undefined, clipPath: cssClipPathFor(fx) || undefined }} />
          ); })()}
          {!videoClip && imageClip && assetOf(imageClip) && (() => { const ip = sampleTransformProps(imageClip, playhead); return (
            <FxImg clip={imageClip} asset={assetOf(imageClip)!} className="absolute inset-0 w-full h-full object-cover"
              style={{ opacity: ip.opacity, transform: `translate(${ip.x * qualityFactor}px, ${ip.y * qualityFactor}px) scale(${ip.scale}) rotate(${ip.rotation}deg)` }} />
          ); })()}
          <TransitionLayer project={project} playhead={playhead} playing={playing} />
          {!videoClip && charClips.map(c => assetOf(c) ? (
            // Phase 11: ONE wrapper per character in both render modes —
            // it carries the pose transform + drag, the sprite (DOM mode)
            // or the transparent hit area (Pixi mode), and the FACE
            // OVERLAYS (mouth + eyelids) that v1.0.0 never drew.
            <div key={c.id} data-char-hit={c.id} onMouseDown={e => onCharMouseDown(e, c)}
              title={`${c.name} — drag to move${useStore.getState().keyframeRecord ? ' (keyframe record ON: drop writes a keyframe)' : ''}`}
              className={`absolute rounded-lg cursor-move ${selectedClipId === c.id ? 'ring-2 ring-violet-300 shadow-[0_0_16px_rgba(139,92,246,.8)]' : ''}`}
              style={{ ...charPoseStyle(c, playhead), zIndex: pixiState === 'ready' ? 4 : 2 }}>
              {pixiState !== 'ready' && (
                <FxImg clip={c} asset={assetOf(c)!} className="w-full h-full object-contain rounded-lg shadow-xl block" />
              )}
              <FaceOverlays clip={c} characters={project.characters} localTime={playhead - c.start} />
            </div>
          ) : null)}
          {!videoClip && onionSkin && (() => {
            const sel = charClips.find(c => c.id === selectedClipId);
            if (!sel || !assetOf(sel)) return null;
            const { prev, next } = neighborKeyframeTimes(sel.keyframes, playhead);
            const ghost = (t: number | null, kind: 'prev' | 'next') => t === null ? null : (
              <img key={kind} data-onion={kind} src={thumbUrl(assetOf(sel)!) || assetUrl(assetOf(sel)!)} alt=""
                className="absolute rounded-lg pointer-events-none"
                style={{ ...charPoseStyle(sel, t), opacity: kind === 'prev' ? 0.3 : 0.18, filter: 'saturate(.35)', zIndex: 3 }} />
            );
            return <>{ghost(prev, 'prev')}{ghost(next, 'next')}</>;
          })()}
          {textClips.map(c => (
            <div key={c.id} className="absolute left-0 right-0 bottom-[8%] text-center pointer-events-none px-4"
              style={{ opacity: c.properties.opacity, zIndex: 5, transform: `translate(${c.properties.x * qualityFactor}px, ${c.properties.y * qualityFactor}px) scale(${c.properties.scale}) rotate(${c.properties.rotation}deg)` }}>
              {/* fontSize is px-authored: × factor inside the proxy scaler (Phase 9) so captions keep their on-screen size at every quality. */}
              <span style={{ fontSize: Math.max(14 * qualityFactor, c.properties.fontSize * 0.45 * qualityFactor), color: c.properties.color, fontFamily: c.properties.fontFamily, textShadow: '0 2px 8px rgba(0,0,0,.7)', fontWeight: 700 }}>{c.properties.text}</span>
            </div>
          ))}
          {audioClip && assetOf(audioClip) && <audio ref={audioRef} src={assetUrl(assetOf(audioClip)!)} />}
          </div>
          {/* Empty-stage note is UI chrome, not content: it lives
              OUTSIDE the proxy scaler so its px sizes never inflate
              at Half/Quarter quality (Phase 9). */}
          {!videoClip && !imageClip && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-nx-muted gap-2 p-6 text-center pointer-events-none" style={{ zIndex: 6 }}>
              <Film size={34} />
              <p className="text-[13px]">{project.clips.length === 0 ? 'Empty timeline — import media and click an asset to add it, or add a Text clip.' : 'No video or image clip at the playhead.'}</p>
            </div>
          )}
          {selectedClipId && <div className="absolute top-2 left-2 text-[10px] bg-black/60 rounded px-1.5 py-0.5 z-10">Selected clip properties → right panel</div>}
        </div>
      </div>
      <div className="px-3 py-2 flex flex-col gap-1.5">
        <input type="range" min={0} max={Math.max(dur, 0.01)} step={0.01} value={Math.min(playhead, dur)} onChange={e => setPlayhead(parseFloat(e.target.value))} className="w-full nx-range" style={{ '--fill': `${dur ? (Math.min(playhead, dur) / dur) * 100 : 0}%` } as React.CSSProperties} />
        <div className="flex items-center justify-center gap-2">
          <button className="p-2 rounded-full hover:bg-nx-panel3" onClick={() => setPlayhead(0)} title="Go to start"><SkipBack size={16} /></button>
          <button className="p-2 rounded-full hover:bg-nx-panel3" onClick={() => setPlayhead(Math.max(0, playhead - 1 / project.fps))} title="Previous frame">‹‹</button>
          <button className="p-1 rounded-full nx-btn-primary text-white" onClick={() => setPlaying(!playing)} disabled={dur === 0} title={playing ? 'Pause' : 'Play'}>{playing ? <Pause size={34} /> : <Play size={34} />}</button>
          <button className="p-2 rounded-full hover:bg-nx-panel3" onClick={() => setPlayhead(playhead + 1 / project.fps)} title="Next frame">››</button>
          <button className="p-2 rounded-full hover:bg-nx-panel3" onClick={() => setPlayhead(dur)} title="Go to end"><SkipForward size={16} /></button>
          <span className="text-[12px] text-nx-muted ml-3 tabular-nums">{formatTimecode(playhead)} / {formatTimecode(dur)}</span>
          <Volume2 size={17} className="ml-2" />
          <button className="p-1.5 rounded-md hover:bg-nx-panel3 ml-1" onClick={fullscreen} title="Fullscreen preview"><Maximize size={16} /></button>
        </div>
      </div>
    </div>
  );
}

/* Deterministic pseudo-waveform path for audio clips (visual only; the real
   audio is the clip's asset). Seeded by clip id so it is stable across renders. */
function wavePath(seed: string): string {
  let h = 0; for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  const rnd = () => { h = (h * 1103515245 + 12345) >>> 0; return (h >>> 8) / 16777216; };
  let d = 'M0 15';
  for (let x = 2; x <= 300; x += 2) { const a = 3 + rnd() * 11 * (0.55 + 0.45 * Math.sin(x / 34)); d += ` L${x} ${(15 - a).toFixed(1)} L${x} ${(15 + a).toFixed(1)}`; }
  return d;
}

/** Phase 11: timeline audio waveform from the asset's REAL decoded peaks
 * (the v1.0.0 squiggle was a deterministic fake seeded by clip id). Falls
 * back to the seeded shape only while decoding or when decoding fails. */
function AudioClipWave({ clip, asset }: { clip: Clip; asset?: Asset }) {
  const peaks = useAudioPeaks(asset?.id, asset ? assetUrl(asset) : null);
  return (
    <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox={peaks ? '0 0 100 36' : '0 0 300 30'} aria-hidden>
      <path d={peaks ? peaksPath(peaks) : wavePath(clip.id)} fill="none" stroke="#16B9FE" strokeWidth={peaks ? 1.1 : 1.6} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

/* ---------------- Timeline ---------------- */
function Timeline() {
  const s = useStore();
  const { project, playhead, pxPerSec } = s;
  const dur = Math.max(projectDuration(project), 30);
  const width = dur * pxPerSec + 200;
  const scrollRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<{ clipId: string; mode: 'move' | 'start' | 'end'; startX: number; origStart: number } | null>(null);

  const timeFromEvent = (e: React.MouseEvent) => {
    const el = scrollRef.current; if (!el) return 0;
    const rect = el.getBoundingClientRect();
    return Math.max(0, (e.clientX - rect.left + el.scrollLeft - 124) / pxPerSec);
  };
  const snapPoints = useCallback(() => {
    const pts = [playhead];
    project.clips.forEach(c => { pts.push(c.start, c.start + c.duration); });
    return pts;
  }, [project, playhead]);

  const [dragId, setDragId] = useState<string | null>(null);
  const [addMenu, setAddMenu] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number; clipId: string } | null>(null);
  const onClipMouseDown = (e: React.MouseEvent, clip: Clip) => {
    e.stopPropagation();
    if (e.button !== 0) return; // right/middle click: context menu / OS behaviour
    // Phase 8: Ctrl/Cmd+click toggles a clip in the multi-selection used
    // for compound grouping — it never starts a drag.
    if (e.ctrlKey || e.metaKey) { s.toggleSelectClip(clip.id); return; }
    const track = project.tracks.find(t => t.id === clip.trackId);
    if (track?.locked) { s.setNotice(`Track "${track.name}" is locked.`); return; }
    s.select(clip.id);
    // Record the pre-drag snapshot ONCE. Mutations below use commit=false;
    // without this, undo after a drag restored the post-drag state (the old
    // code "committed" on mouse-up, pushing the already-mutated project).
    s.beginHistory();
    setDragId(clip.id);
    dragRef.current = { clipId: clip.id, mode: 'move', startX: e.clientX, origStart: clip.start };
    const onMove = (ev: MouseEvent) => {
      const d = dragRef.current; if (!d) return;
      const delta = (ev.clientX - d.startX) / pxPerSec;
      let ns = Math.max(0, d.origStart + delta);
      // Snap the dragged edge AND the clip's far edge to playhead / other
      // clips' edges (CapCut-style magnetic timeline), within 8 px.
      if (snapOn) {
        const cur = useStore.getState().project.clips.find(c => c.id === d.clipId); if (!cur) return;
        const threshold = 8 / pxPerSec;
        for (const pt of snapPoints()) {
          if (Math.abs(pt - ns) < threshold) { ns = pt; break; }
          if (Math.abs(pt - (ns + cur.duration)) < threshold) { ns = pt - cur.duration; break; }
        }
      }
      s.moveClipTo(d.clipId, ns, false);
    };
    const onUp = () => {
      dragRef.current = null;
      setDragId(null);
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  };

  // Precise trim using pointer position on the timeline
  const onTrimDown = (e: React.MouseEvent, clip: Clip, edge: 'start' | 'end') => {
    e.stopPropagation();
    const track = project.tracks.find(t => t.id === clip.trackId);
    if (track?.locked) { s.setNotice(`Track "${track.name}" is locked.`); return; }
    s.select(clip.id);
    s.beginHistory(); // one undo step for the whole trim drag (see onClipMouseDown)
    setDragId(clip.id);
    const onMove = (ev: MouseEvent) => {
      const fake = { clientX: ev.clientX } as React.MouseEvent;
      const t = timeFromEvent(fake);
      s.trimClipTo(clip.id, edge, t, false);
    };
    const onUp = () => { setDragId(null); window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); s.redo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') s.copySelected();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'x') { e.preventDefault(); s.cutSelected(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') s.paste();
      else if (e.key === 'Delete' || e.key === 'Backspace') s.deleteSelected();
      else if (e.key === ' ') { e.preventDefault(); s.setPlaying(!s.playing); }
      else if (e.key.toLowerCase() === 's' && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); s.splitAtPlayhead(); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); s.setPlayhead(Math.max(0, s.playhead - (e.shiftKey ? 1 : 1 / s.project.fps))); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); s.setPlayhead(s.playhead + (e.shiftKey ? 1 : 1 / s.project.fps)); }
      else if (e.key === 'Home') { e.preventDefault(); s.setPlayhead(0); }
      else if (e.key === 'End') { e.preventDefault(); s.setPlayhead(projectDuration(s.project)); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [s]);

  const [snapOn, setSnapOn] = useState(true);
  const toolBtn = "p-[5px] rounded-md hover:bg-nx-panel3 disabled:opacity-40";
  return (
    <div className="h-[252px] shrink-0 nx-panel m-1.5 mt-0 flex flex-col overflow-hidden">
      <div className="flex items-center gap-1 px-2 py-1.5 border-b border-nx-border">
        <button className={toolBtn} onClick={s.undo} disabled={!s.canUndo} title="Undo (Ctrl+Z)"><Undo2 size={19} /></button>
        <button className={toolBtn} onClick={s.redo} disabled={!s.canRedo} title="Redo (Ctrl+Shift+Z)"><Redo2 size={19} /></button>
        <span className="w-px h-5 bg-nx-border mx-1" />
        <button className={toolBtn} onClick={s.splitAtPlayhead} title="Split clip at playhead (S)"><Scissors size={19} /></button>
        <button className={toolBtn} onClick={s.copySelected} disabled={!s.selectedClipId} title="Copy (Ctrl+C)"><Copy size={19} /></button>
        <button className={toolBtn} onClick={s.paste} disabled={!s.clipboard} title="Paste (Ctrl+V)"><ClipboardPaste size={19} /></button>
        <button className={toolBtn} onClick={s.duplicateSelected} disabled={!s.selectedClipId} title="Duplicate clip"><Plus size={19} /></button>
        <button className={toolBtn} onClick={s.deleteSelected} disabled={!s.selectedClipId} title="Delete (Del)"><Trash2 size={19} /></button>
        <div className="flex-1" />
        <button className={`${toolBtn} ${snapOn ? 'bg-nx-primary/30' : ''}`} onClick={() => setSnapOn(!snapOn)} title={`Timeline snapping ${snapOn ? 'on' : 'off'}`}><SnapIcon size={19} /></button>
        <ZoomIcon size={17} />
        <input type="range" min={6} max={120} value={pxPerSec} onChange={e => s.setZoom(parseInt(e.target.value))} className="w-[130px] nx-range" style={{ '--fill': `${((pxPerSec - 6) / 114) * 100}%` } as React.CSSProperties} />
        <span className="text-nx-muted text-[13px] leading-none ml-0.5">＋</span>
      </div>
      <div ref={scrollRef} data-timeline-scroll data-px-per-sec={pxPerSec} className="flex-1 overflow-auto relative" onMouseDown={e => { if (e.target === e.currentTarget) s.setPlayhead(timeFromEvent(e)); }}>
        <div style={{ width }} className="relative">
          <div className="flex sticky top-0 z-20 bg-nx-panel">
            <div className="w-[124px] shrink-0 border-r border-nx-border h-[22px]" />
            <div className="relative flex-1 h-[22px] cursor-pointer" onMouseDown={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); s.setPlayhead(Math.max(0, (e.clientX - r.left) / pxPerSec)); }}>
              {Array.from({ length: Math.floor(dur / 5) + 1 }, (_, i) => (
                <span key={i} className="absolute text-[10px] text-nx-muted" style={{ left: i * 5 * pxPerSec + 2 }}>{formatTimecode(i * 5).slice(0, 8)}</span>
              ))}
            </div>
          </div>
          {project.tracks.map(track => {
            const isActiveTrack = (s.selectedTrackId ?? project.clips.find(c => c.id === s.selectedClipId)?.trackId) === track.id;
            return (
            <div key={track.id} className="flex border-b border-nx-border/60">
              <div onClick={() => s.selectTrack(track.id)}
                className={`w-[124px] shrink-0 flex items-center gap-1 px-2 h-[38px] border-r border-nx-border sticky left-0 z-10 cursor-pointer transition-colors ${isActiveTrack ? 'bg-[#232B5C]' : 'bg-[#12173A]'} ${track.visible ? '' : 'opacity-55'}`}
                style={{ boxShadow: `inset 3px 0 0 ${track.kind === 'audio' ? '#16B9FE' : track.kind === 'text' ? '#2DD4BF' : track.kind === 'effect' ? '#C084FC' : track.kind === 'character' ? '#8B5CF6' : '#60A5FA'}` }}
                title={`${track.name} — click to select this track`}>
                <button onClick={e => { e.stopPropagation(); s.toggleTrack(track.id, 'visible'); }} className="p-0.5 rounded hover:bg-white/10" title={track.visible ? 'Hide track (preview + export skip it)' : 'Show track'}>{track.visible ? <Eye size={15} /> : <EyeOff size={15} className="opacity-70" />}</button>
                <span className={`text-[11.5px] flex-1 truncate flex items-center gap-1 ${isActiveTrack ? 'font-semibold text-white' : 'font-medium'} ${track.visible ? '' : 'line-through decoration-white/50'}`}>{track.kind === 'audio' ? <Music size={13} /> : track.kind === 'text' ? <Type size={13} /> : track.kind === 'effect' ? <Sparkles size={13} /> : track.kind === 'character' ? <User size={13} /> : <Film size={13} />}{track.name}</span>
                {track.kind === 'audio' && (
                  <button onClick={e => { e.stopPropagation(); s.toggleTrack(track.id, 'muted'); }} className={`p-0.5 rounded hover:bg-white/10 relative ${track.muted ? 'text-red-300' : ''}`} title={track.muted ? 'Unmute track' : 'Mute track'}>
                    <Volume2 size={14} className={track.muted ? 'opacity-80' : ''} />
                    {track.muted && <span className="absolute left-1/2 top-1/2 w-[16px] h-[1.8px] bg-red-400 -translate-x-1/2 -translate-y-1/2 -rotate-45 rounded" />}
                  </button>
                )}
                <button onClick={e => { e.stopPropagation(); s.toggleTrack(track.id, 'locked'); }} className={`p-0.5 rounded hover:bg-white/10 ${track.locked ? 'text-amber-300 bg-amber-400/15' : ''}`} title={track.locked ? 'Unlock track' : 'Lock track (blocks move / trim / split / delete)'}>{track.locked ? <Lock size={13} /> : <LockOpen size={13} className="opacity-60" />}</button>
              </div>
              <div className="relative flex-1 h-[38px]" data-track-lane={track.id} onMouseDown={e => { if (e.target === e.currentTarget) s.setPlayhead(timeFromEvent(e)); }}>
                {project.clips.filter(c => c.trackId === track.id).map(clip => {
                  const asset = project.assets.find(a => a.id === clip.assetId);
                  const fills: Record<string, string> = {
                    video: '#1E2A5A', image: '#1E2A5A', character: 'linear-gradient(180deg,#6D3BE0,#5B2ED6)',
                    text: 'linear-gradient(180deg,#12666D,#0C4F57)', audio: 'linear-gradient(180deg,#12449F,#0E3480)',
                    effect: 'linear-gradient(90deg,#8A2BE2,#7A2C98 55%,#5B21B6)',
                  };
                  const thumb = asset ? (thumbUrl(asset) || (asset.kind !== 'audio' ? assetUrl(asset) : null)) : null;
                  const isDragging = dragId === clip.id;
                  return (
                    <div key={clip.id} onMouseDown={e => onClipMouseDown(e, clip)}
                      onContextMenu={e => { e.preventDefault(); e.stopPropagation(); s.select(clip.id); setMenu({ x: e.clientX, y: e.clientY, clipId: clip.id }); }}
                      onDoubleClick={() => s.setSidePanelTab('properties')}
                      title={`${clip.name} — drag to move, edges to trim, right-click for menu, double-click for Properties, Ctrl+click to multi-select${clip.groupId ? ' · part of a compound group (moves/trims/deletes as one)' : ''}`}
                      className={`group absolute top-[4px] h-[30px] rounded-[8px] border overflow-hidden select-none ${isDragging ? 'cursor-grabbing opacity-90 z-30 shadow-[0_10px_24px_rgba(0,0,0,.6),0_0_0_2px_rgba(255,255,255,.9)] scale-y-110' : 'transition-shadow cursor-grab'} ${s.selectedClipId === clip.id ? 'border-white z-10 shadow-[0_0_0_1.5px_rgba(255,255,255,.85),0_0_14px_rgba(139,92,246,.75)]' : s.selectedIds.includes(clip.id) ? 'border-sky-300 z-10 shadow-[0_0_0_1.5px_rgba(125,211,252,.8)]' : 'border-white/25 shadow-[inset_0_0_0_1px_rgba(255,255,255,.12),0_1px_3px_rgba(0,0,0,.45)]'} ${track.visible ? '' : 'opacity-40'}`}
                      style={{ left: clip.start * pxPerSec, width: Math.max(14, clip.duration * pxPerSec), background: fills[clip.type] || '#232A5E' }}>
                      <div className="absolute left-0 top-0 bottom-0 w-[9px] cursor-ew-resize z-20 flex items-center justify-start hover:bg-white/25 rounded-l-[8px]" onMouseDown={e => onTrimDown(e, clip, 'start')}>
                        <span className={`w-[3px] h-[16px] ml-[2px] rounded bg-white/95 shadow ${s.selectedClipId === clip.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity`} />
                      </div>
                      <div className="absolute right-0 top-0 bottom-0 w-[9px] cursor-ew-resize z-20 flex items-center justify-end hover:bg-white/25 rounded-r-[8px]" onMouseDown={e => onTrimDown(e, clip, 'end')}>
                        <span className={`w-[3px] h-[16px] mr-[2px] rounded bg-white/95 shadow ${s.selectedClipId === clip.id ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'} transition-opacity`} />
                      </div>
                      {(clip.type === 'video' || clip.type === 'image') && thumb && (
                        <div className="absolute inset-0 opacity-90" style={{ backgroundImage: cssImageUrl(thumb), backgroundRepeat: 'repeat-x', backgroundSize: 'auto 100%' }} />
                      )}
                      {clip.type === 'character' && thumb && (
                        <img src={thumb} alt={clip.name} className="absolute left-1/2 -translate-x-1/2 bottom-0 h-[30px] w-[30px] object-cover rounded-t-md" />
                      )}
                      {clip.type === 'audio' && <AudioClipWave clip={clip} asset={asset} />}
                      {clip.type === 'effect' && (
                        <div className="absolute inset-0 flex items-center justify-around pointer-events-none">
                          {Array.from({ length: Math.max(1, Math.floor(clip.duration / 2)) }, (_, i) => <Sparkles key={i} size={15} />)}
                        </div>
                      )}
                      <div className="absolute inset-0 flex items-center gap-1 px-2 pointer-events-none">
                        {clip.type === 'text' && <><Type size={13} className="shrink-0" /><span className="text-[11px] font-semibold truncate drop-shadow">{clip.properties.text || clip.name}</span></>}
                        {(clip.type === 'video' || clip.type === 'image') && <span className="text-[10px] truncate drop-shadow-[0_1px_2px_rgba(0,0,0,.9)] font-medium">{asset?.name || clip.name}</span>}
                        {clip.type === 'audio' && <span className="text-[9.5px] truncate text-sky-200/90 pl-1">{asset?.name || clip.name}</span>}
                        {clip.groupId && <span data-group-chip="" className="ml-auto shrink-0 text-[8px] font-bold tracking-wide bg-amber-400/85 text-black rounded px-1 py-px shadow">GROUP</span>}
                      </div>
                      {clip.keyframes.length > 0 && (
                        <div className="absolute inset-x-0 bottom-0 h-[7px] pointer-events-none" aria-hidden>
                          {[...new Set(clip.keyframes.map(k => Math.round(k.time * 100) / 100))]
                            .filter(t => t >= clip.start - 0.001 && t <= clip.start + clip.duration + 0.001)
                            .map(t => (
                              <span key={t} data-kf-marker="" title={`Keyframe at ${t.toFixed(2)}s`}
                                className="absolute bottom-[1px] w-[5px] h-[5px] rotate-45 bg-[#F5C542] shadow-[0_0_4px_rgba(245,197,66,.9)]"
                                style={{ left: (t - clip.start) * pxPerSec - 2.5 }} />
                            ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
            );
          })}
          <div className="flex border-b border-nx-border/60">
            <div className="w-[124px] shrink-0 bg-[#12173A] border-r border-nx-border sticky left-0 z-10 flex items-center px-2 h-[30px]">
              <button onClick={() => setAddMenu(o => !o)} className="flex items-center gap-1 text-[11px] font-medium text-nx-muted hover:text-white px-1.5 py-1 rounded hover:bg-white/10" title="Add a new track">
                <Plus size={13} /> Add track
              </button>
              {addMenu && (
                <div className="absolute left-2 bottom-[32px] z-40 nx-panel p-1 w-[132px] shadow-2xl" style={{ background: '#1B2150' }}>
                  {([['video', 'Video track', Film], ['audio', 'Audio track', Music], ['text', 'Text track', Type]] as const).map(([kind, label, Icon]) => (
                    <button key={kind} onClick={() => { s.addTrack(kind); setAddMenu(false); }} className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-[12px] hover:bg-nx-primary/40 text-left">
                      <Icon size={14} /> {label}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className="flex-1 h-[30px]" />
          </div>
          <div className="absolute top-0 bottom-0 z-30 pointer-events-none" style={{ left: 124 + playhead * pxPerSec }}>
            <div className="w-[2px] h-full bg-[#38BDF8] shadow-[0_0_8px_rgba(56,189,248,.9)]" />
            <div className="w-[11px] h-[11px] bg-[#38BDF8] rotate-45 -ml-[4.5px] mt-[1px] rounded-[2px] shadow-[0_0_8px_rgba(56,189,248,.9)]" />
          </div>
        </div>
      </div>
      {menu && (() => {
        const mClip = project.clips.find(c => c.id === menu.clipId);
        const mTrack = mClip ? project.tracks.find(t => t.id === mClip.trackId) : undefined;
        const locked = !!mTrack?.locked;
        if (!mClip) return null;
        const item = "w-full flex items-center gap-2 px-2.5 py-[7px] rounded text-[12.5px] text-left hover:bg-nx-primary/40 disabled:opacity-40 disabled:hover:bg-transparent";
        const act = (fn: () => void) => () => { fn(); setMenu(null); };
        return (
          <div className="fixed inset-0 z-50" onMouseDown={() => setMenu(null)} onContextMenu={e => { e.preventDefault(); setMenu(null); }}>
            <div className="fixed nx-panel p-1 w-[196px] shadow-2xl" style={{ left: Math.min(menu.x, window.innerWidth - 210), top: Math.min(menu.y, window.innerHeight - 260), background: '#1B2150' }}
              onMouseDown={e => e.stopPropagation()}>
              <div className="px-2.5 py-1.5 text-[10.5px] uppercase tracking-wide text-nx-muted truncate">{mClip.name}{locked ? ' — track locked' : ''}</div>
              <button className={item} disabled={locked} onClick={act(() => s.splitAtPlayhead())}><Scissors size={14} /> Split at Playhead <span className="ml-auto text-nx-muted text-[11px]">S</span></button>
              <button className={item} disabled={locked} onClick={act(() => s.duplicateSelected())}><Plus size={14} /> Duplicate</button>
              <button className={item} onClick={act(() => s.copySelected())}><Copy size={14} /> Copy <span className="ml-auto text-nx-muted text-[11px]">Ctrl+C</span></button>
              <button className={item} disabled={locked} onClick={act(() => s.cutSelected())}><Scissors size={14} className="rotate-90" /> Cut <span className="ml-auto text-nx-muted text-[11px]">Ctrl+X</span></button>
              <button className={item} disabled={locked} onClick={act(() => s.deleteSelected())}><Trash2 size={14} /> Delete <span className="ml-auto text-nx-muted text-[11px]">Del</span></button>
              <div className="h-px bg-nx-border my-1" />
              {mClip.groupId
                ? <button className={item} disabled={locked} onClick={act(() => s.ungroupSelected())}><Sparkles size={14} /> Ungroup compound</button>
                : <button className={item} disabled={locked || s.selectedIds.length < 2} onClick={act(() => s.groupSelected())}><Sparkles size={14} /> Group / Compound {s.selectedIds.length < 2 ? <span className="ml-auto text-nx-muted text-[10px]">Ctrl+click 2+ clips</span> : <span className="ml-auto text-nx-muted text-[11px]">{s.selectedIds.length} clips</span>}</button>}
              <button className={item} onClick={act(() => s.setSidePanelTab('effects'))}><Sparkles size={14} /> Effects</button>
              <button className={item} onClick={act(() => s.setSidePanelTab('properties'))}><Settings size={14} /> Properties</button>
            </div>
          </div>
        );
      })()}
    </div>
  );
}

/* ---------------- Right panel: Properties / NVIDIA / Export ---------------- */
function NumberField({ label, value, onChange, step = 1, min, max }: { label: string; value: number; onChange: (n: number) => void; step?: number; min?: number; max?: number }) {
  return (
    <label className="flex items-center justify-between gap-2 text-[12px] text-nx-muted">{label}
      <input type="number" value={Number(value.toFixed(3))} step={step} min={min} max={max}
        onChange={e => onChange(parseFloat(e.target.value) || 0)}
        className="w-[86px] bg-nx-panel2 border border-nx-border rounded-md px-2 py-1 text-white" />
    </label>
  );
}

function PropertiesPanel() {
  const { project, selectedClipId, updateClipProps, updateClip, setNotice } = useStore();
  const clip = project.clips.find(c => c.id === selectedClipId);
  if (!clip) return <p className="text-[12.5px] text-nx-muted leading-relaxed">Select a clip on the timeline to edit its transform, opacity, volume and text. All changes update the preview immediately.</p>;
  const p = clip.properties;
  return (
    <div className="flex flex-col gap-2">
      <div className="font-semibold text-[13px] truncate">{clip.name} <span className="text-nx-muted font-normal">({clip.type})</span></div>
      <label className="flex items-center justify-between gap-2 text-[12px] text-nx-muted">Start (s)
        <input type="number" step={0.1} min={0} value={Number(clip.start.toFixed(2))} onChange={e => updateClip(clip.id, { start: Math.max(0, parseFloat(e.target.value) || 0) })} className="w-[86px] bg-nx-panel2 border border-nx-border rounded-md px-2 py-1 text-white" /></label>
      <label className="flex items-center justify-between gap-2 text-[12px] text-nx-muted">Duration (s)
        <input type="number" step={0.1} min={0.1} value={Number(clip.duration.toFixed(2))} onChange={e => { const d = Math.max(0.1, parseFloat(e.target.value) || 0.1); updateClip(clip.id, { duration: d, out: clip.in + d }); }} className="w-[86px] bg-nx-panel2 border border-nx-border rounded-md px-2 py-1 text-white" /></label>
      <NumberField label="Position X" value={p.x} onChange={n => updateClipProps(clip.id, { x: n })} />
      <NumberField label="Position Y" value={p.y} onChange={n => updateClipProps(clip.id, { y: n })} />
      <NumberField label="Scale" value={p.scale} step={0.05} min={0.05} max={5} onChange={n => updateClipProps(clip.id, { scale: n })} />
      <NumberField label="Rotation (°)" value={p.rotation} onChange={n => updateClipProps(clip.id, { rotation: n })} />
      <label className="flex items-center justify-between gap-2 text-[12px] text-nx-muted">Opacity
        <input type="range" min={0} max={1} step={0.01} value={p.opacity} onChange={e => updateClipProps(clip.id, { opacity: parseFloat(e.target.value) })} className="w-[110px] accent-[#7C3AED]" /></label>
      {(clip.type === 'audio' || clip.type === 'video') && (
        <label className="flex items-center justify-between gap-2 text-[12px] text-nx-muted">Volume
          <input type="range" min={0} max={1.5} step={0.01} value={p.volume} onChange={e => updateClipProps(clip.id, { volume: parseFloat(e.target.value) })} className="w-[110px] accent-[#7C3AED]" /></label>
      )}
      {clip.type === 'text' && (
        <>
          <label className="text-[12px] text-nx-muted">Text</label>
          <textarea value={p.text} rows={2} onChange={e => updateClipProps(clip.id, { text: e.target.value })} className="bg-nx-panel2 border border-nx-border rounded-md p-2 text-[12.5px]" />
          <NumberField label="Font size" value={p.fontSize} min={8} max={200} onChange={n => updateClipProps(clip.id, { fontSize: n })} />
          <label className="flex items-center justify-between gap-2 text-[12px] text-nx-muted">Color
            <input type="color" value={p.color} onChange={e => updateClipProps(clip.id, { color: e.target.value })} className="w-[86px] h-[28px] bg-nx-panel2 border border-nx-border rounded-md" /></label>
        </>
      )}
      <button className="mt-1 text-[11.5px] text-nx-muted underline text-left" onClick={() => setNotice(`Clip ${clip.id}: in ${clip.in.toFixed(2)}s → out ${clip.out.toFixed(2)}s · ${clip.keyframes.length} keyframe(s)`)}>Show clip timing details</button>
    </div>
  );
}

type NvTab = 'settings' | 'models' | 'tasks' | 'chat' | 'history';

function NvidiaPanel({ compact }: { compact?: boolean }) {
  const { setNotice } = useStore();
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [nvTab, setNvTab] = useState<NvTab>('settings');
  // Phase 6 — live model discovery state (results are ALWAYS the provider's
  // real response; nothing here is a hard-coded list).
  const [discovered, setDiscovered] = useState<{ models: string[]; at: string } | null>(null);
  const [discovering, setDiscovering] = useState(false);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [modelSearch, setModelSearch] = useState('');
  // Phase 6 — usage history.
  const [history, setHistory] = useState<AiHistoryEntry[] | null>(null);
  // Phase 6 — streaming chat.
  const [chatTask, setChatTask] = useState<AiTaskId>('story');
  const [chatPrompt, setChatPrompt] = useState('');
  const [chatText, setChatText] = useState('');
  const [chatStatus, setChatStatus] = useState<string | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const chatHandleRef = useRef<AiChatHandle | null>(null);
  // Draft strings for the numeric settings (avoid clobbering while typing).
  const [timeoutDraft, setTimeoutDraft] = useState<string | null>(null);
  const [retriesDraft, setRetriesDraft] = useState<string | null>(null);

  useEffect(() => { void bridge().aiGetSettings().then(setAi); }, []);
  useEffect(() => { if (nvTab === 'history') void bridge().aiGetHistory().then(setHistory); }, [nvTab]);
  useEffect(() => () => { chatHandleRef.current?.stop(); }, []);

  if (!ai) return <p className="text-nx-muted text-[12px]">Loading settings…</p>;
  const save = async (patch: Partial<AiSettings>, withKey?: string) => {
    const next = await bridge().aiSaveSettings(patch, withKey);
    setAi(next); setNotice('NVIDIA settings saved (key stored encrypted, never in project files).');
  };
  const test = async () => {
    setTesting(true);
    if (key) await bridge().aiSaveSettings({}, key);
    const r = await bridge().aiTest();
    const next = await bridge().aiGetSettings(); setAi(next); setKey('');
    setTesting(false);
    setNotice(r.ok ? `NVIDIA test: ${r.message}` : `NVIDIA test failed: ${r.message}`);
  };
  const discover = async () => {
    setDiscovering(true); setDiscoverError(null);
    const r = await bridge().aiListModels();
    setDiscovering(false);
    if (r.ok && r.models) { setDiscovered({ models: r.models, at: r.at }); setNotice(`Model discovery: ${r.models.length} models returned by the provider.`); }
    else setDiscoverError(r.message || 'Model discovery failed.');
  };
  const setTaskCfg = (id: AiTaskId, patch: Partial<AiTaskConfig>) => {
    const cur = resolveTaskConfig(ai, id);
    setAi({ ...ai, tasks: { ...(ai.tasks || {}), [id]: { ...cur, ...patch } } });
  };
  const saveTasks = () => { if (ai.tasks) void save({ tasks: ai.tasks }); };
  const assignModelToTask = (model: string, id: AiTaskId) => {
    const cur = resolveTaskConfig(ai, id);
    void save({ tasks: { ...(ai.tasks || {}), [id]: { ...cur, model } } });
    setNotice(`"${model}" assigned to ${taskLabel(id)}.`);
  };
  const sendChat = () => {
    if (!chatPrompt.trim() || chatBusy) return;
    setChatText(''); setChatStatus('Streaming…'); setChatBusy(true);
    const handle = bridge().aiChatStream({ task: chatTask, prompt: chatPrompt }, d => setChatText(t => t + d));
    chatHandleRef.current = handle;
    void handle.promise.then(r => {
      setChatBusy(false); chatHandleRef.current = null;
      if (r.ok) setChatStatus(`Done${r.usage?.totalTokens ? ` — ${r.usage.totalTokens} tokens used` : ''}. Recorded in History.`);
      else if (r.stopped) setChatStatus('Stopped — the partial response above is kept. Recorded in History.');
      else setChatStatus(`Error: ${r.message || 'Request failed'}`);
    });
  };
  const status = !ai.hasKey ? { label: 'No key saved', cls: 'bg-zinc-500' } : !ai.lastTest ? { label: 'Not tested', cls: 'bg-yellow-500' } : ai.lastTest.ok ? { label: 'Connected', cls: 'bg-green-500' } : { label: 'Test failed', cls: 'bg-red-500' };
  const shownModels = discovered ? discovered.models.filter(m => m.toLowerCase().includes(modelSearch.toLowerCase())) : [];
  const totals = history ? historyTotals(history) : null;
  return (
    <div className={`flex flex-col ${compact ? 'gap-[7px]' : 'gap-2.5'}`}>
      <div className="flex items-center justify-between">
        <span className="font-bold text-[14.5px] flex items-center gap-1.5 tracking-wide"><Cpu size={19} /> NVIDIA AI</span>
        <span className={`flex items-center gap-1.5 text-[10.5px] font-semibold px-2 py-[3px] rounded-full ${ai.lastTest?.ok ? 'bg-green-500 text-white' : 'bg-nx-panel3 text-nx-muted'}`}>{ai.lastTest?.ok && <Check size={11} />}{status.label}</span>
      </div>
      <div className="flex gap-1 bg-nx-panel2 rounded-[9px] p-1">
        {([['settings', 'AI Settings'], ['models', 'Models'], ['tasks', 'AI Tasks'], ['chat', 'Chat'], ['history', 'History']] as [NvTab, string][]).map(([k, l]) => (
          <button key={k} onClick={() => setNvTab(k)} className={`flex-1 py-1.5 rounded-[7px] text-[11.5px] ${nvTab === k ? 'text-white font-semibold' : 'text-nx-muted hover:text-white'}`} style={nvTab === k ? { background: 'linear-gradient(135deg,#7C3AED,#5B21B6)' } : undefined}>{l}</button>
        ))}
      </div>
      {nvTab === 'models' && (<>
        <p className="text-[11.5px] text-nx-muted leading-relaxed">Default model: <b className="text-white">{ai.model}</b>. Model capabilities come from the provider — text models generate text plans only.</p>
        <button onClick={discover} disabled={discovering} className="nx-btn-primary w-full py-[7px] rounded-lg text-white text-[13px] font-semibold flex items-center justify-center gap-1.5">
          <Search size={14} />{discovering ? 'Fetching live model list…' : 'Browse live models'}
        </button>
        {!ai.hasKey && <p className="text-[11.5px] text-yellow-300 leading-relaxed">No API key saved — discovery is blocked until a key is added under AI Settings. Nothing is listed here until the provider itself answers.</p>}
        {discoverError && <p className="text-[11.5px] text-red-300 leading-relaxed">Discovery failed: {discoverError}</p>}
        {discovered && (<>
          <p className="text-[11.5px] text-nx-muted">{discovered.models.length} models returned by the provider · fetched {new Date(discovered.at).toLocaleString()}</p>
          <input value={modelSearch} onChange={e => setModelSearch(e.target.value)} placeholder="Filter models…" className="nx-field rounded-lg px-2.5 py-[6px] text-[12px] w-full" />
          <div className="flex flex-col gap-1 max-h-[300px] overflow-y-auto pr-0.5" data-testid="model-discovery-list">
            {shownModels.map(m => (
              <div key={m} className="flex items-center gap-1.5 bg-nx-panel2 border border-nx-border rounded-lg px-2 py-1.5">
                <span className="flex-1 text-[11.5px] truncate" title={m}>{m}</span>
                <button onClick={() => save({ model: m })} className="px-2 py-1 rounded bg-nx-primary text-white text-[10.5px] shrink-0">Set default</button>
                <select aria-label={`Assign ${m} to a task`} value="" onChange={e => { if (e.target.value) assignModelToTask(m, e.target.value as AiTaskId); }} className="nx-field rounded px-1 py-1 text-[10.5px] w-[104px] shrink-0">
                  <option value="">Assign to task…</option>
                  {AI_TASKS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
            ))}
            {shownModels.length === 0 && <p className="text-[11.5px] text-nx-muted">No models match the filter.</p>}
          </div>
        </>)}
        <p className="text-[10.5px] text-nx-muted leading-relaxed">The quick picks under AI Settings are labelled suggestions verified earlier — this list is fetched live from the provider every time you browse.</p>
      </>)}
      {nvTab === 'tasks' && (<>
        <p className="text-[11.5px] text-nx-muted leading-relaxed">Each studio task can run on its own model. Generation features read these settings — AI Auto Edit uses the <b className="text-white">Auto Editing</b> config, and each AI Director stage uses its matching config (Story, Script, Character Design, Storyboard; scene regeneration uses Scene Design). Changes save when a field loses focus.</p>
        <div className="flex flex-col gap-2 max-h-[430px] overflow-y-auto pr-0.5" data-testid="ai-tasks-list">
          {AI_TASKS.map(t => {
            const cfg = resolveTaskConfig(ai, t.id);
            return (
              <div key={t.id} className="bg-nx-panel2 border border-nx-border rounded-lg p-2.5 flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[12px] font-semibold">{t.label}</span>
                  <span className="text-[10px] text-nx-muted text-right">{t.hint}</span>
                </div>
                <input aria-label={`${t.label} model`} value={cfg.model} onChange={e => setTaskCfg(t.id, { model: e.target.value })} onBlur={saveTasks} list="nx-model-all" className="nx-field rounded-md px-2 py-[5px] text-[12px] w-full" />
                <div className="flex gap-2">
                  <label className="flex-1 text-[10.5px] text-nx-muted">Temperature
                    <input aria-label={`${t.label} temperature`} type="number" min={0} max={2} step={0.05} value={cfg.temperature} onChange={e => setTaskCfg(t.id, { temperature: parseFloat(e.target.value) || 0 })} onBlur={saveTasks} className="nx-field rounded-md px-2 py-[4px] text-[12px] w-full mt-0.5" /></label>
                  <label className="flex-1 text-[10.5px] text-nx-muted">Max tokens
                    <input aria-label={`${t.label} max tokens`} type="number" min={64} max={32768} step={64} value={cfg.maxTokens} onChange={e => setTaskCfg(t.id, { maxTokens: parseInt(e.target.value) || 64 })} onBlur={saveTasks} className="nx-field rounded-md px-2 py-[4px] text-[12px] w-full mt-0.5" /></label>
                </div>
              </div>
            );
          })}
        </div>
        <datalist id="nx-model-all">
          {discovered?.models.map(m => <option key={m} value={m} />)}
          <option value="nvidia/nemotron-3-ultra-550b-a55b">Best quality (default)</option>
          <option value="z-ai/glm-5.3-flash">Fast + high quality</option>
          <option value="nvidia/nemotron-3.5-lightning-30b-a3b">Fastest replies</option>
          <option value="nvidia/nemotron-3.5-bolt-e4b">Fast + most reliable</option>
          <option value="moonshotai/kimi-k3.1-pro">Long context + structured output</option>
        </datalist>
      </>)}
      {nvTab === 'chat' && (<>
        <p className="text-[11.5px] text-nx-muted leading-relaxed">Send a prompt on any task's configured model — the reply <b className="text-white">streams in live</b>. Every run is recorded under History.</p>
        <label className="text-[12px] text-nx-muted">Task (uses its model from AI Tasks)</label>
        <select aria-label="Chat task" value={chatTask} onChange={e => setChatTask(e.target.value as AiTaskId)} className="nx-field rounded-lg px-2.5 py-[7px] text-[12.5px] w-full">
          {AI_TASKS.map(t => <option key={t.id} value={t.id}>{t.label} — {resolveTaskConfig(ai, t.id).model}</option>)}
        </select>
        <textarea aria-label="Chat prompt" value={chatPrompt} onChange={e => setChatPrompt(e.target.value)} rows={3} placeholder="e.g. Give me a one-line story idea about a brave little rickshaw-puller in Dhaka." className="nx-field rounded-lg p-2 text-[12.5px] resize-none w-full" />
        <div className="flex gap-2">
          <button onClick={sendChat} disabled={chatBusy || !chatPrompt.trim()} className="nx-btn-primary flex-1 py-[7px] rounded-lg text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"><Sparkles size={14} />{chatBusy ? 'Streaming…' : 'Send (streaming)'}</button>
          {chatBusy && <button onClick={() => chatHandleRef.current?.stop()} className="px-3 py-[7px] rounded-lg bg-red-600 text-white text-[13px] font-semibold">Stop</button>}
        </div>
        {!ai.hasKey && <p className="text-[11.5px] text-yellow-300 leading-relaxed">No API key saved — add one under AI Settings first; the request will be blocked, not faked.</p>}
        {(chatText || chatStatus) && (
          <div className="rounded-lg border border-nx-border bg-nx-panel2 p-2.5" data-testid="chat-response">
            {chatText && <p className="text-[12.5px] leading-relaxed whitespace-pre-wrap">{chatText}</p>}
            {chatStatus && <p className={`text-[11px] mt-1 ${chatStatus.startsWith('Error') ? 'text-red-300' : 'text-nx-muted'}`}>{chatStatus}</p>}
          </div>
        )}
      </>)}
      {nvTab === 'history' && (<>
        {totals && (
          <div className="flex gap-2" data-testid="history-totals">
            <span className="flex-1 bg-nx-panel2 border border-nx-border rounded-lg px-2 py-1.5 text-center text-[11px]"><b className="text-white text-[14px] block">{totals.requests}</b>requests</span>
            <span className="flex-1 bg-nx-panel2 border border-nx-border rounded-lg px-2 py-1.5 text-center text-[11px]"><b className="text-white text-[14px] block">{totals.failures}</b>failures</span>
            <span className="flex-1 bg-nx-panel2 border border-nx-border rounded-lg px-2 py-1.5 text-center text-[11px]"><b className="text-white text-[14px] block">{totals.totalTokens}</b>tokens</span>
          </div>
        )}
        <p className="text-[11.5px] text-nx-muted leading-relaxed">{ai.lastTest ? `Last connection test: ${ai.lastTest.ok ? 'succeeded' : 'failed'} — ${ai.lastTest.message} (${new Date(ai.lastTest.at).toLocaleString()})` : 'No connection test yet in this profile.'}</p>
        <div className="flex flex-col gap-1.5 max-h-[380px] overflow-y-auto pr-0.5" data-testid="history-list">
          {history === null && <p className="text-[11.5px] text-nx-muted">Loading history…</p>}
          {history !== null && history.length === 0 && <p className="text-[11.5px] text-nx-muted">No API requests recorded yet. Connection tests, model discovery, plan generation and chat runs will appear here.</p>}
          {history?.map(en => (
            <div key={en.id} className="bg-nx-panel2 border border-nx-border rounded-lg px-2.5 py-2 text-[11.5px]">
              <div className="flex items-center gap-1.5">
                <span className={`w-2 h-2 rounded-full shrink-0 ${en.status === 'ok' ? 'bg-green-500' : 'bg-red-500'}`} />
                <span className="font-semibold">{taskLabel(en.task)}</span>
                <span className="text-nx-muted truncate">{en.model || '—'}</span>
                <span className="ml-auto text-nx-muted shrink-0">{new Date(en.at).toLocaleTimeString()}</span>
              </div>
              <p className="text-nx-muted mt-0.5 truncate" title={en.promptSummary}>{en.promptSummary || '(no prompt)'}</p>
              <p className="text-nx-muted">{Math.round(en.latencyMs)}ms{en.usage?.totalTokens ? ` · ${en.usage.totalTokens} tokens` : ''}</p>
              {en.error && <p className="text-red-300 mt-0.5">{en.error}</p>}
            </div>
          ))}
        </div>
        {history && history.length > 0 && (
          <button onClick={async () => { setHistory(await bridge().aiClearHistory()); setNotice('AI request history cleared.'); }} className="text-[12px] text-red-300 underline text-left flex items-center gap-1"><Trash2 size={12} /> Clear history</button>
        )}
        <p className="text-[10.5px] text-nx-muted leading-relaxed">Stored locally on this machine only. Prompts are kept as short summaries; the API key is never logged.</p>
      </>)}
      {nvTab === 'settings' && (<>
      <label className="text-[12px] text-nx-muted">API Key: {ai.hasKey && <span className="text-green-400">(saved securely)</span>}</label>
      <input type="password" value={key} onChange={e => setKey(e.target.value)} placeholder={ai.hasKey ? '•••••••• (enter to replace)' : 'nvapi-…'} className="nx-field rounded-lg px-2.5 py-[7px] text-[12.5px] w-full" autoComplete="off" />
      <button onClick={test} disabled={testing} className="nx-btn-green w-full py-[7px] rounded-lg text-white text-[13px] font-semibold flex items-center justify-center gap-1.5">
        <Check size={14} />{testing ? 'Testing…' : 'Test Connection'}
      </button>
      {ai.lastTest?.ok && (
        <div className="rounded-[10px] px-3 py-2.5 flex items-start gap-2" style={{ background: 'linear-gradient(135deg,#141452,#101040)', border: '1px solid rgba(59,130,246,.45)' }}>
          <span className="mt-[1px]"><Check size={17} /></span>
          <span><span className="block text-[12.5px] font-bold text-green-400">NVIDIA API Ready!</span>
          <span className="block text-[11px] text-sky-300">You can use AI features now.</span></span>
        </div>
      )}
      {ai.lastTest && <p className={`text-[11.5px] leading-relaxed ${ai.lastTest.ok ? 'text-green-300' : 'text-red-300'}`}>{ai.lastTest.message}<br /><span className="text-nx-muted">{new Date(ai.lastTest.at).toLocaleString()}</span></p>}
      <label className="text-[12px] text-nx-muted">Model</label>
      <input value={ai.model} onChange={e => setAi({ ...ai, model: e.target.value })} onBlur={() => save({ model: ai.model })} list="nx-model-quickpicks" className="nx-field rounded-lg px-2.5 py-[7px] text-[12.5px] w-full" />
      <datalist id="nx-model-quickpicks">
        <option value="nvidia/nemotron-3-ultra-550b-a55b">Best quality (default)</option>
        <option value="z-ai/glm-5.3-flash">Fast + high quality</option>
        <option value="nvidia/nemotron-3.5-lightning-30b-a3b">Fastest replies</option>
        <option value="nvidia/nemotron-3.5-bolt-e4b">Fast + most reliable</option>
        <option value="moonshotai/kimi-k3.1-pro">Long context + structured output</option>
      </datalist>
      <p className="text-[10.5px] text-nx-muted leading-relaxed -mt-1">Quick picks verified live on NVIDIA's API (Dec 2026) and labelled by measured probe speed/reliability. Any custom model id can still be typed in.</p>
      <label className="text-[12px] text-nx-muted">Base URL</label>
      <input value={ai.baseUrl} onChange={e => setAi({ ...ai, baseUrl: e.target.value })} onBlur={() => save({ baseUrl: ai.baseUrl })} className="nx-field rounded-lg px-2.5 py-[7px] text-[12px] w-full" />
      <div className="flex gap-2">
        <label className="flex-1 text-[12px] text-nx-muted">Request timeout (seconds)
          <input type="number" min={1} max={600} value={timeoutDraft ?? String(Math.round(ai.timeoutMs / 1000))}
            onChange={e => setTimeoutDraft(e.target.value)}
            onBlur={() => { const sec = Math.min(600, Math.max(1, parseInt(timeoutDraft ?? '', 10) || Math.round(ai.timeoutMs / 1000))); setTimeoutDraft(null); if (sec * 1000 !== ai.timeoutMs) void save({ timeoutMs: sec * 1000 }); }}
            className="nx-field rounded-lg px-2.5 py-[7px] text-[12.5px] w-full mt-1" /></label>
        <label className="flex-1 text-[12px] text-nx-muted">Retries (transient failures)
          <input type="number" min={0} max={10} value={retriesDraft ?? String(ai.retries)}
            onChange={e => setRetriesDraft(e.target.value)}
            onBlur={() => { const n = Math.min(10, Math.max(0, parseInt(retriesDraft ?? '', 10) || 0)); setRetriesDraft(null); if (n !== ai.retries) void save({ retries: n }); }}
            className="nx-field rounded-lg px-2.5 py-[7px] text-[12.5px] w-full mt-1" /></label>
      </div>
      <p className="text-[10.5px] text-nx-muted leading-relaxed -mt-1">Retries apply to rate limits (429), provider errors (5xx) and network failures — honouring Retry-After. Auth errors (401) are never retried.</p>
      </>)}
      <div className="font-semibold text-[12.5px] mt-0.5">AI Features</div>
      <div className={compact ? 'grid grid-cols-2 gap-x-2 gap-y-[5px]' : 'flex flex-col gap-2.5'}>
        {Object.entries(ai.toggles).map(([k, v]) => (
          <label key={k} className="flex items-center justify-between gap-1 text-[11.5px] capitalize">{(compact ? ({ autoScript: 'Auto Script', autoCharacters: 'Characters', autoScenes: 'Auto Scenes', autoAnimation: 'Animation', autoEdit: 'Auto Edit' } as Record<string, string>) : ({ autoScript: 'Auto Script & Story', autoCharacters: 'Auto Characters', autoScenes: 'Auto Scenes & BG', autoAnimation: 'Auto Animation', autoEdit: 'Auto Edit & Sync' } as Record<string, string>))[k] || k.replace(/([A-Z])/g, ' $1')}
            <button onClick={() => save({ toggles: { ...ai.toggles, [k]: !v } })} className={`w-9 h-5 shrink-0 rounded-full relative transition-colors ${v ? 'bg-[#2563EB] shadow-[0_0_10px_rgba(37,99,235,.6)]' : 'bg-nx-panel3'}`}>
              <span className={`absolute top-[2px] w-4 h-4 rounded-full bg-white transition-all ${v ? 'left-[18px]' : 'left-[2px]'}`} />
            </button>
          </label>
        ))}
      </div>
      {!compact && <p className="text-[11px] text-nx-muted leading-relaxed">Cloud API only — no NVIDIA GPU, CUDA or local model is required. Text models generate text plans only; image/voice/video generation needs a configured provider (a later provider phase).</p>}
      {!compact && (key || ai.hasKey) && <button onClick={async () => { await save({}, ''); setKey(''); }} className="text-[12px] text-red-300 underline text-left">Remove saved API key</button>}
    </div>
  );
}

function map2(r: string): string { return ({ '480p': '854×480', '720p': '1280×720', '1080p': '1920×1080', '1440p': '2560×1440', '4K': '3840×2160' } as Record<string, string>)[r] || r; }

const RES_MAP: Record<string, [number, number]> = { '480p': [854, 480], '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160] };
export const EXPORT_FORMATS = ['MP4', 'MOV', 'WebM', 'GIF', 'PNG'];

/** Shared export settings fields — bound to project.settings in the store,
 * so the floating Export dialog and every summary stay in sync. All formats
 * listed are genuinely produced by the FFmpeg graph (exportGraph.ts). */
function ExportSettingsFields() {
  const { project, setProjectSettings, setExportOutputPath } = useStore();
  const st = project.settings;
  const patch = (p: Partial<Project['settings']>) => setProjectSettings({ settings: { ...st, ...p } });
  const resLabel = RES_MAP[st.resolutionLabel] ? st.resolutionLabel : 'Custom';
  const fieldCls = "nx-field px-2 py-[6px] text-[12px] w-[168px]";
  return (
    <div className="flex flex-col gap-2 text-[12.5px]">
      <label className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-nx-muted"><FileVideo size={14} /> Format</span>
        <select value={st.exportFormat} onChange={e => { patch({ exportFormat: e.target.value }); setExportOutputPath(null); }} className={fieldCls}>
          {EXPORT_FORMATS.map(f => <option key={f}>{f}</option>)}
        </select></label>
      <label className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-nx-muted"><Maximize size={14} /> Resolution</span>
        <select value={resLabel} onChange={e => {
          const v = e.target.value;
          if (v === 'Custom') { patch({ resolutionLabel: 'Custom' }); return; }
          const [w, h] = RES_MAP[v]; setProjectSettings({ settings: { ...st, resolutionLabel: v }, width: w, height: h });
        }} className={fieldCls}>
          {Object.keys(RES_MAP).map(r => <option key={r} value={r}>{r} ({map2(r)})</option>)}
          <option value="Custom">Custom ({project.width}×{project.height})</option>
        </select></label>
      {resLabel === 'Custom' && (
        <div className="flex items-center justify-end gap-1.5 text-nx-muted">
          <input type="number" min={16} max={7680} value={project.width} onChange={e => setProjectSettings({ width: Math.max(16, parseInt(e.target.value) || 16) })} className="nx-field px-2 py-[5px] w-[76px]" aria-label="Custom width" />
          <span>×</span>
          <input type="number" min={16} max={4320} value={project.height} onChange={e => setProjectSettings({ height: Math.max(16, parseInt(e.target.value) || 16) })} className="nx-field px-2 py-[5px] w-[76px]" aria-label="Custom height" />
        </div>
      )}
      <label className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-nx-muted"><Film size={14} /> Frame rate</span>
        <select value={project.fps} onChange={e => setProjectSettings({ fps: parseInt(e.target.value) })} className={fieldCls}>
          {[24, 25, 30, 50, 60].map(f => <option key={f} value={f}>{f} FPS</option>)}
        </select></label>
      <label className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-nx-muted"><Gauge size={14} /> Quality</span>
        <select value={st.exportQuality} onChange={e => patch({ exportQuality: e.target.value })} className={fieldCls}>
          {['Low', 'Medium', 'High'].map(q => <option key={q}>{q}</option>)}
        </select></label>
      {st.exportFormat !== 'GIF' && (
        <label className="flex items-center justify-between gap-2"><span className="flex items-center gap-1.5 text-nx-muted"><Volume2 size={14} /> Audio bitrate</span>
          <select value={st.exportAudioBitrate || '160k'} onChange={e => patch({ exportAudioBitrate: e.target.value })} className={fieldCls}>
            {['96k', '128k', '160k', '192k', '256k', '320k'].map(b => <option key={b} value={b}>{b}</option>)}
          </select></label>
      )}
      {st.exportFormat === 'GIF' && <p className="text-[11.5px] text-nx-muted">GIF exports video only — no audio track.</p>}
      {st.exportFormat === 'PNG' && <p className="text-[11.5px] text-nx-muted">PNG sequence — every frame is written as a PNG image into a “&lt;name&gt;-frames” folder next to the chosen file. No audio track.</p>}
      <label className="flex items-center gap-2 mt-0.5 cursor-pointer">
        <input type="checkbox" checked={st.autoOpenFolder} onChange={e => patch({ autoOpenFolder: e.target.checked })} className="accent-[#2563EB] w-[15px] h-[15px]" />
        Auto Open Output Folder</label>
    </div>
  );
}

/** The floating Export Studio — rendered inside the FloatingPanel system.
 * Uses ONLY the store's export runtime (startExport/cancelExport), which
 * drives the existing main-process FFmpeg pipeline + ffprobe validation. */
function ExportDialog() {
  const { project, playhead, exportRt, startExport, cancelExport, exportOutputPath, setExportOutputPath, setNotice, exportQueue, enqueueExport, removeQueueItem, clearFinishedQueue } = useStore();
  const [fileName, setFileName] = useState(project.name || 'export');
  const [logOpen, setLogOpen] = useState(false);
  const dur = projectDuration(project);
  const empty = project.clips.length === 0;
  const rendering = exportRt.status === 'rendering';
  const active = clipsAtTime(project, playhead);
  const frameClip = active.find(c => c.type === 'video' || c.type === 'image');
  const frameAsset = frameClip ? project.assets.find(a => a.id === frameClip.assetId) : undefined;
  const thumb = frameAsset ? (thumbUrl(frameAsset) || assetUrl(frameAsset)) : null;
  const fmt = (project.settings.exportFormat || 'MP4').toUpperCase();
  const ext = fmt === 'MOV' ? 'mov' : fmt === 'WEBM' ? 'webm' : fmt === 'GIF' ? 'gif' : fmt === 'PNG' ? 'png' : 'mp4';

  const chooseOutput = async () => {
    const pick = await bridge().exportPickOutput(fileName || project.name, fmt);
    if (pick.ok && pick.path) setExportOutputPath(pick.path);
    else if (!bridge().isElectron) setNotice('Output picker needs the desktop app — in browser preview, Start Export reports the real limitation.');
  };

  return (
    <div className="p-4 flex flex-col gap-4">
      <div className="flex gap-4">
        <div className="w-[248px] shrink-0 flex flex-col gap-2">
          <div className="rounded-xl overflow-hidden border border-[#3A3490] bg-black/50 aspect-video flex items-center justify-center">
            {thumb ? <img src={thumb} alt="Current frame preview" className="w-full h-full object-cover" />
              : <span className="text-nx-muted text-[11.5px] px-3 text-center">No video/image frame at the playhead</span>}
          </div>
          <div className="text-[12px] text-nx-muted leading-relaxed">
            <div><b className="text-white">{project.name}</b></div>
            <div>Duration: {dur.toFixed(2)}s · Output: {project.width}×{project.height} @ {project.fps} FPS</div>
            <div>Tracks: {project.tracks.map(t => `${t.name} (${project.clips.filter(c => c.trackId === t.id).length})`).join(' · ')}</div>
            <div>{project.clips.length} clip(s) · {project.assets.length} asset(s)</div>
          </div>
        </div>
        <div className="flex-1 min-w-0 flex flex-col gap-3">
          <ExportSettingsFields />
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-nx-muted">Output file</span>
            <div className="flex gap-1.5">
              <input value={fileName} onChange={e => setFileName(e.target.value)} className="nx-field px-2 py-[6px] text-[12px] flex-1 min-w-0" aria-label="Output file name" />
              <span className="text-nx-muted self-center text-[12px]">.{ext}</span>
              <button onClick={chooseOutput} className="px-2.5 py-1.5 rounded-lg bg-nx-panel3 text-[12px] flex items-center gap-1 hover:bg-[#2C3570]"><FolderOpen size={13} /> Choose…</button>
            </div>
            <span className="text-[11px] text-nx-muted truncate">{exportOutputPath || 'No output file chosen yet — Start Export will ask where to save.'}</span>
          </div>
        </div>
      </div>

      {empty && <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-2.5 text-[12px] text-yellow-200 flex items-center gap-2"><AlertTriangle size={14} /> Timeline is empty — add clips before exporting. Export is disabled.</div>}

      {rendering && (
        <div>
          <div className="h-2.5 rounded-full bg-nx-panel3 overflow-hidden"><div className="h-full transition-all duration-300" style={{ width: `${exportRt.progress}%`, background: 'linear-gradient(90deg,#8B2FF7,#2563EB)' }} /></div>
          <div className="flex justify-between items-center mt-1.5 text-[11.5px] text-nx-muted">
            <span>{exportRt.stage} — {exportRt.progress}% · elapsed {exportRt.elapsedSec.toFixed(1)}s</span>
            <button onClick={() => void cancelExport()} className="text-red-300 flex items-center gap-1 font-semibold"><X size={12} /> Cancel render</button>
          </div>
        </div>
      )}

      {exportRt.status === 'done' && exportRt.message && (
        <div className="rounded-lg border border-green-500/40 bg-green-500/10 p-3 text-[12.5px] leading-relaxed">
          <span className="flex items-center gap-1.5 font-semibold text-green-300"><Check size={15} /> Export validated with ffprobe</span>
          <div className="mt-1">{exportRt.message}</div>
          {exportRt.outputPath && <div className="text-nx-muted truncate">{exportRt.outputPath}</div>}
          {exportRt.outputPath && bridge().isElectron && <button className="mt-1.5 underline" onClick={() => bridge().shellOpenFolder(exportRt.outputPath!)}>Open output folder</button>}
        </div>
      )}
      {exportRt.status === 'error' && exportRt.message && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-[12.5px] leading-relaxed">{exportRt.message}</div>
      )}
      {exportRt.status === 'cancelled' && (
        <div className="rounded-lg border border-nx-border bg-nx-panel2 p-3 text-[12.5px]">Export cancelled — the render process was stopped.</div>
      )}

      <button onClick={() => setLogOpen(o => !o)} className="text-left text-[11.5px] text-nx-muted hover:text-white">{logOpen ? '▾' : '▸'} Render log</button>
      {logOpen && (
        <div className="rounded-lg bg-black/40 border border-nx-border p-2.5 text-[11px] font-mono text-nx-muted max-h-[110px] overflow-y-auto">
          {exportRt.status === 'idle' && 'No render yet this session.'}
          {rendering && `${exportRt.stage}: ${exportRt.progress}% (elapsed ${exportRt.elapsedSec.toFixed(1)}s)`}
          {(exportRt.status === 'done' || exportRt.status === 'error' || exportRt.status === 'cancelled') && (exportRt.message || exportRt.status)}
          {exportRt.log && <div className="mt-1 opacity-80">{exportRt.log}</div>}
        </div>
      )}

      <div>
        <div className="flex items-center justify-between mb-1.5">
          <div className="font-semibold text-[12.5px]">Render queue</div>
          <div className="flex gap-1.5">
            {exportQueue.some(q => q.status === 'done' || q.status === 'error' || q.status === 'cancelled') && (
              <button onClick={() => clearFinishedQueue()} className="text-[11.5px] text-nx-muted underline">Clear finished</button>
            )}
            <button onClick={() => void enqueueExport()} disabled={empty} className="px-2.5 py-1 rounded-lg bg-nx-panel3 text-[11.5px] font-semibold disabled:opacity-40">+ Add current settings to queue</button>
          </div>
        </div>
        {exportQueue.length === 0
          ? <p className="text-[11.5px] text-nx-muted leading-relaxed">Queue several renders (for example an MP4 and a PNG sequence) and they will run one after another. Each job snapshots the project and settings when you add it, and asks where to save up front.</p>
          : (
            <div className="flex flex-col gap-1.5">
              {exportQueue.map(q => (
                <div key={q.id} className="flex items-center gap-2 rounded-lg border border-nx-border bg-nx-panel2 px-2.5 py-1.5 text-[11.5px]">
                  <span className={`shrink-0 px-1.5 py-0.5 rounded text-[10px] font-bold ${q.status === 'done' ? 'bg-green-500/20 text-green-300' : q.status === 'rendering' ? 'bg-violet-500/25 text-violet-200' : q.status === 'error' ? 'bg-red-500/20 text-red-300' : q.status === 'cancelled' ? 'bg-yellow-500/20 text-yellow-200' : 'bg-nx-panel3 text-nx-muted'}`}>{q.status.toUpperCase()}</span>
                  <span className="font-semibold shrink-0">{q.format}</span>
                  <span className="text-nx-muted shrink-0">{q.width}×{q.height} @ {q.fps}</span>
                  <span className="truncate text-nx-muted flex-1" title={q.message || q.outputPath}>{q.message || q.outputPath}</span>
                  {q.status === 'rendering'
                    ? <button onClick={() => void cancelExport()} className="text-red-300 underline shrink-0">Cancel</button>
                    : <button onClick={() => removeQueueItem(q.id)} className="text-nx-muted underline shrink-0">Remove</button>}
                </div>
              ))}
            </div>
          )}
      </div>

      {exportRt.history.length > 0 && (
        <div>
          <div className="font-semibold text-[12.5px] mb-1.5">Export history (this session)</div>
          <div className="flex flex-col gap-1.5">
            {exportRt.history.map(h => (
              <div key={h.id} className="flex items-center gap-2 rounded-lg border border-nx-border bg-nx-panel2 px-2.5 py-1.5 text-[11.5px]">
                <Check size={13} className="text-green-400 shrink-0" />
                <span className="font-semibold">{h.format}</span>
                <span className="text-nx-muted">{h.durationSec ? `${h.durationSec.toFixed(2)}s` : ''} · {new Date(h.at).toLocaleTimeString()}</span>
                <span className="truncate text-nx-muted flex-1">{h.outputPath}</span>
                {bridge().isElectron && <button className="underline shrink-0" onClick={() => bridge().shellOpenFolder(h.outputPath)}>Open folder</button>}
              </div>
            ))}
          </div>
        </div>
      )}

      <button onClick={() => void startExport()} disabled={rendering || empty}
        className="nx-btn-export w-full py-3 rounded-[12px] text-white font-bold text-[15.5px] flex items-center justify-center gap-2">
        <Rocket size={19} />{rendering ? `Rendering… ${exportRt.progress}%` : 'Start Export'}
      </button>
      <button onClick={() => { void useStore.getState().exportSubtitles(); }} className="w-full py-2 rounded-lg bg-white/10 border border-white/20 text-[12.5px] hover:bg-white/15 transition" title="Write the project's text clips to a SubRip (.srt) subtitle file">Export subtitles (.srt) from text clips</button>
      <p className="text-[11px] text-nx-muted leading-relaxed">Pipeline: video-track clips are trimmed and concatenated at the output resolution (with transitions and per-clip effects), character clips are composited with their keyframed animation, text clips are burned in with drawtext, and all audio-track clips are mixed with their volume, fades and pan (except GIF, which is video-only). Success is shown only after ffprobe validates the output file.</p>
    </div>
  );
}

/** Template Library (Phase 10): a built-in, fully local gallery. Every
 * template builds a REAL project (ordinary assets/clips/characters) that
 * loads into the editor — no network, no marketplace, no downloads. */
function TemplatesView() {
  const { loadProject, setView, setNotice, dirty } = useStore();
  const use = (id: string, name: string) => {
    if (dirty && !window.confirm('Your current project has unsaved changes. Replace it with this template?')) return;
    const p = buildTemplateProject(id);
    if (!p) { setNotice('Template not found.'); return; }
    loadProject(p);
    setView('editor');
    setNotice(`Template loaded: ${name} — every clip is real and editable.`);
  };
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="max-w-[980px] mx-auto">
        <h2 className="text-[17px] font-bold flex items-center gap-2"><LayoutTemplate size={19} className="text-nx-primary2" /> Template Library</h2>
        <p className="text-[12.5px] text-nx-muted mt-1.5 leading-relaxed">
          Built-in starter projects that ship with the app — fully local, no downloads and no account.
          Using a template replaces the current project with a real, editable project: every asset, clip,
          character and keyframe can be changed, re-timed or deleted like hand-made work.
        </p>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-5">
          {TEMPLATES.map(t => (
            <div key={t.id} className="rounded-2xl border border-nx-border bg-nx-panel2 p-4 flex flex-col gap-2" data-testid={`template-${t.id}`}>
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-bold leading-snug">{t.name}</h3>
                <span className="shrink-0 text-[10.5px] px-2 py-0.5 rounded-full bg-nx-panel3 text-nx-muted">{t.category}</span>
              </div>
              <p className="text-[12.5px] text-nx-muted leading-relaxed flex-1">{t.description}</p>
              <div className="flex items-center justify-between gap-2 mt-1">
                <span className="text-[11.5px] text-nx-muted">{t.summary}</span>
                <button onClick={() => use(t.id, t.name)} className="px-3.5 py-1.5 rounded-lg text-[12.5px] font-semibold text-white" style={{ background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' }}>Use template</button>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Premium Welcome / Home view (Boss-approved improvement, 2026-12-03):
 * gradient hero in the reference art direction + recent projects. Opens on
 * app start (store default openPanel: 'home') and from the Home nav button. */
function relTime(iso: string): string {
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '';
  const min = Math.floor(ms / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.floor(min / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d < 30) return `${d} d ago`;
  return new Date(iso).toLocaleDateString();
}

/**
 * Phase 11 (Boss report #4): the welcome screen. v1.0.0's recents were
 * plain text rows whose only "action" was a note saying to reopen via
 * the top bar — no thumbnail, no duration, no working Open. Now: real
 * cards (thumbnail, name, last-opened, duration) with hover actions —
 * Open (actually opens the file), Rename (rewrites the name inside the
 * .nxcs), Remove (drops the entry) — plus a template starter row.
 */
function HomePanel() {
  const { loadProject, setOpenPanel, setView, newProject, project, setNotice, dirty } = useStore();
  const [recent, setRecent] = useState<import('@shared/types').RecentProject[]>([]);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const refresh = useCallback(() => { void bridge().recentList().then(setRecent); }, []);
  useEffect(() => { refresh(); }, [refresh]);

  const openRecent = async (r: import('@shared/types').RecentProject) => {
    const res = await bridge().projectOpenPath(r.filePath);
    if (res.ok && res.project) { loadProject(res.project); setView('editor'); setNotice(`Opened ${res.project.name}`); }
    else setNotice(res.message || 'Could not open that project.');
  };
  const removeRecent = async (r: import('@shared/types').RecentProject) => {
    await bridge().recentRemove(r.filePath);
    refresh();
    setNotice(`Removed "${r.name}" from recent projects (the file itself was not deleted).`);
  };
  const commitRename = async (r: import('@shared/types').RecentProject) => {
    const name = renameText.trim();
    setRenaming(null);
    if (!name || name === r.name) return;
    const res = await bridge().recentRename(r.filePath, name);
    if (res.ok) { refresh(); setNotice(`Renamed project to "${name}".`); }
    else setNotice(res.message || 'Rename failed.');
  };
  const useTemplate = (id: string, name: string) => {
    if (dirty && !window.confirm('Your current project has unsaved changes. Replace it with this template?')) return;
    const p = buildTemplateProject(id);
    if (!p) { setNotice('Template not found.'); return; }
    loadProject(p);
    setView('editor');
    setNotice(`Template loaded: ${name} — every clip is real and editable.`);
  };

  return (
    <div>
      <div className="relative overflow-hidden px-5 py-6" style={{ background: 'linear-gradient(120deg,#2A1065 0%,#4C1D95 38%,#1D4ED8 100%)' }}>
        <div className="absolute -right-8 -top-10 w-48 h-48 rounded-full" style={{ background: 'radial-gradient(circle, rgba(167,139,250,.5), transparent 70%)' }} />
        <div className="flex items-center gap-3 relative">
          <LogoPlay size={46} />
          <div>
            <div className="text-[19px] font-extrabold leading-tight">Welcome to NX Cartoon Studio</div>
            <div className="text-[12px] text-white/75">Create. Animate. Edit. Produce. — pick up where you left off, or start something new.</div>
          </div>
        </div>
        <div className="flex gap-2 mt-4 relative">
          <button className="px-4 py-2.5 rounded-lg bg-white text-[#2A1065] font-bold text-[13px] shadow-lg hover:brightness-110 transition" onClick={() => { newProject(); setView('editor'); }}>New Project</button>
          <button className="px-4 py-2.5 rounded-lg bg-white/15 border border-white/35 text-white text-[13px] hover:bg-white/25 transition" onClick={async () => { const r = await bridge().projectOpen(); if (r.ok && r.project) { loadProject(r.project); setView('editor'); } }}>Open Project (.nxcs)</button>
          <button className="px-4 py-2.5 rounded-lg bg-white/15 border border-white/35 text-white text-[13px] hover:bg-white/25 transition" onClick={() => setOpenPanel('export')}>Export Studio</button>
        </div>
      </div>
      <div className="p-5 pt-4 max-w-[1060px]">
        <h2 className="font-semibold mb-2.5 text-[13.5px]">Recent Projects</h2>
        {recent.length === 0 && <p className="text-nx-muted text-[12.5px]">No saved projects yet. Save a project and it will appear here as a card you can reopen with one click.</p>}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3" data-recent-grid>
          {recent.map(r => (
            <div key={r.id + r.filePath} data-recent-card className="nx-recent-card group rounded-2xl border border-nx-border bg-nx-panel2 overflow-hidden hover:border-nx-primary/70 hover:shadow-[0_10px_28px_rgba(0,0,0,.45)] transition-all">
              <div className="relative h-[104px] bg-[#232A5E] overflow-hidden cursor-pointer" onClick={() => void openRecent(r)} title={`Open "${r.name}"`}>
                {r.thumbnailPath
                  ? <img src={pathToFileUrl(r.thumbnailPath)} alt="" className="w-full h-full object-cover" />
                  : <div className="w-full h-full flex items-center justify-center" style={{ background: 'linear-gradient(135deg,#2A2160,#1B1440)' }}><LogoPlay size={40} /></div>}
                {typeof r.durationSec === 'number' && r.durationSec > 0 && (
                  <span className="absolute bottom-1.5 right-1.5 text-[10px] font-semibold text-white bg-black/65 rounded px-1.5 py-0.5 tabular-nums">{formatTimecode(r.durationSec)}</span>
                )}
                <div className="nx-recent-actions absolute top-1.5 right-1.5 flex gap-1">
                  <button data-recent-rename onClick={e => { e.stopPropagation(); setRenaming(r.filePath); setRenameText(r.name); }} className="px-2 py-1 rounded-md bg-black/65 text-white text-[10.5px] hover:bg-black/85" title="Rename this project (rewrites the name inside the .nxcs file)">Rename</button>
                  <button data-recent-remove onClick={e => { e.stopPropagation(); void removeRecent(r); }} className="px-2 py-1 rounded-md bg-black/65 text-red-200 text-[10.5px] hover:bg-black/85" title="Remove from this list (the file stays on disk)">Remove</button>
                </div>
              </div>
              <div className="px-3 py-2.5">
                {renaming === r.filePath ? (
                  <div className="flex gap-1.5">
                    <input autoFocus value={renameText} onChange={e => setRenameText(e.target.value)}
                      onKeyDown={e => { if (e.key === 'Enter') void commitRename(r); if (e.key === 'Escape') setRenaming(null); }}
                      className="nx-field flex-1 px-2 py-1 text-[12.5px] min-w-0" />
                    <button onClick={() => void commitRename(r)} className="px-2 py-1 rounded-md bg-nx-primary text-white text-[11.5px] font-semibold">Save</button>
                  </div>
                ) : (
                  <div className="text-[13px] font-semibold truncate" title={r.name}>{r.name}</div>
                )}
                <div className="text-[11px] text-nx-muted truncate mt-0.5" title={r.filePath}>{r.filePath}</div>
                <div className="flex items-center justify-between mt-2">
                  <span className="text-[11px] text-nx-muted">Last opened {relTime(r.updatedAt)}</span>
                  <button data-recent-open onClick={() => void openRecent(r)} className="nx-btn-primary px-3 py-1.5 rounded-lg text-white text-[12px] font-semibold">Open</button>
                </div>
              </div>
            </div>
          ))}
        </div>

        <h2 className="font-semibold mt-6 mb-2.5 text-[13.5px]">Start from a template</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {TEMPLATES.slice(0, 3).map(t => (
            <div key={t.id} className="rounded-2xl border border-nx-border bg-nx-panel2 p-3.5 flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13px] font-bold leading-snug">{t.name}</span>
                <span className="shrink-0 text-[10px] px-2 py-0.5 rounded-full bg-nx-panel3 text-nx-muted">{t.category}</span>
              </div>
              <p className="text-[11.5px] text-nx-muted leading-relaxed flex-1 line-clamp-2">{t.description}</p>
              <button onClick={() => useTemplate(t.id, t.name)} className="px-3 py-1.5 rounded-lg bg-nx-panel3 text-[12px] font-semibold hover:bg-[#2C3570] self-start">Use template</button>
            </div>
          ))}
        </div>
        <button onClick={() => setView('templates')} className="text-[12px] text-nx-primary2 underline mt-2">Browse all {TEMPLATES.length} templates</button>

        <h2 className="font-semibold mt-6 mb-1.5 text-[13.5px]">Current Project</h2>
        <div className="rounded-2xl border border-nx-border bg-nx-panel2 px-4 py-3 flex items-center gap-3 flex-wrap">
          <div className="min-w-0 flex-1">
            <div className="text-[13.5px] font-semibold truncate">{project.name}</div>
            <div className="text-[11.5px] text-nx-muted">{project.clips.length} clip(s) · {project.assets.length} asset(s) · {project.characters.length} character(s) · {project.width}×{project.height} @ {project.fps} FPS · duration {formatTimecode(projectDuration(project))}</div>
          </div>
          <button onClick={() => setView('editor')} className="nx-btn-primary px-3.5 py-2 rounded-lg text-white text-[12.5px] font-semibold">Open in Editor</button>
        </div>
      </div>
    </div>
  );
}

/** Generic library sheet content for the left-rail floats: a filtered,
 * real asset grid. Clicking adds the asset to the timeline and the panel
 * STAYS OPEN (Boss's rule — adding media must not force-close the float). */
function LibrarySheet({ kinds, emptyNote, children }: { kinds?: Asset['kind'][]; emptyNote: string; children?: React.ReactNode }) {
  const { project, addClipFromAsset, addClipFromAssetAt } = useStore();
  const [q, setQ] = useState('');
  const assets = (kinds ? project.assets.filter(a => kinds.includes(a.kind)) : project.assets)
    .filter(a => a.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="p-3 flex flex-col gap-2.5">
      {children}
      <div className="flex items-center gap-1.5 bg-nx-panel2 rounded-lg px-2 border border-nx-border">
        <Search size={13} className="text-nx-muted" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search assets..." className="bg-transparent border-none text-[12px] py-1.5 w-full" />
      </div>
      {assets.length === 0 && <p className="text-nx-muted text-[12.5px] leading-relaxed">{emptyNote}</p>}
      <div className="grid grid-cols-2 gap-2">
        {assets.map(a => {
          const badge = KIND_BADGE[a.kind] || KIND_BADGE.unknown;
          return (
            <div key={a.id} role="button" tabIndex={0}
              onMouseDown={e => startPointerDrag(e, { label: a.name, thumbUrl: thumbUrl(a), onDragStart: () => useStore.getState().setView('editor'), onTimelineDrop: t => addClipFromAssetAt(a, t.trackId, t.time) })}
              onClick={() => addClipFromAsset(a)}
              className="nx-field rounded-[10px] overflow-hidden text-left hover:border-nx-primary transition-colors cursor-pointer select-none" title={`${a.name} — click to add to the timeline, or drag it onto a track`}>
              <div className="h-[62px] bg-[#232A5E] flex items-center justify-center overflow-hidden relative">
                {a.kind === 'audio' ? <AudioThumb asset={a} />
                  : thumbUrl(a) ? <img src={thumbUrl(a)!} alt={a.name} className="w-full h-full object-cover" draggable={false} />
                  : a.kind === 'video' ? <FileVideo size={26} className="text-nx-primary2" />
                  : a.kind === 'model' ? <Box size={26} className="text-nx-accent" /> : <FileImage size={26} className="text-nx-muted" />}
                <span className="absolute top-1 left-1 text-[8px] font-bold tracking-wide text-white rounded px-1 py-px shadow" style={{ background: badge.bg }}>{badge.label}</span>
                {a.duration > 0 && <span className="absolute bottom-1 right-1 text-[9px] font-semibold text-white bg-black/60 rounded px-1 py-px tabular-nums">{a.duration.toFixed(1)}s</span>}
              </div>
              <div className="px-1.5 py-1 text-[10.5px] truncate">{a.name}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function AssetsPanel() {
  const { project } = useStore();
  return (
    <div>
      <p className="px-3 pt-3 text-[12px] text-nx-muted">{project.assets.length} asset(s) in the current project. Click to add to the timeline — the panel stays open.</p>
      <LibrarySheet emptyNote="Nothing imported yet — open the Media panel and use Import." />
    </div>
  );
}

function SettingsPanel() {
  const { project, setProjectSettings, setNotice } = useStore();
  return (
    <div className="p-4 flex flex-col gap-3">
      <label className="flex items-center justify-between text-[13px]">Project name
        <input value={project.name} onChange={e => useStore.getState().renameProject(e.target.value)} className="bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 w-[220px]" /></label>
      <label className="flex items-center justify-between text-[13px]">FPS
        <select value={project.fps} onChange={e => setProjectSettings({ fps: parseInt(e.target.value) })} className="bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 w-[220px]">
          {[24, 25, 30, 50, 60].map(f => <option key={f} value={f}>{f} FPS</option>)}
        </select></label>
      <div className="border-t border-nx-border pt-3">
        <div className="font-semibold text-[13px] mb-2">Export defaults</div>
        <ExportSettingsFields />
      </div>
      <button className="px-3 py-2 rounded-lg bg-red-900/50 border border-red-500/40 text-red-200 text-[12.5px] w-fit" onClick={async () => { await bridge().projectClearRecovery(); setNotice('Crash-recovery snapshot cleared.'); }}>Clear crash-recovery snapshot</button>
      <p className="text-[11.5px] text-nx-muted leading-relaxed">Security: context isolation on, Node integration off in the renderer, sandboxed preload with a fixed validated IPC channel list. API keys are stored only as safeStorage-encrypted data in the app data folder.</p>
    </div>
  );
}

/** Shared FrameStrip wiring for one character clip — used by the docked
 * Animation panel and the Animation Studio's rig section so both offer
 * identical frame tools: scrub, onion skin, pose-keyframe add/delete at
 * the playhead, and per-stamp segment easing. All writes go through
 * updateClip, so the track-lock guard and undo history apply. */
function frameStripPropsFor(clip: Clip) {
  const s = useStore.getState();
  const locked = !!s.project.tracks.find(t => t.id === clip.trackId)?.locked;
  return {
    clipName: clip.name, clipStart: clip.start, clipDuration: clip.duration, fps: s.project.fps,
    keyframeTimes: clipKeyframeTimes(clip.keyframes),
    playhead: s.playhead, onionSkin: s.onionSkin, disabled: locked,
    onToggleOnion: (v: boolean) => s.setOnionSkin(v),
    onSeek: (t: number) => s.setPlayhead(t),
    onAddPoseKeyframe: () => {
      const st = useStore.getState();
      const c = st.project.clips.find(x => x.id === clip.id); if (!c) return;
      // Clamp into the clip's range — a pose stamp outside the clip
      // would never be sampled.
      const t = Math.min(Math.max(st.playhead, c.start), c.start + c.duration);
      const rigProps = [...new Set(c.keyframes.map(k => k.property).filter(p => p.includes('.')))];
      const added = poseToClipKeyframes(sampleClipPose(c, t), t, 'easeInOut', rigProps);
      st.updateClip(c.id, { keyframes: upsertClipKeyframes(c.keyframes, added) });
      st.setNotice(`Pose keyframe written on "${c.name}" at ${t.toFixed(2)}s (${added.length} channels).`);
    },
    onDeleteKeyframesAtPlayhead: () => {
      const st = useStore.getState();
      const c = st.project.clips.find(x => x.id === clip.id); if (!c) return;
      const kept = removeClipKeyframesAt(c.keyframes, st.playhead);
      st.updateClip(c.id, { keyframes: kept });
      st.setNotice(`Removed ${c.keyframes.length - kept.length} keyframe(s) at ${st.playhead.toFixed(2)}s on "${c.name}".`);
    },
    onSetEasing: (easing: EasingName) => {
      const st = useStore.getState();
      const c = st.project.clips.find(x => x.id === clip.id); if (!c) return;
      st.updateClip(c.id, { keyframes: setClipKeyframesEasing(c.keyframes, st.playhead, easing) });
      st.setNotice(`Segment easing "${easing}" set at ${st.playhead.toFixed(2)}s on "${c.name}".`);
    },
  };
}

/** Animation Studio rig section (Phase 5): the visual skeleton editor
 * over the selected character clip's real art, plus the frame strip.
 * Dragging a joint previews the pose live; releasing writes the pose as
 * editable keyframes at the playhead (one undo step). Presets applied
 * from the library below land on the same clip, so the rig immediately
 * shows preset poses at the playhead too. */
function RigStudioSection() {
  const s = useStore();
  const { project, playhead } = s;
  const charClips = project.clips.filter(c => c.type === 'character');
  const [targetId, setTargetId] = useState<string | null>(null);
  const [override, setOverride] = useState<Pose | null>(null);
  const target = charClips.find(c => c.id === targetId) || charClips.find(c => c.id === s.selectedClipId) || charClips[0];
  useEffect(() => { setOverride(null); }, [playhead, target?.id]);
  // Posing happens at the playhead — if it sits outside the chosen clip,
  // move it inside so the sampled pose and the written stamp line up.
  useEffect(() => {
    if (!target) return;
    const st = useStore.getState();
    if (st.playhead < target.start || st.playhead >= target.start + target.duration) {
      st.setPlayhead(target.start + Math.min(0.5, target.duration / 2));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.id]);

  if (!target) {
    return (
      <div className="rounded-2xl border border-nx-border bg-nx-panel2 p-3 mt-3">
        <div className="font-semibold text-[13px]">Rig / Skeleton Editor</div>
        <p className="text-[12px] text-nx-muted mt-1 leading-relaxed">No character clips yet. Add a character in Character Studio (or click a character image in the Media Library) and it will appear on the Character track — then pose it here, bone by bone.</p>
      </div>
    );
  }
  const asset = project.assets.find(a => a.id === target.assetId);
  const locked = !!project.tracks.find(t => t.id === target.trackId)?.locked;
  const sampled = sampleClipPose(target, playhead);
  const pose = override ?? sampled;
  const { prev, next } = neighborKeyframeTimes(target.keyframes, playhead);
  const commitPose = (p: Pose) => {
    const st = useStore.getState();
    const c = st.project.clips.find(x => x.id === target.id); if (!c) return;
    const t = Math.min(Math.max(st.playhead, c.start), c.start + c.duration);
    const rigProps = [...new Set(c.keyframes.map(k => k.property).filter(pr => pr.includes('.')))];
    const added = poseToClipKeyframes(p, t, 'easeInOut', rigProps);
    st.updateClip(c.id, { keyframes: upsertClipKeyframes(c.keyframes, added) });
    setOverride(null);
    st.setNotice(`Pose keyframe written on "${c.name}" at ${t.toFixed(2)}s — drag the playhead to see it interpolate.`);
  };
  return (
    <div className="rounded-2xl border border-nx-border bg-nx-panel2 p-3 mt-3" data-testid="rig-studio">
      <div className="flex items-center gap-2 flex-wrap">
        <span className="font-semibold text-[13px]">Rig / Skeleton Editor</span>
        <select value={target.id} onChange={e => { setTargetId(e.target.value); s.select(e.target.value); }} className="nx-field px-2 py-1 text-[12px]">
          {charClips.map(c => <option key={c.id} value={c.id}>{c.name} ({c.start.toFixed(1)}s–{(c.start + c.duration).toFixed(1)}s)</option>)}
        </select>
        <span className="text-[11.5px] text-nx-muted tabular-nums">playhead {playhead.toFixed(2)}s · frame {Math.floor(playhead * project.fps)}</span>
        <span className="flex-1" />
        <button className="px-2 py-1 rounded-md bg-nx-panel3 text-[11.5px]" onClick={() => s.setPlayhead(Math.max(target.start, playhead - 1 / project.fps))} title="Previous frame">‹ frame</button>
        <button className="px-2 py-1 rounded-md bg-nx-panel3 text-[11.5px]" onClick={() => s.setPlaying(!s.playing)} title="Play/pause">{s.playing ? 'Pause' : 'Play'}</button>
        <button className="px-2 py-1 rounded-md bg-nx-panel3 text-[11.5px]" onClick={() => s.setPlayhead(Math.min(target.start + target.duration, playhead + 1 / project.fps))} title="Next frame">frame ›</button>
      </div>
      <div className="mt-2.5">
        <RigEditor
          imageUrl={asset ? assetUrl(asset) : null}
          imageAspect={asset && asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1}
          pose={pose}
          prevPose={s.onionSkin && prev !== null ? sampleClipPose(target, prev) : null}
          nextPose={s.onionSkin && next !== null ? sampleClipPose(target, next) : null}
          onionSkin={s.onionSkin}
          disabled={locked}
          onPoseDrag={setOverride}
          onPoseCommit={commitPose}
        />
      </div>
      <div className="mt-3 border-t border-nx-border pt-2.5">
        <FrameStrip {...frameStripPropsFor(target)} />
      </div>
      <p className="text-[11px] text-nx-muted mt-2 leading-relaxed">Flat character art cannot bend its limbs — the sprite in the preview follows the body-level bones (root/torso/head) while the full pose, limbs included, is stored as keyframes and drawn exactly by this skeleton. Applying a preset below writes its keyframes onto this clip, and the rig shows the resulting pose at the playhead.</p>
    </div>
  );
}

/**
 * Phase 11 — Animation Studio apply plumbing (the no-silent-no-op rules).
 *
 * v1.0.0's deliver() wrote keyframes onto whatever clip happened to be
 * selected — including non-character clips — and, with nothing selected,
 * created a PHANTOM character clip with `assetId: null` that the preview
 * never renders. Lip-sync/blink "applied" onto it were invisible by
 * construction (Boss's reports #2 and #3). The rules now:
 *  1. The target is a REAL character clip with art: the explicitly chosen
 *     one, else the selected character clip, else the character clip at
 *     the playhead, else the first character clip.
 *  2. If none exists but a character profile with art does, a real clip
 *     is created from that profile (named after the character).
 *  3. If neither exists, the apply REFUSES with a plain reason — it never
 *     creates an invisible clip and never reports fake success.
 *  4. Every successful apply selects its target, moves the playhead to
 *     the target's start, and its notice names the clip + what changed.
 */
function resolveCharacterTarget(preferred?: Clip | null): Clip | null {
  const state = useStore.getState();
  const p = state.project;
  const usable = (c?: Clip | null) => !!c && c.type === 'character' && !!c.assetId;
  if (preferred && usable(preferred)) return preferred;
  const selected = p.clips.find(c => c.id === state.selectedClipId);
  if (selected && usable(selected)) return selected;
  const atPlayhead = p.clips.find(c => usable(c) && state.playhead >= c.start && state.playhead < c.start + c.duration);
  if (atPlayhead) return atPlayhead;
  const first = p.clips.find(c => usable(c));
  if (first) return first;
  const track = p.tracks.find(t => t.kind === 'character') || p.tracks[0];
  if (track) {
    for (const profile of p.characters) {
      if (state.addCharacterToTimelineAt(profile.id, track.id, state.playhead)) {
        const created = useStore.getState().project.clips.find(c => c.id === useStore.getState().selectedClipId);
        if (created) return created;
      }
    }
  }
  if (selected && selected.type === 'character' && !selected.assetId) {
    state.setNotice(`"${selected.name}" is an empty clip with no character art, so animation on it can never be seen. Add a character in Character Studio — or delete the empty clip.`);
    return null;
  }
  state.setNotice('Nothing to animate yet — add a character in Character Studio first, then apply.');
  return null;
}

/** Keyframe-based applies (presets, blink): write onto the resolved
 * character target, select it, and park the playhead at its start so the
 * result is immediately visible in the preview. */
function deliverAnimKeyframes(keyframes: Clip['keyframes'], label: string, preferred?: Clip | null, extraNote = ''): void {
  const state = useStore.getState();
  const target = resolveCharacterTarget(preferred);
  if (!target) return;
  state.updateClip(target.id, { keyframes: upsertClipKeyframes(target.keyframes, keyframes) });
  state.select(target.id);
  state.setPlayhead(target.start + 0.01);
  state.setNotice(`${label}: ${keyframes.length} editable keyframes added to "${target.name}" — press Play in the preview to watch it.${extraNote}`);
}

/**
 * Lip-sync apply (Phase 11): the viseme timeline goes onto the clip's
 * FACIAL CHANNEL (clip.lipSync) — never pose keyframes, so the rig chart
 * cannot jump. Legacy mouth/jaw keyframes from v1.0.0 applies are removed
 * from the target so the two systems can't fight. A too-short clip is
 * extended so the whole dialogue fits.
 */
function deliverLipSync(result: LipSyncResult, preferred?: Clip | null): void {
  const state = useStore.getState();
  const target = resolveCharacterTarget(preferred);
  if (!target) return;
  const legacy = target.keyframes.filter(k => k.property.startsWith('mouth.') || k.property.startsWith('jaw.'));
  const patch: Partial<Clip> = {};
  if (legacy.length) patch.keyframes = target.keyframes.filter(k => !legacy.includes(k));
  if (result.duration > target.duration) { patch.duration = result.duration; patch.out = target.in + result.duration; }
  if (Object.keys(patch).length) state.updateClip(target.id, patch);
  state.applyLipSync(target.id, {
    dialogue: result.dialogue,
    duration: result.duration,
    visemeTimeline: result.visemeTimeline.map(v => ({ time: v.time, viseme: v.viseme })),
  });
  state.select(target.id);
  state.setPlayhead(target.start + 0.01);
  state.setNotice(`Lip-sync applied to "${target.name}": ${result.visemeTimeline.length} mouth shapes over ${result.duration.toFixed(1)}s on the facial channel — press Play and watch the mouth on the character's face.${legacy.length ? ` (Removed ${legacy.length} old-style mouth keyframes.)` : ''} Pose keyframes untouched.`);
}

/** Face-anchor editor wired for one clip: edits land on the character
 * profile when the clip belongs to a character (all of that character's
 * clips share one face), else on the clip itself. */
function FaceAnchorSection({ clip }: { clip: Clip }) {
  const s = useStore();
  const asset = s.project.assets.find(a => a.id === clip.assetId);
  const profile = clip.characterId ? s.project.characters.find(c => c.id === clip.characterId) : undefined;
  const anchors = faceAnchorsFor(clip, s.project.characters);
  return (
    <div className="border-t border-nx-border pt-2.5">
      <div className="font-semibold text-[12px] mb-1.5">Face anchors <span className="text-nx-muted font-normal">{profile ? `(saved on ${profile.name} — shared by all of this character's clips)` : '(saved on this clip)'}</span></div>
      <FaceAnchorEditor
        imageUrl={asset ? assetUrl(asset) : null}
        aspect={asset && asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1}
        anchors={anchors}
        onBegin={() => s.beginHistory()}
        onChange={a => {
          if (profile) {
            s.updateCharacter(profile.id, { faceAnchors: a }, false);
            if (clip.faceAnchors) s.updateClip(clip.id, { faceAnchors: null }, false);
          } else {
            s.setClipFaceAnchors(clip.id, a, false);
          }
        }} />
    </div>
  );
}

function AnimationPanel() {
  const { project, selectedClipId } = useStore();
  const selected = project.clips.find(c => c.id === selectedClipId);
  const targetStart = () => {
    const t = resolveCharacterTarget();
    return t ? t.start : useStore.getState().playhead;
  };

  return (
    <div className="p-4">
      <p className="text-nx-muted text-[12.5px] leading-relaxed">Real keyframe animation: {ALL_PRESETS.length} presets, a visual rig editor over the character art, blink tracks and Bangla + English lip-sync with a pronunciation dictionary. Lip-sync plays on the character's face through the facial channel; presets and blinks write real, editable keyframes.</p>
      <p className="text-[12px] text-nx-muted mt-2">Target: {selected && selected.type === 'character' && selected.assetId ? `selected character clip "${selected.name}"` : 'the character clip at the playhead (or the first character clip) — every apply names the clip it wrote to.'}</p>
      <RigStudioSection />
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-3 items-start">
        <div className="rounded-2xl border border-nx-border bg-nx-panel2 p-3">
          <AnimationPresetLibrary onApply={(preset: AnimationPreset) => deliverAnimKeyframes(presetToClipKeyframes(preset, targetStart()), `Preset: ${preset.name}`)} />
        </div>
        <div className="flex flex-col gap-4">
          <LipSyncPanel onGenerate={(_tracks, result) => deliverLipSync(result)} />
          <BlinkPanel onGenerate={tracks => deliverAnimKeyframes(tracksToClipKeyframes(tracks, targetStart(), 'blink'), 'Blink track', null, ' The eyelids close on the character\'s face in the preview and in exports.')} />
        </div>
      </div>
      {(() => {
        const anchorClip = (selected && selected.type === 'character' && selected.assetId) ? selected : project.clips.find(c => c.type === 'character' && c.assetId);
        return anchorClip ? (
          <div className="rounded-2xl border border-nx-border bg-nx-panel2 p-3 mt-3 max-w-[520px]">
            <div className="font-semibold text-[13px] mb-2">Face anchors — “{anchorClip.name}”</div>
            <FaceAnchorSection clip={anchorClip} />
          </div>
        ) : null;
      })()}
    </div>
  );
}

/* ---------------- Phase 8: Effects panel ----------------
 * Edits the selected clip's ClipEffects — the same record the FFmpeg
 * export graph reads, so what is set here is what renders. Parity per
 * effect (also stated in the UI): eq/blur — preview CSS/Pixi ≈ export
 * eq/gblur; chroma key — stills/characters preview live via the canvas
 * pipeline, video keys in export only; speed — preview playbackRate,
 * export setpts/atempo; reverse — export only (browsers can't play a
 * media element backwards); masks — PREVIEW ONLY (labelled). */
function FxSlider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void }) {
  return (
    <label className="flex items-center gap-2 text-[11.5px] text-nx-muted">
      <span className="w-[74px] shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(parseFloat(e.target.value))} className="flex-1 accent-[#7C3AED] min-w-0" />
      <input type="number" min={min} max={max} step={step} value={Number(value.toFixed(2))} onChange={e => onChange(parseFloat(e.target.value) || 0)} className="w-[58px] bg-nx-panel2 border border-nx-border rounded-md px-1.5 py-0.5 text-white text-[11.5px]" />
    </label>
  );
}

function EffectsPanel() {
  const { project, selectedClipId, updateClipEffects, updateClipProps } = useStore();
  const clip = project.clips.find(c => c.id === selectedClipId);
  if (!clip) return <p className="text-[12.5px] text-nx-muted leading-relaxed">Select a clip on the timeline to edit its effects. Effects are stored on the clip and rendered by the export — brightness/contrast/saturation, blur, chroma key, speed, reverse and masks.</p>;
  const fx = clipEffectsOf(clip);
  const set = (patch: Partial<ClipEffects>) => updateClipEffects(clip.id, patch);
  const visual = clip.type === 'video' || clip.type === 'image' || clip.type === 'character';
  const timed = clip.type === 'video' || clip.type === 'image' || clip.type === 'audio';
  const ck = fx.chromaKey;
  const mask = fx.mask;
  return (
    <div className="flex flex-col gap-2.5" data-testid="effects-panel">
      <div className="font-semibold text-[13px] truncate">{clip.name} <span className="text-nx-muted font-normal">({clip.type})</span></div>
      {visual && (
        <>
          <div className="flex flex-col gap-1.5">
            <div className="font-semibold text-[12px]">Colour & blur</div>
            <FxSlider label="Brightness" value={fx.brightness} min={-1} max={1} step={0.01} onChange={n => set({ brightness: n })} />
            <FxSlider label="Contrast" value={fx.contrast} min={0} max={2} step={0.01} onChange={n => set({ contrast: n })} />
            <FxSlider label="Saturation" value={fx.saturation} min={0} max={3} step={0.01} onChange={n => set({ saturation: n })} />
            <FxSlider label="Blur" value={fx.blur} min={0} max={40} step={0.5} onChange={n => set({ blur: n })} />
          </div>
          <div className="border-t border-nx-border pt-2.5 flex flex-col gap-1.5">
            <label className="flex items-center gap-2 text-[12px] font-semibold cursor-pointer">
              <input type="checkbox" checked={!!ck?.enabled} onChange={e => set({ chromaKey: { enabled: e.target.checked, color: ck?.color || '#00ff00', tolerance: ck?.tolerance ?? 30 } })} className="accent-[#7C3AED] w-[14px] h-[14px]" />
              Chroma key (green screen)
            </label>
            {ck?.enabled && (
              <>
                <label className="flex items-center justify-between gap-2 text-[11.5px] text-nx-muted">Key colour
                  <input type="color" value={ck.color} onChange={e => set({ chromaKey: { ...ck, color: e.target.value } })} className="w-[86px] h-[28px] bg-nx-panel2 border border-nx-border rounded-md" /></label>
                <FxSlider label="Tolerance" value={ck.tolerance} min={0} max={100} step={1} onChange={n => set({ chromaKey: { ...ck, tolerance: n } })} />
              </>
            )}
            <p className="text-[10.5px] text-nx-muted leading-relaxed">{clip.type === 'video'
              ? 'Video chroma key is rendered by the export (FFmpeg chromakey) — the preview does not key playing video per-frame.'
              : 'Keyed live in the preview (canvas chroma pipeline) and in the export; keyed areas render over black in the export sequence.'}</p>
          </div>
          <div className="border-t border-nx-border pt-2.5 flex flex-col gap-1.5">
            <label className="flex items-center gap-2 text-[12px] font-semibold cursor-pointer">
              <input type="checkbox" checked={!!mask} onChange={e => set({ mask: e.target.checked ? { shape: 'rectangle', x: 10, y: 10, width: 80, height: 80 } : null })} className="accent-[#7C3AED] w-[14px] h-[14px]" />
              Shape mask <span className="text-[10px] font-normal text-amber-300 bg-amber-400/10 border border-amber-400/30 rounded px-1.5 py-px">PREVIEW ONLY — not in export yet</span>
            </label>
            {mask && (
              <>
                <label className="flex items-center justify-between gap-2 text-[11.5px] text-nx-muted">Shape
                  <select value={mask.shape} onChange={e => set({ mask: { ...mask, shape: e.target.value as 'rectangle' | 'ellipse' } })} className="nx-field px-2 py-1 text-[12px] w-[110px]">
                    <option value="rectangle">Rectangle</option>
                    <option value="ellipse">Ellipse</option>
                  </select></label>
                <FxSlider label="Left %" value={mask.x} min={0} max={95} step={1} onChange={n => set({ mask: { ...mask, x: n } })} />
                <FxSlider label="Top %" value={mask.y} min={0} max={95} step={1} onChange={n => set({ mask: { ...mask, y: n } })} />
                <FxSlider label="Width %" value={mask.width} min={5} max={100} step={1} onChange={n => set({ mask: { ...mask, width: n } })} />
                <FxSlider label="Height %" value={mask.height} min={5} max={100} step={1} onChange={n => set({ mask: { ...mask, height: n } })} />
              </>
            )}
          </div>
        </>
      )}
      {timed && (
        <div className="border-t border-nx-border pt-2.5 flex flex-col gap-1.5">
          <div className="font-semibold text-[12px]">Speed & direction</div>
          <FxSlider label="Speed ×" value={fx.speed} min={0.25} max={4} step={0.05} onChange={n => set({ speed: n })} />
          <label className="flex items-center gap-2 text-[11.5px] text-nx-muted cursor-pointer">
            <input type="checkbox" checked={fx.reverse} onChange={e => set({ reverse: e.target.checked })} className="accent-[#7C3AED] w-[14px] h-[14px]" />
            Reverse {clip.type === 'audio' ? '(export: areverse)' : '(export: reverse filter)'}
          </label>
          <p className="text-[10.5px] text-nx-muted leading-relaxed">Speed plays live in the preview and renders in export (the clip's segment becomes duration ÷ speed long). Reverse renders in the export only — a browser media element cannot play backwards, so the preview keeps playing forward.</p>
        </div>
      )}
      {clip.type === 'audio' && (
        <div className="border-t border-nx-border pt-2.5 flex flex-col gap-1.5">
          <div className="font-semibold text-[12px]">Mix (also in Audio Studio)</div>
          <FxSlider label="Volume" value={clip.properties.volume} min={0} max={1.5} step={0.01} onChange={n => updateClipProps(clip.id, { volume: n })} />
          <FxSlider label="Fade in (s)" value={clip.properties.fadeIn || 0} min={0} max={Math.max(0.1, clip.duration)} step={0.1} onChange={n => updateClipProps(clip.id, { fadeIn: n })} />
          <FxSlider label="Fade out (s)" value={clip.properties.fadeOut || 0} min={0} max={Math.max(0.1, clip.duration)} step={0.1} onChange={n => updateClipProps(clip.id, { fadeOut: n })} />
          <FxSlider label="Pan" value={clip.properties.pan || 0} min={-1} max={1} step={0.05} onChange={n => updateClipProps(clip.id, { pan: n })} />
          <p className="text-[10.5px] text-nx-muted leading-relaxed">Pan: −1 = full left, +1 = full right. Applied exactly in export (stereotools) and in the Audio Studio audition player (StereoPannerNode).</p>
        </div>
      )}
      {clip.type === 'character' && <p className="text-[10.5px] text-nx-muted leading-relaxed">Character timing (speed/reverse) is driven by the keyframe animation system, so timing effects are offered on media clips instead. Colour, blur and chroma above apply to this character's sprite in the preview AND are baked into exports (Phase 9: character layers render into the exported video with their transform + pose keyframes, sampled in ≤0.5 s steps). Shape masks stay preview-only.</p>}
      {clip.type === 'text' && <p className="text-[10.5px] text-nx-muted leading-relaxed">Text clips are styled in the Properties tab (font, size, colour) and burned into the export with drawtext.</p>}
      {clip.type === 'effect' && <p className="text-[10.5px] text-nx-muted leading-relaxed">Effect-track clips are timeline markers in the current engine — they do not composite yet, so clip effects do not apply to them.</p>}
      <button onClick={() => { updateClipEffects(clip.id, { brightness: 0, contrast: 1, saturation: 1, blur: 0, chromaKey: null, speed: 1, reverse: false, mask: null }); if (clip.type === 'audio') updateClipProps(clip.id, { fadeIn: 0, fadeOut: 0, pan: 0 }); }}
        className="mt-1 px-2.5 py-1.5 rounded-lg bg-nx-panel3 text-[12px] w-fit hover:bg-[#2C3570]">Reset all effects</button>
    </div>
  );
}

/* ---------------- Phase 8: Transitions panel ----------------
 * A transition lives on the FOLLOWING clip (transitionIn) and joins it
 * to the previous clip in the export's video sequence. The preview
 * blends the same junction (TransitionLayer); the export renders it
 * with FFmpeg xfade at the mathematically matching offset. */
function TransitionsPanel() {
  const { project, setClipTransition, select } = useStore();
  const seq = videoSequence(project);
  if (seq.length < 2) return <p className="text-[12.5px] text-nx-muted leading-relaxed">Transitions join two clips in the video sequence. Add at least two video/image clips to the Video or Character track and the junctions will appear here.</p>;
  return (
    <div className="flex flex-col gap-2.5" data-testid="transitions-panel">
      <p className="text-[11.5px] text-nx-muted leading-relaxed">Each junction is the join between two neighbouring clips in the video sequence. The preview blends it live; the export renders the same join with FFmpeg xfade (the output gets shorter by the transition length, exactly like other editors).</p>
      {seq.slice(1).map((clip, i) => {
        const prev = seq[i];
        const tr = normalizeTransition(clip.transitionIn);
        return (
          <div key={clip.id} className="rounded-lg border border-nx-border bg-nx-panel2 p-2.5 flex flex-col gap-1.5">
            <button className="text-left text-[12px] font-medium truncate hover:text-white" onClick={() => select(clip.id)} title="Select the following clip">
              <span className="text-nx-muted">{prev.name}</span> → <span>{clip.name}</span>
            </button>
            <label className="flex items-center justify-between gap-2 text-[11.5px] text-nx-muted">Transition
              <select value={tr?.type || ''} onChange={e => {
                const v = e.target.value as TransitionType | '';
                setClipTransition(clip.id, v ? { type: v, duration: tr?.duration ?? 0.5 } : null);
              }} className="nx-field px-2 py-1 text-[12px] w-[150px]">
                <option value="">None (hard cut)</option>
                {TRANSITION_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select></label>
            {tr && <FxSlider label="Duration (s)" value={tr.duration} min={0.1} max={2} step={0.05} onChange={n => setClipTransition(clip.id, { ...tr, duration: n })} />}
          </div>
        );
      })}
    </div>
  );
}

/* ---------------- Docked side panel: Animation + Clip Properties --------
 * Boss (2026-12-03): the Animation panel sits DOCKED at the side of the
 * editor — presets, lip-sync, blink, character move/keyframe and background
 * zoom/pan, all real and wired to preview + timeline. Clip Properties is
 * docked here too (correction #2 — it does NOT float). */
function PropSlider({ label, value, min, max, step, onChange, onBegin }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; onBegin?: () => void }) {
  // History model: onChange mutates with commit=false for live feedback, so
  // the caller records ONE pre-edit snapshot via onBegin at interaction
  // start (pointer-down on the slider / focus on the number field). The old
  // onCommit-on-pointer-up pattern pushed the ALREADY-edited project as the
  // undo snapshot, which made Ctrl+Z after any slider drag a no-op.
  return (
    <label className="flex items-center gap-2 text-[11.5px] text-nx-muted">
      <span className="w-[62px] shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value}
        onChange={e => onChange(parseFloat(e.target.value))}
        onPointerDown={onBegin}
        className="flex-1 accent-[#7C3AED] min-w-0" />
      <input type="number" min={min} max={max} step={step} value={Number(value.toFixed(2))}
        onChange={e => { onChange(parseFloat(e.target.value) || 0); }}
        onFocus={onBegin}
        className="w-[58px] bg-nx-panel2 border border-nx-border rounded-md px-1.5 py-0.5 text-white text-[11.5px]" />
    </label>
  );
}

function DockedSidePanel() {
  const s = useStore();
  const { project, playhead, selectedClipId } = s;
  const tab = s.sidePanelTab;
  const setTab = s.setSidePanelTab;
  const [targetId, setTargetId] = useState<string | null>(null);

  // Phase 11: applies go through the shared no-silent-no-op plumbing
  // (resolveCharacterTarget / deliverAnimKeyframes / deliverLipSync) —
  // the panel's chosen character clip is the preferred target.
  const deliver = (keyframes: Clip['keyframes'], label: string, _durationSec: number, clipFor?: Clip) => {
    deliverAnimKeyframes(keyframes, label, clipFor || target || null);
  };

  const charClips = project.clips.filter(c => c.type === 'character');
  const target = charClips.find(c => c.id === targetId)
    || charClips.find(c => c.id === selectedClipId)
    || charClips.find(c => playhead >= c.start && playhead < c.start + c.duration)
    || charClips[0];
  const bgClip = project.clips.find(c => c.id === selectedClipId && (c.type === 'image' || c.type === 'video'))
    || clipsAtTime(project, playhead).find(c => c.type === 'image' || c.type === 'video');
  const beginProps = () => useStore.getState().beginHistory();
  const tp = target ? sampleTransformProps(target, playhead) : null;
  const transformKfs = target ? target.keyframes.filter(k => ['x', 'y', 'scale', 'rotation', 'opacity'].includes(k.property)) : [];

  return (
    <aside className="w-[302px] shrink-0 nx-panel m-1.5 ml-0 flex flex-col min-h-0 overflow-hidden">
      <div className="flex shrink-0 border-b border-nx-border">
        {([['animate', 'Animation'], ['properties', 'Properties'], ['effects', 'Effects'], ['transitions', 'Transitions']] as const).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`flex-1 py-2 text-[11.5px] font-semibold ${tab === k ? 'text-white' : 'text-nx-muted hover:text-white'}`}
            style={tab === k ? { background: 'linear-gradient(135deg,#5B21B6,#3B0F8F)' } : undefined}>{label}</button>
        ))}
      </div>
      <div className="flex-1 overflow-y-auto min-h-0">
        {tab === 'properties' && <div className="p-3"><PropertiesPanel /></div>}
        {tab === 'effects' && <div className="p-3"><EffectsPanel /></div>}
        {tab === 'transitions' && <div className="p-3"><TransitionsPanel /></div>}
        {tab === 'animate' && (
          <div className="p-3 flex flex-col gap-3">
            <label className="flex flex-col gap-1 text-[11.5px] text-nx-muted">Character clip
              <select value={target?.id || ''} onChange={e => { setTargetId(e.target.value); s.select(e.target.value || null); }} className="nx-field px-2 py-1.5 text-[12px]">
                {charClips.length === 0 && <option value="">No character clips yet</option>}
                {charClips.map(c => <option key={c.id} value={c.id}>{c.name} ({c.start.toFixed(1)}s–{(c.start + c.duration).toFixed(1)}s)</option>)}
              </select>
            </label>
            {!target && <p className="text-[11.5px] text-nx-muted leading-relaxed">Add a character in the Media Library (click a character image) and it will appear on the Character track — then animate it here. You can also drag characters directly in the preview.</p>}
            {target && tp && (
              <>
                <div className="flex flex-col gap-1.5">
                  <div className="font-semibold text-[12px]">Character transform <span className="text-nx-muted font-normal">(live in preview — or drag the character)</span></div>
                  <PropSlider label="Pos X" value={tp.x} min={-600} max={600} step={1} onChange={n => s.setClipProps(target.id, { x: n }, false)} onBegin={beginProps} />
                  <PropSlider label="Pos Y" value={tp.y} min={-400} max={400} step={1} onChange={n => s.setClipProps(target.id, { y: n }, false)} onBegin={beginProps} />
                  <PropSlider label="Scale" value={tp.scale} min={0.1} max={4} step={0.05} onChange={n => s.setClipProps(target.id, { scale: n }, false)} onBegin={beginProps} />
                  <PropSlider label="Rotation" value={tp.rotation} min={-180} max={180} step={1} onChange={n => s.setClipProps(target.id, { rotation: n }, false)} onBegin={beginProps} />
                  <PropSlider label="Opacity" value={tp.opacity} min={0} max={1} step={0.01} onChange={n => s.setClipProps(target.id, { opacity: n }, false)} onBegin={beginProps} />
                  <label className="flex items-center gap-2 text-[11.5px] text-nx-muted cursor-pointer">
                    <input type="checkbox" checked={!!target.properties.flipX} onChange={e => s.setClipProps(target.id, { flipX: e.target.checked })} className="accent-[#7C3AED] w-[14px] h-[14px]" />
                    Flip horizontal
                  </label>
                </div>
                <div className="border-t border-nx-border pt-2.5 flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[12px]">Keyframes @ {playhead.toFixed(2)}s</span>
                    <label className="flex items-center gap-1.5 text-[11.5px] cursor-pointer" title="When ON, dragging the character in the preview writes x/y keyframes at the playhead">
                      <span className={`w-2 h-2 rounded-full ${s.keyframeRecord ? 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,.9)]' : 'bg-nx-muted'}`} />
                      <input type="checkbox" checked={s.keyframeRecord} onChange={e => s.setKeyframeRecord(e.target.checked)} className="accent-red-500 w-[14px] h-[14px]" />
                      Record
                    </label>
                  </div>
                  <button onClick={() => { s.addTransformKeyframes(target.id, { x: tp.x, y: tp.y, scale: tp.scale, rotation: tp.rotation, opacity: tp.opacity }, playhead); s.setNotice(`Transform keyframes set on "${target.name}" at ${playhead.toFixed(2)}s.`); }}
                    className="nx-btn-primary py-1.5 rounded-lg text-white text-[12px] font-semibold">
                    ◆ Set keyframe (all transform props)
                  </button>
                  {transformKfs.length === 0 && <p className="text-[11px] text-nx-muted">No transform keyframes yet on this clip. Move the playhead, adjust the transform, then set a keyframe — the preview interpolates between them.</p>}
                  <div className="flex flex-col gap-1 max-h-[120px] overflow-y-auto">
                    {transformKfs.map(k => (
                      <div key={k.id} className="flex items-center gap-1.5 text-[11px] rounded bg-nx-panel2 border border-nx-border px-2 py-1">
                        <span className="text-nx-cyan font-mono">{k.time.toFixed(2)}s</span>
                        <span className="flex-1 truncate">{k.property} = {Number(k.value.toFixed(2))}</span>
                        <button onClick={() => s.setPlayhead(k.time)} className="underline text-nx-muted" title="Move playhead here">go</button>
                        <button onClick={() => s.deleteKeyframe(target.id, k.id)} className="text-red-300" title="Delete keyframe"><X size={11} /></button>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="border-t border-nx-border pt-2.5">
                  <FrameStrip {...frameStripPropsFor(target)} />
                </div>
              </>
            )}
            {bgClip && (
              <div className="border-t border-nx-border pt-2.5 flex flex-col gap-1.5">
                <div className="font-semibold text-[12px]">Background <span className="text-nx-muted font-normal">({bgClip.name})</span></div>
                {(() => { const bp = sampleTransformProps(bgClip, playhead); return (<>
                  <PropSlider label="Zoom" value={bp.scale} min={0.5} max={4} step={0.05} onChange={n => s.setClipProps(bgClip.id, { scale: n }, false)} onBegin={beginProps} />
                  <PropSlider label="Pan X" value={bp.x} min={-800} max={800} step={1} onChange={n => s.setClipProps(bgClip.id, { x: n }, false)} onBegin={beginProps} />
                  <PropSlider label="Pan Y" value={bp.y} min={-500} max={500} step={1} onChange={n => s.setClipProps(bgClip.id, { y: n }, false)} onBegin={beginProps} />
                </>); })()}
                <p className="text-[10.5px] text-nx-muted">Brightness/blur are not part of the clip property system yet, so they are not offered here.</p>
              </div>
            )}
            <div className="border-t border-nx-border pt-2.5">
              <div className="font-semibold text-[12px] mb-1.5">Animation presets <span className="text-nx-muted font-normal">({ALL_PRESETS.length} — apply to {target ? `"${target.name}"` : 'a new Character clip'})</span></div>
              <AnimationPresetLibrary onApply={(preset: AnimationPreset) => deliver(presetToClipKeyframes(preset, target ? target.start : playhead), `Preset: ${preset.name}`, preset.duration, target || undefined)} />
            </div>
            {target && <FaceAnchorSection clip={target} />}
            <div className="border-t border-nx-border pt-2.5 flex flex-col gap-3">
              <LipSyncPanel onGenerate={(_tracks, result) => deliverLipSync(result, target || null)} />
              <BlinkPanel onGenerate={tracks => deliverAnimKeyframes(tracksToClipKeyframes(tracks, target ? target.start : playhead, 'blink'), 'Blink track', target || null, ' The eyelids close on the character\'s face in the preview and in exports.')} />
            </div>
          </div>
        )}
      </div>
    </aside>
  );
}

/* ---------------- Floating panel registry ----------------
 * FINAL float scope (Boss, 2026-12-03, correction #2): ONLY NVIDIA AI and
 * Export float. Everything else is docked in the main layout. */
const PANELS: Record<PanelId, { title: string; icon: React.ReactNode; variant: PanelVariant; render: () => React.ReactNode }> = {
  nvidia: { title: 'NVIDIA AI', icon: <Cpu size={16} />, variant: 'center', render: () => <div className="p-4"><NvidiaPanel /></div> },
  export: { title: 'Export Studio', icon: <Rocket size={16} />, variant: 'center', render: () => <ExportDialog /> },
};

function PanelHost() {
  const { openPanel, setOpenPanel } = useStore();
  if (!openPanel) return null;
  const def = PANELS[openPanel];
  return (
    <FloatingPanel title={def.title} icon={def.icon} variant={def.variant} onClose={() => setOpenPanel(null)}>
      {def.render()}
    </FloatingPanel>
  );
}

/* ---------------- Views (docked pages) ---------------- */
function HomeView() {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-[860px] mx-auto my-6 nx-panel overflow-hidden"><HomePanel /></div>
    </div>
  );
}

function AssetsView() {
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h1 className="text-xl font-bold">Asset Library</h1>
      <div className="max-w-[860px]"><AssetsPanel /></div>
    </div>
  );
}

function SettingsView() {
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h1 className="text-xl font-bold">Application Settings</h1>
      <div className="nx-panel mt-4 max-w-[560px]"><SettingsPanel /></div>
      <div className="nx-panel mt-4 max-w-[560px]"><PerformancePanel /></div>
    </div>
  );
}

/** Phase 9 — Performance dashboard. Every number is MEASURED: the
 * preview FPS comes from the preview's own rAF meter, project stats
 * from the live project object, export figures from the export
 * runtime's records, and memory from performance.memory where the
 * platform exposes it ('n/a' where it does not — never invented). */
function PerformancePanel() {
  const { project, previewFps, previewQuality, exportRt } = useStore();
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTick(t => t + 1), 1000);
    return () => clearInterval(id);
  }, []);
  const summary = summarizeProject(project);
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } }).memory;
  const last = exportRt.history[0];
  const rows: [string, string][] = [
    ['Preview FPS (measured, 1 s window)', previewFps > 0 ? String(previewFps) : 'n/a'],
    ['Preview quality (proxy)', `${previewQuality} — internal raster ×${PREVIEW_QUALITY_FACTORS[previewQuality]}`],
    ['Project duration', formatDuration(summary.durationSec)],
    ['Clips / tracks / assets', `${summary.clips} / ${summary.tracks} / ${summary.assets}`],
    ['Characters / keyframes', `${summary.characters} / ${summary.keyframes}`],
    ['JS heap used', mem ? formatBytes(mem.usedJSHeapSize) : 'n/a'],
    ['JS heap limit', mem ? formatBytes(mem.jsHeapSizeLimit) : 'n/a'],
    ['Last export', last ? `${last.format} · media ${formatDuration(last.durationSec)} · render took ${formatDuration(exportRt.elapsedSec)} · ${new Date(last.at).toLocaleString()}` : 'No export yet this session'],
    ['Last export file', last ? last.outputPath : 'n/a'],
  ];
  return (
    <div className="p-4 flex flex-col gap-2" data-performance-panel>
      <div className="font-semibold text-[13px]">Performance</div>
      {rows.map(([k, v]) => (
        <div key={k} className="flex items-center justify-between gap-3 text-[12.5px]">
          <span className="text-nx-muted">{k}</span>
          <span className="tabular-nums text-right truncate" data-perf-row={k}>{v}</span>
        </div>
      ))}
      <p className="text-[11px] text-nx-muted leading-relaxed">FPS is counted from the preview's real render loop; memory is the renderer's JS heap as reported by the platform (desktop builds also include native/Electron memory outside this heap, which the renderer cannot see — shown as-is rather than estimated).</p>
    </div>
  );
}



function AnimationView() {
  return (
    <div className="flex-1 overflow-y-auto">
      <div className="p-5 pb-0">
        <h1 className="text-xl font-bold">Animation Studio</h1>
        <p className="text-nx-muted text-[12.5px] mt-1">The same animation module that lives in the editor's docked Animation panel — here with full room. Applies land on a real character clip (created from a Character Studio character when needed) and always report exactly what they wrote, where.</p>
      </div>
      <AnimationPanel />
    </div>
  );
}

/* ---------------- App shell ----------------
 * FINAL layout (Boss, 2026-12-03, corrections #1+#2): the editor is DOCKED —
 * left rail, Media Library, AI Auto Edit, Preview, Timeline, and the right
 * docked side panel (Animation + Clip Properties tabs) all live in the main
 * layout. ONLY NVIDIA AI and Export float (PanelHost). */
const RAIL: { label: string; view: string; tab?: 'effects' | 'transitions'; icon: React.ReactNode }[] = [
  { label: 'Media', view: 'editor', icon: <Film size={17} /> },
  { label: 'Characters', view: 'characters', icon: <User size={17} /> },
  { label: 'Backgrounds', view: 'assets', icon: <BackgroundsIcon size={17} /> },
  { label: 'Audio', view: 'audio', icon: <Music size={17} /> },
  { label: 'Effects', view: 'editor', tab: 'effects', icon: <EffectsIcon size={17} /> },
  { label: 'Transitions', view: 'editor', tab: 'transitions', icon: <TransitionsIcon size={17} /> },
  { label: 'Stickers', view: 'templates', icon: <StickersIcon size={17} /> },
  { label: 'Templates', view: 'templates', icon: <LayoutTemplate size={17} /> },
];

/** Splash / loading screen (Boss-approved, 2026-12-03): NX logo over the
 * sampled indigo gradient, fades out once the app has mounted. */
function Splash() {
  const [gone, setGone] = useState(false);
  const [hide, setHide] = useState(false);
  useEffect(() => {
    const t1 = setTimeout(() => setGone(true), 950);
    const t2 = setTimeout(() => setHide(true), 1450);
    return () => { clearTimeout(t1); clearTimeout(t2); };
  }, []);
  if (hide) return null;
  return (
    <div className={`fixed inset-0 z-[100] flex flex-col items-center justify-center gap-3 transition-opacity duration-500 ${gone ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
      style={{ background: 'radial-gradient(ellipse at 50% 35%, #2A1065 0%, #141A45 55%, #0A0D29 100%)' }} aria-hidden>
      <div className="nx-splash-pulse"><LogoPlay size={84} /></div>
      <div className="text-[22px] font-extrabold tracking-wide">NX Cartoon Studio</div>
      <div className="text-[12px] text-nx-muted">Create. Animate. Edit. Produce.</div>
      <div className="w-[180px] h-[3px] rounded-full bg-white/10 overflow-hidden mt-2">
        <div className="h-full w-1/2 rounded-full nx-splash-bar" style={{ background: 'linear-gradient(90deg,#8B2FF7,#2563EB)' }} />
      </div>
    </div>
  );
}

/** Phase 11: status footer as its own subscribed component — v1.0.0 read
 * useStore.getState() during App's render (stale status) and labelled a
 * megabyte value as "GB heap". */
function StatusFooter() {
  const { dirty, project } = useStore();
  const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
  return (
    <footer className="h-[26px] shrink-0 flex items-center px-3 gap-4 text-[11px] text-nx-muted border-t border-[#232A5E]" style={{ background: '#101233' }}>
      <span className="flex items-center gap-1"><StatusCheckIcon size={14} />{dirty ? 'Unsaved changes (autosave recovery every 30s)' : `Project Saved: ${project.name}.nxcs`}</span>
      <span className="hidden xl:flex items-center gap-1.5 mx-auto"><InfoIcon size={13} /> NVIDIA API Service {project.assets.length ? '· Sample assets loaded' : ''} · Memory: {mem ? `${(mem.usedJSHeapSize / 1048576).toFixed(1)} MB heap` : '—'}</span>
      <span className="ml-auto">{bridge().isElectron ? 'Desktop app' : 'Browser preview — export & secure key storage require the desktop app'}</span>
      <span className="flex items-center gap-1"><InfoIcon size={14} />Ready</span>
    </footer>
  );
}

export default function App() {
  const { view, setView, notice, setNotice, loadProject, setSidePanelTab } = useStore();
  const [recovery, setRecovery] = useState<{ project: Parameters<typeof loadProject>[0]; at: string } | null>(null);
  useEffect(() => {
    void bridge().projectRecovery().then(r => { if (r.ok && r.data) setRecovery(r.data); });
  }, []);
  useEffect(() => { if (notice) { const t = setTimeout(() => setNotice(null), 6000); return () => clearTimeout(t); } }, [notice, setNotice]);
  // Phase 11: global OS-drop shield. A file dropped ANYWHERE must never
  // navigate the app window away (v1.0.0 allowed file:// navigation), and
  // a drop that lands outside the Media Library still imports — instead
  // of silently vanishing. Drops the library handled itself are marked
  // defaultPrevented by its React handler and are not re-imported.
  useEffect(() => {
    const over = (e: DragEvent) => { e.preventDefault(); };
    const drop = (e: DragEvent) => {
      const files = e.dataTransfer ? Array.from(e.dataTransfer.files) : [];
      const alreadyHandled = e.defaultPrevented;
      e.preventDefault();
      if (!alreadyHandled && files.length) void importDroppedFiles(files);
    };
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => { window.removeEventListener('dragover', over); window.removeEventListener('drop', drop); };
  }, []);

  return (
    <div className="h-full flex flex-col bg-nx-bg text-nx-text">
      <Splash />
      <TopBar />
      {recovery && (
        <div className="flex items-center gap-3 px-4 py-2 bg-yellow-500/15 border-b border-yellow-500/40 text-[12.5px]">
          <AlertTriangle size={15} className="text-yellow-300" />
          <span>An autosaved recovery snapshot from {new Date(recovery.at).toLocaleString()} exists for “{recovery.project.name}”.</span>
          <button className="px-2.5 py-1 rounded bg-nx-primary text-white" onClick={() => { loadProject(recovery.project); setRecovery(null); void bridge().projectClearRecovery(); }}>Restore</button>
          <button className="px-2.5 py-1 rounded bg-nx-panel3" onClick={() => { setRecovery(null); void bridge().projectClearRecovery(); }}>Discard</button>
        </div>
      )}
      <div className="flex-1 flex min-h-0">
        <div className="w-[64px] shrink-0 flex flex-col items-center py-2 gap-1 m-1.5 mr-0 nx-panel">
          {RAIL.map(r => (
            <button key={r.label} onClick={() => { setView(r.view as never); if (r.tab) setSidePanelTab(r.tab); }} title={r.tab ? `${r.label} — opens the editor's ${r.label} tab` : r.label}
              className={`nx-stack-btn w-[54px] py-2 rounded-[10px] flex flex-col items-center gap-0.5 text-[9.5px] ${view === r.view && r.label === 'Media' ? 'text-white shadow-[0_4px_14px_rgba(37,99,235,.45)]' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`}
              style={view === r.view && r.label === 'Media' ? { background: 'linear-gradient(180deg,#2563EB,#1D4ED8)' } : undefined}>
              {r.icon}{r.label}
            </button>
          ))}
        </div>
        {view === 'editor' && (
          <div className="flex-1 flex min-w-0">
            <div className="flex-1 flex flex-col min-w-0">
              <div className="flex-1 flex min-h-0">
                <MediaLibrary />
                <AiAutoEditPanel />
                <Preview />
              </div>
              <Timeline />
            </div>
            <DockedSidePanel />
          </div>
        )}
        {view === 'home' && <HomeView />}
        {view === 'ai-director' && <AiDirectorView />}
        {view === 'characters' && <CharacterStudio />}
        {view === 'animation' && <AnimationView />}
        {view === 'audio' && <AudioStudio />}
        {view === 'documentary' && <DocumentaryStudio />}
        {view === 'assets' && <AssetsView />}
        {view === 'templates' && <TemplatesView />}
        {view === 'settings' && <SettingsView />}
      </div>
      <StatusFooter />
      <PanelHost />
      {notice && (
        <div className="fixed bottom-10 left-1/2 -translate-x-1/2 z-50 bg-nx-panel3 border border-nx-border rounded-xl px-4 py-2.5 text-[12.5px] shadow-2xl max-w-[640px] flex items-center gap-2">
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice(null)}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}
