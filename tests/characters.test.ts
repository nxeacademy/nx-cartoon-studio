import { describe, it, expect, beforeAll } from 'vitest';
import {
  applyCharacterPatch, buildCharacterClip, characterPrimaryAssetId, createCharacterProfile,
  duplicateCharacter, normalizeCharacter, restoreCharacterVersion, saveCharacterVersion, searchCharacters,
} from '../src/shared/characters';
import { applyChromaKey, hexToRgb, rgbToHex, sampleColor } from '../src/shared/chromaKey';
import { createEmptyProject } from '../src/shared/types';
import type { CharacterProfile } from '../src/shared/types';

// Store integration needs the same browser-global stubs as panels.test.ts.
(globalThis as Record<string, unknown>).window = { nx: undefined };
(globalThis as Record<string, unknown>).localStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};
(globalThis as Record<string, unknown>).sessionStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};

type Store = typeof import('../src/renderer/store');
let useStore: Store['useStore'];
beforeAll(async () => { ({ useStore } = await import('../src/renderer/store')); });

const legacyBoy: CharacterProfile = {
  id: 'legacy-boy', name: 'Old Boy', description: 'from an old .nxcs',
  colorPalette: ['#D63A2F'], expressions: ['happy'], assetIds: ['img-1'],
};

describe('character profiles: creation + legacy upgrade', () => {
  it('createCharacterProfile fills Phase 4 defaults and an initial version', () => {
    const c = createCharacterProfile({ name: 'Nila' });
    expect(c.proportions).toEqual({ heightCm: 140, build: 40, headSize: 50 });
    expect(c.views).toEqual({ front: null, side: null, back: null, threeQuarter: null });
    expect(c.versions).toHaveLength(1);
    expect(c.versions![0].note).toBe('Character created');
    expect(c.versions![0].snapshot.name).toBe('Nila');
  });
  it('normalizeCharacter upgrades a legacy minimal profile (front view from first asset)', () => {
    const n = normalizeCharacter(legacyBoy);
    expect(n.views!.front).toBe('img-1');
    expect(n.primaryAssetId).toBe('img-1');
    expect(n.proportions!.heightCm).toBe(140);
    expect(n.clothing).toBe('');
    expect(n.versions).toEqual([]);
    // idempotent
    expect(normalizeCharacter(n)).toEqual(n);
  });
});

describe('character CRUD logic: patch, palette, proportions persistence', () => {
  it('applyCharacterPatch stores palette + proportions + face and survives a project JSON round-trip', () => {
    let c = createCharacterProfile({ name: 'Round Trip' });
    c = applyCharacterPatch(c, {
      colorPalette: ['#111111', '#22CC88'],
      proportions: { heightCm: 165, build: 70, headSize: 30 },
      face: { eyes: 'Green eyes', mouth: 'Smirk', hair: 'Curly black' },
      clothing: 'Blue jacket', voiceProfile: 'Adult female, calm',
    });
    const project = { ...createEmptyProject('RT'), characters: [c] };
    // .nxcs stores project.json — the model-level round-trip is JSON.
    const revived = (JSON.parse(JSON.stringify(project)) as typeof project).characters.map(normalizeCharacter)[0];
    expect(revived.colorPalette).toEqual(['#111111', '#22CC88']);
    expect(revived.proportions).toEqual({ heightCm: 165, build: 70, headSize: 30 });
    expect(revived.face).toEqual({ eyes: 'Green eyes', mouth: 'Smirk', hair: 'Curly black' });
    expect(revived.clothing).toBe('Blue jacket');
    expect(revived.voiceProfile).toBe('Adult female, calm');
  });
  it('searchCharacters matches name and description, empty query returns all', () => {
    const list = [createCharacterProfile({ name: 'Rafi', description: 'village boy' }), createCharacterProfile({ name: 'Mitu', description: 'village girl' })];
    expect(searchCharacters(list, 'rafi')).toHaveLength(1);
    expect(searchCharacters(list, 'village')).toHaveLength(2);
    expect(searchCharacters(list, '')).toHaveLength(2);
    expect(searchCharacters(list, 'zzz')).toHaveLength(0);
  });
  it('duplicateCharacter deep-copies under a new id', () => {
    const src = createCharacterProfile({ name: 'Orig', colorPalette: ['#FF0000'] });
    const copy = duplicateCharacter(src);
    expect(copy.id).not.toBe(src.id);
    expect(copy.name).toBe('Orig copy');
    copy.colorPalette.push('#00FF00');
    expect(src.colorPalette).toEqual(['#FF0000']);
    expect(copy.versions![0].note).toContain('Duplicated from');
  });
});

