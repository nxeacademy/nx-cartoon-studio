import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, Plus, Rocket, Save, Search, Sparkles, Trash2, Upload, User, X } from './icons';
import { useStore } from './store';
import { bridge } from './bridge';
import type { Asset, CharacterProfile, CharacterViewSlot } from '@shared/types';
import { CHARACTER_VIEW_SLOTS, uid } from '@shared/types';
import { characterPrimaryAssetId, normalizeCharacter, searchCharacters } from '@shared/characters';
import { pathToFileUrl } from '@shared/fileUrl';
import { startPointerDrag } from './pointerDrag';
import { applyChromaKey, hexToRgb, rgbToHex, sampleColor } from '@shared/chromaKey';
import { ALL_PRESETS, NEUTRAL_POSE, StickFigurePreview, getPresetById, mergePresets, samplePose } from '../features/animation';
import type { AnimationPreset } from '../features/animation';

/* Character Studio (Phase 4) — a DOCKED full studio view (Boss's final
 * float scope: only NVIDIA AI + Export float; studios stay docked).
 * Everything here is real and persisted in the project (.nxcs):
 * profiles CRUD, turnaround views, palette, proportions, face, voice
 * assignment, default expression/pose presets from the animation module,
 * a chroma-key background-removal tool (labelled honestly — it is a
 * colour key, not AI segmentation), version history with restore, and
 * "Add to Timeline" which creates a Character-track clip carrying
 * Clip.characterId so the Animation panel animates this exact profile. */

/* Same shared URL helper as the editor (shared/fileUrl) — spaced, '#', '%'
 * and Bangla file names must produce valid URLs here too. */
function assetUrl(asset: Asset): string {
  return pathToFileUrl(asset.sourcePath);
}
function thumbUrl(asset: Asset): string | null {
  return asset.thumbnail ? pathToFileUrl(asset.thumbnail) : null;
}

const SLOT_LABELS: Record<CharacterViewSlot, string> = {
  front: 'Front', side: 'Side', back: 'Back', threeQuarter: '3/4 view',
};

const CHECKER: React.CSSProperties = {
  backgroundImage: 'conic-gradient(#2A3066 0 25%, #1B2050 0 50%, #2A3066 0 75%, #1B2050 0)',
  backgroundSize: '16px 16px',
};

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <div className="nx-panel p-3.5" data-testid={testId}>
      <div className="font-semibold text-[13px] mb-2.5">{title}</div>
      {children}
    </div>
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => {
      // Retry without CORS (e.g. file:// in Electron) — pixel reads may then
      // be blocked by the browser, which the caller reports honestly.
      const img2 = new Image();
      img2.onload = () => resolve(img2);
      img2.onerror = () => reject(new Error('Image failed to load'));
      img2.src = src;
    };
    img.src = src;
  });
}

