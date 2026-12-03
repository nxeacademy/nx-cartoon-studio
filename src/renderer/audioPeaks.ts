import { useEffect, useState } from 'react';
import { computePeaks, normalizePeaks } from '@shared/audio';

/**
 * Phase 11: REAL waveform thumbnails for audio assets. v1.0.0's media
 * library showed a generic icon for every audio file ("average", in
 * Boss's words); the timeline used a fake seeded squiggle. This decodes
 * the actual audio once (WebAudio decodeAudioData) and caches the peaks
 * per asset id for the session.
 */

const cache = new Map<string, number[] | null>();
const pending = new Map<string, Promise<number[] | null>>();
let ctx: AudioContext | null = null;

async function decodePeaks(url: string): Promise<number[] | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    ctx = ctx || new AudioContext();
    const audio = await ctx.decodeAudioData(buf.slice(0));
    const channels: Float32Array[] = [];
    for (let i = 0; i < audio.numberOfChannels; i++) channels.push(audio.getChannelData(i));
    return normalizePeaks(computePeaks(channels, 56));
  } catch {
    return null;
  }
}

export function loadAudioPeaks(key: string, url: string): Promise<number[] | null> {
  if (cache.has(key)) return Promise.resolve(cache.get(key)!);
  const p = pending.get(key);
  if (p) return p;
  const job = decodePeaks(url).then(peaks => {
    cache.set(key, peaks);
    pending.delete(key);
    return peaks;
  });
  pending.set(key, job);
  return job;
}

/** React hook: peaks for an asset URL (null while loading / on failure). */
export function useAudioPeaks(assetId: string | undefined, url: string | null): number[] | null {
  const [peaks, setPeaks] = useState<number[] | null>(() => (assetId ? cache.get(assetId) ?? null : null));
  useEffect(() => {
    if (!assetId || !url) { setPeaks(null); return; }
    if (cache.has(assetId)) { setPeaks(cache.get(assetId)!); return; }
    let alive = true;
    void loadAudioPeaks(assetId, url).then(p => { if (alive) setPeaks(p); });
    return () => { alive = false; };
  }, [assetId, url]);
  return peaks;
}

/** SVG path for a peaks strip in a 100×36 viewBox (mirrored bars). */
export function peaksPath(peaks: number[]): string {
  const mid = 18;
  const step = 100 / Math.max(1, peaks.length);
  let d = '';
  peaks.forEach((p, i) => {
    const h = Math.max(1.2, p * 16);
    const x = (i * step + step * 0.22).toFixed(1);
    d += `M${x} ${(mid - h).toFixed(1)} L${x} ${(mid + h).toFixed(1)} `;
  });
  return d;
}
