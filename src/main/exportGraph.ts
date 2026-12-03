import * as fs from 'node:fs';
import * as path from 'node:path';
import type { Asset, Project, ExportOptions } from '../shared/types';
import {
  atempoChain, clampTransitionDuration, clipEffectsOf, effectiveDuration,
  normalizeTransition, trimNum, xfadeName,
} from '../shared/effects';
import { clampPan } from '../shared/audio';
import { sampleTransformProps } from '../shared/timeline';
import { sampleClipPose } from '../features/animation/engine';
import { bodyPoseTransform } from '../features/animation/rig';
import type { Clip } from '../shared/types';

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

/* ==================================================================== *
 * Phase 9 — character-layer bake.
 *
 * Character-track clips (Clip.type 'character') composite in the
 * preview (PixiJS stage / DOM fallback) but, until this phase, never
 * reached the export: the graph rendered background + text + audio
 * only. The bake below renders each character clip as an overlay layer
 * ABOVE the assembled video sequence and BELOW the text clips — the
 * same stacking the preview uses.
 *
 * Sampling is NOT re-implemented: the geometry at any instant comes
 * from the exact functions the preview samples —
 * sampleTransformProps (clip transform keyframes) and sampleClipPose +
 * bodyPoseTransform (rig pose → body-level sprite transform) — and the
 * layout constants are the preview's own (see charPoseStyle in App.tsx
 * and PixiCharacterStage): the sprite's height is 46% of the frame,
 * its centre sits at leftPct = (18 + (clip.start·13) mod 52)% of the
 * width with its bottom edge at 96% of the height, rig offsets are
 * dispH/175 px per rig unit. Two documented mappings:
 *  - Clip x/y offsets are stored in preview pixels; the export treats
 *    them as PROJECT-space pixels (project.width × project.height)
 *    scaled linearly to the output size, so at the common case
 *    (export = project resolution) they map 1:1.
 *  - Motion is SEGMENTED: the clip is cut at every keyframe time
 *    (transform + pose) AND on a uniform grid of at most
 *    CHAR_SEGMENT_SECONDS, then each segment is one overlay with the
 *    geometry sampled at the segment midpoint. Position, scale,
 *    rotation and opacity are therefore step-constant within a
 *    segment (≤0.5 s steps for clips up to 24 s; longer clips thin
 *    the grid to stay within MAX_CHAR_SEGMENTS) — a step
 *    approximation of the preview's continuous interpolation, exact
 *    at segment midpoints. A keyframe-free clip is a static overlay,
 *    exactly like the preview's static pose.
 *
 * Character effects: eq / gblur / chroma key apply in the segment chain
 * (chroma keys over the SCENE here — a real layer — unlike the video
 * sequence, which keys over black). Speed/reverse do not apply: a
 * character clip is a still whose timing is the keyframe system (the
 * Phase 8 panel says the same). Shape masks stay preview-only
 * (Phase 8 parity note).
 * ==================================================================== */

export const MAX_CHAR_SEGMENTS = 48;
/** Longest single baked segment for clips short enough to afford it. */
export const CHAR_SEGMENT_SECONDS = 0.5;

export interface CharacterGeometry {
  dispW: number; dispH: number;
  centerX: number; centerY: number;
  rotationDeg: number; opacity: number; flipX: boolean;
}

/** Preview-identical character geometry at an absolute timeline time. */
export function characterGeometryAt(
  clip: Clip, asset: Asset | undefined, atTime: number,
  W: number, H: number, projectW: number, projectH: number,
): CharacterGeometry {
  const vp = sampleTransformProps(clip, atTime);
  const bt = bodyPoseTransform(sampleClipPose(clip, atTime));
  const aspect = asset && asset.width > 0 && asset.height > 0 ? asset.width / asset.height : 1;
  const dispH = 0.46 * H * Math.max(0.05, vp.scale) * Math.max(0.05, bt.scale);
  const dispW = dispH * aspect;
  const k = dispH / 175; // rig design units → px (175 ≈ full-body span)
  const leftPct = (18 + ((clip.start * 13) % 52)) / 100;
  const sx = projectW > 0 ? W / projectW : 1;
  const sy = projectH > 0 ? H / projectH : 1;
  const centerX = W * leftPct + vp.x * sx + bt.dx * k;
  const bottom = 0.96 * H + vp.y * sy + bt.dy * k;
  return {
    dispW, dispH, centerX, centerY: bottom - dispH / 2,
    rotationDeg: vp.rotation + bt.rotation, opacity: vp.opacity, flipX: !!vp.flipX,
  };
}

