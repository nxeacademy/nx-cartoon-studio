import type { Clip } from './types';
import { defaultProperties, uid } from './types';

/**
 * SubRip (.srt) subtitles (Phase 10). Import turns cues into ordinary
 * text-track clips (assetId null, editable like any text clip, burned
 * into exports by the existing drawtext chain). Export serialises the
 * project's text clips back to .srt. Both directions are pure and
 * unit-tested; malformed input produces warnings, never invented cues.
 */

export interface SubtitleCue { start: number; end: number; text: string; }

const TIME_RE = /(\d{1,2}):(\d{2}):(\d{2})[.,](\d{1,3})/g;

function toSeconds(h: string, m: string, s: string, ms: string): number {
  const frac = parseInt(ms.padEnd(3, '0'), 10) / 1000;
  return parseInt(h, 10) * 3600 + parseInt(m, 10) * 60 + parseInt(s, 10) + frac;
}

/** Parse SubRip text. Tolerant of BOM, CRLF, missing numeric indices,
 * '.' or ',' decimal separators and multi-line cue text. Blocks without
 * a valid timing line are skipped and counted in `skipped`. */
export function parseSrt(input: string): { cues: SubtitleCue[]; skipped: number } {
  const text = (input || '').replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const blocks = text.split(/\n\s*\n/);
  const cues: SubtitleCue[] = [];
  let skipped = 0;
  for (const block of blocks) {
    const lines = block.split('\n').map(l => l.trimEnd()).filter(l => l.trim() !== '' || false);
    if (lines.length === 0) continue;
    // Optional numeric index line first.
    let i = 0;
    if (/^\d+$/.test(lines[0].trim()) && lines.length > 1) i = 1;
    const timing = lines[i] || '';
    const matches = [...timing.matchAll(TIME_RE)];
    if (matches.length < 2 || !timing.includes('-->')) { skipped++; continue; }
    const start = toSeconds(matches[0][1], matches[0][2], matches[0][3], matches[0][4]);
    const end = toSeconds(matches[1][1], matches[1][2], matches[1][3], matches[1][4]);
    const body = lines.slice(i + 1).join('\n').trim();
    if (!body || end <= start) { skipped++; continue; }
    cues.push({ start, end, text: body });
  }
  cues.sort((a, b) => a.start - b.start);
  return { cues, skipped };
}

/** Build text clips from cues on the given track (absolute times). */
export function subtitleClipsFromCues(cues: SubtitleCue[], trackId: string): Clip[] {
  return cues.map((c, i) => ({
    id: uid(), trackId, assetId: null,
    name: `Subtitle ${i + 1}`, type: 'text' as const,
    start: Math.round(c.start * 1000) / 1000,
    duration: Math.round((c.end - c.start) * 1000) / 1000,
    in: 0, out: Math.round((c.end - c.start) * 1000) / 1000,
    properties: defaultProperties({ text: c.text, fontSize: 40 }),
    keyframes: [], characterId: null,
  }));
}

export function formatSrtTime(t: number): string {
  const clamped = Math.max(0, t);
  const ms = Math.round((clamped - Math.floor(clamped)) * 1000);
  const totalSec = Math.floor(clamped);
  const hh = String(Math.floor(totalSec / 3600)).padStart(2, '0');
  const mm = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
  const ss = String(totalSec % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss},${String(ms).padStart(3, '0')}`;
}

/** Serialise text clips (any track) to SubRip: sorted by start, empty
 * texts skipped, cue text kept verbatim (multi-line preserved). */
export function toSrt(clips: Clip[]): string {
  const usable = clips
    .filter(c => c.type === 'text' && (c.properties.text || '').trim() !== '')
    .sort((a, b) => a.start - b.start);
  return usable.map((c, i) =>
    `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.start + c.duration)}\n${c.properties.text.trim()}\n`,
  ).join('\n');
}
