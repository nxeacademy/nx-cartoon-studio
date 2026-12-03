import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Asset, Project, ExportOptions } from '../shared/types';

/**
 * Escape a filesystem path for use as an FFmpeg filter option value.
 *
 * FFmpeg parses filter arguments in two layers: the filter-graph parser
 * (single quotes group text; '\' escapes '\'' and '\\') and the filter's own
 * option parser, where ':' separates options. A Windows temp path such as
 * C:\Users\pc\AppData\Local\Temp\nx-export-…\text-0.txt therefore breaks
 * drawtext twice over — backslashes, and a drive colon the option parser
 * reads as a separator ("Failed to set value … for option 'filter_complex'",
 * the Windows-only export failure reported from the v0.3.0 EXE; POSIX temp
 * paths have no drive colon, so Linux CI never hit it). Normalising '\' to
 * '/' and escaping ':' as '\:' (and '\'' as '\'') makes the value parse
 * correctly on both layers.
 */
export function escapeFilterPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/'/g, "\\'").replace(/:/g, '\\:');
}

/** Coerce to a finite number for safe interpolation into the filter graph. */
function num(v: unknown, fallback: number): number {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

/**
 * Builds the FFmpeg argument list for a project export.
 * Pure apart from writing drawtext temp files into tmpDir — unit-testable and
 * used verbatim by the main process export handler and the sample-export verifier.
 */
export function buildExportArgs(
  project: Project, opts: ExportOptions, tmpDir: string,
  fileExists: (p: string) => boolean = fs.existsSync,
): { args: string[]; cleanup: string[] } {
  const byId = new Map(project.assets.map(a => [a.id, a]));
  const cleanup: string[] = [];
  // Phase 7: Director placeholder assets live in the project as data URIs
  // (self-contained in project.json). FFmpeg needs real files, so decode
  // them into tmpDir once per export (and clean up afterwards). A data URI
  // that fails to decode resolves to itself and fails the exists() check —
  // the clip is skipped, never faked.
  const resolved = new Map<string, string>();
  const pathOf = (asset: Asset): string => {
    const hit = resolved.get(asset.id);
    if (hit !== undefined) return hit;
    let p = asset.sourcePath;
    if (p.startsWith('data:')) {
      const m = p.match(/^data:([^;,]+)?(;base64)?,([\s\S]*)$/);
      if (m) {
        const mime = m[1] || '';
        const ext = mime.includes('png') ? 'png' : mime.includes('jpeg') ? 'jpg' : mime.includes('svg') ? 'svg' : 'bin';
        const dest = path.join(tmpDir, `asset-${asset.id}.${ext}`);
        try {
          fs.writeFileSync(dest, m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8'));
          cleanup.push(dest);
          p = dest;
        } catch { /* leave p as the data URI — exists() will reject it */ }
      }
    }
    resolved.set(asset.id, p);
    return p;
  };
  const exists = (asset: Asset): boolean => {
    const p = pathOf(asset);
    return p.startsWith('data:') ? false : fileExists(p);
  };
  const videoTrackIds = new Set(project.tracks.filter(t => t.kind === 'video' || t.kind === 'character').map(t => t.id));
  const videoClips = project.clips
    .filter(c => videoTrackIds.has(c.trackId) && (c.type === 'video' || c.type === 'image') && c.assetId && byId.get(c.assetId!) && exists(byId.get(c.assetId!)!))
    .sort((a, b) => a.start - b.start);
  const audioTrackIds = new Set(project.tracks.filter(t => t.kind === 'audio').map(t => t.id));
  const audioClips = project.clips.filter(c => audioTrackIds.has(c.trackId) && c.type === 'audio').sort((a, b) => a.start - b.start);
  const textClips = project.clips.filter(c => c.type === 'text');
  const totalDur = Math.max(5, project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0));
  const W = opts.width, H = opts.height;
  const args: string[] = ['-y'];
  const filters: string[] = [];

  if (videoClips.length === 0) {
    args.push('-f', 'lavfi', '-i', `color=c=0x141038:s=${W}x${H}:r=${opts.fps}:d=${totalDur}`);
  } else {
    videoClips.forEach((clip, i) => {
      const asset = byId.get(clip.assetId!)!;
      if (clip.type === 'image') args.push('-loop', '1', '-t', String(clip.duration), '-i', pathOf(asset));
      else args.push('-ss', String(clip.in), '-t', String(clip.duration), '-i', pathOf(asset));
      filters.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=${opts.fps},format=yuv420p[v${i}]`);
    });
    const labels = videoClips.map((_, i) => `[v${i}]`).join('');
    filters.push(`${labels}concat=n=${videoClips.length}:v=1:a=0[vcat]`);
  }

  let vLabel = videoClips.length === 0 ? '0:v' : '[vcat]';
  textClips.forEach((tc, i) => {
    const txtFile = path.join(tmpDir, `text-${i}.txt`);
    fs.writeFileSync(txtFile, tc.properties.text || '', 'utf8');
    cleanup.push(txtFile);
    const size = Math.max(16, Math.round(num(tc.properties.fontSize, 56) * (H / 1080)));
    // Strict hex only — a malformed color must never inject filter syntax.
    const rawColor = tc.properties.color || '#ffffff';
    const color = /^#[0-9a-fA-F]{6}$/.test(rawColor) ? rawColor.replace('#', '0x') : '0xffffff';
    // textfile is the ONLY file-path filter argument in this graph (inputs and
    // the output are argv entries via spawn, never filter text). It MUST go
    // through escapeFilterPath — an unescaped Windows drive colon here was the
    // v0.3.0 Windows export failure.
    filters.push(`${vLabel}drawtext=textfile='${escapeFilterPath(txtFile)}':fontcolor=${color}:fontsize=${size}:x=(w-text_w)/2:y=h-120:enable='between(t,${num(tc.start, 0)},${num(tc.start, 0) + num(tc.duration, 0)})'[vt${i}]`);
    vLabel = `[vt${i}]`;
  });
  filters.push(`${vLabel.startsWith('[') ? vLabel : `[${vLabel}]`}null[vout]`);

  const fmt = (opts.format || 'MP4').toUpperCase();
  const isGif = fmt === 'GIF';
  let aLabel: string | null = null;
  const firstAudio = isGif ? undefined : audioClips[0];
  if (firstAudio) {
    const asset = firstAudio.assetId ? byId.get(firstAudio.assetId) : undefined;
    if (asset && exists(asset)) {
      const idx = videoClips.length === 0 ? 1 : videoClips.length;
      args.push('-i', pathOf(asset));
      filters.push(`[${idx}:a]atrim=start=${num(firstAudio.in, 0)}:end=${num(firstAudio.in, 0) + num(firstAudio.duration, 0)},asetpts=PTS-STARTPTS,volume=${num(firstAudio.properties.volume, 1)}[aout]`);
      aLabel = '[aout]';
    }
  }
  if (!aLabel && !isGif) {
    const idx = args.filter(a => a === '-i').length;
    args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
    filters.push(`[${idx}:a]atrim=0:${totalDur}[aout]`);
    aLabel = '[aout]';
  }

  const crf = opts.quality === 'High' ? '18' : opts.quality === 'Medium' ? '23' : '28';
  const aBitrate = opts.audioBitrate || '160k';
  args.push('-filter_complex', filters.join(';'), '-map', '[vout]');
  if (isGif) {
    // GIF: video only, no audio stream.
    args.push('-c:v', 'gif', '-r', String(opts.fps), opts.outputPath);
  } else if (fmt === 'WEBM') {
    const vp9Crf = opts.quality === 'High' ? '30' : opts.quality === 'Medium' ? '36' : '42';
    args.push('-map', aLabel!,
      '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', vp9Crf, '-deadline', 'good', '-cpu-used', '2', '-pix_fmt', 'yuv420p',
      '-c:a', 'libopus', '-b:a', aBitrate, '-r', String(opts.fps), '-shortest', opts.outputPath);
  } else if (fmt === 'MOV') {
    args.push('-map', aLabel!,
      '-c:v', 'libx264', '-crf', crf, '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', aBitrate, '-r', String(opts.fps), '-movflags', '+faststart', '-shortest', opts.outputPath);
  } else {
    args.push('-map', aLabel!,
      '-c:v', 'libx264', '-crf', crf, '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', aBitrate, '-r', String(opts.fps), '-shortest', opts.outputPath);
  }
  return { args, cleanup };
}
