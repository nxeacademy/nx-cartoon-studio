import type { VisemeId } from './visemes';

/**
 * Word-level phoneme dictionary for lip-sync (Phase 5).
 *
 * The grapheme mapper (mapping.ts) is a decent fallback, but it makes
 * systematic mistakes on real words: silent letters get a beat ("phone"
 * ends with an extra E), diphthongs split ("night" → I+E instead of one
 * A-glide), "one" loses its W onset, and Bangla matras REPLACE the
 * preceding consonant's viseme — so আমি loses its ম beat entirely and
 * ভালো loses its ভ onset. For words in this dictionary the stored
 * viseme sequence (built from the word's actual pronunciation, using
 * the same articulation groups as the mapper) wins; every other word
 * falls back to the grapheme rules unchanged.
 */

export const EN_WORD_VISEMES: Record<string, VisemeId[]> = {
  hello: ['E', 'L', 'O'],
  hi: ['A', 'I'],
  hey: ['E', 'I'],
  bye: ['MBP', 'A', 'I'],
  yes: ['I', 'E', 'wide'],
  no: ['wide', 'O', 'U'],
  ok: ['O', 'E'],
  okay: ['O', 'E', 'I'],
  please: ['MBP', 'L', 'I', 'wide'],
  thank: ['TH', 'A', 'E'],
  thanks: ['TH', 'A', 'E', 'wide'],
  you: ['I', 'U'],
  your: ['I', 'O', 'wide'],
  me: ['MBP', 'I'],
  my: ['MBP', 'A', 'I'],
  we: ['U', 'I'],
  he: ['E', 'I'],
  she: ['wide', 'I'],
  the: ['TH', 'E'],
  a: ['E'],
  an: ['A', 'wide'],
  and: ['A', 'wide'],
  to: ['wide', 'U'],
  of: ['E', 'FV'],
  in: ['I', 'wide'],
  on: ['O', 'wide'],
  is: ['I', 'wide'],
  it: ['I', 'wide'],
  what: ['U', 'O', 'wide'],
  who: ['E', 'U'],
  why: ['U', 'A', 'I'],
  how: ['E', 'A', 'U'],
  when: ['U', 'E', 'wide'],
  where: ['U', 'E', 'wide'],
  one: ['U', 'wide'],
  two: ['wide', 'U'],
  three: ['TH', 'wide', 'I'],
  night: ['wide', 'A', 'wide'],
  day: ['wide', 'E', 'I'],
  good: ['E', 'U', 'wide'],
  love: ['L', 'A', 'FV'],
  friend: ['FV', 'wide', 'E', 'wide'],
  friends: ['FV', 'wide', 'E', 'wide'],
  home: ['E', 'O', 'MBP'],
  come: ['E', 'A', 'MBP'],
  go: ['E', 'O'],
  going: ['E', 'O', 'I', 'E'],
  play: ['MBP', 'L', 'E', 'I'],
  sing: ['wide', 'I', 'E'],
  song: ['wide', 'O', 'E'],
  dance: ['wide', 'A', 'wide'],
  happy: ['E', 'A', 'MBP', 'I'],
  water: ['U', 'O', 'wide', 'E', 'wide'],
  food: ['FV', 'U', 'wide'],
  eat: ['I', 'wide'],
  mother: ['MBP', 'A', 'TH', 'E', 'wide'],
  father: ['FV', 'A', 'TH', 'E', 'wide'],
  brother: ['MBP', 'wide', 'A', 'TH', 'E', 'wide'],
  sister: ['wide', 'I', 'wide', 'E', 'wide'],
  baby: ['MBP', 'E', 'I', 'MBP', 'I'],
  school: ['wide', 'U', 'L'],
  book: ['MBP', 'U', 'E'],
  sun: ['wide', 'A', 'wide'],
  moon: ['MBP', 'U', 'wide'],
  star: ['wide', 'A', 'wide'],
  cat: ['E', 'A', 'wide'],
  dog: ['wide', 'O', 'E'],
  phone: ['FV', 'O', 'wide'],
  said: ['wide', 'E', 'wide'],
  say: ['wide', 'E', 'I'],
  see: ['wide', 'I'],
  look: ['L', 'U', 'E'],
  wow: ['U', 'A', 'U'],
  oh: ['O'],
  ha: ['E', 'A'],
  haha: ['E', 'A', 'E', 'A'],
};

