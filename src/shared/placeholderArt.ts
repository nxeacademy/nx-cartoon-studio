/**
 * Placeholder art (Phase 7, AI Director) — LOCALLY GENERATED stand-in
 * images for Director-built timelines.
 *
 * When the storyboard names a background no project asset matches, or a
 * character has no artwork yet, the timeline builder still needs something
 * real and visible on the track. These generators draw simple gradient /
 * silhouette art with a tiny pure-TS PNG encoder and return it as a
 * data-URI PNG. The assets are ALWAYS named "Placeholder …" and flagged in
 * the build report — they are scene cards / stand-ins for the user to
 * replace with real art, never presented as AI-generated artwork.
 *
 * Pure and environment-free (no canvas, no fs) so the same code runs in
 * the renderer, in unit tests and in the export verifier scripts. The
 * export graph materialises data-URI image assets to temp files, so
 * placeholders render in exported videos too.
 */

/* ---------------- minimal PNG encoder (RGBA, zlib stored blocks) -------- */

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function adler32(bytes: Uint8Array): number {
  let a = 1, b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]) % 65521;
    b = (b + a) % 65521;
  }
  return ((b << 16) | a) >>> 0;
}

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcData = new Uint8Array(4 + data.length);
  crcData.set(out.subarray(4, 8), 0);
  crcData.set(data, 4);
  dv.setUint32(8 + data.length, crc32(crcData));
  return out;
}

/** zlib stream made of stored (uncompressed) DEFLATE blocks — valid zlib
 * that any PNG decoder (browsers, FFmpeg) reads. */
function zlibStore(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / 65535));
  const out = new Uint8Array(2 + blocks * 5 + data.length + 4);
  let o = 0;
  out[o++] = 0x78; out[o++] = 0x01; // zlib header (no compression)
  let pos = 0;
  for (let b = 0; b < blocks; b++) {
    const len = Math.min(65535, data.length - pos);
    out[o++] = b === blocks - 1 ? 1 : 0; // BFINAL, BTYPE=00 (stored)
    out[o++] = len & 0xFF; out[o++] = (len >> 8) & 0xFF;
    out[o++] = ~len & 0xFF; out[o++] = (~len >> 8) & 0xFF;
    out.set(data.subarray(pos, pos + len), o); o += len; pos += len;
  }
  const ad = adler32(data);
  out[o++] = (ad >>> 24) & 0xFF; out[o++] = (ad >>> 16) & 0xFF; out[o++] = (ad >>> 8) & 0xFF; out[o++] = ad & 0xFF;
  return out.subarray(0, o);
}

export type Rgba = [number, number, number, number];

/** Encode an RGBA pixel function into a PNG byte array. */
export function encodePng(width: number, height: number, pixel: (x: number, y: number) => Rgba): Uint8Array {
  const raw = new Uint8Array(height * (1 + width * 4));
  let o = 0;
  for (let y = 0; y < height; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      raw[o++] = r; raw[o++] = g; raw[o++] = b; raw[o++] = a;
    }
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, width); dv.setUint32(4, height);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // colour type RGBA
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlibStore(raw)),
    chunk('IEND', new Uint8Array(0)),
  ];
  const total = parts.reduce((m, p) => m + p.length, 0);
  const out = new Uint8Array(total);
  let p = 0;
  for (const part of parts) { out.set(part, p); p += part.length; }
  return out;
}

export function pngDataUri(png: Uint8Array): string {
  let bin = '';
  const step = 8192;
  for (let i = 0; i < png.length; i += step) {
    bin += String.fromCharCode(...png.subarray(i, i + step));
  }
  return `data:image/png;base64,${btoa(bin)}`;
}

/* ---------------- drawing helpers ---------------- */

function hexToRgb(hex: string, fallback: Rgba): Rgba {
  const m = /^#?([0-9a-fA-F]{6})$/.exec((hex || '').trim());
  if (!m) return fallback;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 0xFF, (n >> 8) & 0xFF, n & 0xFF, 255];
}

function mix(a: Rgba, b: Rgba, t: number): Rgba {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
    Math.round(a[3] + (b[3] - a[3]) * t),
  ];
}

export interface PlaceholderPalette { name: string; sky: Rgba; ground: Rgba; accent: Rgba }

