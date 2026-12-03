# Lip-Sync — mapping tables

`generateLipSync(text, durationSeconds)` turns dialogue into editable
mouth keyframes (`mouth.scaleY` = open, `mouth.scaleX` = width,
`mouth.round` = lip rounding, plus a gentle `jaw.y` track).

The text mapper (`mapping.ts`) emits one unit per spoken beat.
Consecutive identical visemes collapse into one unit (co-articulation),
and keyframes are placed at unit centres with `easeInOut` segments so
the mouth eases between shapes instead of snapping. Spaces and
punctuation become **pause units** keyframed to the closed `rest` shape.

## Visemes

| Viseme | Mouth | Sounds |
|---|---|---|
| `rest` | closed | silence, pauses |
| `A` | wide open | a, আ, অ |
| `E` | spread, mid open | e, এ |
| `I` | wide, slight open | i, ee, ই |
| `O` | rounded, open | o, ও |
| `U` | rounded, tight | u, oo, w, উ |
| `FV` | lip-to-teeth | f, v, ফ |
| `L` | tongue tip | l, ল |
| `MBP` | lips pressed | m, b, p, ম ব প ভ |
| `wide` | dental spread | t d s z n r, ট ড স র … |
| `TH` | tongue out | th, থ দ |

## English rules

- Digraphs first: `th→TH`, `sh→wide`, `ch→E`, `ee→I`, `oo→U`,
  `ou/ow→O`, `ai/ay→A`, `ph→FV`, `ng→E`.
- Vowels: `a→A e→E i→I o→O u→U`.
- Consonants: `m b p→MBP`, `f v→FV`, `l→L`, `w→U`,
  `t d s z n r x→wide`, `k g h c q→E`, `y j→I/E`.

## Bangla rules

- Independent vowels: অ আ→A, ই ঈ ঋ→I, উ ঊ→U, এ ঐ→E, ও ঔ→O.
- Matras (া ি ী ু ূ ৃ ে ৈ ো ৌ) **recolour the preceding consonant's
  viseme** to the matra's vowel viseme (e.g. ক + া = কা → A).
- Consonants by articulation: ম ব প ভ→MBP, ফ→FV, ল→L, থ দ→TH,
  ট ঠ ড ঢ ণ ত ধ ন স শ ষ র ড় ঢ়→wide, চ ছ জ ঝ ঞ ক খ গ ঘ ঙ হ য→E, য়→I.
- Signs: ং ঁ→MBP (nasal close), ঃ→E. The virama (্) is skipped — a
  conjunct counts as one beat.
- The danda (।) and all spaces/punctuation are pauses.

## Amplitude mode

`generateLipSyncFromAmplitude(samples, duration)` maps an audio volume
envelope to mouth openness (below `threshold` = closed). Samples above
1 are peak-normalised first.

## Manual correction

All output is plain `PropertyTrack` keyframes — move, retime or delete
any keyframe in the timeline editor like any other animation data.