/** Segment boundaries (absolute times) for a character clip: the clip
 * edges, every keyframe time inside it, and a uniform grid of at most
 * CHAR_SEGMENT_SECONDS (so motion between sparse keyframes is still
 * captured), thinned evenly when there are more than maxSegments.
 * Returns [t0, t1] pairs covering the clip. */
export function characterSegmentBounds(clip: Clip, maxSegments = MAX_CHAR_SEGMENTS): [number, number][] {
  const start = clip.start;
  const end = clip.start + Math.max(0.1, clip.duration);
  const times = new Set<number>([start, end]);
  for (const kf of clip.keyframes) {
    if (kf.time > start + 1e-4 && kf.time < end - 1e-4) times.add(Math.round(kf.time * 1000) / 1000);
  }
  for (let t = start + CHAR_SEGMENT_SECONDS; t < end - 1e-4; t += CHAR_SEGMENT_SECONDS) {
    times.add(Math.round(t * 1000) / 1000);
  }
  let sorted = [...times].sort((a, b) => a - b);
  if (sorted.length > maxSegments + 1) {
    const picked = [sorted[0]];
    const step = (sorted.length - 1) / maxSegments;
    for (let i = 1; i < maxSegments; i++) picked.push(sorted[Math.round(i * step)]);
    picked.push(sorted[sorted.length - 1]);
    sorted = [...new Set(picked)].sort((a, b) => a - b);
  }
  const out: [number, number][] = [];
  for (let i = 0; i < sorted.length - 1; i++) out.push([sorted[i], sorted[i + 1]]);
  return out;
}