/** Pick a palette from keywords in the background description — the card
 * roughly evokes the place (river, forest, night…) without pretending to
 * depict it. */
export function backgroundPalette(description: string): PlaceholderPalette {
  const d = (description || '').toLowerCase();
  if (/night|midnight|dark|star/.test(d)) return { name: 'night', sky: [16, 18, 54, 255], ground: [24, 28, 74, 255], accent: [240, 240, 200, 255] };
  if (/river|sea|ocean|beach|lake|water|pond|নদী|পুকুর/.test(d)) return { name: 'waterside', sky: [125, 199, 240, 255], ground: [46, 134, 171, 255], accent: [255, 244, 180, 255] };
  if (/forest|jungle|tree|wood|বন|গাছ/.test(d)) return { name: 'forest', sky: [168, 224, 168, 255], ground: [34, 110, 52, 255], accent: [250, 220, 120, 255] };
  if (/desert|sand|dry/.test(d)) return { name: 'desert', sky: [250, 214, 141, 255], ground: [214, 160, 84, 255], accent: [255, 250, 230, 255] };
  if (/city|town|street|market|বাজার|শহর/.test(d)) return { name: 'town', sky: [176, 196, 240, 255], ground: [90, 92, 130, 255], accent: [255, 205, 120, 255] };
  if (/rain|storm|cloud/.test(d)) return { name: 'storm', sky: [96, 108, 140, 255], ground: [52, 60, 88, 255], accent: [220, 230, 255, 255] };
  if (/sunset|evening|dusk/.test(d)) return { name: 'sunset', sky: [250, 160, 100, 255], ground: [110, 60, 110, 255], accent: [255, 230, 160, 255] };
  if (/school|class|room|inside|interior|home|house|ঘর|বাড়ি/.test(d)) return { name: 'interior', sky: [232, 205, 168, 255], ground: [140, 100, 70, 255], accent: [255, 255, 255, 255] };
  return { name: 'meadow', sky: [135, 206, 250, 255], ground: [86, 160, 80, 255], accent: [255, 255, 220, 255] };
}

/**
 * A 480×270 scene card: sky→ground gradient, a sun/moon disc, and a bold
 * diagonal "scene card" band at the bottom so it reads as a placeholder
 * at a glance in the preview and timeline.
 */
export function makeBackgroundPlaceholder(description: string): { dataUri: string; palette: string } {
  const pal = backgroundPalette(description);
  const W = 480, H = 270;
  const horizon = Math.round(H * 0.62);
  const sunX = W * 0.78, sunY = H * 0.24, sunR = 26;
  const png = encodePng(W, H, (x, y) => {
    const dx = x - sunX, dy = y - sunY;
    if (dx * dx + dy * dy <= sunR * sunR) return pal.accent;
    if (y >= H - 22) return mix(pal.ground, [10, 10, 30, 255], 0.55); // placeholder band
    if (y < horizon) return mix(pal.sky, mix(pal.sky, [255, 255, 255, 255], 0.35), y / horizon);
    return mix(pal.ground, mix(pal.ground, [0, 0, 0, 255], 0.25), (y - horizon) / (H - horizon));
  });
  return { dataUri: pngDataUri(png), palette: pal.name };
}

/**
 * A 300×300 character stand-in: a flat silhouette (head + body) in the
 * character's first palette colour on a transparent background — clearly a
 * stand-in, shaped enough to block out a scene and be animated.
 */
export function makeCharacterPlaceholder(colors: string[]): string {
  const body = hexToRgb(colors[0] || '', [124, 58, 237, 255]);
  const skin = hexToRgb(colors[2] || '', [245, 201, 155, 255]);
  const W = 300, H = 300;
  const png = encodePng(W, H, (x, y) => {
    // head: circle centred (150, 92) r=52
    const hx = x - 150, hy = y - 92;
    if (hx * hx + hy * hy <= 52 * 52) return skin;
    // body: rounded trapezoid from shoulders (y=150) to feet (y=292)
    if (y >= 150 && y <= 292) {
      const t = (y - 150) / 142;
      const half = 44 + t * 34;
      if (Math.abs(x - 150) <= half) return body;
    }
    return [0, 0, 0, 0];
  });
  return pngDataUri(png);
}