/* ---------------- Chroma-key background removal ---------------- */
function ChromaKeyTool({ character }: { character: CharacterProfile }) {
  const { project, addAssets, updateCharacter, setNotice } = useStore();
  const imageAssets = project.assets.filter(a => a.kind === 'image');
  const [sourceId, setSourceId] = useState<string | null>(() => characterPrimaryAssetId(character));
  const [keyHex, setKeyHex] = useState('#22266e');
  const [tolerance, setTolerance] = useState(30);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [keyedPct, setKeyedPct] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const source = imageAssets.find(a => a.id === sourceId) || imageAssets[0];

  // Draw the chosen source onto the visible canvas (click-to-pick surface).
  useEffect(() => {
    setResultUrl(null); setKeyedPct(null);
    if (!source) { imgRef.current = null; return; }
    let cancelled = false;
    void loadImage(assetUrl(source)).then(img => {
      if (cancelled) return;
      imgRef.current = img;
      const canvas = canvasRef.current; if (!canvas) return;
      const scale = Math.min(1, 300 / img.naturalWidth);
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.getContext('2d')?.drawImage(img, 0, 0, canvas.width, canvas.height);
      // Default the key colour to the top-left corner (typical background).
      try {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
          setKeyHex(rgbToHex(sampleColor(d.data, canvas.width, canvas.height, 2, 2, 2)));
        }
      } catch { /* tainted canvas — picking/apply will report it */ }
    }).catch(() => { imgRef.current = null; });
    return () => { cancelled = true; };
  }, [source?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const pickColor = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current; if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round((e.clientX - rect.left) / rect.width * canvas.width);
    const y = Math.round((e.clientY - rect.top) / rect.height * canvas.height);
    try {
      const ctx = canvas.getContext('2d'); if (!ctx) return;
      const d = ctx.getImageData(0, 0, canvas.width, canvas.height);
      setKeyHex(rgbToHex(sampleColor(d.data, canvas.width, canvas.height, x, y, 2)));
    } catch {
      setNotice('Pixel access is blocked for this image in the browser preview — colour picking works in the desktop app for imported files.');
    }
  };

  const applyKey = async () => {
    const img = imgRef.current;
    if (!img || !source) return;
    setBusy(true);
    try {
      const off = document.createElement('canvas');
      off.width = img.naturalWidth; off.height = img.naturalHeight;
      const ctx = off.getContext('2d'); if (!ctx) throw new Error('No 2D context');
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, off.width, off.height);
      const keyed = applyChromaKey(imageData.data, hexToRgb(keyHex), tolerance);
      ctx.putImageData(imageData, 0, 0);
      setResultUrl(off.toDataURL('image/png'));
      setKeyedPct(Math.round(keyed / (off.width * off.height) * 1000) / 10);
    } catch {
      setNotice('Could not read pixels from this image (browser security). In the desktop app, imported images can be keyed directly.');
      setResultUrl(null);
    }
    setBusy(false);
  };

  const saveCutout = () => {
    if (!resultUrl || !source) return;
    const asset: Asset = {
      id: uid(), name: `${character.name.replace(/[^\w\- ]+/g, '').trim() || 'character'}-cutout.png`,
      kind: 'image', sourcePath: resultUrl, storedPath: '', duration: 5,
      width: imgRef.current?.naturalWidth || 0, height: imgRef.current?.naturalHeight || 0,
      sizeBytes: Math.round(resultUrl.length * 0.75), thumbnail: resultUrl, mime: 'png',
    };
    addAssets([asset]);
    updateCharacter(character.id, {
      cutoutAssetId: asset.id,
      assetIds: Array.from(new Set([...(character.assetIds || []), asset.id])),
    });
    setNotice(`Cutout saved as a project asset and set as ${character.name}'s cutout. It is used as the character image on the timeline.`);
  };

  return (
    <Section title="Background removal — chroma-key (colour key, not AI)" testId="chroma">
      <p className="text-[11.5px] text-nx-muted leading-relaxed mb-2">
        Pick the background colour (click the image or use the swatch), set tolerance, apply, then save the
        transparent result as this character's cutout asset. Works best on solid-colour backgrounds.
      </p>
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <select value={source?.id || ''} onChange={e => setSourceId(e.target.value)}
          className="bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12px] max-w-[220px]">
          {imageAssets.length === 0 && <option value="">No image assets yet</option>}
          {imageAssets.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
        <label className="flex items-center gap-1.5 text-[12px] text-nx-muted">Key colour
          <input type="color" value={keyHex} onChange={e => setKeyHex(e.target.value)} className="w-[38px] h-[26px] bg-transparent cursor-pointer" />
          <span className="text-white">{keyHex}</span>
        </label>
        <label className="flex items-center gap-1.5 text-[12px] text-nx-muted flex-1 min-w-[180px]">Tolerance {tolerance}
          <input type="range" min={0} max={80} value={tolerance} onChange={e => setTolerance(parseInt(e.target.value))}
            className="flex-1 accent-[#7C3AED]" data-testid="chroma-tolerance" />
        </label>
        <button onClick={() => void applyKey()} disabled={!source || busy} data-testid="chroma-apply"
          className="px-3 py-1.5 rounded-lg bg-nx-primary text-white text-[12px] font-semibold disabled:opacity-40 flex items-center gap-1.5">
          <Sparkles size={13} />{busy ? 'Keying…' : 'Apply key'}
        </button>
      </div>
      <div className="flex gap-3 flex-wrap">
        <div>
          <div className="text-[10.5px] text-nx-muted mb-1">Source — click to pick the background colour</div>
          <canvas ref={canvasRef} onClick={pickColor} data-testid="chroma-canvas"
            className="rounded-lg border border-nx-border max-h-[220px] w-auto cursor-crosshair" />
        </div>
        <div>
          <div className="text-[10.5px] text-nx-muted mb-1">Result {keyedPct !== null ? `— ${keyedPct}% of pixels keyed out` : ''}</div>
          <div className="rounded-lg border border-nx-border overflow-hidden w-[220px] h-[220px] flex items-center justify-center" style={CHECKER}>
            {resultUrl
              ? <img src={resultUrl} alt="Chroma-key result" className="max-w-full max-h-full object-contain" data-testid="chroma-result" />
              : <span className="text-[11px] text-nx-muted px-3 text-center">Apply the key to preview the transparent cutout here.</span>}
          </div>
          <button onClick={saveCutout} disabled={!resultUrl} data-testid="chroma-save"
            className="mt-2 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-[12px] font-semibold disabled:opacity-40 flex items-center gap-1.5">
            <Save size={13} />Save cutout as asset
          </button>
          {character.cutoutAssetId && <p className="text-[11px] text-emerald-300 mt-1.5 flex items-center gap-1"><Check size={12} />Cutout saved for this character.</p>}
        </div>
      </div>
    </Section>
  );
}

