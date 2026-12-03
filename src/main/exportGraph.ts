import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Project, ExportOptions } from '../shared/types';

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
  const videoTrackIds = new Set(project.tracks.filter(t => t.kind === 'video' || t.kind === 'character').map(t => t.id));
  const videoClips = project.clips
    .filter(c => videoTrackIds.has(c.trackId) && (c.type === 'video' || c.type === 'image') && c.assetId && byId.get(c.assetId!) && fileExists(byId.get(c.assetId!)!.sourcePath))
    .sort((a, b) => a.start - b.start);
  const audioTrackIds = new Set(project.tracks.filter(t => t.kind === 'audio').map(t => t.id));
  const audioClips = project.clips.filter(c => audioTrackIds.has(c.trackId) && c.type === 'audio').sort((a, b) => a.start - b.start);
  const textClips = project.clips.filter(c => c.type === 'text');
  const totalDur = Math.max(5, project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0));
  const W = opts.width, H = opts.height;
  const args: string[] = ['-y'];
  const filters: string[] = [];
  const cleanup: string[] = [];

  if (videoClips.length === 0) {
    args.push('-f', 'lavfi', '-i', `color=c=0x141038:s=${W}x${H}:r=${opts.fps}:d=${totalDur}`);
  } else {
    videoClips.forEach((clip, i) => {
      const asset = byId.get(clip.assetId!)!;
      if (clip.type === 'image') args.push('-loop', '1', '-t', String(clip.duration), '-i', asset.sourcePath);
      else args.push('-ss', String(clip.in), '-t', String(clip.duration), '-i', asset.sourcePath);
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
    const size = Math.max(16, Math.round(tc.properties.fontSize * (H / 1080)));
    const color = (tc.properties.color || '#ffffff').replace('#', '0x');
    filters.push(`${vLabel}drawtext=textfile='${txtFile.replace(/\\/g, '/')}':fontcolor=${color}:fontsize=${size}:x=(w-text_w)/2:y=h-120:enable='between(t,${tc.start},${tc.start + tc.duration})'[vt${i}]`);
    vLabel = `[vt${i}]`;
  });
  filters.push(`${vLabel.startsWith('[') ? vLabel : `[${vLabel}]`}null[vout]`);

  const fmt = (opts.format || 'MP4').toUpperCase();
  const isGif = fmt === 'GIF';
  let aLabel: string | null = null;
  const firstAudio = isGif ? undefined : audioClips[0];
  if (firstAudio) {
    const asset = firstAudio.assetId ? byId.get(firstAudio.assetId) : undefined;
    if (asset && fileExists(asset.sourcePath)) {
      const idx = videoClips.length === 0 ? 1 : videoClips.length;
      args.push('-i', asset.sourcePath);
      filters.push(`[${idx}:a]atrim=start=${firstAudio.in}:end=${firstAudio.in + firstAudio.duration},asetpts=PTS-STARTPTS,volume=${firstAudio.properties.volume}[aout]`);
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
