import { useState } from 'react';
import type { PropertyTrack } from '../types';
import { generateBlinkTracks } from '../blink';
import { generateLipSync, type LipSyncResult } from '../lipsync/generate';

const panelStyle: React.CSSProperties = {
  background: '#141736', border: '1px solid #2b2f5c', borderRadius: 12,
  padding: 14, color: '#e7e9ff', fontFamily: 'Inter, sans-serif',
};
const inputStyle: React.CSSProperties = {
  width: '100%', padding: '8px 10px', borderRadius: 8, background: '#171a3d',
  border: '1px solid #2b2f5c', color: '#e7e9ff', boxSizing: 'border-box',
};
const btnStyle: React.CSSProperties = {
  padding: '8px 14px', borderRadius: 8, background: '#7c3aed', color: '#fff',
  border: 'none', cursor: 'pointer', fontWeight: 600,
};

export interface LipSyncPanelProps {
  /** Receives the generated editable keyframe tracks + full result. */
  onGenerate: (tracks: PropertyTrack[], result: LipSyncResult) => void;
  defaultDuration?: number;
}

/** Dialogue → lip-sync generator panel (English + Bangla). */
export function LipSyncPanel({ onGenerate, defaultDuration = 3 }: LipSyncPanelProps) {
  const [text, setText] = useState('আমি আজ খুব খুশি! Hello my friend.');
  const [duration, setDuration] = useState(defaultDuration);
  const [last, setLast] = useState<LipSyncResult | null>(null);

  const run = () => {
    const result = generateLipSync(text, duration);
    setLast(result);
    onGenerate(result.tracks, result);
  };

  return (
    <div style={panelStyle}>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>Lip-Sync from dialogue</div>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={3}
        placeholder="Type dialogue — English or বাংলা…" style={{ ...inputStyle, resize: 'vertical' }} />
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 8 }}>
        <label style={{ fontSize: 12 }}>Duration (s)
          <input type="number" min={0.5} step={0.5} value={duration}
            onChange={(e) => setDuration(parseFloat(e.target.value) || 1)}
            style={{ ...inputStyle, width: 80, marginLeft: 6 }} />
        </label>
        <button onClick={run} style={btnStyle}>Generate lip-sync</button>
      </div>
      {last && (
        <div style={{ fontSize: 12, marginTop: 10, opacity: 0.9 }}>
          {last.units.length} units → {last.tracks.reduce((n, t) => n + t.keyframes.length, 0)} editable keyframes.
          Visemes: {last.visemeTimeline.map((v) => v.viseme).join(' · ')}
        </div>
      )}
    </div>
  );
}

export interface BlinkPanelProps {
  onGenerate: (tracks: PropertyTrack[]) => void;
  defaultDuration?: number;
}

/** Automatic blink-track generator panel. */
export function BlinkPanel({ onGenerate, defaultDuration = 10 }: BlinkPanelProps) {
  const [duration, setDuration] = useState(defaultDuration);
  const [interval, setIntervalSec] = useState(3.4);
  const [randomness, setRandomness] = useState(0.3);
  const [count, setCount] = useState<number | null>(null);

  const run = () => {
    const tracks = generateBlinkTracks({ duration, interval, randomness });
    const blinks = Math.max(0, (tracks[0].keyframes.length - 2) / 3);
    setCount(blinks);
    onGenerate(tracks);
  };

  return (
    <div style={panelStyle}>
      <div style={{ fontWeight: 700, marginBottom: 8 }}>Auto eye-blink</div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <label style={{ fontSize: 12 }}>Span (s)
          <input type="number" min={1} value={duration}
            onChange={(e) => setDuration(parseFloat(e.target.value) || 1)}
            style={{ ...inputStyle, width: 70, marginLeft: 6 }} />
        </label>
        <label style={{ fontSize: 12 }}>Every (s)
          <input type="number" min={0.8} step={0.2} value={interval}
            onChange={(e) => setIntervalSec(parseFloat(e.target.value) || 3.4)}
            style={{ ...inputStyle, width: 70, marginLeft: 6 }} />
        </label>
        <label style={{ fontSize: 12 }}>Randomness {randomness.toFixed(1)}
          <input type="range" min={0} max={1} step={0.1} value={randomness}
            onChange={(e) => setRandomness(parseFloat(e.target.value))}
            style={{ marginLeft: 6 }} />
        </label>
        <button onClick={run} style={btnStyle}>Generate blinks</button>
      </div>
      {count !== null && <div style={{ fontSize: 12, marginTop: 8 }}>{count} blinks generated as editable eyelid keyframes.</div>}
    </div>
  );
}
