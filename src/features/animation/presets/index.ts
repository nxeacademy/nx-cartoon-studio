import type { AnimationPreset, PresetCategory } from '../types';
import { BODY_PRESETS } from './body';
import { HEAD_PRESETS } from './head';
import { FACIAL_PRESETS } from './facial';
import { EXTRA_PRESETS } from './extra';

export { BODY_PRESETS } from './body';
export { HEAD_PRESETS } from './head';
export { FACIAL_PRESETS } from './facial';
export { EXTRA_PRESETS } from './extra';

/** The complete stored preset library for the Animation section.
 * 43 originals + 8 Phase 5 additions (extra.ts) = 51. */
export const ALL_PRESETS: AnimationPreset[] = [
  ...BODY_PRESETS,
  ...HEAD_PRESETS,
  ...FACIAL_PRESETS,
  ...EXTRA_PRESETS,
];

const BY_ID = new Map(ALL_PRESETS.map((p) => [p.id, p]));

export function getPresetById(id: string): AnimationPreset | undefined {
  return BY_ID.get(id);
}

export function presetsByCategory(category: PresetCategory): AnimationPreset[] {
  return ALL_PRESETS.filter((p) => p.category === category);
}

export function searchPresets(query: string): AnimationPreset[] {
  const q = query.trim().toLowerCase();
  if (!q) return ALL_PRESETS;
  return ALL_PRESETS.filter(
    (p) => p.name.toLowerCase().includes(q) || p.id.includes(q) || p.category.includes(q),
  );
}
