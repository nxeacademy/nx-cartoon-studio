import { useEffect, useRef, useState } from 'react';
import type { PropertyTrack } from '../types';
import { generateBlinkTracks } from '../blink';
import { generateLipSync, type LipSyncResult } from '../lipsync/generate';
import { VISEMES, type VisemeId } from '../lipsync/visemes';

/**
 * Phase 11: LIVE mouth preview — plays the generated viseme timeline in a
 * loop so the user SEES the mouth moving before/after applying. v1.0.0's
 * panel only listed keyframe counts; the apply was a silent no-op on the
 * actual character. This preview uses the same viseme-at-time rule as the
 * character overlay (last entry at or before t).
 */
export function LiveMouthPreview({ result }: { result: LipSyncResult }) {
  const [t, setT] = useState(0);
  const rafRef = useRef(0);
  useEffect(() => {
    const started = performance.now();
    const loop = (now: number) => {
      setT(((now - started) / 1000) % Math.max(0.1, result.duration));
      rafRef.current = requestAnimationFrame(loop);
    };
    rafRef.current = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafRef.current);
  }, [result]);
  let current: VisemeId | 'pause' = 'rest';
  for (const v of result.visemeTimeline) {
    if (v.time <= t) current = v.viseme;
    else break;
  }
  return (
    <div data-testid="lipsync-live-preview" style={{ marginTop: 10, display: 'flex', gap: 12, alignItems: 'center', background: '#10122B', border: '1px solid #2B2F5C', borderRadius: 10, padding: '10px 12px' }}>
      <div style={{ background: 'radial-gradient(circle at 50% 38%, #2A2160, #141736)', borderRadius: 10, padding: '8px 14px' }}>
        <MouthGlyph viseme={current} size={92} />
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 12.5, fontWeight: 700 }}>Live mouth preview — {current === 'pause' ? 'pause (mouth closed)' : `viseme ${current}`}</div>
        <div style={{ fontSize: 11.5, opacity: 0.85, marginTop: 3, lineHeight: 1.45 }}>
          This is exactly what plays on the character's face in the preview and in exports. If the mouth sits in the wrong place, adjust it under <b>Face anchors</b> for the clip.
        </div>
        <div style={{ height: 5, borderRadius: 3, background: '#23265A', marginTop: 8, overflow: 'hidden' }}>
          <div style={{ height: '100%', width: `${(t / Math.max(0.1, result.duration)) * 100}%`, background: 'linear-gradient(90deg,#7C3AED,#38BDF8)' }} />
        </div>
      </div>
    </div>
  );
}

/** Tiny mouth glyph drawn from a viseme's shape values (open/width/round). */
export function MouthGlyph({ viseme, size = 30 }: { viseme: VisemeId | 'pause'; size?: number }) {
  if (viseme === 'pause') {
    return (
      <svg width={size} height={size * 0.62} viewBox="0 0 30 19" aria-label="pause">
        <rect x="6" y="4" width="3.4" height="11" rx="1" fill="#5B6088" />
        <rect x="20" y="4" width="3.4" height="11" rx="1" fill="#5B6088" />
      </svg>
    );
  }
  const s = VISEMES[viseme];
  const rx = Math.max(1.6, (2.2 + s.width * 5.2) * (1 - s.round * 0.35));
  const ry = Math.max(0.5, 0.7 + s.open * 6.4);
  return (
    <svg width={size} height={size * 0.62} viewBox="0 0 30 19" aria-label={`viseme ${viseme}`}>
      <ellipse cx="15" cy="9.5" rx={rx} ry={ry} fill="#8E2434" stroke="#E8A0AC" strokeWidth="0.8" />
      {s.open > 0.55 && <ellipse cx="15" cy={9.5 + ry * 0.35} rx={rx * 0.45} ry={ry * 0.38} fill="#5E1220" />}
    </svg>
  );
}

/**
 * Viseme track preview: every generated unit as a mouth-shape chip laid
 * out along the dialogue's timeline, proportional to its timestamp —
 * the per-clip mouth track the generator will write as keyframes.
 */
export function VisemeTrackStrip({ result }: { result: LipSyncResult }) {
  return (
    <div data-testid="viseme-track" style={{ marginTop: 10 }}>
      <div style={{ fontSize: 11.5, opacity: 0.85, marginBottom: 5 }}>
        Viseme track — {result.visemeTimeline.length} shapes over {result.duration.toFixed(1)}s
        {result.dictionaryWords.length > 0 && <> · dictionary: {result.dictionaryWords.join(', ')}</>}
      </div>
      <div style={{ display: 'flex', gap: 3, overflowX: 'auto', paddingBottom: 4 }}>
        {result.visemeTimeline.map((v, i) => (
          <div key={i} title={`${v.viseme} @ ${v.time.toFixed(2)}s — “${v.source}”`}
            style={{
              flex: '0 0 auto', width: 44, textAlign: 'center', padding: '4px 2px 3px',
              background: v.viseme === 'pause' ? '#10122B' : '#1B1E42',
              border: '1px solid #2B2F5C', borderRadius: 7,
            }}>
            <MouthGlyph viseme={v.viseme} />
            <div style={{ fontSize: 9.5, lineHeight: 1.25, color: v.viseme === 'pause' ? '#7C81B3' : '#C9CCF5' }}>
              {v.viseme === 'pause' ? 'pause' : v.viseme}
            </div>
            <div style={{ fontSize: 8.5, color: '#7C81B3', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{v.source || '·'}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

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
        <>
          <div style={{ fontSize: 12, marginTop: 10, opacity: 0.9 }}>
            {last.units.length} units → {last.visemeTimeline.length} mouth shapes on the clip's facial channel (pose keyframes are never touched by lip-sync).
            {last.dictionaryWords.length > 0 && <> {last.dictionaryWords.length} word(s) matched the pronunciation dictionary.</>}
          </div>
          <LiveMouthPreview result={last} />
          <VisemeTrackStrip result={last} />
        </>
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
      {count !== null && <div style={{ fontSize: 12, marginTop: 8 }}>{count} blinks generated as editable eyelid keyframes — press Play in the preview and watch the eyelids close on the character's face.</div>}
    </div>
  );
}