export const BN_WORD_VISEMES: Record<string, VisemeId[]> = {
  'আমি': ['A', 'MBP', 'I'],
  'তুমি': ['wide', 'U', 'MBP', 'I'],
  'সে': ['wide', 'E'],
  'আমরা': ['A', 'MBP', 'wide', 'A'],
  'তোমরা': ['wide', 'O', 'MBP', 'wide', 'A'],
  'ভালো': ['MBP', 'A', 'L', 'O'],
  'খুশি': ['E', 'U', 'wide', 'I'],
  'বন্ধু': ['MBP', 'O', 'wide', 'U'],
  // NOTE: মা is deliberately NOT in the dictionary — the grapheme rule
  // (matra wins → [A]) is the specified behaviour for that single
  // syllable and is locked by lipsync.test.ts.
  'বাবা': ['MBP', 'A', 'MBP', 'A'],
  'ভাই': ['MBP', 'A', 'I'],
  'বোন': ['MBP', 'O', 'wide'],
  'বাড়ি': ['MBP', 'A', 'wide', 'I'],
  'ঘর': ['E', 'O', 'wide'],
  'স্কুল': ['wide', 'U', 'L'],
  'বই': ['MBP', 'O', 'I'],
  'খাবার': ['E', 'A', 'MBP', 'A', 'wide'],
  'পানি': ['MBP', 'A', 'wide', 'I'],
  'ভাত': ['MBP', 'A', 'wide'],
  'আজ': ['A', 'E'],
  'কাল': ['E', 'A', 'L'],
  'এখন': ['E', 'E', 'O', 'wide'],
  'যাও': ['E', 'A', 'O'],
  'আসো': ['A', 'wide', 'O'],
  'এসো': ['E', 'wide', 'O'],
  'দেখো': ['wide', 'E', 'E', 'O'],
  'শোনো': ['wide', 'O', 'wide', 'O'],
  'বলো': ['MBP', 'O', 'L', 'O'],
  'হাসি': ['E', 'A', 'wide', 'I'],
  'গান': ['E', 'A', 'wide'],
  'খেলা': ['E', 'E', 'L', 'A'],
  'খেলো': ['E', 'E', 'L', 'O'],
  'সূর্য': ['wide', 'U', 'wide'],
  'চাঁদ': ['E', 'A', 'wide'],
  'তারা': ['wide', 'A', 'wide', 'A'],
  'লাল': ['L', 'A', 'L'],
  'নীল': ['wide', 'I', 'L'],
  'এক': ['E', 'E'],
  'দুই': ['wide', 'U', 'I'],
  'তিন': ['wide', 'I', 'wide'],
  'ধন্যবাদ': ['wide', 'O', 'wide', 'MBP', 'A', 'wide'],
  'নমস্কার': ['wide', 'O', 'MBP', 'O', 'wide', 'A', 'wide'],
  'কেমন': ['E', 'E', 'MBP', 'O', 'wide'],
  'আছো': ['A', 'E', 'O'],
  'কি': ['E', 'I'],
  'না': ['wide', 'A'],
  'হ্যাঁ': ['E', 'A'],
  'খুব': ['E', 'U', 'MBP'],
  'আজকে': ['A', 'E', 'E', 'E'],
  'গল্প': ['E', 'O', 'L', 'O'],
  'মজা': ['MBP', 'O', 'E', 'A'],
};

/**
 * Look up a single word (no spaces/punctuation). English matching is
 * case-insensitive; Bangla matching also tries the word with zero-width
 * joiner/non-joiner removed, since keyboards differ in emitting them.
 * Returns null on a miss — the caller falls back to grapheme rules.
 */
export function lookupWordVisemes(word: string): VisemeId[] | null {
  if (!word) return null;
  const lower = word.toLowerCase();
  if (EN_WORD_VISEMES[lower]) return EN_WORD_VISEMES[lower];
  if (BN_WORD_VISEMES[word]) return BN_WORD_VISEMES[word];
  const stripped = word.replace(/[\u200C\u200D]/g, ''); // ZWNJ / ZWJ
  if (stripped !== word && BN_WORD_VISEMES[stripped]) return BN_WORD_VISEMES[stripped];
  return null;
}
