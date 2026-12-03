import { describe, expect, it } from 'vitest';
import { formatSrtTime, parseSrt, subtitleClipsFromCues, toSrt } from '../src/shared/subtitles';
import { defaultProperties, uid } from '../src/shared/types';
import type { Clip } from '../src/shared/types';

const SAMPLE = `1
00:00:01,000 --> 00:00:03,500
Hello village!

2
00:00:04.000 --> 00:00:06,250
Second line
with two rows

not a cue at all

3
00:01:00,000 --> 00:01:02,000
Last one
`;

describe('SubRip subtitles (Phase 10)', () => {
  it('parses indexed cues, mixed decimal separators and multi-line text', () => {
    const { cues, skipped } = parseSrt(SAMPLE);
    expect(cues).toHaveLength(3);
    expect(skipped).toBe(1); // the "not a cue at all" block
    expect(cues[0]).toEqual({ start: 1, end: 3.5, text: 'Hello village!' });
    expect(cues[1].start).toBe(4);
    expect(cues[1].end).toBeCloseTo(6.25, 5);
    expect(cues[1].text).toBe('Second line\nwith two rows');
    expect(cues[2].start).toBe(60);
  });

  it('tolerates BOM, CRLF and missing indices; rejects empty/inverted cues', () => {
    const srt = '﻿00:00:00,500 --> 00:00:02,000\r\nNo index here\r\n\r\n1\r\n00:00:05,000 --> 00:00:04,000\r\nInverted\r\n';
    const { cues, skipped } = parseSrt(srt);
    expect(cues).toHaveLength(1);
    expect(cues[0].text).toBe('No index here');
    expect(skipped).toBe(1);
    expect(parseSrt('').cues).toHaveLength(0);
    expect(parseSrt('total garbage').cues).toHaveLength(0);
  });

  it('turns cues into ordinary text clips at absolute times', () => {
    const { cues } = parseSrt(SAMPLE);
    const clips = subtitleClipsFromCues(cues, 'track-text');
    expect(clips).toHaveLength(3);
    expect(clips[0]).toMatchObject({ trackId: 'track-text', type: 'text', assetId: null, start: 1, duration: 2.5 });
    expect(clips[0].properties.text).toBe('Hello village!');
    expect(clips[1].properties.text).toContain('two rows');
  });

  it('formats SRT timestamps with millisecond padding', () => {
    expect(formatSrtTime(0)).toBe('00:00:00,000');
    expect(formatSrtTime(61.5)).toBe('00:01:01,500');
    expect(formatSrtTime(3661.25)).toBe('01:01:01,250');
  });

  it('serialises text clips and round-trips through the parser', () => {
    const mk = (start: number, duration: number, text: string): Clip => ({
      id: uid(), trackId: 'track-text', assetId: null, name: 't', type: 'text',
      start, duration, in: 0, out: duration, properties: defaultProperties({ text }), keyframes: [],
    });
    const videoClip: Clip = { ...mk(0, 1, 'not text'), type: 'video' };
    const clips = [mk(4, 2.25, 'Second'), mk(1, 2.5, 'First'), mk(9, 1, '   '), videoClip];
    const srt = toSrt(clips);
    expect(srt).toContain('00:00:01,000 --> 00:00:03,500');
    const back = parseSrt(srt);
    expect(back.cues).toHaveLength(2); // sorted, empty + non-text excluded
    expect(back.cues[0].text).toBe('First');
    expect(back.cues[1].text).toBe('Second');
    expect(toSrt([])).toBe('');
  });
});
