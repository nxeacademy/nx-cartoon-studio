import { useEffect, useMemo, useRef, useState } from 'react';
import type { AnimationPreset, Pose, PresetCategory } from '../types';
import { ALL_PRESETS, searchPresets } from '../presets';
import { samplePose } from '../engine';
import { StickFigurePreview } from './StickFigurePreview';

export interface AnimationPresetLibraryProps {
  /** Called when the user applies a preset (e.g. to the selected character clip). */
  onApply?: (preset: AnimationPreset) => void;
  /** Called whenever the previewed pose changes while scrubbing/playing. */
  onPoseChange?: (pose: Pose, preset: AnimationPreset) => void;
}

const CATEGORIES: Array<{ id: PresetCategory | 'all'; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'body', label: 'Body' },
  { id: 'locomotion', label: 'Locomotion' },
  { id: 'gesture', label: 'Gestures' },
  { id: 'head', label: 'Head' },
  { id: 'expression', label: 'Expressions' },
  { id: 'facial', label: 'Facial' },
];

/**
 * Animation section preset browser: search + category filter, a live
 * stick-figure preview with play/scrub, and an Apply button. Applying a
 * preset hands the caller the preset's real editable keyframe data.
 */
export function AnimationPresetLibrary({ onApply, onPoseChange }: AnimationPresetLibraryProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<PresetCategory | 'all'>('all');
  const [selected, setSelected] = useState<AnimationPreset>(ALL_PRESETS[0]);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const rafRef = useRef<number | null>(null);
  const lastRef = useRef<number>(0);

  const presets = useMemo(() => {
    const found = searchPresets(query);
    return category === 'all' ? found : found.filter((p) => p.category === category);
  }, [query, category]);

  const pose = useMemo(() => samplePose(selected, time), [selected, time]);

  useEffect(() => { onPoseChange?.(pose, selected); }, [pose, selected, onPoseChange]);

  useEffect(() => {
    if (!playing) return;
    lastRef.current = performance.now();
    const tick = (now: number) => {
      const dt = (now - lastRef.current) / 1000;
      lastRef.current = now;
      setTime((t) => {
        const next = t + dt;
        if (next > selected.duration) return selected.loop ? 0 : selected.duration;
        return next;
      });
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
    return () => { if (rafRef.current) cancelAnimationFrame(rafRef.current); };
  }, [playing, selected]);

  const select = (p: AnimationPreset) => { setSelected(p); setTime(0); };

  return (
    <div style={{ display: 'flex', gap: 16, color: '#e7e9ff', fontFamily: 'Inter, sans-serif' }}>
      <div style={{ flex: 1, minWidth: 260 }}>
        <input
          value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search animations… (e.g. walk, happy, talk)"
          style={{ width: '100%', padding: '8px 10px', borderRadius: 8, background: '#171a3d', border: '1px solid #2b2f5c', color: '#e7e9ff' }}
        />
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', margin: '10px 0' }}>
          {CATEGORIES.map((c) => (
            <button key={c.id} onClick={() => setCategory(c.id)}
              style={{
                padding: '4px 10px', borderRadius: 999, cursor: 'pointer',
                background: category === c.id ? '#7c3aed' : '#171a3d',
                color: '#fff', border: '1px solid #2b2f5c',
              }}>{c.label}</button>
          ))}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 8, maxHeight: 420, overflowY: 'auto' }}>
          {presets.map((p) => (
            <button key={p.id} onClick={() => select(p)} title={p.description}
              style={{
                textAlign: 'left', padding: '10px', borderRadius: 10, cursor: 'pointer',
                background: selected.id === p.id ? '#2a1b57' : '#141736',
                border: `1px solid ${selected.id === p.id ? '#7c3aed' : '#2b2f5c'}`, color: '#e7e9ff',
              }}>
              <div style={{ fontWeight: 600, fontSize: 13 }}>{p.name}</div>
              <div style={{ fontSize: 11, opacity: 0.7 }}>
                {p.category} · {p.duration}s{p.loop ? ' · loop' : ''}
              </div>
            </button>
          ))}
          {presets.length === 0 && <div style={{ opacity: 0.7, fontSize: 13 }}>No presets match.</div>}
        </div>
      </div>
      <div style={{ width: 240 }}>
        <StickFigurePreview pose={pose} size={220} />
        <div style={{ fontWeight: 600, marginTop: 8 }}>{selected.name}</div>
        <div style={{ fontSize: 12, opacity: 0.75, minHeight: 32 }}>{selected.description}</div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <button onClick={() => setPlaying((p) => !p)}
            style={{ padding: '5px 12px', borderRadius: 8, background: '#7c3aed', color: '#fff', border: 'none', cursor: 'pointer' }}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <span style={{ fontSize: 12 }}>{time.toFixed(2)}s / {selected.duration}s</span>
        </div>
        <input type="range" min={0} max={selected.duration} step={0.01} value={time}
          onChange={(e) => { setPlaying(false); setTime(parseFloat(e.target.value)); }}
          style={{ width: '100%' }} />
        <button onClick={() => onApply?.(selected)}
          style={{ width: '100%', marginTop: 8, padding: '8px 0', borderRadius: 8, background: '#2563eb', color: '#fff', border: 'none', cursor: 'pointer', fontWeight: 600 }}>
          Apply to character track
        </button>
        <div style={{ fontSize: 11, opacity: 0.65, marginTop: 6 }}>
          {selected.tracks.length} keyframe tracks · fully editable after applying
        </div>
      </div>
    </div>
  );
}