/* ---------------- Expression / pose preset preview ---------------- */
function PresetPreview({ character }: { character: CharacterProfile }) {
  const expr = character.defaultExpressionPresetId ? getPresetById(character.defaultExpressionPresetId) : undefined;
  const pose = character.defaultPosePresetId ? getPresetById(character.defaultPosePresetId) : undefined;
  const merged = useMemo(() => {
    const parts = [pose, expr].filter(Boolean) as AnimationPreset[];
    return parts.length ? mergePresets('char-preview', 'Character preview', parts) : null;
  }, [pose?.id, expr?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const duration = merged?.duration || 1;
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (!playing || !merged) return;
    const iv = setInterval(() => setT(v => (v + 0.05) % duration), 50);
    return () => clearInterval(iv);
  }, [playing, merged, duration]);
  const poseNow = merged ? samplePose(merged, t) : NEUTRAL_POSE;
  return (
    <div className="flex items-start gap-3">
      <div>
        <StickFigurePreview pose={poseNow} size={170} />
        <div className="flex items-center gap-2 mt-1.5 w-[170px]">
          <button onClick={() => setPlaying(p => !p)} className="px-2 py-1 rounded bg-nx-panel3 text-[11px]">{playing ? 'Pause' : 'Play'}</button>
          <input type="range" min={0} max={duration} step={0.02} value={Math.min(t, duration)}
            onChange={e => { setPlaying(false); setT(parseFloat(e.target.value)); }} className="flex-1 accent-[#7C3AED]" />
        </div>
        <p className="text-[10.5px] text-nx-muted mt-1 w-[170px] leading-snug">
          Rig preview of the chosen pose + expression presets (same keyframe data the Animation panel applies).
        </p>
      </div>
    </div>
  );
}

