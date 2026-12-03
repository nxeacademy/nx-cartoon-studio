import * as fs from 'node:fs';

// Resolve ffmpeg/ffprobe: prefer bundled static binaries, fall back to PATH.
// This keeps dev on Linux/macOS working and Windows builds self-contained.
export function ffmpegBin(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = require('ffmpeg-static') as string;
    if (p && fs.existsSync(p)) return p;
  } catch { /* fall through */ }
  return 'ffmpeg';
}
export function ffprobeBin(): string {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('ffprobe-static') as { path: string };
    if (mod?.path && fs.existsSync(mod.path)) return mod.path;
  } catch { /* fall through */ }
  return 'ffprobe';
}
