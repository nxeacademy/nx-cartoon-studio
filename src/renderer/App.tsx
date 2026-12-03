import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Play, Pause, SkipBack, SkipForward, Scissors, Copy, ClipboardPaste, Trash2, Undo2, Redo2,
  Lock, LockOpen, Eye, EyeOff, Plus, Search, Upload, Home, Bot, User, Clapperboard, ImageIcon,
  Music, FolderOpen, LayoutTemplate, Rocket, Settings, Cpu, Film, Type, Sparkles, Volume2, Maximize,
  FileVideo, FileAudio, FileImage, Box, Save, FolderPlus, X, Check, AlertTriangle, KeyRound, Gauge,
  LogoPlay, NavAnimationIcon, BackgroundsIcon, EffectsIcon, TransitionsIcon, StickersIcon,
  CameraIcon, SnapIcon, ZoomIcon, StatusCheckIcon, InfoIcon,
} from './icons';
import { useStore, type ViewKey } from './store';
import { bridge } from './bridge';
import { AnimationPresetLibrary, LipSyncPanel, BlinkPanel, presetToClipKeyframes, tracksToClipKeyframes } from '../features/animation';
import type { AnimationPreset, PropertyTrack } from '../features/animation';
import type { AiSettings, Asset, Clip } from '@shared/types';
import { FEATURE_FLAGS } from '@shared/types';
import { clipsAtTime, formatTimecode, projectDuration } from '@shared/timeline';

const NAV: { key: ViewKey; label: string; icon: React.ReactNode }[] = [
  { key: 'home', label: 'Home', icon: <Home size={15} /> },
  { key: 'ai-director', label: 'AI Director', icon: <Bot size={15} /> },
  { key: 'characters', label: 'Character Studio', icon: <User size={15} /> },
  { key: 'animation', label: 'Animation', icon: <NavAnimationIcon size={15} /> },
  { key: 'scenes', label: 'Scene Builder', icon: <ImageIcon size={15} /> },
  { key: 'editor', label: 'Video Editor', icon: <Film size={15} /> },
  { key: 'audio', label: 'Audio', icon: <Music size={15} /> },
  { key: 'assets', label: 'Asset Library', icon: <FolderOpen size={15} /> },
  { key: 'templates', label: 'Templates', icon: <LayoutTemplate size={15} /> },
  { key: 'export', label: 'Export', icon: <Rocket size={15} /> },
];

function assetUrl(asset: Asset): string {
  if (asset.sourcePath.startsWith('blob:') || asset.sourcePath.startsWith('data:') || asset.sourcePath.startsWith('http') || asset.sourcePath.startsWith('sample-assets/') || asset.sourcePath.startsWith('./')) return asset.sourcePath;
  return `file://${asset.sourcePath.replace(/\\/g, '/')}`;
}
function thumbUrl(asset: Asset): string | null {
  const t = asset.thumbnail;
  if (!t) return null;
  if (t.startsWith('blob:') || t.startsWith('data:') || t.startsWith('http') || t.startsWith('sample-assets/') || t.startsWith('./')) return t;
  return `file://${t.replace(/\\/g, '/')}`;
}

