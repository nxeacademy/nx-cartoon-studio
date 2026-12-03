import { describe, expect, it } from 'vitest';
import { BN_WORD_VISEMES, EN_WORD_VISEMES, lookupWordVisemes } from '../lipsync/dictionary';
import { textToLipUnits } from '../lipsync/mapping';
import { generateLipSync } from '../lipsync/generate';

const visemesOf = (text: string) =>
  textToLipUnits(text).filter((u) => u.kind === 'viseme').map((u) => (u as { viseme: string }).viseme);

describe('pronunciation dictionary', () => {
  it('has a real vocabulary (≥55 English, ≥40 Bangla words)', () => {
    expect(Object.keys(EN_WORD_VISEMES).length).toBeGreaterThanOrEqual(55);
    expect(Object.keys(BN_WORD_VISEMES).length).toBeGreaterThanOrEqual(40);
  });
  it('looks up English case-insensitively and misses unknown words', () => {
    expect(lookupWordVisemes('Hello')).toEqual(['E', 'L', 'O']);
    expect(lookupWordVisemes('flibberty')).toBeNull();
    expect(lookupWordVisemes('')).toBeNull();
  });
  it('dictionary keeps the consonant onset that matra-merging drops (ভালো, আমি)', () => {
    // Grapheme rules alone give ভালো = [A, L, O] (ভ replaced by its া matra)
    // and আমি = [A, I] (ম replaced by ি). The dictionary restores onsets.
    expect(visemesOf('ভালো')).toEqual(['MBP', 'A', 'L', 'O']);
    expect(visemesOf('আমি')).toEqual(['A', 'MBP', 'I']);
    const units = textToLipUnits('ভালো');
    expect(units.every((u) => u.kind !== 'viseme' || (u as { dict?: boolean }).dict)).toBe(true);
  });
  it('dictionary fixes silent letters and diphthongs (phone, night, one)', () => {
    expect(visemesOf('phone')).toEqual(['FV', 'O', 'wide']); // no trailing silent-e beat
    expect(visemesOf('night')).toEqual(['wide', 'A', 'wide']); // one A-glide, not I+E
    expect(visemesOf('one')).toEqual(['U', 'wide']); // W onset present
  });
  it('unknown words still use the grapheme rules, unchanged', () => {
    // "zebra" is not in the dictionary: z→wide, e→E, b→MBP, r→wide, a→A
    expect(visemesOf('zebra')).toEqual(['wide', 'E', 'MBP', 'wide', 'A']);
    expect(textToLipUnits('zebra').some((u) => u.kind === 'viseme' && (u as { dict?: boolean }).dict)).toBe(false);
  });
  it('Bangla punctuation still produces closed-mouth pauses between dictionary words', () => {
    const units = textToLipUnits('ভালো! বন্ধু।');
    const kinds = units.map((u) => u.kind);
    expect(kinds).toContain('pause');
    // the danda । ends the sentence with a pause, like before
    expect(units[units.length - 1].kind).toBe('pause');
    const result = generateLipSync('ভালো! বন্ধু।', 3);
    expect(result.dictionaryWords).toEqual(expect.arrayContaining(['ভালো', 'বন্ধু']));
    expect(result.visemeTimeline.some((v) => v.viseme === 'pause')).toBe(true);
  });
  it('mixed sentence: dictionary words + fallback words + pauses in order', () => {
    const units = textToLipUnits('Hello বন্ধু, zebra!');
    const seq = units.map((u) => (u.kind === 'pause' ? '⏸' : (u as { viseme: string }).viseme));
    expect(seq).toEqual(['E', 'L', 'O', '⏸', 'MBP', 'O', 'wide', 'U', '⏸', 'wide', 'E', 'MBP', 'wide', 'A', '⏸']);
  });
});
