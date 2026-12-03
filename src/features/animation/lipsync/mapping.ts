import type { VisemeId } from './visemes';
import { lookupWordVisemes } from './dictionary';

/**
 * Text → viseme mapping for English and Bangla.
 *
 * The text is split into words and pauses. Each WORD is first looked up
 * in the pronunciation dictionary (dictionary.ts) — a hit produces the
 * stored viseme sequence (units flagged `dict: true`); a miss falls
 * back to the grapheme rules below, which walk the word's characters
 * and emit one unit per spoken beat. Pauses (spaces/punctuation,
 * including the Bangla danda ।) close the mouth, as before.
 * Consecutive identical visemes are collapsed (co-articulation).
 * Full mapping tables are documented in README.md in this folder.
 */
export type LipUnit =
  | { kind: 'viseme'; viseme: VisemeId; source: string; dict?: boolean }
  | { kind: 'pause'; source: string };

// ---------------------------------------------------------------- English
const EN_VOWELS: Record<string, VisemeId> = { a: 'A', e: 'E', i: 'I', o: 'O', u: 'U' };
const EN_CONS: Record<string, VisemeId> = {
  m: 'MBP', b: 'MBP', p: 'MBP',
  f: 'FV', v: 'FV',
  l: 'L',
  w: 'U',
  t: 'wide', d: 'wide', s: 'wide', z: 'wide', n: 'wide', r: 'wide',
  k: 'E', g: 'E', h: 'E', y: 'I', j: 'E', c: 'E', x: 'wide', q: 'E',
};
const EN_DIGRAPHS: Record<string, VisemeId> = {
  th: 'TH', sh: 'wide', ch: 'E', ee: 'I', oo: 'U', ou: 'O', ow: 'O',
  ai: 'A', ay: 'A', ph: 'FV', ng: 'E',
};

// ----------------------------------------------------------------- Bangla
// Independent vowels
const BN_VOWELS: Record<string, VisemeId> = {
  'অ': 'A', 'আ': 'A', 'ই': 'I', 'ঈ': 'I', 'উ': 'U', 'ঊ': 'U',
  'ঋ': 'I', 'এ': 'E', 'ঐ': 'E', 'ও': 'O', 'ঔ': 'O',
};
// Dependent vowel signs (matras) — replace the consonant's viseme
const BN_MATRAS: Record<string, VisemeId> = {
  'া': 'A', 'ি': 'I', 'ী': 'I', 'ু': 'U', 'ূ': 'U', 'ৃ': 'I',
  'ে': 'E', 'ৈ': 'E', 'ো': 'O', 'ৌ': 'O',
};
// Consonants grouped by articulation
const BN_CONS: Record<string, VisemeId> = {
  'ম': 'MBP', 'ব': 'MBP', 'প': 'MBP', 'ভ': 'MBP',
  'ফ': 'FV',
  'ল': 'L',
  'থ': 'TH', 'দ': 'TH',
  'ট': 'wide', 'ঠ': 'wide', 'ড': 'wide', 'ঢ': 'wide', 'ণ': 'wide',
  'ত': 'wide', 'ধ': 'wide', 'ন': 'wide', 'স': 'wide', 'শ': 'wide',
  'ষ': 'wide', 'র': 'wide', 'ড়': 'wide', 'ঢ়': 'wide', 'চ': 'E', 'ছ': 'E',
  'জ': 'E', 'ঝ': 'E', 'ঞ': 'E', 'ক': 'E', 'খ': 'E', 'গ': 'E', 'ঘ': 'E',
  'ঙ': 'E', 'হ': 'E', 'য়': 'I', 'য': 'E',
};
const BN_SIGNS: Record<string, VisemeId> = {
  'ং': 'MBP', // anusvara closes to a nasal hum
  'ঃ': 'E',   // visarga — breathy release
  'ঁ': 'MBP', // chandrabindu — nasal
};
const BN_VIRAMA = '্';

const PAUSE_CHARS = new Set([' ', '\t', '\n', '.', ',', '!', '?', ';', ':', '।', '…', '—', '-', '(', ')', '"', "'", '“', '”', '‘', '’']);

function pushViseme(units: LipUnit[], viseme: VisemeId, source: string): void {
  const last = units[units.length - 1];
  if (last && last.kind === 'viseme' && last.viseme === viseme) {
    last.source += source; // collapse repeats — co-articulation
    return;
  }
  units.push({ kind: 'viseme', viseme, source });
}

function pushPause(units: LipUnit[], source: string): void {
  const last = units[units.length - 1];
  if (last && last.kind === 'pause') { last.source += source; return; }
  units.push({ kind: 'pause', source });
}

/** Grapheme-rule fallback: map one word's characters to lip units. */
function mapWordGraphemes(word: string, units: LipUnit[]): void {
  const chars = [...word];
  let i = 0;
  while (i < chars.length) {
    const ch = chars[i];
    const next = chars[i + 1] ?? '';

    if (PAUSE_CHARS.has(ch)) { pushPause(units, ch); i++; continue; }

    // English digraphs first
    const pair = (ch + next).toLowerCase();
    if (EN_DIGRAPHS[pair] && /[a-z]/i.test(ch)) {
      pushViseme(units, EN_DIGRAPHS[pair], ch + next); i += 2; continue;
    }
    const lower = ch.toLowerCase();
    if (EN_VOWELS[lower]) { pushViseme(units, EN_VOWELS[lower], ch); i++; continue; }
    if (EN_CONS[lower]) { pushViseme(units, EN_CONS[lower], ch); i++; continue; }

    // Bangla
    if (BN_VOWELS[ch]) { pushViseme(units, BN_VOWELS[ch], ch); i++; continue; }
    if (BN_MATRAS[ch]) {
      // A matra colours the preceding consonant: replace its viseme.
      const last = units[units.length - 1];
      if (last && last.kind === 'viseme') { last.viseme = BN_MATRAS[ch]; last.source += ch; }
      else pushViseme(units, BN_MATRAS[ch], ch);
      i++; continue;
    }
    if (ch === BN_VIRAMA) { i++; continue; } // conjunct joiner — no beat of its own
    if (BN_SIGNS[ch]) { pushViseme(units, BN_SIGNS[ch], ch); i++; continue; }
    if (BN_CONS[ch]) { pushViseme(units, BN_CONS[ch], ch); i++; continue; }

    // Digits / unknown symbols: skip without a beat
    i++;
  }
}

/** Convert dialogue text (English, Bangla, or mixed) into lip units. */
export function textToLipUnits(text: string): LipUnit[] {
  const units: LipUnit[] = [];
  const chars = [...text];
  let word = '';
  const flushWord = () => {
    if (!word) return;
    const dict = lookupWordVisemes(word);
    if (dict) {
      for (const viseme of dict) {
        pushViseme(units, viseme, word); // collapses repeats — co-articulation
        const u = units[units.length - 1];
        if (u && u.kind === 'viseme') u.dict = true;
      }
    } else {
      mapWordGraphemes(word, units);
    }
    word = '';
  };
  for (const ch of chars) {
    if (PAUSE_CHARS.has(ch)) { flushWord(); pushPause(units, ch); }
    else word += ch;
  }
  flushWord();
  return units;
}