/* ---------------- Character editor ---------------- */
function CharacterEditor({ character }: { character: CharacterProfile }) {
  const { project, updateCharacter, saveCharacterVersion, restoreCharacterVersion, duplicateCharacter, deleteCharacter, addCharacterToTimeline, addAssets, setNotice } = useStore();
  const [versionNote, setVersionNote] = useState('');
  const imageAssets = project.assets.filter(a => a.kind === 'image');
  const primaryId = characterPrimaryAssetId(character);
  const primaryAsset = project.assets.find(a => a.id === primaryId);
  const exprPresets = ALL_PRESETS.filter(p => p.category === 'expression' || p.category === 'facial');
  const posePresets = ALL_PRESETS.filter(p => p.category !== 'expression' && p.category !== 'facial');

  const importInto = async (slot: CharacterViewSlot | 'primary') => {
    const r = await bridge().mediaPick();
    if (!r.ok || r.assets.length === 0) { if (r.assets.length === 0) setNotice('Import cancelled or no usable file chosen.'); return; }
    addAssets(r.assets);
    const img = r.assets.find(a => a.kind === 'image') || r.assets[0];
    const assetIds = Array.from(new Set([...(character.assetIds || []), ...r.assets.map(a => a.id)]));
    if (slot === 'primary') {
      updateCharacter(character.id, { primaryAssetId: img.id, views: { ...character.views!, front: character.views!.front || img.id }, assetIds });
    } else {
      updateCharacter(character.id, { views: { ...character.views!, [slot]: img.id }, assetIds });
    }
    setNotice(`Imported ${img.name} as ${character.name}'s ${slot === 'primary' ? 'reference image' : SLOT_LABELS[slot] + ' view'}.`);
  };

  const setViewAsset = (slot: CharacterViewSlot, assetId: string | null) => {
    updateCharacter(character.id, {
      views: { ...character.views!, [slot]: assetId },
      assetIds: assetId ? Array.from(new Set([...(character.assetIds || []), assetId])) : character.assetIds,
    });
  };

  const slider = (label: string, value: number, min: number, max: number, unit: string, onChange: (n: number) => void) => (
    <label className="flex items-center gap-2 text-[12px] text-nx-muted">
      <span className="w-[86px] shrink-0">{label}</span>
      <input type="range" min={min} max={max} value={value} onChange={e => onChange(parseInt(e.target.value))} className="flex-1 accent-[#7C3AED]" />
      <span className="w-[58px] text-right text-white">{value}{unit}</span>
    </label>
  );

  return (
    <div className="flex flex-col gap-3 min-w-0">
      {/* Header actions */}
      <div className="nx-panel p-3.5 flex items-center gap-3 flex-wrap">
        <div className="w-[64px] h-[64px] rounded-xl overflow-hidden bg-[#232A5E] flex items-center justify-center shrink-0" style={character.cutoutAssetId ? CHECKER : undefined}>
          {primaryAsset && thumbUrl(primaryAsset)
            ? <img src={thumbUrl(primaryAsset)!} alt={character.name} className="w-full h-full object-cover" />
            : <User size={26} className="text-nx-muted" />}
        </div>
        <div className="flex-1 min-w-[200px]">
          <input value={character.name} onChange={e => updateCharacter(character.id, { name: e.target.value })}
            data-testid="char-name"
            className="bg-transparent border-b border-transparent focus:border-nx-primary outline-none font-bold text-[17px] w-full" />
          <div className="text-[11.5px] text-nx-muted mt-0.5">
            Identity profile — referenced by timeline clips via character ID, so this character stays consistent in every scene.
            {character.cutoutAssetId ? ' Timeline image: chroma-key cutout.' : ''}
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          <button onClick={() => addCharacterToTimeline(character.id)} data-testid="char-add-timeline"
            className="px-3 py-2 rounded-lg text-white text-[12.5px] font-semibold flex items-center gap-1.5 shadow-[0_4px_16px_rgba(124,58,237,.45)]"
            style={{ background: 'linear-gradient(135deg,#7C3AED,#2563EB)' }}>
            <Rocket size={14} />Add to Timeline
          </button>
          <button onClick={() => duplicateCharacter(character.id)} className="px-3 py-2 rounded-lg bg-nx-panel3 text-[12.5px] flex items-center gap-1.5"><Copy size={14} />Duplicate</button>
          <button onClick={() => { if (window.confirm(`Delete character "${character.name}"? Timeline clips keep their image but lose the profile link.`)) deleteCharacter(character.id); }}
            className="px-3 py-2 rounded-lg bg-red-900/50 border border-red-500/40 text-red-200 text-[12.5px] flex items-center gap-1.5"><Trash2 size={14} />Delete</button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3 items-start">
        <div className="flex flex-col gap-3 min-w-0">
          {/* Identity */}
          <Section title="Identity & appearance">
            <label className="block text-[12px] text-nx-muted mb-2">Description / appearance
              <textarea value={character.description} onChange={e => updateCharacter(character.id, { description: e.target.value })} rows={2}
                className="mt-1 w-full bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12.5px] text-white" placeholder="Age, look, personality cues the art must keep…" />
            </label>
            <label className="block text-[12px] text-nx-muted mb-2">Clothing
              <input value={character.clothing || ''} onChange={e => updateCharacter(character.id, { clothing: e.target.value })}
                className="mt-1 w-full bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12.5px] text-white" placeholder="e.g. Red hoodie, white t-shirt, denim shorts" />
            </label>
            <label className="block text-[12px] text-nx-muted mb-2">Voice profile <span className="text-nx-muted/70">(assignment only — speech synthesis arrives with the TTS provider phase)</span>
              <input value={character.voiceProfile || ''} onChange={e => updateCharacter(character.id, { voiceProfile: e.target.value })}
                className="mt-1 w-full bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12.5px] text-white" placeholder="e.g. Child male, cheerful" />
            </label>
            <label className="block text-[12px] text-nx-muted">Expression tags (comma separated)
              <input key={character.id + (character.expressions || []).join(',')} defaultValue={(character.expressions || []).join(', ')}
                onBlur={e => updateCharacter(character.id, { expressions: e.target.value.split(',').map(s => s.trim()).filter(Boolean) })}
                className="mt-1 w-full bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12.5px] text-white" placeholder="happy, talking, surprised" />
            </label>
          </Section>

          {/* Turnaround */}
          <Section title="Turnaround views" testId="turnaround">
            <div className="grid grid-cols-4 gap-2">
              {CHARACTER_VIEW_SLOTS.map(slot => {
                const aid = character.views?.[slot];
                const a = aid ? project.assets.find(x => x.id === aid) : undefined;
                return (
                  <div key={slot} className="rounded-[10px] border border-nx-border bg-nx-panel2 overflow-hidden">
                    <div className="h-[92px] flex items-center justify-center overflow-hidden" style={aid && aid === character.cutoutAssetId ? CHECKER : undefined}>
                      {a && thumbUrl(a) ? <img src={thumbUrl(a)!} alt={`${character.name} ${slot}`} className="w-full h-full object-cover" />
                        : <span className="text-[10.5px] text-nx-muted px-1 text-center">No image yet</span>}
                    </div>
                    <div className="px-1.5 py-1 text-[10.5px] font-semibold flex items-center justify-between">
                      {SLOT_LABELS[slot]}
                      {character.primaryAssetId === aid && aid ? <span className="text-[9px] text-nx-primary2 font-bold">PRIMARY</span> : null}
                    </div>
                    <div className="px-1.5 pb-1.5 flex flex-col gap-1">
                      <select value={aid || ''} onChange={e => setViewAsset(slot, e.target.value || null)}
                        className="bg-nx-panel3 border border-nx-border rounded px-1 py-1 text-[10.5px] w-full">
                        <option value="">— choose image —</option>
                        {imageAssets.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
                      </select>
                      <div className="flex gap-1">
                        <button onClick={() => void importInto(slot)} className="flex-1 px-1 py-1 rounded bg-nx-primary/80 text-white text-[10.5px] flex items-center justify-center gap-1"><Upload size={11} />Import</button>
                        {aid && <button onClick={() => updateCharacter(character.id, { primaryAssetId: aid })} title="Use as the primary reference" className="px-1.5 py-1 rounded bg-nx-panel3 text-[10.5px]">Primary</button>}
                        {aid && <button onClick={() => setViewAsset(slot, null)} title="Clear this view" className="px-1.5 py-1 rounded bg-nx-panel3 text-[10.5px]"><X size={11} /></button>}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center gap-2 mt-2.5 flex-wrap">
              <button onClick={() => void importInto('primary')} className="px-3 py-1.5 rounded-lg bg-nx-panel3 text-[12px] flex items-center gap-1.5"><Upload size={13} />Import reference image</button>
              <span className="text-[11px] text-nx-muted">Image-to-character: import a reference, key out its background below, and the cutout becomes the timeline image.</span>
            </div>
          </Section>

          {/* Palette */}
          <Section title="Colour palette" testId="palette">
            <div className="flex flex-wrap gap-2">
              {(character.colorPalette || []).map((col, i) => (
                <div key={i} className="flex flex-col items-center gap-1">
                  <div className="relative w-[42px] h-[42px] rounded-lg border border-white/25 overflow-hidden" style={{ background: col }}>
                    <input type="color" value={/^#[0-9a-f]{6}$/i.test(col) ? col : '#7C3AED'}
                      onChange={e => updateCharacter(character.id, { colorPalette: character.colorPalette.map((c, j) => j === i ? e.target.value : c) })}
                      className="absolute inset-0 opacity-0 cursor-pointer" title={`Edit ${col}`} />
                  </div>
                  <span className="text-[9.5px] text-nx-muted">{col}</span>
                  <button onClick={() => updateCharacter(character.id, { colorPalette: character.colorPalette.filter((_, j) => j !== i) })}
                    className="text-[9.5px] text-red-300 hover:text-red-200">remove</button>
                </div>
              ))}
              <button onClick={() => updateCharacter(character.id, { colorPalette: [...(character.colorPalette || []), '#7C3AED'] })}
                className="w-[42px] h-[42px] rounded-lg border border-dashed border-nx-border text-nx-muted hover:text-white flex items-center justify-center" title="Add colour">
                <Plus size={16} />
              </button>
            </div>
            <p className="text-[11px] text-nx-muted mt-1.5">Click a swatch to recolour it. The palette is part of the character identity saved in the project.</p>
          </Section>
        </div>

        <div className="flex flex-col gap-3 min-w-0">
          {/* Proportions + face */}
          <Section title="Body proportions & face">
            <div className="flex flex-col gap-2">
              {slider('Height', character.proportions!.heightCm, 60, 220, ' cm', n => updateCharacter(character.id, { proportions: { ...character.proportions!, heightCm: n } }))}
              {slider('Build', character.proportions!.build, 0, 100, '', n => updateCharacter(character.id, { proportions: { ...character.proportions!, build: n } }))}
              {slider('Head size', character.proportions!.headSize, 0, 100, '', n => updateCharacter(character.id, { proportions: { ...character.proportions!, headSize: n } }))}
            </div>
            <div className="grid grid-cols-3 gap-2 mt-3">
              {(['eyes', 'mouth', 'hair'] as const).map(f => (
                <label key={f} className="block text-[12px] text-nx-muted capitalize">{f}
                  <input value={character.face![f]} onChange={e => updateCharacter(character.id, { face: { ...character.face!, [f]: e.target.value } })}
                    className="mt-1 w-full bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12px] text-white normal-case" placeholder={`${f} details`} />
                </label>
              ))}
            </div>
          </Section>

          {/* Expression & pose */}
          <Section title="Default expression & pose (animation presets)">
            <div className="flex gap-3 flex-wrap">
              <div className="flex flex-col gap-2 flex-1 min-w-[190px]">
                <label className="text-[12px] text-nx-muted">Default expression
                  <select value={character.defaultExpressionPresetId || ''} data-testid="char-expression"
                    onChange={e => updateCharacter(character.id, { defaultExpressionPresetId: e.target.value || null })}
                    className="mt-1 w-full bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12.5px] text-white">
                    <option value="">— none —</option>
                    {exprPresets.map(p => <option key={p.id} value={p.id}>{p.name} ({p.category})</option>)}
                  </select>
                </label>
                <label className="text-[12px] text-nx-muted">Default pose / motion
                  <select value={character.defaultPosePresetId || ''} data-testid="char-pose"
                    onChange={e => updateCharacter(character.id, { defaultPosePresetId: e.target.value || null })}
                    className="mt-1 w-full bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12.5px] text-white">
                    <option value="">— none —</option>
                    {posePresets.map(p => <option key={p.id} value={p.id}>{p.name} ({p.category})</option>)}
                  </select>
                </label>
                <p className="text-[11px] text-nx-muted leading-relaxed">
                  These are the real presets from the animation module ({ALL_PRESETS.length} stored). Applying animation in the
                  editor's Animation panel writes their keyframes onto this character's clips.
                </p>
              </div>
              <PresetPreview character={character} />
            </div>
          </Section>

          {/* Version history */}
          <Section title="Version history" testId="versions">
            <div className="flex gap-2 mb-2">
              <input value={versionNote} onChange={e => setVersionNote(e.target.value)} placeholder="Version note (optional)"
                className="flex-1 bg-nx-panel2 border border-nx-border rounded-md px-2 py-1.5 text-[12px]" />
              <button onClick={() => { saveCharacterVersion(character.id, versionNote || undefined); setVersionNote(''); }}
                data-testid="char-save-version"
                className="px-3 py-1.5 rounded-lg bg-nx-primary text-white text-[12px] font-semibold flex items-center gap-1.5"><Save size={13} />Save version</button>
            </div>
            <div className="flex flex-col gap-1.5 max-h-[210px] overflow-y-auto pr-1">
              {[...(character.versions || [])].reverse().map(v => (
                <div key={v.id} className="flex items-center gap-2 rounded-lg border border-nx-border bg-nx-panel2 px-2.5 py-1.5">
                  <div className="flex-1 min-w-0">
                    <div className="text-[12px] truncate">{v.note}</div>
                    <div className="text-[10.5px] text-nx-muted">{new Date(v.at).toLocaleString()} · palette {v.snapshot.colorPalette.length} colours · views {[v.snapshot.views.front, v.snapshot.views.side, v.snapshot.views.back, v.snapshot.views.threeQuarter].filter(Boolean).length}/4</div>
                  </div>
                  <button onClick={() => { if (window.confirm(`Restore "${character.name}" to this version? Your current state is kept in history as a new entry.`)) restoreCharacterVersion(character.id, v.id); }}
                    className="px-2 py-1 rounded bg-nx-panel3 text-[11px] shrink-0">Restore</button>
                </div>
              ))}
              {(character.versions || []).length === 0 && <p className="text-[11.5px] text-nx-muted">No versions yet — save one to snapshot the current appearance.</p>}
            </div>
          </Section>
        </div>
      </div>

      <ChromaKeyTool character={character} />
    </div>
  );
}

/* ---------------- Studio shell: library + editor ---------------- */
export default function CharacterStudio() {
  const { project, addCharacter, addCharacterToTimeline, duplicateCharacter, deleteCharacter } = useStore();
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const characters = useMemo(() => project.characters.map(normalizeCharacter), [project.characters]);
  const filtered = searchCharacters(characters, query);
  const selected = characters.find(c => c.id === selectedId) || filtered[0] || characters[0] || null;

  return (
    <div className="flex-1 overflow-y-auto" data-testid="char-studio">
      <div className="p-5 flex flex-col gap-4 max-w-[1440px] mx-auto w-full">
        <div className="flex items-center gap-3 flex-wrap">
          <div>
            <h1 className="text-xl font-bold">Character Studio</h1>
            <p className="text-nx-muted text-[12.5px] mt-0.5">Persistent character identities for this project — profiles, turnaround views, palettes, expressions, poses and version history, all saved inside the .nxcs project file.</p>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <label className="flex items-center gap-1.5 bg-nx-panel2 border border-nx-border rounded-lg px-2 py-1.5">
              <Search size={14} className="text-nx-muted" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search characters…" data-testid="char-search"
                className="bg-transparent outline-none text-[12.5px] w-[170px]" />
            </label>
            <button onClick={() => { const id = addCharacter(); setSelectedId(id); }} data-testid="char-new"
              className="px-3.5 py-2 rounded-lg text-white text-[12.5px] font-semibold flex items-center gap-1.5 shadow-[0_4px_16px_rgba(124,58,237,.45)]"
              style={{ background: 'linear-gradient(135deg,#7C3AED,#4C1D95)' }}>
              <Plus size={14} />New Character
            </button>
          </div>
        </div>

        {/* Library grid */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2.5" data-testid="char-library">
          {filtered.map(c => {
            const pid = characterPrimaryAssetId(c);
            const a = project.assets.find(x => x.id === pid);
            const active = selected?.id === c.id;
            return (
              <div key={c.id} onClick={() => setSelectedId(c.id)}
                onMouseDown={e => {
                  // Phase 11: drag a character card straight onto the
                  // timeline — the drag switches to the Editor view so
                  // the tracks appear under the continuing gesture.
                  if ((e.target as HTMLElement).closest('button')) return;
                  startPointerDrag(e, {
                    label: c.name, thumbUrl: a ? thumbUrl(a) : null,
                    onDragStart: () => useStore.getState().setView('editor'),
                    onTimelineDrop: t => useStore.getState().addCharacterToTimelineAt(c.id, t.trackId, t.time),
                  });
                }}
                title={`${c.name} — click to edit, or drag onto the timeline's Character track`}
                className={`nx-panel p-2.5 cursor-pointer transition ${active ? 'ring-2 ring-[#7C3AED] shadow-[0_6px_22px_rgba(124,58,237,.4)]' : 'hover:border-nx-primary'}`}>
                <div className="h-[104px] rounded-lg overflow-hidden bg-[#232A5E] flex items-center justify-center mb-2" style={c.cutoutAssetId ? CHECKER : undefined}>
                  {a && thumbUrl(a) ? <img src={thumbUrl(a)!} alt={c.name} className="w-full h-full object-cover" draggable={false} /> : <User size={30} className="text-nx-muted" />}
                </div>
                <div className="font-semibold text-[13px] truncate">{c.name}</div>
                <div className="text-[10.5px] text-nx-muted truncate">{c.clothing || c.description || 'No description yet'}</div>
                <div className="flex gap-1 mt-1.5 flex-wrap">
                  {(c.colorPalette || []).slice(0, 5).map((col, i) => (
                    <span key={i} className="w-[13px] h-[13px] rounded border border-white/25" style={{ background: col }} />
                  ))}
                  {(c.expressions || []).slice(0, 2).map(ex => (
                    <span key={ex} className="text-[9.5px] px-1.5 py-0.5 rounded bg-nx-panel3 text-nx-muted">{ex}</span>
                  ))}
                </div>
                <div className="flex gap-1 mt-2">
                  <button onClick={e => { e.stopPropagation(); setSelectedId(c.id); }} className="flex-1 px-2 py-1 rounded bg-nx-panel3 text-[11px]">Edit</button>
                  <button onClick={e => { e.stopPropagation(); addCharacterToTimeline(c.id); }} title="Add to Timeline" className="px-2 py-1 rounded bg-nx-primary text-white text-[11px] flex items-center gap-1"><Rocket size={11} />Timeline</button>
                  <button onClick={e => { e.stopPropagation(); duplicateCharacter(c.id); }} title="Duplicate" className="px-2 py-1 rounded bg-nx-panel3 text-[11px]"><Copy size={11} /></button>
                  <button onClick={e => { e.stopPropagation(); if (window.confirm(`Delete character "${c.name}"?`)) deleteCharacter(c.id); }} title="Delete" className="px-2 py-1 rounded bg-red-900/50 text-red-200 text-[11px]"><Trash2 size={11} /></button>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && (
            <p className="text-nx-muted text-[12.5px] col-span-full py-6 text-center">
              {characters.length === 0 ? 'No characters yet — create your first one with “New Character”.' : 'No characters match your search.'}
            </p>
          )}
        </div>

        {selected ? <CharacterEditor key={selected.id} character={selected} />
          : null}
      </div>
    </div>
  );
}
