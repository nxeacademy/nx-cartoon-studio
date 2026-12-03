/**
 * Chroma-key background removal (Phase 4, Character Studio).
 *
 * This is an honest, simple chroma-key: pixels whose colour is within
 * `tolerance` of the picked background colour become transparent, with a
 * soft edge band so the cutout does not look bitten. It works well on the
 * solid / near-solid backgrounds that generated character art usually has;
 * it is NOT an AI segmentation model and the UI labels it as chroma-key.
 *
 * The core operates on a plain RGBA buffer so it is unit-testable without
 * a DOM canvas; the renderer passes canvas ImageData through it.
 */

export interface Rgb { r: number; g: number; b: number; }

export function colorDistance(a: Rgb, b: Rgb): number {
  const dr = a.r - b.r, dg = a.g - b.g, db = a.b - b.b;
  return Math.sqrt(dr * dr + dg * dg + db * db);
}

const MAX_DIST = Math.sqrt(255 * 255 * 3); // ≈441.7

/**
 * Key out `key` from RGBA pixel data in place.
 * tolerance 0..100 (percent of max colour distance). Pixels closer than
 * the tolerance are fully transparent; a band of 25% beyond it fades out
 * for a softer edge. Returns the number of pixels keyed fully transparent.
 */
export function applyChromaKey(data: Uint8ClampedArray, key: Rgb, tolerance: number): number {
  const t = Math.min(100, Math.max(0, tolerance)) / 100 * MAX_DIST;
  const soft = t * 1.25;
  let keyed = 0;
  for (let i = 0; i < data.length; i += 4) {
    const d = colorDistance({ r: data[i], g: data[i + 1], b: data[i + 2] }, key);
    if (d <= t) {
      if (data[i + 3] !== 0) keyed++;
      data[i + 3] = 0;
    } else if (d < soft) {
      const f = (d - t) / Math.max(1, soft - t); // 0 at key edge → 1 outside band
      data[i + 3] = Math.round(data[i + 3] * f);
    }
  }
  return keyed;
}

/** Sample the average colour of a small square around (x, y) — used by the
 * click-to-pick background colour tool so one noisy pixel can't skew it. */
export function sampleColor(data: Uint8ClampedArray, width: number, height: number, x: number, y: number, radius = 2): Rgb {
  let r = 0, g = 0, b = 0, n = 0;
  for (let yy = Math.max(0, y - radius); yy <= Math.min(height - 1, y + radius); yy++) {
    for (let xx = Math.max(0, x - radius); xx <= Math.min(width - 1, x + radius); xx++) {
      const i = (yy * width + xx) * 4;
      r += data[i]; g += data[i + 1]; b += data[i + 2]; n++;
    }
  }
  return { r: Math.round(r / n), g: Math.round(g / n), b: Math.round(b / n) };
}

export function rgbToHex(c: Rgb): string {
  const h = (v: number) => v.toString(16).padStart(2, '0');
  return `#${h(c.r)}${h(c.g)}${h(c.b)}`;
}

export function hexToRgb(hex: string): Rgb {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return { r: 0, g: 0, b: 0 };
  const v = parseInt(m[1], 16);
  return { r: (v >> 16) & 255, g: (v >> 8) & 255, b: v & 255 };
}