/**
 * Builds the FFmpeg argument list for a project export.
 * Pure apart from writing drawtext temp files into tmpDir — unit-testable and
 * used verbatim by the main process export handler and the sample-export verifier.
 *
 * Phase 8 graph shape:
 * - Each video/image clip gets its own chain: reverse → speed (setpts) →
 *   scale/pad → eq (brightness/contrast/saturation) → gblur → fps/format,
 *   with chroma-keyed clips composited over black (chromakey + overlay).
 * - The sequence is assembled left-to-right: junctions with a stored
 *   transition use xfade (offset = accumulated duration − transition
 *   length, so the pair overlaps exactly like the preview blend); plain
 *   junctions use concat.
 * - ALL audio-track clips are mixed: each is trimmed, speed/reverse
 *   adjusted, gained, faded (afade), panned (stereotools) and delayed to
 *   its timeline start (adelay), then amix'ed under the master volume.
 * - Phase 9: character-track clips are baked in as overlay layers
 *   between the sequence and the text (see the Phase 9 block below).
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
  const audioClips = project.clips
    .filter(c => audioTrackIds.has(c.trackId) && c.type === 'audio' && c.assetId && byId.get(c.assetId!) && exists(byId.get(c.assetId!)!))
    .sort((a, b) => a.start - b.start);
  const textClips = project.clips.filter(c => c.type === 'text');
  const totalDur = Math.max(5, project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0));
  const W = opts.width, H = opts.height;
  const args: string[] = ['-y'];
  const filters: string[] = [];
  let inputCount = 0;

  /* ---------- video: per-clip chains ---------- */
  // The video sequence is the export's master duration: audio is padded
  // with silence / trimmed to exactly this length (see the audio block).
  let seqDur = totalDur;
  if (videoClips.length === 0) {
    args.push('-f', 'lavfi', '-i', `color=c=0x141038:s=${W}x${H}:r=${opts.fps}:d=${totalDur}`);
    inputCount = 1;
  } else {
    videoClips.forEach((clip, i) => {
      const asset = byId.get(clip.assetId!)!;
      if (clip.type === 'image') args.push('-loop', '1', '-t', String(clip.duration), '-i', pathOf(asset));
      else args.push('-ss', String(clip.in), '-t', String(clip.duration), '-i', pathOf(asset));
      inputCount++;
      const fx = clipEffectsOf(clip);
      const chain: string[] = [];
      if (fx.reverse && clip.type === 'video') chain.push('reverse');
      if (fx.speed !== 1) chain.push(`setpts=PTS/${trimNum(fx.speed)}`);
      chain.push(`scale=${W}:${H}:force_original_aspect_ratio=decrease`, `pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2`, 'setsar=1');
      if (fx.brightness !== 0 || fx.contrast !== 1 || fx.saturation !== 1) {
        chain.push(`eq=brightness=${trimNum(fx.brightness)}:contrast=${trimNum(fx.contrast)}:saturation=${trimNum(fx.saturation)}`);
      }
      if (fx.blur > 0) chain.push(`gblur=sigma=${trimNum(fx.blur)}`);
      chain.push(`fps=${opts.fps}`);
      if (fx.chromaKey?.enabled) {
        // Key the colour to transparency, then composite over black so the
        // sequence stays a plain yuv420p stream (the sequence model has no
        // layer below a clip — keyed pixels render black, like the preview
        // over the empty stage background).
        const sim = 0.01 + (fx.chromaKey.tolerance / 100) * 0.49;
        chain.push('format=yuva420p', `chromakey=${fx.chromaKey.color.replace('#', '0x')}:similarity=${trimNum(sim)}:blend=0.1`);
        filters.push(`[${i}:v]${chain.join(',')}[ck${i}]`);
        filters.push(`color=c=black:s=${W}x${H}:r=${opts.fps}:d=${trimNum(effectiveDuration(clip))}[bg${i}]`);
        filters.push(`[bg${i}][ck${i}]overlay=format=auto,format=yuv420p,settb=AVTB[v${i}]`);
      } else {
        // settb=AVTB on EVERY segment: xfade refuses to configure when its
        // two inputs carry different timebases, and concat re-bases its
        // output to AVTB (1/1000000) while a fresh segment keeps the fps
        // filter's 1/fps — so a transition on any junction AFTER a concat
        // junction failed with "timebase do not match" (Phase 10 golden
        // path find; the Phase 8 two-clip proof never hit it because its
        // only junction was a direct segment→segment xfade).
        chain.push('format=yuv420p', 'settb=AVTB');
        filters.push(`[${i}:v]${chain.join(',')}[v${i}]`);
      }
    });
    /* ---------- video: sequence assembly (xfade / concat) ---------- */
    let accLabel = '[v0]';
    let accDur = effectiveDuration(videoClips[0]);
    for (let i = 1; i < videoClips.length; i++) {
      const clip = videoClips[i];
      const segDur = effectiveDuration(clip);
      const tr = normalizeTransition(clip.transitionIn);
      if (tr) {
        const tDur = clampTransitionDuration(tr.duration, accDur, segDur);
        const offset = Math.max(0, accDur - tDur);
        filters.push(`${accLabel}[v${i}]xfade=transition=${xfadeName(tr.type)}:duration=${trimNum(tDur)}:offset=${trimNum(offset)}[x${i}]`);
        accDur = accDur + segDur - tDur;
      } else {
        filters.push(`${accLabel}[v${i}]concat=n=2:v=1:a=0[x${i}]`);
        accDur += segDur;
      }
      accLabel = `[x${i}]`;
    }
    // The assembled sequence is always labelled [vcat] (the label the
    // drawtext chain and older graph consumers expect).
    if (accLabel !== '[vcat]') filters.push(`${accLabel}null[vcat]`);
    seqDur = accDur;
  }

  /* ---------- characters: overlay layers baked from the preview sampling (Phase 9) ---------- */
  const visibleTrackIds = new Set(project.tracks.filter(t => t.visible).map(t => t.id));
  const trackOrder = new Map(project.tracks.map((t, i) => [t.id, i]));
  const charClips = project.clips
    .filter(c => c.type === 'character' && visibleTrackIds.has(c.trackId) && c.assetId && byId.get(c.assetId!) && exists(byId.get(c.assetId!)!))
    .sort((a, b) => ((trackOrder.get(a.trackId) ?? 0) - (trackOrder.get(b.trackId) ?? 0)) || (a.start - b.start));
  let vLabel = videoClips.length === 0 ? '[0:v]' : '[vcat]';
  charClips.forEach((clip, ci) => {
    const asset = byId.get(clip.assetId!)!;
    const fx = clipEffectsOf(clip);
    // Visible segments only: a segment whose sampled opacity is ~0 (or
    // whose sprite is degenerately small) renders nothing in the
    // preview either, so it gets no overlay.
    const segs = characterSegmentBounds(clip)
      .map(([t0, t1]) => ({ t0, t1, g: characterGeometryAt(clip, asset, (t0 + t1) / 2, W, H, project.width, project.height) }))
      .filter(s => s.g.opacity > 0.001 && s.g.dispW >= 2 && s.g.dispH >= 2);
    if (segs.length === 0) return;
    const idx = inputCount++;
    args.push('-loop', '1', '-t', trimNum(Math.max(0.1, clip.duration)), '-i', pathOf(asset));
    if (segs.length > 1) {
      filters.push(`[${idx}:v]fps=${opts.fps},split=${segs.length}${segs.map((_, j) => `[sp${ci}_${j}]`).join('')}`);
    }
    segs.forEach((s, j) => {
      const src = segs.length > 1 ? `[sp${ci}_${j}]` : `[${idx}:v]`;
      const dw = Math.max(2, Math.round(s.g.dispW));
      const dh = Math.max(2, Math.round(s.g.dispH));
      const chain: string[] = [
        `fps=${opts.fps}`,
        `trim=start=${trimNum(Math.max(0, s.t0 - clip.start))}:end=${trimNum(Math.max(0.01, s.t1 - clip.start))}`,
        `setpts=PTS-STARTPTS+${trimNum(s.t0)}/TB`,
        `scale=${dw}:${dh}`,
      ];
      if (s.g.flipX) chain.push('hflip');
      if (fx.brightness !== 0 || fx.contrast !== 1 || fx.saturation !== 1) {
        chain.push(`eq=brightness=${trimNum(fx.brightness)}:contrast=${trimNum(fx.contrast)}:saturation=${trimNum(fx.saturation)}`);
      }
      if (fx.blur > 0) chain.push(`gblur=sigma=${trimNum(fx.blur)}`);
      chain.push('format=yuva420p');
      if (fx.chromaKey?.enabled) {
        const sim = 0.01 + (fx.chromaKey.tolerance / 100) * 0.49;
        chain.push(`chromakey=${fx.chromaKey.color.replace('#', '0x')}:similarity=${trimNum(sim)}:blend=0.1`);
      }
      let bw = dw, bh = dh;
      if (Math.abs(s.g.rotationDeg) > 0.01) {
        const rad = (s.g.rotationDeg * Math.PI) / 180;
        bw = Math.max(2, Math.ceil(Math.abs(dw * Math.cos(rad)) + Math.abs(dh * Math.sin(rad))));
        bh = Math.max(2, Math.ceil(Math.abs(dw * Math.sin(rad)) + Math.abs(dh * Math.cos(rad))));
        chain.push(`rotate=${trimNum(rad)}:ow=${bw}:oh=${bh}:fillcolor=black@0`);
      }
      if (s.g.opacity < 0.999) chain.push(`colorchannelmixer=aa=${trimNum(Math.max(0, Math.min(1, s.g.opacity)))}`);
      filters.push(`${src}${chain.join(',')}[ch${ci}_${j}]`);
      const ox = Math.round(s.g.centerX - bw / 2);
      const oy = Math.round(s.g.centerY - bh / 2);
      filters.push(`${vLabel}[ch${ci}_${j}]overlay=x=${ox}:y=${oy}:eof_action=pass:enable='between(t,${trimNum(s.t0)},${trimNum(s.t1)})'[vo${ci}_${j}]`);
      vLabel = `[vo${ci}_${j}]`;
    });
  });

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
  filters.push(`${vLabel}null[vout]`);

  /* ---------- audio: every clip mixed (Phase 8) ---------- */
  const fmt = (opts.format || 'MP4').toUpperCase();
  const isGif = fmt === 'GIF';
  const isPngSeq = fmt === 'PNG';
  let aLabel: string | null = null;
  if (!isGif && !isPngSeq) {
    const master = Math.min(1.5, Math.max(0, num(project.settings.masterVolume, 1)));
    const mixed: string[] = [];
    audioClips.forEach((clip, j) => {
      const asset = byId.get(clip.assetId!)!;
      const idx = inputCount++;
      args.push('-i', pathOf(asset));
      const fx = clipEffectsOf(clip);
      const effDur = effectiveDuration(clip);
      const chain: string[] = [
        `atrim=start=${trimNum(num(clip.in, 0))}:end=${trimNum(num(clip.in, 0) + num(clip.duration, 0))}`,
        'asetpts=PTS-STARTPTS', 'aresample=44100',
      ];
      if (fx.reverse) chain.push('areverse');
      const tempo = atempoChain(fx.speed);
      if (tempo) chain.push(tempo);
      chain.push(`volume=${trimNum(num(clip.properties.volume, 1))}`);
      const fadeIn = Math.max(0, num(clip.properties.fadeIn, 0));
      const fadeOut = Math.max(0, num(clip.properties.fadeOut, 0));
      if (fadeIn > 0) chain.push(`afade=t=in:st=0:d=${trimNum(Math.min(fadeIn, effDur))}`);
      if (fadeOut > 0) chain.push(`afade=t=out:st=${trimNum(Math.max(0, effDur - fadeOut))}:d=${trimNum(Math.min(fadeOut, effDur))}`);
      const pan = clampPan(clip.properties.pan);
      if (pan !== 0) chain.push(`stereotools=balance_out=${trimNum(pan)}`);
      const startMs = Math.round(num(clip.start, 0) * 1000);
      if (startMs > 0) chain.push(`adelay=${startMs}|${startMs}`);
      filters.push(`[${idx}:a]${chain.join(',')}[a${j}]`);
      mixed.push(`[a${j}]`);
    });
    // The mix is padded with silence and trimmed to the VIDEO duration.
    // Until Phase 10 the output args carried `-shortest`, which truncated
    // the whole export to the AUDIO length whenever the music/ narration
    // ended before the video (golden-path find: a 39.5 s timeline with
    // 24 s of music exported as a 24.0 s MP4). The video is the master.
    const padToSeq = `apad,atrim=0:${trimNum(seqDur)}`;
    if (mixed.length === 1) {
      filters.push(`${mixed[0]}${master !== 1 ? `volume=${trimNum(master)},` : ''}${padToSeq}[aout]`);
      aLabel = '[aout]';
    } else if (mixed.length > 1) {
      filters.push(`${mixed.join('')}amix=inputs=${mixed.length}:duration=longest:normalize=0${master !== 1 ? `,volume=${trimNum(master)}` : ''},${padToSeq}[aout]`);
      aLabel = '[aout]';
    }
    if (!aLabel) {
      const idx = inputCount++;
      args.push('-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=stereo');
      filters.push(`[${idx}:a]atrim=0:${trimNum(seqDur)}[aout]`);
      aLabel = '[aout]';
    }
  }

  const crf = opts.quality === 'High' ? '18' : opts.quality === 'Medium' ? '23' : '28';
  const aBitrate = opts.audioBitrate || '160k';
  args.push('-filter_complex', filters.join(';'), '-map', '[vout]');
  if (isPngSeq) {
    // PNG image sequence: opts.outputPath is a frame PATTERN
    // (…/frame-%04d.png) prepared by the caller — one PNG per frame at
    // the export frame rate, no audio stream.
    args.push('-r', String(opts.fps), opts.outputPath);
  } else if (isGif) {
    // GIF: video only, no audio stream.
    args.push('-c:v', 'gif', '-r', String(opts.fps), opts.outputPath);
  } else if (fmt === 'WEBM') {
    const vp9Crf = opts.quality === 'High' ? '30' : opts.quality === 'Medium' ? '36' : '42';
    args.push('-map', aLabel!,
      '-c:v', 'libvpx-vp9', '-b:v', '0', '-crf', vp9Crf, '-deadline', 'good', '-cpu-used', '2', '-pix_fmt', 'yuv420p',
      '-c:a', 'libopus', '-b:a', aBitrate, '-r', String(opts.fps), opts.outputPath);
  } else if (fmt === 'MOV') {
    args.push('-map', aLabel!,
      '-c:v', 'libx264', '-crf', crf, '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', aBitrate, '-r', String(opts.fps), '-movflags', '+faststart', opts.outputPath);
  } else {
    args.push('-map', aLabel!,
      '-c:v', 'libx264', '-crf', crf, '-preset', 'medium', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-b:a', aBitrate, '-r', String(opts.fps), opts.outputPath);
  }
  return { args, cleanup };
}