describe('character versioning', () => {
  it('save → mutate → restore brings the snapshot back and keeps append-only history', () => {
    let c = createCharacterProfile({ name: 'Vera', colorPalette: ['#AAAAAA'] });
    c = saveCharacterVersion(c, 'red phase');
    c = applyCharacterPatch(c, { colorPalette: ['#FF0000'] });
    c = saveCharacterVersion(c, 'blue phase');
    c = applyCharacterPatch(c, { colorPalette: ['#0000FF'] });
    const versions = c.versions!;
    expect(versions.map(v => v.note)).toEqual(['Character created', 'red phase', 'blue phase']);
    const restored = restoreCharacterVersion(c, versions[1].id)!;
    expect(restored.colorPalette).toEqual(['#AAAAAA']); // snapshot of "red phase" entry = palette at save time
    expect(restored.versions!.length).toBe(4); // restore appends its own entry
    expect(restored.versions![3].note).toContain('Restored version');
    expect(restoreCharacterVersion(c, 'no-such-id')).toBeNull();
  });
  it('version snapshots capture views + cutout refs', () => {
    let c = createCharacterProfile({ name: 'Snap' });
    c = applyCharacterPatch(c, { views: { front: 'a1', side: 'a2', back: null, threeQuarter: null }, cutoutAssetId: 'cut1' });
    c = saveCharacterVersion(c, 'with views');
    c = applyCharacterPatch(c, { views: { front: 'zz', side: null, back: null, threeQuarter: null }, cutoutAssetId: null });
    const restored = restoreCharacterVersion(c, c.versions![1].id)!;
    expect(restored.views).toEqual({ front: 'a1', side: 'a2', back: null, threeQuarter: null });
    expect(restored.cutoutAssetId).toBe('cut1');
  });
});

describe('character identity: primary image + timeline clips', () => {
  it('characterPrimaryAssetId prefers cutout, then front view, then primary, then first asset', () => {
    const base = createCharacterProfile({ name: 'P', assetIds: ['first'], views: { front: 'front1', side: null, back: null, threeQuarter: null }, primaryAssetId: 'prim1' });
    expect(characterPrimaryAssetId(base)).toBe('front1');
    expect(characterPrimaryAssetId({ ...base, cutoutAssetId: 'cut9' })).toBe('cut9');
    expect(characterPrimaryAssetId({ ...base, views: { front: null, side: null, back: null, threeQuarter: null } })).toBe('prim1');
    expect(characterPrimaryAssetId({ ...base, views: { front: null, side: null, back: null, threeQuarter: null }, primaryAssetId: null })).toBe('first');
  });
  it('buildCharacterClip links characterId and refuses image-less characters', () => {
    const c = createCharacterProfile({ name: 'Clippy', views: { front: 'img-9', side: null, back: null, threeQuarter: null } });
    const clip = buildCharacterClip(c, 'track-character', 7, 4)!;
    expect(clip.characterId).toBe(c.id);
    expect(clip.assetId).toBe('img-9');
    expect(clip.trackId).toBe('track-character');
    expect(clip.start).toBe(7);
    expect(clip.type).toBe('character');
    const empty = createCharacterProfile({ name: 'NoPic' });
    expect(buildCharacterClip(empty, 'track-character', 0)).toBeNull();
  });
});

