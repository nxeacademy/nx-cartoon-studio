/**
 * Viseme set for NX Cartoon Studio lip-sync.
 * Each viseme is a mouth shape expressed in the rig's mouth-node values:
 *   open  → mouth.scaleY (0 = closed, 1 = fully open)
 *   width → mouth.scaleX (1 = neutral width)
 *   round → mouth.round  (0 = spread, 1 = fully rounded lips)
 */
export interface VisemeShape { open: number; width: number; round: number; }

export type VisemeId =
  | 'rest'   // closed / silent
  | 'A'      // wide open (আ, "ah")
  | 'E'      // spread mid (এ, "eh")
  | 'I'      // wide smile-like (ই, "ee")
  | 'O'      // rounded open (ও, "oh")
  | 'U'      // rounded tight (উ, "oo")
  | 'FV'     // lower lip to upper teeth (ফ, f/v)
  | 'L'      // tongue-tip (ল, l)
  | 'MBP'    // lips pressed (ম ব প, m/b/p)
  | 'wide'   // dental/alveolar spread (t d s z n r, ট ড স র)
  | 'TH';    // tongue between teeth (th, থ)

export const VISEMES: Record<VisemeId, VisemeShape> = {
  rest: { open: 0.04, width: 0.95, round: 0 },
  A: { open: 0.95, width: 1.05, round: 0 },
  E: { open: 0.45, width: 1.15, round: 0 },
  I: { open: 0.28, width: 1.3, round: 0 },
  O: { open: 0.65, width: 0.72, round: 0.85 },
  U: { open: 0.3, width: 0.55, round: 1 },
  FV: { open: 0.22, width: 1.05, round: 0 },
  L: { open: 0.5, width: 1.0, round: 0 },
  MBP: { open: 0.02, width: 1.0, round: 0 },
  wide: { open: 0.35, width: 1.2, round: 0 },
  TH: { open: 0.4, width: 1.05, round: 0 },
};