/* ---------------- Top bar ---------------- */
function TopBar() {
  const { view, setView, project, dirty, newProject, loadProject, setNotice } = useStore();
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
        {NAV.map(n => (
          <button key={n.key} onClick={() => setView(n.key)}
            className={`flex items-center gap-1 px-2.5 py-[7px] rounded-[9px] text-[11.8px] whitespace-nowrap ${view === n.key ? 'text-white font-semibold shadow-[0_4px_16px_rgba(124,58,237,.5)]' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`}
            style={view === n.key ? { background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' } : undefined}>
            {n.icon}{n.label}
          </button>
        ))}
        <button onClick={() => setView('nvidia')} className={`flex items-center gap-1 px-2.5 py-[7px] rounded-[9px] text-[11.8px] whitespace-nowrap ${view === 'nvidia' ? 'text-white font-semibold shadow-[0_4px_16px_rgba(124,58,237,.5)]' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`} style={view === 'nvidia' ? { background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' } : undefined}><Cpu size={15} />NVIDIA AI</button>
        <button onClick={() => setView('settings')} title="Application Settings" className={`flex items-center px-2 py-[7px] rounded-[9px] whitespace-nowrap ${view === 'settings' ? 'text-white' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`} style={view === 'settings' ? { background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' } : undefined}><Settings size={17} /></button>
        <div className="flex items-center gap-1 ml-1 text-nx-muted" aria-hidden>
          <span className="w-6 text-center text-[13px] leading-none">─</span><span className="w-6 text-center text-[11px] leading-none">▢</span><span className="w-6 text-center text-[12px] leading-none">✕</span>
        </div>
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
function MediaLibrary() {
  const { project, addAssets, addClipFromAsset, addTextClip, setNotice } = useStore();
  const [tab, setTab] = useState<'all' | 'video' | 'image' | 'audio'>('all');
  const [q, setQ] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const importMedia = async () => {
    const r = await bridge().mediaPick();
    if (r.assets.length) { addAssets(r.assets); setNotice(`Imported ${r.assets.length} asset(s)`); }
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault(); setDragOver(false);
    const files = Array.from(e.dataTransfer.files);
    if (!bridge().isElectron) { const assets = await bridge().mediaImportFiles(files); if (assets.length) { addAssets(assets); setNotice(`Imported ${assets.length} asset(s)`); } return; }
    // Electron: use dropped file paths via the native picker equivalent
    const paths = files.map(f => (f as File & { path?: string }).path).filter(Boolean) as string[];
    if (paths.length) {
      const nx = window.nx as unknown as { mediaImportPaths: (p: string[]) => Promise<{ assets: Asset[] }> };
      const r = await nx.mediaImportPaths(paths);
      if (r.assets.length) { addAssets(r.assets); setNotice(`Imported ${r.assets.length} asset(s)`); }
    } else setNotice('Drag-and-drop paths are unavailable here — use Import.');
  };
  const filtered = project.assets.filter(a => (tab === 'all' || a.kind === tab) && a.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className={`w-[218px] shrink-0 nx-panel m-1.5 mr-0 flex flex-col ${dragOver ? 'outline outline-2 outline-nx-primary' : ''}`}
      onDragOver={e => { e.preventDefault(); setDragOver(true); }} onDragLeave={() => setDragOver(false)} onDrop={onDrop}>
      <div className="p-2.5 pb-0 flex items-center justify-between">
        <span className="font-semibold text-[13px]">Media Library</span>
        <button onClick={addTextClip} className="text-[11px] px-2 py-1 rounded bg-nx-panel3 flex items-center gap-1" title="Add a text clip at the playhead"><Type size={12} />Text</button>
      </div>
      <div className="p-2.5 flex flex-col gap-2 overflow-y-auto">
        <button onClick={importMedia} className="nx-btn-primary w-full py-2 rounded-lg text-white text-[13px] font-semibold flex items-center justify-center gap-1.5"><Upload size={14} /> Import</button>
        <div className="flex items-center gap-1.5 bg-nx-panel2 rounded-lg px-2 border border-nx-border">
          <Search size={13} className="text-nx-muted" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search media..." className="bg-transparent border-none text-[12px] py-1.5 w-full" />
        </div>
        <div className="flex gap-1">
          {(['all', 'video', 'image', 'audio'] as const).map(t => (
            <button key={t} onClick={() => setTab(t)} className={`px-2.5 py-1 rounded-md text-[11.5px] capitalize ${tab === t ? 'text-white font-semibold' : 'bg-nx-panel3 text-nx-muted'}`} style={tab === t ? { background: 'linear-gradient(135deg,#7C3AED,#5B21B6)' } : undefined}>{t}</button>
          ))}
        </div>
        {filtered.length === 0 && <p className="text-[12px] text-nx-muted leading-relaxed">No media yet. Click Import or drag files here. Supported: MP4, MOV, WebM, MP3, WAV, OGG, PNG, JPG, GIF, SVG, GLB, glTF.</p>}
        <div className="grid grid-cols-2 gap-2">
          {filtered.map(a => (
            <button key={a.id} onDoubleClick={() => addClipFromAsset(a)} onClick={() => addClipFromAsset(a)} title={`${a.name} — click to add to timeline (${a.duration ? a.duration.toFixed(1) + 's' : 'no duration'})`}
              className="nx-field rounded-[10px] overflow-hidden text-left hover:border-nx-primary transition-colors">
              <div className="h-[62px] bg-[#232A5E] flex items-center justify-center overflow-hidden">
                {thumbUrl(a) ? <img src={thumbUrl(a)!} alt={a.name} className="w-full h-full object-cover" />
                  : a.kind === 'audio' ? <FileAudio size={26} className="text-nx-cyan" />
                  : a.kind === 'video' ? <FileVideo size={26} className="text-nx-primary2" />
                  : a.kind === 'model' ? <Box size={26} className="text-nx-accent" /> : <FileImage size={26} className="text-nx-muted" />}
              </div>
              <div className="px-1.5 py-1 text-[10.5px] truncate">{a.name}</div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ---------------- AI Auto Edit panel ---------------- */
function AiAutoEditPanel() {
  const { setView, setNotice, project, addAssets } = useStore();
  const [idea, setIdea] = useState('Create a funny Bangla cartoon about two friends in a village.');
  const [style, setStyle] = useState('Cartoon Style');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  const [ai, setAi] = useState<AiSettings | null>(null);
  useEffect(() => { void bridge().aiGetSettings().then(setAi); }, []);
  const generate = async () => {
    if (!ai?.hasKey) { setResult(null); setNotice('NVIDIA AI is not configured — add an API key first.'); setView('nvidia'); return; }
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
      <button onClick={generate} disabled={busy} className="nx-btn-primary w-full py-2.5 rounded-lg text-white font-semibold text-[13.5px] flex items-center justify-center gap-1.5">
        <Sparkles size={15} />{busy ? 'Generating…' : 'Generate Project'}
      </button>
      {!ai?.hasKey && (
        <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-2.5 text-[12px] leading-relaxed">
          <span className="flex items-center gap-1 font-medium text-yellow-300"><AlertTriangle size={13} /> AI is not configured</span>
          <p className="text-nx-muted mt-1">No NVIDIA API key is saved, so generation is disabled — nothing is faked. Add your key and test the connection to enable it.</p>
          <button onClick={() => setView('nvidia')} className="mt-2 px-2.5 py-1.5 rounded bg-nx-primary text-white text-[12px] flex items-center gap-1"><KeyRound size={12} /> Open NVIDIA Settings</button>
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

/* ---------------- Preview ---------------- */
function Preview() {
  const { project, playhead, playing, setPlayhead, setPlaying, setProjectSettings, selectedClipId } = useStore();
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
      if (Math.abs(v.currentTime - t) > 0.35) v.currentTime = t;
      if (playing && v.paused) void v.play().catch(() => undefined);
      if (!playing && !v.paused) v.pause();
      v.volume = videoClip.properties.volume;
      v.style.opacity = String(videoClip.properties.opacity);
    }
  }, [playhead, playing, videoClip]);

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
        <button onClick={snapshot} className="p-1.5 rounded-md hover:bg-nx-panel3" title="Snapshot — save the current video frame as a PNG"><CameraIcon size={17} /></button>
        <div className="flex-1" />
        <span className="px-3 py-1.5 rounded-[9px] text-[12px] font-semibold text-white flex items-center gap-1.5 shadow-[0_4px_14px_rgba(124,58,237,.45)]" style={{ background: 'linear-gradient(135deg,#5B21B6,#3B0F8F)' }}><Play size={13} /> Preview</span>
        <button onClick={fullscreen} className="px-2.5 py-1.5 rounded-[9px] bg-nx-panel3 text-[12px] flex items-center gap-1 hover:bg-[#2C3570]"><Maximize size={15} /> Full Screen</button>
      </div>
      <div ref={wrapRef} className="flex-1 flex items-center justify-center bg-black/40 px-3 min-h-[220px]">
        <div className="relative bg-[#141038] overflow-hidden rounded-md shadow-2xl" style={{ aspectRatio: `${project.width}/${project.height}`, maxHeight: '100%', width: 'min(100%, calc((100vh - 430px) * 16 / 9))', minWidth: 320 }}>
          {videoClip && assetOf(videoClip) && (
            <video ref={videoRef} src={assetUrl(assetOf(videoClip)!)} className="absolute inset-0 w-full h-full object-contain"
              style={{ transform: `translate(${videoClip.properties.x}px, ${videoClip.properties.y}px) scale(${videoClip.properties.scale}) rotate(${videoClip.properties.rotation}deg)` }} />
          )}
          {!videoClip && imageClip && assetOf(imageClip) && (
            <img src={assetUrl(assetOf(imageClip)!)} alt={imageClip.name} className="absolute inset-0 w-full h-full object-cover"
              style={{ opacity: imageClip.properties.opacity }} />
          )}
          {!videoClip && active.filter(c => c.type === 'character').map(c => assetOf(c) ? (
            <img key={c.id} src={thumbUrl(assetOf(c)!) || assetUrl(assetOf(c)!)} alt={c.name}
              className="absolute rounded-lg shadow-xl pointer-events-none"
              style={{ height: '46%', left: `${18 + (c.start * 13) % 52}%`, bottom: '4%', opacity: c.properties.opacity, transform: `translate(${c.properties.x}px, ${c.properties.y}px) scale(${c.properties.scale}) rotate(${c.properties.rotation}deg)` }} />
          ) : null)}
          {!videoClip && !imageClip && (
            <div className="absolute inset-0 flex flex-col items-center justify-center text-nx-muted gap-2 p-6 text-center">
              <Film size={34} />
              <p className="text-[13px]">{project.clips.length === 0 ? 'Empty timeline — import media and click an asset to add it, or add a Text clip.' : 'No video or image clip at the playhead.'}</p>
            </div>
          )}
          {textClips.map(c => (
            <div key={c.id} className="absolute left-0 right-0 bottom-[8%] text-center pointer-events-none px-4"
              style={{ opacity: c.properties.opacity, transform: `translate(${c.properties.x}px, ${c.properties.y}px) scale(${c.properties.scale}) rotate(${c.properties.rotation}deg)` }}>
              <span style={{ fontSize: Math.max(14, c.properties.fontSize * 0.45), color: c.properties.color, fontFamily: c.properties.fontFamily, textShadow: '0 2px 8px rgba(0,0,0,.7)', fontWeight: 700 }}>{c.properties.text}</span>
            </div>
          ))}
          {audioClip && assetOf(audioClip) && <audio ref={audioRef} src={assetUrl(assetOf(audioClip)!)} />}
          {selectedClipId && <div className="absolute top-2 left-2 text-[10px] bg-black/60 rounded px-1.5 py-0.5">Selected clip properties → right panel</div>}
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

  const onClipMouseDown = (e: React.MouseEvent, clip: Clip, mode: 'move' | 'start' | 'end') => {
    e.stopPropagation();
    const track = project.tracks.find(t => t.id === clip.trackId);
    if (track?.locked) { s.setNotice(`Track "${track.name}" is locked.`); return; }
    s.select(clip.id);
    dragRef.current = { clipId: clip.id, mode, startX: e.clientX, origStart: clip.start };
    const onMove = (ev: MouseEvent) => {
      const d = dragRef.current; if (!d) return;
      const delta = (ev.clientX - d.startX) / pxPerSec;
      const cur = useStore.getState().project.clips.find(c => c.id === d.clipId); if (!cur) return;
      if (d.mode === 'move') {
        let ns = Math.max(0, d.origStart + delta);
        if (snapOn) { const threshold = 8 / pxPerSec; for (const pt of snapPoints()) if (Math.abs(pt - ns) < threshold) ns = pt; }
        s.moveClipTo(d.clipId, ns, false);
      } else {
        s.trimClipTo(d.clipId, d.mode, cur.start + (d.mode === 'end' ? cur.duration : 0) + (d.mode === 'start' ? delta : delta), false);
        // simpler robust trim: recompute from pointer position below
      }
    };
    const onUp = () => {
      const d = dragRef.current; dragRef.current = null;
      window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp);
      if (d) {
        // push history entry by re-committing current project state
        const st = useStore.getState();
        st.setProjectSettings({});
        void st;
      }
    };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  };

  // Precise trim using pointer position on the timeline (overrides delta approach)
  const onTrimDown = (e: React.MouseEvent, clip: Clip, edge: 'start' | 'end') => {
    e.stopPropagation();
    const track = project.tracks.find(t => t.id === clip.trackId);
    if (track?.locked) { s.setNotice(`Track "${track.name}" is locked.`); return; }
    s.select(clip.id);
    const onMove = (ev: MouseEvent) => {
      const fake = { clientX: ev.clientX } as React.MouseEvent;
      const t = timeFromEvent(fake);
      s.trimClipTo(clip.id, edge, t, false);
    };
    const onUp = () => { window.removeEventListener('mousemove', onMove); window.removeEventListener('mouseup', onUp); useStore.getState().setProjectSettings({}); };
    window.addEventListener('mousemove', onMove); window.addEventListener('mouseup', onUp);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? s.redo() : s.undo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); s.redo(); }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') s.copySelected();
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') s.paste();
      else if (e.key === 'Delete' || e.key === 'Backspace') s.deleteSelected();
      else if (e.key === ' ') { e.preventDefault(); s.setPlaying(!s.playing); }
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
        <button className={toolBtn} onClick={s.splitAtPlayhead} title="Split selected clip at playhead"><Scissors size={19} /></button>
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
      <div ref={scrollRef} className="flex-1 overflow-auto relative" onMouseDown={e => { if (e.target === e.currentTarget) s.setPlayhead(timeFromEvent(e)); }}>
        <div style={{ width }} className="relative">
          <div className="flex sticky top-0 z-20 bg-nx-panel">
            <div className="w-[124px] shrink-0 border-r border-nx-border h-[22px]" />
            <div className="relative flex-1 h-[22px] cursor-pointer" onMouseDown={e => { const r = (e.currentTarget as HTMLDivElement).getBoundingClientRect(); s.setPlayhead(Math.max(0, (e.clientX - r.left) / pxPerSec)); }}>
              {Array.from({ length: Math.floor(dur / 5) + 1 }, (_, i) => (
                <span key={i} className="absolute text-[10px] text-nx-muted" style={{ left: i * 5 * pxPerSec + 2 }}>{formatTimecode(i * 5).slice(0, 8)}</span>
              ))}
            </div>
          </div>
          {project.tracks.map(track => (
            <div key={track.id} className="flex border-b border-nx-border/60">
              <div className="w-[124px] shrink-0 flex items-center gap-1 px-2 h-[38px] bg-[#12173A] border-r border-nx-border sticky left-0 z-10">
                <button onClick={() => s.toggleTrack(track.id, 'visible')} title="Toggle visibility">{track.visible ? <Eye size={15} /> : <EyeOff size={15} className="opacity-50" />}</button>
                <span className="text-[11.5px] flex-1 truncate flex items-center gap-1">{track.kind === 'audio' ? <Music size={13} /> : track.kind === 'text' ? <Type size={13} /> : track.kind === 'effect' ? <Sparkles size={13} /> : track.kind === 'character' ? <User size={13} /> : <Film size={13} />}{track.name}</span>
                <button onClick={() => s.toggleTrack(track.id, 'locked')} title="Lock track">{track.locked ? <Lock size={13} /> : <LockOpen size={13} className="opacity-60" />}</button>
              </div>
              <div className="relative flex-1 h-[38px]" onMouseDown={e => { if (e.target === e.currentTarget) s.setPlayhead(timeFromEvent(e)); }}>
                {project.clips.filter(c => c.trackId === track.id).map(clip => {
                  const asset = project.assets.find(a => a.id === clip.assetId);
                  const fills: Record<string, string> = {
                    video: '#1E2A5A', image: '#1E2A5A', character: 'linear-gradient(180deg,#6D3BE0,#5B2ED6)',
                    text: 'linear-gradient(180deg,#12666D,#0C4F57)', audio: 'linear-gradient(180deg,#12449F,#0E3480)',
                    effect: 'linear-gradient(90deg,#8A2BE2,#7A2C98 55%,#5B21B6)',
                  };
                  const thumb = asset ? (thumbUrl(asset) || (asset.kind !== 'audio' ? assetUrl(asset) : null)) : null;
                  return (
                    <div key={clip.id} onMouseDown={e => onClipMouseDown(e, clip, 'move')}
                      className={`absolute top-[4px] h-[30px] rounded-[6px] border overflow-hidden select-none ${s.selectedClipId === clip.id ? 'border-white shadow-[0_0_10px_rgba(255,255,255,.35)]' : 'border-black/50'} ${track.visible ? '' : 'opacity-40'}`}
                      style={{ left: clip.start * pxPerSec, width: Math.max(14, clip.duration * pxPerSec), background: fills[clip.type] || '#232A5E' }}>
                      <div className="absolute left-0 top-0 bottom-0 w-[7px] cursor-ew-resize z-20" onMouseDown={e => onTrimDown(e, clip, 'start')} />
                      <div className="absolute right-0 top-0 bottom-0 w-[7px] cursor-ew-resize z-20" onMouseDown={e => onTrimDown(e, clip, 'end')} />
                      {(clip.type === 'video' || clip.type === 'image') && thumb && (
                        <div className="absolute inset-0 opacity-90" style={{ backgroundImage: `url(${thumb})`, backgroundRepeat: 'repeat-x', backgroundSize: 'auto 100%' }} />
                      )}
                      {clip.type === 'character' && thumb && (
                        <img src={thumb} alt={clip.name} className="absolute left-1/2 -translate-x-1/2 bottom-0 h-[30px] w-[30px] object-cover rounded-t-md" />
                      )}
                      {clip.type === 'audio' && (
                        <svg className="absolute inset-0 w-full h-full" preserveAspectRatio="none" viewBox="0 0 300 30" aria-hidden>
                          <path d={wavePath(clip.id)} fill="none" stroke="#16B9FE" strokeWidth="1.6" />
                        </svg>
                      )}
                      {clip.type === 'effect' && (
                        <div className="absolute inset-0 flex items-center justify-around pointer-events-none">
                          {Array.from({ length: Math.max(1, Math.floor(clip.duration / 2)) }, (_, i) => <Sparkles key={i} size={15} />)}
                        </div>
                      )}
                      <div className="absolute inset-0 flex items-center gap-1 px-2 pointer-events-none">
                        {clip.type === 'text' && <><Type size={13} className="shrink-0" /><span className="text-[11px] font-semibold truncate drop-shadow">{clip.properties.text || clip.name}</span></>}
                        {(clip.type === 'video' || clip.type === 'image') && <span className="text-[10px] truncate drop-shadow-[0_1px_2px_rgba(0,0,0,.9)] font-medium">{asset?.name || clip.name}</span>}
                        {clip.type === 'audio' && <span className="text-[9.5px] truncate text-sky-200/90 pl-1">{asset?.name || clip.name}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          <div className="absolute top-0 bottom-0 z-30 pointer-events-none" style={{ left: 124 + playhead * pxPerSec }}>
            <div className="w-[2px] h-full bg-[#38BDF8] shadow-[0_0_8px_rgba(56,189,248,.9)]" />
            <div className="w-[11px] h-[11px] bg-[#38BDF8] rotate-45 -ml-[4.5px] mt-[1px] rounded-[2px] shadow-[0_0_8px_rgba(56,189,248,.9)]" />
          </div>
        </div>
      </div>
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

function NvidiaPanel({ compact }: { compact?: boolean }) {
  const { setNotice } = useStore();
  const [ai, setAi] = useState<AiSettings | null>(null);
  const [key, setKey] = useState('');
  const [testing, setTesting] = useState(false);
  const [nvTab, setNvTab] = useState<'settings' | 'models' | 'usage'>('settings');
  useEffect(() => { void bridge().aiGetSettings().then(setAi); }, []);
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
  const status = !ai.hasKey ? { label: 'No key saved', cls: 'bg-zinc-500' } : !ai.lastTest ? { label: 'Not tested', cls: 'bg-yellow-500' } : ai.lastTest.ok ? { label: 'Connected', cls: 'bg-green-500' } : { label: 'Test failed', cls: 'bg-red-500' };
  return (
    <div className={`flex flex-col ${compact ? 'gap-[7px]' : 'gap-2.5'}`}>
      <div className="flex items-center justify-between">
        <span className="font-bold text-[14.5px] flex items-center gap-1.5 tracking-wide"><Cpu size={19} /> NVIDIA AI</span>
        <span className={`flex items-center gap-1.5 text-[10.5px] font-semibold px-2 py-[3px] rounded-full ${ai.lastTest?.ok ? 'bg-green-500 text-white' : 'bg-nx-panel3 text-nx-muted'}`}>{ai.lastTest?.ok && <Check size={11} />}{status.label}</span>
      </div>
      <div className="flex gap-1 bg-nx-panel2 rounded-[9px] p-1">
        {([['settings', 'AI Settings'], ['models', 'Models'], ['usage', 'Usage']] as const).map(([k, l]) => (
          <button key={k} onClick={() => setNvTab(k)} className={`flex-1 py-1.5 rounded-[7px] text-[11.5px] ${nvTab === k ? 'text-white font-semibold' : 'text-nx-muted hover:text-white'}`} style={nvTab === k ? { background: 'linear-gradient(135deg,#7C3AED,#5B21B6)' } : undefined}>{l}</button>
        ))}
      </div>
      {nvTab === 'models' && <p className="text-[11.5px] text-nx-muted leading-relaxed">Current model: <b className="text-white">{ai.model}</b>. Model capabilities come from the provider — text models generate text plans only. Edit the model name under AI Settings.</p>}
      {nvTab === 'usage' && <p className="text-[11.5px] text-nx-muted leading-relaxed">{ai.lastTest ? `Last connection test: ${ai.lastTest.ok ? 'succeeded' : 'failed'} — ${ai.lastTest.message} (${new Date(ai.lastTest.at).toLocaleString()})` : 'No API requests yet in this profile. Usage appears here after a connection test or a generation run.'}</p>}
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
      <input value={ai.model} onChange={e => setAi({ ...ai, model: e.target.value })} onBlur={() => save({ model: ai.model })} className="nx-field rounded-lg px-2.5 py-[7px] text-[12.5px] w-full" />
      <label className="text-[12px] text-nx-muted">Base URL</label>
      <input value={ai.baseUrl} onChange={e => setAi({ ...ai, baseUrl: e.target.value })} onBlur={() => save({ baseUrl: ai.baseUrl })} className="nx-field rounded-lg px-2.5 py-[7px] text-[12px] w-full" />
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
      {!compact && <p className="text-[11px] text-nx-muted leading-relaxed">Cloud API only — no NVIDIA GPU, CUDA or local model is required. Text models generate text plans only; image/voice/video generation needs a configured provider (Phase 6/8).</p>}
      {!compact && (key || ai.hasKey) && <button onClick={async () => { await save({}, ''); setKey(''); }} className="text-[12px] text-red-300 underline text-left">Remove saved API key</button>}
    </div>
  );
}

function map2(r: string): string { return ({ '480p': '854×480', '720p': '1280×720', '1080p': '1920×1080', '1440p': '2560×1440', '4K': '3840×2160' } as Record<string, string>)[r] || r; }

function ExportPanel({ dense }: { dense?: boolean }) {
  const { project, setNotice, setProjectSettings } = useStore();
  const [autoOpen, setAutoOpen] = useState(true);
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => bridge().onExportProgress(p => setProgress(p.percent)), []);
  const start = async () => {
    const pick = await bridge().exportPickOutput(project.name);
    if (!pick.ok || !pick.path) { if (!bridge().isElectron) { const r = await bridge().exportStart(project, {}); setResult(r.message); } return; }
    setBusy(true); setProgress(0); setResult(null);
    const r = await bridge().exportStart(project, { format: 'MP4', width: project.width, height: project.height, fps: project.fps, quality: project.settings.exportQuality, outputPath: pick.path });
    setBusy(false); setProgress(r.ok ? 100 : null);
    setResult(r.ok ? `${r.message} File: ${r.outputPath}` : `Export failed: ${r.message}`);
    if (r.ok && r.outputPath) setNotice('Export finished and validated with ffprobe.');
  };
  const cancel = async () => { const r = await bridge().exportCancel(); setBusy(false); setProgress(null); setResult(r.ok ? 'Export cancelled.' : r.message || ''); };
  return (
    <div className="flex flex-col gap-2">
      <button onClick={start} disabled={busy} className="nx-btn-export w-full py-[10px] rounded-[11px] text-white font-bold text-[15px] flex items-center justify-center gap-2"><Rocket size={19} />{busy ? 'Rendering…' : 'Export Video'}</button>
      {progress !== null && (
        <div>
          <div className="h-2 rounded bg-nx-panel3 overflow-hidden"><div className="h-full bg-nx-primary transition-all" style={{ width: `${progress}%` }} /></div>
          <div className="flex justify-between items-center mt-1"><span className="text-[11px] text-nx-muted">{progress}%</span>
            <button onClick={cancel} className="text-[11.5px] text-red-300 flex items-center gap-1"><X size={12} /> Cancel render</button></div>
        </div>
      )}
      <div className="font-semibold text-[13px] mt-1">Export Settings</div>
      <div className="flex flex-col gap-1.5 text-[12px]">
        <label className="flex items-center justify-between gap-2">Format:
          <select value={project.settings.exportFormat} onChange={e => setProjectSettings({ settings: { ...project.settings, exportFormat: e.target.value } })} className="nx-field px-2 py-[5px] text-[11.5px] w-[146px]">
            {['MP4', 'MOV', 'WebM', 'GIF'].map(f => <option key={f}>{f}</option>)}
          </select></label>
        <label className="flex items-center justify-between gap-2">Resolution:
          <select value={project.settings.resolutionLabel} onChange={e => {
            const map: Record<string, [number, number]> = { '480p': [854, 480], '720p': [1280, 720], '1080p': [1920, 1080], '1440p': [2560, 1440], '4K': [3840, 2160] };
            const [w, h] = map[e.target.value]; setProjectSettings({ settings: { ...project.settings, resolutionLabel: e.target.value }, width: w, height: h });
          }} className="nx-field px-2 py-[5px] text-[11.5px] w-[146px]">
            {['480p', '720p', '1080p', '1440p', '4K'].map(r => <option key={r} value={r}>{r} ({map2(r)})</option>)}
          </select></label>
        <label className="flex items-center justify-between gap-2">FPS:
          <select value={project.fps} onChange={e => setProjectSettings({ fps: parseInt(e.target.value) })} className="nx-field px-2 py-[5px] text-[11.5px] w-[146px]">
            {[24, 25, 30, 50, 60].map(f => <option key={f} value={f}>{f} FPS</option>)}
          </select></label>
        <label className="flex items-center justify-between gap-2">Quality:
          <select value={project.settings.exportQuality} onChange={e => setProjectSettings({ settings: { ...project.settings, exportQuality: e.target.value } })} className="nx-field px-2 py-[5px] text-[11.5px] w-[146px]">
            {['Low', 'Medium', 'High'].map(q => <option key={q}>{q}</option>)}
          </select></label>
        <label className="flex items-center gap-2 mt-0.5 cursor-pointer">
          <input type="checkbox" checked={autoOpen} onChange={e => setAutoOpen(e.target.checked)} className="accent-[#2563EB] w-[15px] h-[15px]" />
          Auto Open Output Folder</label>
        <span className="flex items-center gap-1.5 mt-0.5 font-semibold text-green-400"><Check size={15} /> Ready to Export!</span>
        {!dense && <span className="text-nx-muted">Timeline duration: <b className="text-white">{projectDuration(project).toFixed(2)}s</b> · {project.width}×{project.height}</span>}
      </div>
      {result && <div className={`rounded-lg border p-2.5 text-[12px] leading-relaxed ${result.startsWith('Export failed') ? 'border-red-500/40 bg-red-500/10' : 'border-nx-border bg-nx-panel2'}`}>{result}
        {result.includes('File:') && bridge().isElectron && <button className="block mt-1.5 underline" onClick={() => bridge().shellOpenFolder(result.split('File:')[1].trim())}>Open output folder</button>}
      </div>}
      {!dense && <p className="text-[11px] text-nx-muted leading-relaxed">Pipeline: video-track clips are trimmed and concatenated at project resolution, text clips are burned in with drawtext, and the first audio-track clip is mixed in. Output is validated with ffprobe before success is shown.</p>}
    </div>
  );
}

function RightPanel() {
  const [showProps, setShowProps] = useState(false);
  return (
    <aside className="w-[252px] shrink-0 flex flex-col gap-0 overflow-y-auto pr-1.5 py-1.5 min-h-0">
      <div className="nx-panel p-3">
        <NvidiaPanel compact />
      </div>
      <div className="nx-panel p-3 mt-1.5">
        <ExportPanel dense />
      </div>
      <button onClick={() => setShowProps(!showProps)} className="nx-panel mt-1.5 px-3 py-2 text-left text-[12px] font-semibold flex items-center justify-between">
        Clip Properties <span className="text-nx-muted">{showProps ? '▴' : '▾'}</span>
      </button>
      {showProps && <div className="nx-panel p-3 mt-1.5"><PropertiesPanel /></div>}
    </aside>
  );
}

/* ---------------- Views ---------------- */
function PhasePlaceholder({ title, flagKey }: { title: string; flagKey: keyof typeof FEATURE_FLAGS }) {
  const flag = FEATURE_FLAGS[flagKey];
  return (
    <div className="flex-1 flex items-center justify-center p-8">
      <div className="max-w-[520px] bg-nx-panel border border-nx-border rounded-2xl p-6 text-center">
        <Gauge size={30} className="mx-auto text-nx-primary2" />
        <h2 className="text-lg font-bold mt-3">{title}</h2>
        <p className="text-[13px] text-nx-muted mt-2 leading-relaxed">This module is scheduled for <b className="text-white">Phase {flag.phase}</b> and is behind a feature flag (<code>{flagKey}: disabled</code>). It is intentionally not shipped with fake controls. The Phase 1–3 core — project engine, multitrack timeline, preview, NVIDIA connection test and FFmpeg export — is fully working in the Video Editor.</p>
      </div>
    </div>
  );
}

function HomeView() {
  const { loadProject, setView, newProject, project } = useStore();
  const [recent, setRecent] = useState<{ id: string; name: string; filePath: string; updatedAt: string }[]>([]);
  const [perf, setPerf] = useState<Record<string, unknown> | null>(null);
  useEffect(() => { void bridge().recentList().then(setRecent); void bridge().perfStats().then(setPerf); }, []);
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h1 className="text-xl font-bold">Welcome to NX Cartoon Studio</h1>
      <p className="text-nx-muted text-[13px] mt-1">Create. Animate. Edit. Produce. — Phase 1–3 core build.</p>
      <div className="flex gap-2 mt-4">
        <button className="px-4 py-2.5 rounded-lg bg-nx-primary text-white text-[13px]" onClick={() => { newProject(); setView('editor'); }}>New Project</button>
        <button className="px-4 py-2.5 rounded-lg bg-nx-panel3 text-[13px]" onClick={async () => { const r = await bridge().projectOpen(); if (r.ok && r.project) { loadProject(r.project); setView('editor'); } }}>Open Project (.nxcs)</button>
      </div>
      <h2 className="font-semibold mt-6 mb-2 text-[14px]">Recent Projects</h2>
      {recent.length === 0 && <p className="text-nx-muted text-[13px]">No saved projects yet. Save a project and it will appear here (persisted index in the app data folder).</p>}
      <div className="flex flex-col gap-2 max-w-[640px]">
        {recent.map(r => (
          <div key={r.id + r.filePath} className="bg-nx-panel border border-nx-border rounded-xl px-4 py-3 flex items-center justify-between">
            <div><div className="text-[13.5px] font-medium">{r.name}</div><div className="text-[11px] text-nx-muted truncate max-w-[440px]">{r.filePath} · {new Date(r.updatedAt).toLocaleString()}</div></div>
            <span className="text-[11px] text-nx-muted">Reopen via Open in the top bar</span>
          </div>
        ))}
      </div>
      <h2 className="font-semibold mt-6 mb-2 text-[14px]">Current Project</h2>
      <p className="text-[13px] text-nx-muted">{project.name} — {project.clips.length} clip(s), {project.assets.length} asset(s), {project.width}×{project.height} @ {project.fps} FPS, duration {projectDuration(project).toFixed(2)}s.</p>
      {perf && <p className="text-[12px] text-nx-muted mt-3">Runtime: {JSON.stringify(perf)}</p>}
    </div>
  );
}

function AssetsView() {
  const { project, addClipFromAsset } = useStore();
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h1 className="text-xl font-bold">Asset Library</h1>
      <p className="text-nx-muted text-[13px] mt-1">{project.assets.length} asset(s) in the current project. Click to add to the timeline.</p>
      <div className="grid grid-cols-4 gap-3 mt-4 max-w-[900px]">
        {project.assets.map(a => (
          <button key={a.id} onClick={() => addClipFromAsset(a)} className="bg-nx-panel border border-nx-border rounded-xl p-3 text-left hover:border-nx-primary">
            <div className="font-medium text-[13px] truncate">{a.name}</div>
            <div className="text-[11.5px] text-nx-muted mt-1">{a.kind} · {a.duration ? `${a.duration.toFixed(1)}s` : '—'} · {a.width ? `${a.width}×${a.height}` : '—'} · {(a.sizeBytes / 1024).toFixed(0)} KB</div>
          </button>
        ))}
      </div>
      {project.assets.length === 0 && <p className="text-nx-muted text-[13px] mt-4">Nothing imported yet — use Import in the Video Editor media library.</p>}
    </div>
  );
}

function ExportView() {
  return (
    <div className="flex-1 overflow-y-auto p-6 flex justify-center">
      <div className="w-[440px] bg-nx-panel border border-nx-border rounded-2xl p-5 h-fit"><h1 className="text-lg font-bold mb-3">Export Studio</h1><ExportPanel /></div>
    </div>
  );
}

function NvidiaView() {
  return (
    <div className="flex-1 overflow-y-auto p-6 flex justify-center">
      <div className="w-[440px] bg-nx-panel border border-nx-border rounded-2xl p-5 h-fit"><h1 className="text-lg font-bold mb-3">NVIDIA AI Settings</h1><NvidiaPanel /></div>
    </div>
  );
}

function SettingsView() {
  const { project, setProjectSettings, setNotice } = useStore();
  return (
    <div className="flex-1 overflow-y-auto p-6">
      <h1 className="text-xl font-bold">Application Settings</h1>
      <div className="bg-nx-panel border border-nx-border rounded-2xl p-5 mt-4 max-w-[520px] flex flex-col gap-3">
        <label className="flex items-center justify-between text-[13px]">Project name
          <input value={project.name} onChange={e => useStore.getState().renameProject(e.target.value)} className="bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 w-[220px]" /></label>
        <label className="flex items-center justify-between text-[13px]">FPS
          <select value={project.fps} onChange={e => setProjectSettings({ fps: parseInt(e.target.value) })} className="bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 w-[220px]">
            {[24, 25, 30, 50, 60].map(f => <option key={f} value={f}>{f} FPS</option>)}
          </select></label>
        <label className="flex items-center justify-between text-[13px]">Export quality
          <select value={project.settings.exportQuality} onChange={e => setProjectSettings({ settings: { ...project.settings, exportQuality: e.target.value } })} className="bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 w-[220px]">
            {['Low', 'Medium', 'High'].map(q => <option key={q}>{q}</option>)}
          </select></label>
        <label className="flex items-center gap-2 text-[13px]">
          <input type="checkbox" checked={project.settings.autoOpenFolder} onChange={e => setProjectSettings({ settings: { ...project.settings, autoOpenFolder: e.target.checked } })} />
          Auto-open output folder setting (used by export history)</label>
        <button className="px-3 py-2 rounded-lg bg-red-900/50 border border-red-500/40 text-red-200 text-[12.5px] w-fit" onClick={async () => { await bridge().projectClearRecovery(); setNotice('Crash-recovery snapshot cleared.'); }}>Clear crash-recovery snapshot</button>
        <p className="text-[11.5px] text-nx-muted leading-relaxed">Security: context isolation on, Node integration off in the renderer, sandboxed preload with a fixed validated IPC channel list. API keys are stored only as safeStorage-encrypted data in the app data folder.</p>
      </div>
    </div>
  );
}

function AiDirectorView() {
  const { setView } = useStore();
  return (
    <div className="flex-1 flex">
      <AiAutoEditPanel />
      <div className="flex-1 p-6 overflow-y-auto">
        <h1 className="text-xl font-bold">AI Director</h1>
        <p className="text-nx-muted text-[13px] mt-2 leading-relaxed max-w-[560px]">The Director uses your configured NVIDIA cloud model to turn a story idea into a scene plan, then builds real, editable text clips on the timeline (one per scene, with its dialogue). It never invents media: add your own assets in the editor and arrange them under each scene. Full autonomous production (character/scene generation providers, lip-sync, auto music) is Phase 6–7 work and stays behind feature flags until a real provider is configured.</p>
        <button className="mt-4 px-4 py-2.5 rounded-lg bg-nx-primary text-white text-[13px]" onClick={() => setView('editor')}>Open in Video Editor</button>
      </div>
    </div>
  );
}

function AnimationView() {
  const { project, selectedClipId, setNotice } = useStore();

  // Per INTEGRATION.md §2: applying a preset / lip-sync / blink writes the
  // module's converted keyframes onto the selected clip; with no clip selected
  // a new Character-track clip is created at the playhead to receive them.
  const deliver = (keyframes: Clip['keyframes'], label: string, durationSec: number) => {
    const state = useStore.getState();
    const p = state.project;
    const selected = p.clips.find(c => c.id === state.selectedClipId);
    if (selected) {
      state.updateClip(selected.id, { keyframes: [...selected.keyframes, ...keyframes] });
      setNotice(`${label}: ${keyframes.length} editable keyframes added to "${selected.name}".`);
      return selected.start;
    }
    const track = p.tracks.find(t => t.kind === 'character')!;
    const clip: Clip = {
      id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
      trackId: track.id, assetId: null, name: label, type: 'character',
      start: state.playhead, duration: Math.max(1, durationSec), in: 0, out: Math.max(1, durationSec),
      properties: defaultPropertiesLocal(), keyframes,
    };
    useStore.setState(s => ({ project: { ...s.project, clips: [...s.project.clips, clip] }, dirty: true, selectedClipId: clip.id }));
    setNotice(`${label}: new Character-track clip created with ${keyframes.length} editable keyframes. See it in the Video Editor timeline.`);
    return clip.start;
  };
  const targetStart = () => {
    const state = useStore.getState();
    const selected = state.project.clips.find(c => c.id === state.selectedClipId);
    return selected ? selected.start : state.playhead;
  };

  return (
    <div className="flex-1 overflow-y-auto p-5">
      <h1 className="text-xl font-bold">Animation Studio</h1>
      <p className="text-nx-muted text-[13px] mt-1 max-w-[760px]">Real keyframe animation module (src/features/animation): 43 presets, live stick-figure preview, facial/blink tracks and Bangla + English lip-sync. Applying writes real, editable keyframes onto the selected clip — or creates a new clip on the Character track (INTEGRATION.md §2).</p>
      <p className="text-[12px] text-nx-muted mt-2">Target: {project.clips.find(c => c.id === selectedClipId) ? `selected clip "${project.clips.find(c => c.id === selectedClipId)!.name}"` : 'no clip selected — a new Character-track clip will be created at the playhead.'}</p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-4 items-start">
        <div className="bg-nx-panel border border-nx-border rounded-2xl p-3">
          <AnimationPresetLibrary onApply={(preset: AnimationPreset) => deliver(presetToClipKeyframes(preset, targetStart()), `Preset: ${preset.name}`, preset.duration)} />
        </div>
        <div className="flex flex-col gap-4">
          <LipSyncPanel onGenerate={(tracks, result) => deliver(tracksToClipKeyframes(tracks, targetStart(), 'lipsync'), 'Lip-sync', result.duration)} />
          <BlinkPanel onGenerate={tracks => deliver(tracksToClipKeyframes(tracks, targetStart(), 'blink'), 'Blink track', 10)} />
        </div>
      </div>
    </div>
  );
}

function defaultPropertiesLocal() {
  return { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, volume: 1, text: '', fontSize: 48, color: '#ffffff', fontFamily: 'Inter, sans-serif' };
}

/* ---------------- App shell ---------------- */
const RAIL: { label: string; view: ViewKey; icon: React.ReactNode }[] = [
  { label: 'Media', view: 'editor', icon: <Film size={17} /> },
  { label: 'Characters', view: 'characters', icon: <User size={17} /> },
  { label: 'Backgrounds', view: 'assets', icon: <BackgroundsIcon size={17} /> },
  { label: 'Audio', view: 'audio', icon: <Music size={17} /> },
  { label: 'Effects', view: 'editor', icon: <EffectsIcon size={17} /> },
  { label: 'Transitions', view: 'editor', icon: <TransitionsIcon size={17} /> },
  { label: 'Stickers', view: 'templates', icon: <StickersIcon size={17} /> },
  { label: 'Templates', view: 'templates', icon: <LayoutTemplate size={17} /> },
];

export default function App() {
  const { view, setView, notice, setNotice, loadProject } = useStore();
  const [recovery, setRecovery] = useState<{ project: Parameters<typeof loadProject>[0]; at: string } | null>(null);
  useEffect(() => {
    void bridge().projectRecovery().then(r => { if (r.ok && r.data) setRecovery(r.data); });
  }, []);
  useEffect(() => { if (notice) { const t = setTimeout(() => setNotice(null), 6000); return () => clearTimeout(t); } }, [notice, setNotice]);

  return (
    <div className="h-full flex flex-col bg-nx-bg text-nx-text">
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
            <button key={r.label} onClick={() => setView(r.view)} className={`w-[54px] py-2 rounded-[10px] flex flex-col items-center gap-0.5 text-[9.5px] ${view === r.view && r.label === 'Media' ? 'text-white shadow-[0_4px_14px_rgba(37,99,235,.45)]' : 'text-nx-muted hover:text-white hover:bg-nx-panel3'}`} style={view === r.view && r.label === 'Media' ? { background: 'linear-gradient(180deg,#2563EB,#1D4ED8)' } : undefined}>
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
            <RightPanel />
          </div>
        )}
        {view === 'home' && <HomeView />}
        {view === 'ai-director' && <AiDirectorView />}
        {view === 'characters' && <PhasePlaceholder title="Character Studio" flagKey="characterStudio" />}
        {view === 'animation' && <AnimationView />}
        {view === 'scenes' && <PhasePlaceholder title="Scene Builder (3D)" flagKey="sceneBuilder3d" />}
        {view === 'audio' && <PhasePlaceholder title="Audio Studio" flagKey="audioStudioAdvanced" />}
        {view === 'assets' && <AssetsView />}
        {view === 'templates' && <PhasePlaceholder title="Templates" flagKey="templatesMarketplace" />}
        {view === 'export' && <ExportView />}
        {view === 'nvidia' && <NvidiaView />}
        {view === 'settings' && <SettingsView />}
      </div>
      <footer className="h-[26px] shrink-0 flex items-center px-3 gap-4 text-[11px] text-nx-muted border-t border-[#232A5E]" style={{ background: '#101233' }}>
        <span className="flex items-center gap-1"><StatusCheckIcon size={14} />{useStore.getState().dirty ? 'Unsaved changes (autosave recovery every 30s)' : `Project Saved: ${useStore.getState().project.name}.nxcs`}</span>
        <span className="hidden xl:flex items-center gap-1.5 mx-auto"><InfoIcon size={13} /> NVIDIA API Service {useStore.getState().project.assets.length ? '· Sample assets loaded' : ''} · Memory: {(performance as unknown as { memory?: { usedJSHeapSize: number } }).memory ? `${((performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1048576).toFixed(1)} GB heap` : '—'}</span>
        <span className="ml-auto">{bridge().isElectron ? 'Desktop app' : 'Browser preview — export & secure key storage require the desktop app'}</span>
        <span className="flex items-center gap-1"><InfoIcon size={14} />Ready</span>
      </footer>
      {notice && (
        <div className="fixed bottom-10 left-1/2 -translate-x-1/2 z-50 bg-nx-panel3 border border-nx-border rounded-xl px-4 py-2.5 text-[12.5px] shadow-2xl max-w-[640px] flex items-center gap-2">
          <span className="flex-1">{notice}</span>
          <button onClick={() => setNotice(null)}><X size={14} /></button>
        </div>
      )}
    </div>
  );
}