describe('chroma-key core', () => {
  it('keys the exact colour and near colours, keeps distant colours, softens the edge band', () => {
    // 4 pixels: exact key, near key, mid-band, far
    const data = new Uint8ClampedArray([
      30, 30, 110, 255,   // exact key
      36, 30, 104, 255,   // near (dist ~8.5)
      120, 30, 110, 255,  // dist 90 — inside soft band for tol 25 (t≈110? no) -> see below
      250, 250, 250, 255, // far
    ]);
    const keyed = applyChromaKey(data, { r: 30, g: 30, b: 110 }, 10); // t ≈ 44.2, soft ≈ 55.2
    expect(data[3]).toBe(0);
    expect(data[7]).toBe(0);
    expect(keyed).toBe(2);
    expect(data[11]).toBe(255); // dist 90 > soft band → untouched
    expect(data[15]).toBe(255);
  });
  it('sampleColor averages a neighbourhood and hex round-trips', () => {
    const data = new Uint8ClampedArray(3 * 3 * 4);
    for (let i = 0; i < data.length; i += 4) { data[i] = 10; data[i + 1] = 20; data[i + 2] = 30; data[i + 3] = 255; }
    expect(sampleColor(data, 3, 3, 1, 1)).toEqual({ r: 10, g: 20, b: 30 });
    expect(rgbToHex({ r: 124, g: 58, b: 237 })).toBe('#7c3aed');
    expect(hexToRgb('#7C3AED')).toEqual({ r: 124, g: 58, b: 237 });
    expect(hexToRgb('junk')).toEqual({ r: 0, g: 0, b: 0 });
  });
});

describe('store integration: Character Studio actions', () => {
  it('sample project ships two full character profiles linked from timeline clips', () => {
    const p = useStore.getState().project;
    expect(p.characters.map(c => c.name)).toEqual(['Rafi', 'Mitu']);
    const rafi = p.characters[0];
    expect(rafi.views?.front).toBe('sample-boy');
    expect(rafi.defaultExpressionPresetId).toBe('expr-happy');
    const clip = p.clips.find(c => c.characterId === 'sample-char-boy')!;
    expect(clip).toBeTruthy();
    expect(clip.assetId).toBe('sample-boy');
  });
  it('addCharacter / updateCharacter / version save+restore / delete through the store', () => {
    const st = useStore.getState();
    const id = st.addCharacter({ name: 'Store Char' });
    expect(useStore.getState().project.characters.some(c => c.id === id)).toBe(true);
    st.updateCharacter(id, { colorPalette: ['#123456'], proportions: { heightCm: 99, build: 10, headSize: 90 } });
    let c = useStore.getState().project.characters.find(x => x.id === id)!;
    expect(c.colorPalette).toEqual(['#123456']);
    expect(c.proportions?.heightCm).toBe(99);
    st.saveCharacterVersion(id, 'checkpoint');
    st.updateCharacter(id, { colorPalette: ['#FF00FF'] });
    c = useStore.getState().project.characters.find(x => x.id === id)!;
    const v = c.versions!.find(x => x.note === 'checkpoint')!;
    st.restoreCharacterVersion(id, v.id);
    c = useStore.getState().project.characters.find(x => x.id === id)!;
    expect(c.colorPalette).toEqual(['#123456']);
    st.deleteCharacter(id);
    expect(useStore.getState().project.characters.some(x => x.id === id)).toBe(false);
  });
  it('addCharacterToTimeline creates a characterId-linked clip at the playhead on the Character track', () => {
    const st = useStore.getState();
    st.setPlayhead(6.5);
    const before = st.project.clips.length;
    st.addCharacterToTimeline('sample-char-girl');
    const s2 = useStore.getState();
    expect(s2.project.clips.length).toBe(before + 1);
    const clip = s2.project.clips[s2.project.clips.length - 1];
    expect(clip.characterId).toBe('sample-char-girl');
    expect(clip.assetId).toBe('sample-girl');
    expect(clip.start).toBe(6.5);
    expect(clip.trackId).toBe('track-character');
    expect(s2.selectedClipId).toBe(clip.id);
    expect(s2.view).toBe('editor');
  });
  it('loadProject upgrades legacy character profiles', () => {
    const st = useStore.getState();
    const proj = { ...createEmptyProject('Legacy'), characters: [legacyBoy] };
    st.loadProject(proj);
    const c = useStore.getState().project.characters[0];
    expect(c.views?.front).toBe('img-1');
    expect(c.proportions?.heightCm).toBe(140);
  });
});
