import type {
  CharacterProfile, CharacterSnapshot, CharacterVersion, CharacterViews, Clip,
} from './types';
import { defaultProperties, uid } from './types';

/**
 * Character Studio logic (Phase 4) — pure functions over CharacterProfile.
 *
 * Identity model: a character is ONE profile stored in project.characters
 * (persisted inside the .nxcs project file). Timeline clips reference the
 * profile via Clip.characterId, so the same character keeps the same
 * palette / turnaround views / expressions / versions across every scene.
 * Editing the profile updates the identity everywhere; clips keep their
 * own keyframes/transforms.
 *
 * Versioning: editing fields does NOT auto-version (that would flood the
 * history while typing). "Save version" captures an immutable snapshot of
 * the appearance fields + image refs; restoring a version writes the
 * snapshot back AND appends a new "Restored …" version, so history is
 * append-only and a restore can itself be undone by restoring again.
 */

export function emptyViews(): CharacterViews {
  return { front: null, side: null, back: null, threeQuarter: null };
}

export function snapshotOf(c: CharacterProfile): CharacterSnapshot {
  const n = normalizeCharacter(c);
  return {
    name: n.name, description: n.description, clothing: n.clothing!,
    colorPalette: [...n.colorPalette],
    proportions: { ...n.proportions! },
    face: { ...n.face! },
    voiceProfile: n.voiceProfile!,
    expressions: [...n.expressions],
    defaultExpressionPresetId: n.defaultExpressionPresetId ?? null,
    defaultPosePresetId: n.defaultPosePresetId ?? null,
    views: { ...n.views! },
    primaryAssetId: n.primaryAssetId ?? null,
    cutoutAssetId: n.cutoutAssetId ?? null,
    assetIds: [...n.assetIds],
  };
}

/** Upgrade a legacy/minimal profile (or a partial patch) to the full
 * Phase 4 shape with real defaults. Idempotent. */
export function normalizeCharacter(raw: CharacterProfile): CharacterProfile {
  const views: CharacterViews = { ...emptyViews(), ...(raw.views || {}) };
  // Legacy profiles only had assetIds — the first image becomes the front view.
  if (!views.front && !raw.primaryAssetId && raw.assetIds && raw.assetIds.length > 0) {
    views.front = raw.assetIds[0];
  }
  const primaryAssetId = raw.primaryAssetId ?? views.front ?? raw.cutoutAssetId ?? (raw.assetIds?.[0] ?? null);
  return {
    id: raw.id,
    name: raw.name || 'Unnamed character',
    description: raw.description || '',
    colorPalette: raw.colorPalette ? [...raw.colorPalette] : [],
    expressions: raw.expressions ? [...raw.expressions] : [],
    assetIds: raw.assetIds ? [...raw.assetIds] : [],
    clothing: raw.clothing ?? '',
    proportions: {
      heightCm: raw.proportions?.heightCm ?? 140,
      build: raw.proportions?.build ?? 40,
      headSize: raw.proportions?.headSize ?? 50,
    },
    face: {
      eyes: raw.face?.eyes ?? '',
      mouth: raw.face?.mouth ?? '',
      hair: raw.face?.hair ?? '',
    },
    voiceProfile: raw.voiceProfile ?? '',
    views,
    primaryAssetId,
    cutoutAssetId: raw.cutoutAssetId ?? null,
    defaultExpressionPresetId: raw.defaultExpressionPresetId ?? null,
    defaultPosePresetId: raw.defaultPosePresetId ?? null,
    faceAnchors: raw.faceAnchors ?? null,
    versions: raw.versions ? raw.versions.map(v => ({ ...v, snapshot: { ...v.snapshot, colorPalette: [...v.snapshot.colorPalette], expressions: [...v.snapshot.expressions], assetIds: [...v.snapshot.assetIds], views: { ...v.snapshot.views }, proportions: { ...v.snapshot.proportions }, face: { ...v.snapshot.face } } })) : [],
  };
}

export function createCharacterProfile(partial: Partial<CharacterProfile> = {}): CharacterProfile {
  const base = normalizeCharacter({
    id: partial.id ?? uid(),
    name: partial.name ?? 'New Character',
    description: partial.description ?? '',
    colorPalette: partial.colorPalette ?? ['#7C3AED'],
    expressions: partial.expressions ?? [],
    assetIds: partial.assetIds ?? [],
    ...partial,
  } as CharacterProfile);
  if (!base.versions || base.versions.length === 0) {
    base.versions = [{
      id: uid(), at: new Date().toISOString(), note: 'Character created',
      snapshot: snapshotOf(base),
    }];
  }
  return base;
}

