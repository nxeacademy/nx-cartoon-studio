import React, { useEffect, useState } from 'react';
import { useStore } from './store';
import { bridge } from './bridge';
import { buildDocumentaryTimeline, createDocumentarySession, placeNarration, splitScriptToScenes } from '@shared/documentary';
import { estimateSpeechDuration } from '@shared/audio';
import { isTtsConfigured } from '@shared/tts';
import type { DocumentaryScene, DocumentarySession, TtsSettings } from '@shared/types';
import { uid } from '@shared/types';
import { Clapperboard, Sparkles, AlertTriangle, Check, Trash2, Plus } from './icons';

/**
 * Phase 8 — Documentary workspace.
 *
 * Narration-first production: write the script, split it into scenes,
 * give every scene a narration (a RECORDED take or a TTS generation
 * from the Audio Studio's configured provider — never a fake voice),
 * a B-roll image/video and a lower-third caption, then build a real
 * editable timeline (B-roll, narration and lower-thirds as separate
 * clips on separate tracks). The session persists inside the project
 * file (project.documentary), like the AI Director session.
 */
export default function DocumentaryStudio() {
  const { project, setProjectSettings, addAssets, setNotice, setView } = useStore();
  const session: DocumentarySession = project.documentary ?? createDocumentarySession();
  const [scriptDraft, setScriptDraft] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [tts, setTts] = useState<TtsSettings | null>(null);
  const [ttsBusyScene, setTtsBusyScene] = useState<string | null>(null);
  useEffect(() => { void bridge().ttsGetSettings().then(setTts); }, []);

  const audioAssets = project.assets.filter(a => a.kind === 'audio');
  const brollAssets = project.assets.filter(a => a.kind === 'image' || a.kind === 'video');
  const ttsReady = tts ? isTtsConfigured(tts) : false;

  const save = (next: DocumentarySession) => {
    setProjectSettings({ documentary: { ...next, updatedAt: new Date().toISOString() } });
  };
  const saveScene = (id: string, patch: Partial<DocumentaryScene>) => {
    save({ ...session, scenes: session.scenes.map(s => s.id === id ? { ...s, ...patch } : s) });
  };

  const split = () => {
    const script = scriptDraft ?? session.script;
    if (!script.trim()) { setNotice('Write the narration script first, then split it into scenes.'); return; }
    const scenes = splitScriptToScenes(script);
    save({ ...session, script, scenes, builtAt: null });
    setScriptDraft(null);
    setReport(null);
    setNotice(`Split the script into ${scenes.length} scene(s). Durations are speech estimates until real narration is placed.`);
  };

  const generateSceneTts = async (scene: DocumentaryScene) => {
    setTtsBusyScene(scene.id);
    const r = await bridge().ttsGenerate(scene.narration);
    setTtsBusyScene(null);
    if (r.ok && r.asset) {
      addAssets([r.asset]);
      const fresh = useStore.getState().project.documentary ?? session;
      const target = fresh.scenes.find(s => s.id === scene.id);
      if (target) {
        const placed = placeNarration(target, r.asset);
        setProjectSettings({ documentary: { ...fresh, scenes: fresh.scenes.map(s => s.id === scene.id ? placed : s), updatedAt: new Date().toISOString() } });
      }
      setNotice(`Narration generated for "${scene.title}" (${r.asset.duration ? r.asset.duration.toFixed(1) + 's' : 'duration unknown'}) and placed on the scene.`);
    } else {
      setNotice(`TTS failed: ${r.message || 'unknown error'}`);
    }
  };

  const build = () => {
    try {
      const built = buildDocumentaryTimeline(useStore.getState().project);
      setProjectSettings({
        clips: built.project.clips, tracks: built.project.tracks, documentary: built.project.documentary ?? null,
      });
      const r = built.report;
      setReport(`Built ${r.scenesBuilt} scene(s) — ${r.clipsCreated} new clips, timeline now ${r.totalDurationSec.toFixed(1)}s.`
        + (r.scenesWithoutNarration.length ? ` No narration placed for: ${r.scenesWithoutNarration.join('; ')} (their B-roll and lower-thirds were still built — record or generate the voice in the Audio Studio, then rebuild).` : '')
        + (r.scenesWithoutBroll.length ? ` No B-roll chosen for: ${r.scenesWithoutBroll.join('; ')}.` : ''));
    } catch (e) {
      setReport(`Error: ${(e as Error).message}`);
    }
  };

  return (
    <div className="flex-1 overflow-y-auto p-6" data-testid="documentary-studio">
      <h1 className="text-xl font-bold flex items-center gap-2"><Clapperboard size={22} /> Documentary</h1>
      <p className="text-nx-muted text-[12.5px] mt-1 max-w-[880px] leading-relaxed">Narration-first production: script → scenes → narration + B-roll + lower-thirds → a real editable timeline. Narration is always a recorded take or your own TTS provider's voice — this studio never invents one.</p>

      <div className="grid grid-cols-1 xl:grid-cols-[380px_1fr] gap-4 mt-4 items-start max-w-[1320px]">
        {/* -------- Script -------- */}
        <section className="nx-panel p-4 flex flex-col gap-2.5">
          <h2 className="font-semibold text-[14px]">Narration script</h2>
          <textarea
            value={scriptDraft ?? session.script}
            onChange={e => setScriptDraft(e.target.value)}
            onBlur={() => { if (scriptDraft !== null && scriptDraft !== session.script) { save({ ...session, script: scriptDraft }); } }}
            rows={12}
            placeholder={'Write the full narration here.\n\nSeparate scenes with a blank line — each paragraph becomes one scene with its own B-roll and lower-third.'}
            className="nx-field rounded-lg p-2.5 text-[12.5px] resize-y w-full leading-relaxed"
            data-testid="doc-script"
          />
          <div className="flex gap-2">
            <button onClick={split} className="nx-btn-primary flex-1 py-2 rounded-lg text-white text-[13px] font-semibold">Split into scenes</button>
            <button onClick={() => save({ ...session, scenes: [...session.scenes, { id: uid(), title: `Scene ${session.scenes.length + 1}`, narration: '', narrationAssetId: null, brollAssetId: null, lowerThird: '', durationSec: 4, builtClipIds: [] }] })} className="px-3 py-2 rounded-lg bg-nx-panel3 text-[12.5px] flex items-center gap-1 hover:bg-[#2C3570]"><Plus size={13} /> Add scene</button>
          </div>
          <p className="text-[11.5px] text-nx-muted leading-relaxed">Splitting replaces the current scene list (the script itself is kept). Scene durations start as speech estimates (~150 wpm) and become exact when a narration asset with a real duration is placed.</p>
          <button onClick={build} disabled={session.scenes.length === 0} className="nx-btn-export w-full py-2.5 rounded-[10px] text-white font-bold text-[14px] disabled:opacity-50 flex items-center justify-center gap-2">
            <Clapperboard size={16} /> Build timeline
          </button>
          {report && (
            <div className={`rounded-lg border p-2.5 text-[12px] leading-relaxed ${report.startsWith('Error') ? 'border-red-500/40 bg-red-500/10' : 'border-green-500/40 bg-green-500/10'}`}>
              <span className="flex items-start gap-1.5">{report.startsWith('Error') ? <AlertTriangle size={14} className="shrink-0 mt-px" /> : <Check size={14} className="shrink-0 mt-px" />}{report}</span>
              {!report.startsWith('Error') && <button onClick={() => setView('editor')} className="underline mt-1.5">Open the built timeline in the editor</button>}
            </div>
          )}
          {session.builtAt && <p className="text-[11px] text-nx-muted">Last built {new Date(session.builtAt).toLocaleString()} · {session.scenes.length} scene(s) · session is saved inside the project file.</p>}
        </section>

        {/* -------- Scenes -------- */}
        <section className="flex flex-col gap-3">
          {session.scenes.length === 0 && (
            <div className="nx-panel p-5 text-[12.5px] text-nx-muted leading-relaxed">No scenes yet. Write the narration script on the left and choose <b className="text-white">Split into scenes</b> — or add a scene manually.</div>
          )}
          {session.scenes.map((scene, i) => {
            const narrationAsset = audioAssets.find(a => a.id === scene.narrationAssetId);
            const hasNarration = !!narrationAsset;
            return (
              <article key={scene.id} className="nx-panel p-4 flex flex-col gap-2.5" data-testid="doc-scene">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold bg-nx-primary/30 border border-nx-primary/50 rounded px-1.5 py-0.5">SCENE {i + 1}</span>
                  <input defaultValue={scene.title} key={`t-${scene.id}-${scene.title}`} onBlur={e => { if (e.target.value !== scene.title) saveScene(scene.id, { title: e.target.value }); }}
                    className="flex-1 bg-transparent border-b border-transparent hover:border-nx-border focus:border-nx-primary text-[13.5px] font-semibold px-1 py-0.5 min-w-0" aria-label="Scene title" />
                  <span className={`text-[11px] tabular-nums ${hasNarration ? 'text-green-300' : 'text-nx-muted'}`} title={hasNarration ? 'Duration = the placed narration asset’s real duration' : 'Duration = speech estimate (no narration placed yet)'}>
                    {scene.durationSec.toFixed(1)}s{hasNarration ? '' : ' (est.)'}
                  </span>
                  <button onClick={() => save({ ...session, scenes: session.scenes.filter(s => s.id !== scene.id) })} className="p-1 rounded hover:bg-white/10 text-red-300" title="Delete scene"><Trash2 size={14} /></button>
                </div>
                <textarea defaultValue={scene.narration} key={`n-${scene.id}`} rows={2} placeholder="Narration text for this scene…"
                  onBlur={e => { if (e.target.value !== scene.narration) saveScene(scene.id, { narration: e.target.value, durationSec: scene.narrationAssetId ? scene.durationSec : Math.round(estimateSpeechDuration(e.target.value) * 10) / 10 }); }}
                  className="nx-field rounded-lg p-2 text-[12.5px] resize-y w-full" aria-label="Scene narration" />
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                  <label className="text-[11.5px] text-nx-muted">Narration audio
                    <select value={scene.narrationAssetId || ''} onChange={e => {
                      const asset = audioAssets.find(a => a.id === e.target.value);
                      if (asset) { const placed = placeNarration(scene, asset); saveScene(scene.id, { narrationAssetId: placed.narrationAssetId, durationSec: placed.durationSec }); }
                      else saveScene(scene.id, { narrationAssetId: null });
                    }} className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5">
                      <option value="">— none placed —</option>
                      {audioAssets.map(a => <option key={a.id} value={a.id}>{a.name}{a.duration ? ` (${a.duration.toFixed(1)}s)` : ''}</option>)}
                    </select></label>
                  <label className="text-[11.5px] text-nx-muted">B-roll (image / video)
                    <select value={scene.brollAssetId || ''} onChange={e => saveScene(scene.id, { brollAssetId: e.target.value || null })} className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5">
                      <option value="">— none chosen —</option>
                      {brollAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                    </select></label>
                  <label className="text-[11.5px] text-nx-muted">Lower-third caption
                    <input defaultValue={scene.lowerThird} key={`l-${scene.id}-${scene.lowerThird}`} placeholder={scene.title}
                      onBlur={e => { if (e.target.value !== scene.lowerThird) saveScene(scene.id, { lowerThird: e.target.value }); }}
                      className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5" /></label>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  {hasNarration
                    ? <span className="text-[11.5px] text-green-300 flex items-center gap-1"><Check size={12} /> Narration placed: {narrationAsset!.name}</span>
                    : <span className="text-[11.5px] text-yellow-300 flex items-center gap-1"><AlertTriangle size={12} /> No narration yet — record one in the Audio Studio, or generate it:</span>}
                  <button onClick={() => void generateSceneTts(scene)} disabled={!ttsReady || ttsBusyScene === scene.id || !scene.narration.trim()}
                    className="px-2.5 py-1 rounded-md bg-nx-primary text-white text-[11.5px] font-semibold disabled:opacity-50 flex items-center gap-1" title={ttsReady ? 'Generate this scene’s narration with your TTS provider' : 'Configure a TTS provider in the Audio Studio first'}>
                    <Sparkles size={12} />{ttsBusyScene === scene.id ? 'Generating…' : 'Generate with TTS'}
                  </button>
                  {!ttsReady && <button onClick={() => setView('audio')} className="text-[11.5px] underline text-nx-muted hover:text-white">Set up TTS in Audio Studio</button>}
                  {scene.builtClipIds.length > 0 && <span className="text-[11px] text-nx-muted ml-auto">Built: {scene.builtClipIds.length} clip(s) on the timeline</span>}
                </div>
              </article>
            );
          })}
        </section>
      </div>
    </div>
  );
}
