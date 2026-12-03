import * as fs from 'node:fs';
import * as path from 'node:path';

// Resolve ffmpeg/ffprobe: prefer the copies bundled via electron-builder
// extraResources (process.resourcesPath), then the npm packages (dev),
// then PATH. This keeps dev on Linux/macOS working and Windows builds
// self-contained.
function resourcesCandidate(...parts: string[]): string | null {
  const rp = (process as unknown as { resourcesPath?: string }).resourcesPath;
  if (!rp) return null;
  const p = path.join(rp, ...parts);
  return fs.existsSync(p) ? p : null;
}

export function ffmpegBin(): string {
  const bundled = resourcesCandidate(
    'ffmpeg-static',
    process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg',
  );
  if (bundled) return bundled;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const p = require('ffmpeg-static') as string;
    if (p && fs.existsSync(p)) return p;
  } catch { /* fall through */ }
  return 'ffmpeg';
}

export function ffprobeBin(): string {
  const bundled = resourcesCandidate(
    'ffprobe-static',
    'bin',
    process.platform,
    process.arch,
    process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe',
  );
  if (bundled) return bundled;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const mod = require('ffprobe-static') as { path: string };
    if (mod?.path && fs.existsSync(mod.path)) return mod.path;
  } catch { /* fall through */ }
  return 'ffprobe';
}
