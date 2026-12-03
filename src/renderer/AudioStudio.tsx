import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useStore } from './store';
import { bridge } from './bridge';
import { pathToFileUrl } from '@shared/fileUrl';
import { computePeaks, normalizePeaks } from '@shared/audio';
import { isTtsConfigured, ttsMissingConfig } from '@shared/tts';
import type { Asset, Clip, TtsSettings } from '@shared/types';
import { Music, Sparkles, Volume2, AlertTriangle, Check } from './icons';

/**
 * Phase 8 — Audio Studio.
 *
 * - RECORDING: real microphone capture via getUserMedia + MediaRecorder.
 *   Stopping saves the take through the bridge as a real, probed media
 *   asset (desktop: a file in the app's recordings folder; web shim: a
 *   blob asset). Permission denial and missing devices surface as clear
 *   messages — nothing is faked.
 * - MIXING: every audio-track clip gets volume / fade-in / fade-out /
 *   pan controls (stored on the clip; the timeline preview applies
 *   volume × master × fade gain, and the export graph applies the same
 *   numbers via volume/afade/stereotools + amix). The AUDITION player
 *   routes the clip through a real WebAudio chain
 *   (MediaElementSource → GainNode with the fade ramps automated →
 *   StereoPannerNode) so pan and fades are audible before export.
 * - WAVEFORMS: computed from the decoded audio (decodeAudioData →
 *   shared/audio computePeaks) and cached per asset. If an asset cannot
 *   be decoded in this environment the card says so — no fake waveform.
 * - TTS: a user-configured OpenAI-compatible /audio/speech provider.
 *   Until base URL + key + model + voice are all set, generation is
 *   blocked with the exact list of what's missing. No local voice is
 *   ever synthesised or pretended.
 */

function assetUrl(asset: Asset): string {
  return pathToFileUrl(asset.sourcePath);
}

/* ---------------- waveform peaks (real decode, cached) ---------------- */
const peaksCache = new Map<string, number[] | null>();
let sharedCtx: AudioContext | null = null;

function usePeaks(asset: Asset | undefined): { peaks: number[] | null; failed: boolean } {
  const [state, setState] = useState<{ peaks: number[] | null; failed: boolean }>({ peaks: null, failed: false });
  const id = asset?.id;
  const src = asset?.sourcePath;
  useEffect(() => {
    if (!asset || !src) { setState({ peaks: null, failed: false }); return; }
    const key = `${id}|${src}`;
    if (peaksCache.has(key)) {
      const p = peaksCache.get(key);
      setState(p ? { peaks: p, failed: false } : { peaks: null, failed: true });
      return;
    }
    let alive = true;
    (async () => {
      try {
        const res = await fetch(assetUrl(asset));
        if (!res.ok) throw new Error(`fetch ${res.status}`);
        const buf = await res.arrayBuffer();
        sharedCtx = sharedCtx || new AudioContext();
        const decoded = await sharedCtx.decodeAudioData(buf);
        const channels: Float32Array[] = [];
        for (let ch = 0; ch < decoded.numberOfChannels; ch++) channels.push(decoded.getChannelData(ch));
        const peaks = normalizePeaks(computePeaks(channels, 140));
        peaksCache.set(key, peaks);
        if (alive) setState({ peaks, failed: false });
      } catch {
        peaksCache.set(key, null);
        if (alive) setState({ peaks: null, failed: true });
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, src]);
  return state;
}

function Waveform({ asset, height = 44 }: { asset: Asset | undefined; height?: number }) {
  const { peaks, failed } = usePeaks(asset);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks) return;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth * dpr, h = canvas.clientHeight * dpr;
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#16B9FE';
    const bw = w / peaks.length;
    peaks.forEach((p, i) => {
      const bh = Math.max(1.5 * dpr, p * (h - 2 * dpr));
      ctx.fillRect(i * bw + bw * 0.2, (h - bh) / 2, Math.max(1, bw * 0.6), bh);
    });
  }, [peaks]);
  if (!asset) return <div className="text-[11px] text-nx-muted">No asset linked to this clip.</div>;
  if (failed) return <div className="text-[11px] text-nx-muted leading-relaxed">Waveform unavailable — this asset could not be decoded here (mixing still works; export is unaffected).</div>;
  if (!peaks) return <div className="text-[11px] text-nx-muted">Decoding waveform…</div>;
  return <canvas ref={canvasRef} data-waveform={asset.id} className="w-full rounded bg-[#0E1B45]" style={{ height }} aria-label={`Waveform of ${asset.name}`} />;
}