/** Apply an appearance patch (no version is written — see header note). */
export function applyCharacterPatch(c: CharacterProfile, patch: Partial<CharacterProfile>): CharacterProfile {
  return normalizeCharacter({ ...normalizeCharacter(c), ...patch, id: c.id });
}

/** Capture the character's current appearance as a new version entry. */
export function saveCharacterVersion(c: CharacterProfile, note = 'Manual save'): CharacterProfile {
  const n = normalizeCharacter(c);
  const version: CharacterVersion = {
    id: uid(), at: new Date().toISOString(), note: note || 'Manual save', snapshot: snapshotOf(n),
  };
  return { ...n, versions: [...(n.versions || []), version] };
}

/** Restore a saved version's appearance fields + image refs. Appends a new
 * version recording the restore, so no history is ever lost. Returns null
 * when the version id does not exist. */
export function restoreCharacterVersion(c: CharacterProfile, versionId: string): CharacterProfile | null {
  const n = normalizeCharacter(c);
  const v = (n.versions || []).find(x => x.id === versionId);
  if (!v) return null;
  const s = v.snapshot;
  const restored = normalizeCharacter({
    ...n,
    name: s.name, description: s.description, clothing: s.clothing,
    colorPalette: [...s.colorPalette], expressions: [...s.expressions],
    proportions: { ...s.proportions }, face: { ...s.face },
    voiceProfile: s.voiceProfile,
    defaultExpressionPresetId: s.defaultExpressionPresetId,
    defaultPosePresetId: s.defaultPosePresetId,
    views: { ...s.views }, primaryAssetId: s.primaryAssetId,
    cutoutAssetId: s.cutoutAssetId, assetIds: [...s.assetIds],
  });
  return {
    ...restored,
    versions: [...(n.versions || []), {
      id: uid(), at: new Date().toISOString(),
      note: `Restored version from ${new Date(v.at).toLocaleString()} (${v.note})`,
      snapshot: snapshotOf(restored),
    }],
  };
}

/** Deep-copy a character under a new id (palette/views/versions copied by
 * value — mutating the copy never touches the original). */
export function duplicateCharacter(c: CharacterProfile): CharacterProfile {
  const n = normalizeCharacter(c);
  const copy = normalizeCharacter({
    ...n, id: uid(), name: `${n.name} copy`,
    colorPalette: [...n.colorPalette], expressions: [...n.expressions], assetIds: [...n.assetIds],
    views: { ...n.views! }, proportions: { ...n.proportions! }, face: { ...n.face! },
    versions: [],
  });
  copy.versions = [{
    id: uid(), at: new Date().toISOString(), note: `Duplicated from "${n.name}"`,
    snapshot: snapshotOf(copy),
  }];
  return copy;
}

/** The image that represents this character: chroma-keyed cutout first,
 * then the front turnaround view, then the explicit primary, then any
 * attached asset. */
export function characterPrimaryAssetId(c: CharacterProfile): string | null {
  const n = normalizeCharacter(c);
  return n.cutoutAssetId ?? n.views!.front ?? n.primaryAssetId ?? n.assetIds[0] ?? null;
}

export function searchCharacters(list: CharacterProfile[], query: string): CharacterProfile[] {
  const q = query.trim().toLowerCase();
  if (!q) return list;
  return list.filter(c => c.name.toLowerCase().includes(q) || (c.description || '').toLowerCase().includes(q));
}

/** Build the Character-track clip for "Add to Timeline". The clip references
 * the character by id (identity) and its current primary image asset
 * (what the preview renders). Returns null when the character has no image
 * asset yet — the UI must say so instead of creating an empty clip. */
export function buildCharacterClip(c: CharacterProfile, trackId: string, start: number, duration = 4): Clip | null {
  const assetId = characterPrimaryAssetId(c);
  if (!assetId) return null;
  return {
    id: uid(), trackId, assetId, name: c.name, type: 'character',
    start, duration, in: 0, out: duration,
    properties: defaultProperties(), keyframes: [], characterId: c.id,
  };
}
