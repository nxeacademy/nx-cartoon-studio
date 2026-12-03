import { useEffect, useState } from 'react';
import { applyChromaKey, hexToRgb } from '@shared/chromaKey';
import type { ClipEffects } from '@shared/types';

/**
 * Phase 8 — live chroma-key preview for still-image layers.
 *
 * Runs the SAME pure chroma function the Character Studio uses
 * (shared/chromaKey.ts) over the image's pixels on a canvas and caches
 * the resulting transparent PNG as a data URL, keyed by
 * (source, colour, tolerance). Video layers are NOT processed here —
 * per-frame canvas keying of a playing video is not attempted; the
 * Effects panel labels video chroma as export-rendered (the export
 * graph keys it with FFmpeg's chromakey filter for real).
 *
 * Failure policy: if the image cannot be drawn to a canvas (e.g. a
 * tainted file:// source in some environments), processing resolves to
 * null and callers fall back to the original image — the preview never
 * breaks, and export parity is unaffected.
 */
const cache = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

function keyOf(sourceUrl: string, color: string, tolerance: number): string {
  return `${sourceUrl}|${color}|${Math.round(tolerance)}`;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('image load failed'));
    img.src = src;
  });
}

async function process(sourceUrl: string, color: string, tolerance: number): Promise<string | null> {
  try {
    const img = await loadImage(sourceUrl);
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h) return null;
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, w, h);
    applyChromaKey(data.data, hexToRgb(color), tolerance);
    ctx.putImageData(data, 0, 0);
    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}

/** Synchronous peek: returns the processed data URL when ready, else
 * null (processing is kicked off in the background). Pixi's ticker and
 * the React hook both poll through here. */
export function requestChromaUrl(sourceUrl: string, color: string, tolerance: number): string | null {
  const key = keyOf(sourceUrl, color, tolerance);
  if (cache.has(key)) return cache.get(key) ?? null;
  if (!pending.has(key)) {
    pending.set(key, process(sourceUrl, color, tolerance).then(url => {
      cache.set(key, url);
      pending.delete(key);
      return url;
    }));
  }
  return null;
}

/** Processing state for a (source, colour, tolerance) triple — Pixi's
 * ticker uses this to wait for the processed texture instead of
 * committing to the unprocessed one. */
export function chromaUrlState(sourceUrl: string, color: string, tolerance: number): 'ready' | 'pending' | 'failed' {
  const key = keyOf(sourceUrl, color, tolerance);
  if (cache.has(key)) return cache.get(key) ? 'ready' : 'failed';
  requestChromaUrl(sourceUrl, color, tolerance); // kick off if needed
  return 'pending';
}

/** React hook: the URL to display for an image layer with the given
 * effects — the chroma-processed data URL once ready, otherwise the
 * original source URL. */
export function useChromaUrl(sourceUrl: string | null, fx: ClipEffects): string | null {
  const ck = fx.chromaKey?.enabled ? fx.chromaKey : null;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!sourceUrl || !ck) return;
    let alive = true;
    const key = keyOf(sourceUrl, ck.color, ck.tolerance);
    if (cache.has(key)) return;
    void (pending.get(key) || (() => { requestChromaUrl(sourceUrl, ck.color, ck.tolerance); return pending.get(key)!; })())
      .then(() => { if (alive) setTick(t => t + 1); });
    return () => { alive = false; };
  }, [sourceUrl, ck?.color, ck?.tolerance]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!sourceUrl) return null;
  if (!ck) return sourceUrl;
  return requestChromaUrl(sourceUrl, ck.color, ck.tolerance) || sourceUrl;
}