/* ---------------- sliders ---------------- */
function MixSlider({ label, value, min, max, step, onChange }: { label: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void }) {
  return (
    <label className="flex items-center gap-2 text-[11.5px] text-nx-muted flex-1 min-w-[150px]">
      <span className="w-[64px] shrink-0">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={e => onChange(parseFloat(e.target.value))} className="flex-1 accent-[#16B9FE] min-w-0" />
      <span className="w-[38px] text-right tabular-nums text-white">{Number(value.toFixed(2))}</span>
    </label>
  );
}

/* ---------------- audition (WebAudio: gain ramps + pan) ---------------- */
function useAudition() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const graphRef = useRef<{ ctx: AudioContext; gain: GainNode; pan: StereoPannerNode } | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [fallbackNote, setFallbackNote] = useState<string | null>(null);

  const stop = useCallback(() => {
    const a = audioRef.current;
    if (a) { a.pause(); a.currentTime = 0; }
    setPlayingId(null);
  }, []);

  const play = useCallback((clip: Clip, asset: Asset) => {
    stop();
    setFallbackNote(null);
    let a = audioRef.current;
    if (!a) { a = new Audio(); audioRef.current = a; }
    a.src = assetUrl(asset);
    a.crossOrigin = 'anonymous';
    const dur = Math.max(0.1, clip.duration); // audition plays the clip's source segment at natural rate
    const vol = Math.min(1, Math.max(0, clip.properties.volume));
    const fi = Math.max(0, clip.properties.fadeIn || 0);
    const fo = Math.max(0, clip.properties.fadeOut || 0);
    try {
      if (!graphRef.current) {
        const ctx = new AudioContext();
        const srcNode = ctx.createMediaElementSource(a);
        const gain = ctx.createGain();
        const pan = ctx.createStereoPanner();
        srcNode.connect(gain); gain.connect(pan); pan.connect(ctx.destination);
        graphRef.current = { ctx, gain, pan };
      }
      const { ctx, gain, pan } = graphRef.current;
      void ctx.resume();
      pan.pan.value = Math.min(1, Math.max(-1, clip.properties.pan || 0));
      const t0 = ctx.currentTime + 0.05;
      gain.gain.cancelScheduledValues(t0);
      gain.gain.setValueAtTime(vol * (fi > 0 ? 0 : 1), t0);
      if (fi > 0) gain.gain.linearRampToValueAtTime(vol, t0 + Math.min(fi, dur));
      if (fo > 0) {
        gain.gain.setValueAtTime(vol, t0 + Math.max(0, dur - fo));
        gain.gain.linearRampToValueAtTime(0, t0 + dur);
      }
    } catch {
      // WebAudio routing unavailable for this source (e.g. a CORS-opaque
      // file) — fall back to plain element playback with volume only.
      a.volume = vol;
      setFallbackNote('Audition fallback: this source cannot be routed through WebAudio here, so pan/fades are not auditioned — they still render exactly in the export.');
    }
    a.currentTime = clip.in;
    void a.play().catch(() => setFallbackNote('Audition could not start playback for this asset.'));
    setPlayingId(clip.id);
    setTimeout(() => setPlayingId(cur => (cur === clip.id ? null : cur)), (dur + 0.3) * 1000);
  }, [stop]);

  useEffect(() => () => { audioRef.current?.pause(); }, []);
  return { play, stop, playingId, fallbackNote };
}

/* ---------------- main view ---------------- */
export default function AudioStudio() {
  const { project, addAssets, addClipFromAsset, updateClipProps, setProjectSettings, setNotice, setView } = useStore();
  const audioClips = project.clips.filter(c => c.type === 'audio');
  const audioAssets = project.assets.filter(a => a.kind === 'audio');
  const master = project.settings.masterVolume ?? 1;
  const audition = useAudition();

  /* recording */
  const [recState, setRecState] = useState<'idle' | 'recording' | 'saving'>('idle');
  const [recError, setRecError] = useState<string | null>(null);
  const [recName, setRecName] = useState('Narration take');
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);

  const startRecording = async () => {
    setRecError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('Microphone capture is not available in this environment (getUserMedia missing).');
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      chunksRef.current = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = e => { if (e.data.size) chunksRef.current.push(e.data); };
      rec.onstop = async () => {
        streamRef.current?.getTracks().forEach(t => t.stop());
        streamRef.current = null;
        const blob = new Blob(chunksRef.current, { type: rec.mimeType || 'audio/webm' });
        setRecState('saving');
        const r = await bridge().mediaSaveRecording(recName.trim() || 'Recording', blob);
        setRecState('idle');
        if (r.ok && r.asset) { addAssets([r.asset]); setNotice(`Recording saved as asset "${r.asset.name}" — click it in the list below to add it to the timeline.`); }
        else setRecError(r.message || 'Could not save the recording.');
      };
      recorderRef.current = rec;
      rec.start();
      setRecState('recording');
    } catch (e) {
      const err = e as Error;
      setRecError(err.name === 'NotAllowedError'
        ? 'Microphone permission was denied. Allow microphone access for NX Cartoon Studio in your system/browser settings, then try again.'
        : err.name === 'NotFoundError'
          ? 'No microphone was found on this device. Connect a microphone and try again.'
          : `Recording could not start: ${err.message}`);
      setRecState('idle');
    }
  };
  const stopRecording = () => { recorderRef.current?.stop(); };

  /* TTS */
  const [tts, setTts] = useState<TtsSettings | null>(null);
  const [ttsKey, setTtsKey] = useState('');
  const [ttsText, setTtsText] = useState('');
  const [ttsBusy, setTtsBusy] = useState(false);
  const [ttsResult, setTtsResult] = useState<string | null>(null);
  useEffect(() => { void bridge().ttsGetSettings().then(setTts); }, []);
  const ttsConfigured = tts ? isTtsConfigured(tts) : false;
  const saveTts = async () => {
    if (!tts) return;
    const next = await bridge().ttsSaveSettings({ baseUrl: tts.baseUrl, model: tts.model, voice: tts.voice, format: tts.format }, ttsKey || undefined);
    setTts(next); setTtsKey('');
    setNotice('TTS provider settings saved (key stored encrypted, never in project files).');
  };
  const generateTts = async () => {
    setTtsBusy(true); setTtsResult(null);
    const r = await bridge().ttsGenerate(ttsText);
    setTtsBusy(false);
    if (r.ok && r.asset) { addAssets([r.asset]); setTtsResult(`Narration generated and saved as asset "${r.asset.name}" (${r.asset.duration ? r.asset.duration.toFixed(1) + 's' : 'duration unknown'}). Add it to the timeline from the list below, or place it in the Documentary workspace.`); }
    else setTtsResult(`Error: ${r.message || 'Generation failed'}`);
  };

  return (
    <div className="flex-1 overflow-y-auto p-6" data-testid="audio-studio">
      <h1 className="text-xl font-bold flex items-center gap-2"><Music size={22} /> Audio Studio</h1>
      <p className="text-nx-muted text-[12.5px] mt-1 max-w-[860px] leading-relaxed">Record narration, mix every audio clip (volume, fades, pan, master) with real decoded waveforms, and generate narration with your own TTS provider. Everything set here is what the export renders.</p>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 mt-4 items-start max-w-[1240px]">
        {/* -------- Recording -------- */}
        <section className="nx-panel p-4 flex flex-col gap-3">
          <h2 className="font-semibold text-[14px]">Record narration</h2>
          <label className="text-[12px] text-nx-muted">Take name
            <input value={recName} onChange={e => setRecName(e.target.value)} className="nx-field rounded-lg px-2.5 py-[7px] text-[12.5px] w-full mt-1" /></label>
          <div className="flex items-center gap-2">
            {recState !== 'recording'
              ? <button onClick={() => void startRecording()} disabled={recState === 'saving'} className="nx-btn-primary px-4 py-2 rounded-lg text-white text-[13px] font-semibold flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-full bg-red-400 inline-block" />{recState === 'saving' ? 'Saving…' : 'Start recording'}</button>
              : <button onClick={stopRecording} className="px-4 py-2 rounded-lg bg-red-600 text-white text-[13px] font-semibold flex items-center gap-2"><span className="w-2.5 h-2.5 rounded-sm bg-white inline-block animate-pulse" />Stop & save take</button>}
            {recState === 'recording' && <span className="text-[12px] text-red-300">Recording from your microphone…</span>}
          </div>
          {recError && <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-[12px] leading-relaxed flex gap-2"><AlertTriangle size={14} className="shrink-0 mt-px" />{recError}</div>}
          <p className="text-[11.5px] text-nx-muted leading-relaxed">The take is saved as a real media asset (probed for duration) and appears in the asset list below and in the Media Library — add it to the timeline like any other audio.</p>
        </section>

        {/* -------- TTS provider -------- */}
        <section className="nx-panel p-4 flex flex-col gap-2.5">
          <h2 className="font-semibold text-[14px] flex items-center gap-1.5"><Sparkles size={16} /> Narration TTS (your provider)</h2>
          {!tts && <p className="text-[12px] text-nx-muted">Loading provider settings…</p>}
          {tts && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="text-[11.5px] text-nx-muted">Base URL
                  <input value={tts.baseUrl} onChange={e => setTts({ ...tts, baseUrl: e.target.value })} placeholder="https://api.openai.com/v1" className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5" /></label>
                <label className="text-[11.5px] text-nx-muted">API key {tts.hasKey && <span className="text-green-400">(saved securely)</span>}
                  <input type="password" value={ttsKey} onChange={e => setTtsKey(e.target.value)} placeholder={tts.hasKey ? '•••••••• (enter to replace)' : 'sk-…'} className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5" autoComplete="off" /></label>
                <label className="text-[11.5px] text-nx-muted">Model
                  <input value={tts.model} onChange={e => setTts({ ...tts, model: e.target.value })} placeholder="gpt-4o-mini-tts / tts-1 / …" className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5" /></label>
                <label className="text-[11.5px] text-nx-muted">Voice
                  <input value={tts.voice} onChange={e => setTts({ ...tts, voice: e.target.value })} placeholder="alloy / nova / …" className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5" /></label>
                <label className="text-[11.5px] text-nx-muted">Format
                  <select value={tts.format} onChange={e => setTts({ ...tts, format: e.target.value })} className="nx-field rounded-lg px-2 py-[6px] text-[12px] w-full mt-0.5">
                    {['wav', 'mp3', 'opus'].map(f => <option key={f} value={f}>{f}</option>)}
                  </select></label>
                <div className="flex items-end"><button onClick={() => void saveTts()} className="px-3 py-[7px] rounded-lg bg-nx-panel3 text-[12.5px] hover:bg-[#2C3570] w-full">Save provider settings</button></div>
              </div>
              {!ttsConfigured && (
                <div className="rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-2.5 text-[12px] leading-relaxed">
                  <span className="flex items-center gap-1 font-medium text-yellow-300"><AlertTriangle size={13} /> TTS is not configured — generation is blocked, nothing is faked.</span>
                  <p className="text-nx-muted mt-1">Missing: {ttsMissingConfig(tts).join(', ')}. Point the base URL at any OpenAI-compatible speech endpoint (it will receive POST /audio/speech with model, voice, input, response_format), save, then generate.</p>
                </div>
              )}
              <label className="text-[11.5px] text-nx-muted">Narration text
                <textarea value={ttsText} onChange={e => setTtsText(e.target.value)} rows={3} placeholder="Type the line to narrate…" className="nx-field rounded-lg p-2 text-[12.5px] resize-none w-full mt-0.5" /></label>
              <button onClick={() => void generateTts()} disabled={!ttsConfigured || ttsBusy || !ttsText.trim()} className="nx-btn-primary py-2 rounded-lg text-white text-[13px] font-semibold disabled:opacity-50 flex items-center justify-center gap-1.5">
                <Sparkles size={14} />{ttsBusy ? 'Generating…' : 'Generate narration'}
              </button>
              {ttsResult && <div className={`rounded-lg border p-2.5 text-[12px] leading-relaxed ${ttsResult.startsWith('Error') ? 'border-red-500/40 bg-red-500/10' : 'border-green-500/40 bg-green-500/10'}`}>{ttsResult}</div>}
            </>
          )}
        </section>
      </div>

      {/* -------- Mixer -------- */}
      <section className="nx-panel p-4 mt-4 max-w-[1240px] flex flex-col gap-3">
        <div className="flex items-center gap-3 flex-wrap">
          <h2 className="font-semibold text-[14px] flex items-center gap-1.5"><Volume2 size={16} /> Mixer</h2>
          <div className="flex items-center gap-2 flex-1 min-w-[240px] max-w-[420px]">
            <span className="text-[11.5px] text-nx-muted shrink-0">Master volume</span>
            <input type="range" min={0} max={1.5} step={0.01} value={master} onChange={e => setProjectSettings({ settings: { ...project.settings, masterVolume: parseFloat(e.target.value) } })} className="flex-1 accent-[#16B9FE]" />
            <span className="text-[12px] tabular-nums w-[36px] text-right">{master.toFixed(2)}</span>
          </div>
          <span className="text-[11.5px] text-nx-muted">Master applies in the preview and as the export's final gain stage.</span>
        </div>
        {audition.fallbackNote && <p className="text-[11.5px] text-yellow-300 leading-relaxed">{audition.fallbackNote}</p>}
        {audioClips.length === 0 && <p className="text-[12.5px] text-nx-muted leading-relaxed">No audio clips on the timeline yet. Record a take above, generate narration, or add an audio asset below — then mix it here.</p>}
        <div className="flex flex-col gap-3">
          {audioClips.map(clip => {
            const asset = project.assets.find(a => a.id === clip.assetId);
            const isPlaying = audition.playingId === clip.id;
            return (
              <div key={clip.id} className="rounded-xl border border-nx-border bg-nx-panel2 p-3 flex flex-col gap-2" data-testid="mixer-clip">
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-[12.5px] truncate flex-1">{clip.name} <span className="text-nx-muted font-normal">· {clip.start.toFixed(1)}s → {(clip.start + clip.duration).toFixed(1)}s{asset ? ` · ${asset.name}` : ''}</span></span>
                  {asset && (isPlaying
                    ? <button onClick={audition.stop} className="px-2.5 py-1 rounded-md bg-red-600 text-white text-[11.5px] font-semibold">Stop</button>
                    : <button onClick={() => audition.play(clip, asset)} className="px-2.5 py-1 rounded-md bg-nx-primary text-white text-[11.5px] font-semibold" title="Audition with volume, fades and pan applied (WebAudio)">Audition</button>)}
                </div>
                <Waveform asset={asset} />
                <div className="flex flex-wrap gap-x-4 gap-y-1.5">
                  <MixSlider label="Volume" value={clip.properties.volume} min={0} max={1.5} step={0.01} onChange={n => updateClipProps(clip.id, { volume: n })} />
                  <MixSlider label="Fade in (s)" value={clip.properties.fadeIn || 0} min={0} max={Math.max(0.1, clip.duration)} step={0.1} onChange={n => updateClipProps(clip.id, { fadeIn: n })} />
                  <MixSlider label="Fade out (s)" value={clip.properties.fadeOut || 0} min={0} max={Math.max(0.1, clip.duration)} step={0.1} onChange={n => updateClipProps(clip.id, { fadeOut: n })} />
                  <MixSlider label="Pan L–R" value={clip.properties.pan || 0} min={-1} max={1} step={0.05} onChange={n => updateClipProps(clip.id, { pan: n })} />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* -------- Audio assets -------- */}
      <section className="nx-panel p-4 mt-4 max-w-[1240px]">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <h2 className="font-semibold text-[14px]">Audio assets in this project</h2>
          <button onClick={async () => {
            const r = await bridge().mediaPick();
            const audio = (r.assets || []).filter(a => a.kind === 'audio');
            if (audio.length) { addAssets(audio); setNotice(`Imported ${audio.length} audio asset(s) into the project.`); }
            else if (r.assets && r.assets.length) setNotice('That pick contained no audio files — nothing was imported.');
          }} className="px-3 py-1.5 rounded-lg bg-nx-panel3 text-[12px] hover:bg-[#2C3570]">Import audio</button>
        </div>
        {audioAssets.length === 0 && <p className="text-[12.5px] text-nx-muted mt-1.5">None yet — recordings and generated narration land here, or import an audio file.</p>}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-2 mt-2.5">
          {audioAssets.map(a => (
            <button key={a.id} onClick={() => { addClipFromAsset(a); setNotice(`"${a.name}" added to the timeline — mix it above.`); }} className="nx-field rounded-[10px] p-2.5 text-left hover:border-nx-primary transition-colors" title={`${a.name} — click to add to the timeline`}>
              <span className="flex items-center gap-1.5 text-[12px] font-medium truncate"><Music size={14} className="text-nx-cyan shrink-0" />{a.name}</span>
              <span className="block text-[10.5px] text-nx-muted mt-0.5">{a.duration ? `${a.duration.toFixed(1)}s` : 'duration unknown'} · click to add to timeline</span>
            </button>
          ))}
        </div>
        <button onClick={() => setView('editor')} className="mt-3 text-[12px] underline text-nx-muted hover:text-white flex items-center gap-1"><Check size={12} /> Open the editor</button>
      </section>
    </div>
  );
}
