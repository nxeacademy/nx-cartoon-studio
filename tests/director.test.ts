import { describe, it, expect } from 'vitest';
import * as zlib from 'node:zlib';
import type { Asset, DirectorSession, Keyframe, Project } from '../src/shared/types';
import { createEmptyProject, uid } from '../src/shared/types';
import {
  approveStage, buildDirectorTimeline, createDirectorSession, discardSceneProposal,
  editScene, extractJsonText, markStageEdited, matchBackgroundAsset, materialiseCharacters,
  parseJsonLoose, rebuildSceneSegment, runSceneRegeneration, runStageGeneration,
  setStageData, stageStatus, storeSceneProposal, validateCharacters, validateScreenplay,
  validateStoryboard, validateStory, applySceneProposal,
} from '../src/shared/director';
import { encodePng, makeBackgroundPlaceholder, makeCharacterPlaceholder } from '../src/shared/placeholderArt';
import { createCharacterProfile } from '../src/shared/characters';
import type { ChatMessage } from '../src/shared/ai';

/* ---------------- JSON extraction / repair ---------------- */

describe('director JSON extraction + repair', () => {
  it('parses a plain JSON object', () => {
    const r = parseJsonLoose('{"title":"A","synopsis":"B"}');
    expect(r.ok).toBe(true);
  });
  it('extracts JSON from markdown fences and surrounding prose', () => {
    const text = 'Here is your story:\n```json\n{"title":"A","logline":"L","synopsis":"S"}\n```\nHope you like it!';
    expect(extractJsonText(text)).toContain('"title":"A"');
    const r = parseJsonLoose(text);
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.value as { title: string }).title).toBe('A');
  });
  it('repairs trailing commas and smart quotes', () => {
    const r = parseJsonLoose('{“title”: “A”, “synopsis”: “S”,}');
    expect(r.ok).toBe(true);
  });
  it('fails cleanly on garbage — no data invented', () => {
    const r = parseJsonLoose('The model refused to answer.');
    expect(r.ok).toBe(false);
  });
  it('keeps braces inside strings intact while finding the block end', () => {
    const r = parseJsonLoose('{"title":"A } brace","synopsis":"S"} trailing');
    expect(r.ok).toBe(true);
    if (r.ok) expect((r.value as { title: string }).title).toBe('A } brace');
  });
});

/* ---------------- validators ---------------- */

describe('director stage validators', () => {
  it('story requires title + synopsis', () => {
    expect(validateStory({ title: 'X' }).ok).toBe(false);
    const ok = validateStory({ title: 'X', synopsis: 'Y' });
    expect(ok.ok).toBe(true);
    if (ok.ok) expect(ok.value.logline).toBe('');
  });
  it('screenplay coerces string dialogue and drops empty scenes', () => {
    const r = validateScreenplay({ scenes: [
      { heading: 'INT. HOME', action: 'Rafi enters.', dialogue: ['Rafi: Hello!', { character: 'Mitu', line: 'Hi!' }] },
      { heading: '', action: '', dialogue: [] },
    ] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toHaveLength(1);
      expect(r.value[0].dialogue).toEqual([
        { character: 'Rafi', line: 'Hello!' },
        { character: 'Mitu', line: 'Hi!' },
      ]);
    }
  });
  it('screenplay with no usable scenes is an error', () => {
    expect(validateScreenplay({ scenes: [] }).ok).toBe(false);
    expect(validateScreenplay({ nope: 1 }).ok).toBe(false);
  });
  it('characters drop unnamed entries and invalid colours', () => {
    const r = validateCharacters({ characters: [
      { name: 'Rafi', colors: ['#FF0000', 'red', '#00FF00'] },
      { description: 'no name' },
    ] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value).toHaveLength(1);
      expect(r.value[0].colors).toEqual(['#FF0000', '#00FF00']);
      expect(r.value[0].profileId).toBeNull();
    }
  });
  it('storyboard clamps durations and splits comma character lists', () => {
    const r = validateStoryboard({ scenes: [
      { name: 'Opening', backgroundDescription: 'Village', characterNames: 'Rafi, Mitu', dialogue: 'Rafi: Hi', durationSec: 500, animationPreset: 'walking' },
      { name: 'Second', durationSec: 'not-a-number' },
    ] });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value[0].durationSec).toBe(60);
      expect(r.value[0].characterNames).toEqual(['Rafi', 'Mitu']);
      expect(r.value[0].dialogue).toEqual(['Rafi: Hi']);
      expect(r.value[1].durationSec).toBe(6); // documented structural default
      expect(r.value[0].modified).toBe(false);
    }
  });
});

/* ---------------- generation runner: one repair retry ---------------- */

describe('runStageGeneration repair retry', () => {
  const session = createDirectorSession('Two friends in a village', 'Cartoon Style', 'English');
  it('retries once on malformed output and succeeds', async () => {
    const calls: ChatMessage[][] = [];
    const generate = async (msgs: ChatMessage[]) => {
      calls.push(msgs);
      return calls.length === 1
        ? 'Sure! {"title": "Half' // truncated garbage
        : '{"title":"Friends","logline":"Two friends","synopsis":"They play."}';
    };
    const r = await runStageGeneration(generate, 'story', session);
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(2);
    // The repair call shows the model its previous reply + the problem.
    expect(calls[1].some(m => m.role === 'assistant')).toBe(true);
    expect(calls[1][calls[1].length - 1].content).toContain('not usable');
  });
  it('fails with a clear error after two bad replies — nothing fabricated', async () => {
    const generate = async () => 'no json here at all';
    const r = await runStageGeneration(generate, 'story', session);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('twice');
  });
  it('propagates transport errors (no silent fallback)', async () => {
    const generate = async () => { throw new Error('HTTP 401: bad key'); };
    await expect(runStageGeneration(generate, 'story', session)).rejects.toThrow('401');
  });
});

/* ---------------- stage state machine ---------------- */

describe('director stage state machine', () => {
  it('gates stages on idea + upstream approvals', () => {
    const empty = createDirectorSession('');
    expect(stageStatus(empty, 'story')).toBe('locked');
    const s = createDirectorSession('An idea');
    expect(stageStatus(s, 'story')).toBe('ready');
    expect(stageStatus(s, 'screenplay')).toBe('locked');
    const withStory = setStageData(s, 'story', { title: 'T', logline: '', synopsis: 'S' });
    expect(stageStatus(withStory, 'story')).toBe('generated');
    expect(stageStatus(withStory, 'screenplay')).toBe('locked'); // not approved yet
    const approved = approveStage(withStory, 'story');
    expect(stageStatus(approved, 'story')).toBe('approved');
    expect(stageStatus(approved, 'screenplay')).toBe('ready');
  });
  it('regenerating a stage clears downstream data + approvals', () => {
    let s = createDirectorSession('Idea');
    s = setStageData(s, 'story', { title: 'T', logline: '', synopsis: 'S' });
    s = approveStage(s, 'story');
    s = setStageData(s, 'screenplay', [{ id: uid(), heading: 'H', action: 'A', dialogue: [] }]);
    s = approveStage(s, 'screenplay');
    // Regenerate the story → screenplay data and approvals are gone.
    s = setStageData(s, 'story', { title: 'T2', logline: '', synopsis: 'S2' });
    expect(s.screenplay).toBeNull();
    expect(s.approvals.screenplay).toBeUndefined();
    expect(s.approvals.story).toBeUndefined();
    expect(stageStatus(s, 'screenplay')).toBe('locked');
  });
  it('a manual edit un-approves only that stage', () => {
    let s = createDirectorSession('Idea');
    s = setStageData(s, 'story', { title: 'T', logline: '', synopsis: 'S' });
    s = approveStage(s, 'story');
    s = markStageEdited(s, 'story');
    expect(s.approvals.story).toBeUndefined();
    expect(s.story?.title).toBe('T'); // data kept
  });
});

/* ---------------- placeholder art ---------------- */

describe('placeholder art (pure PNG encoder)', () => {
  it('encodePng produces a decodable PNG', () => {
    const png = encodePng(4, 3, () => [255, 0, 0, 255]);
    expect(Array.from(png.subarray(0, 4))).toEqual([0x89, 0x50, 0x4E, 0x47]);
    // Walk chunks, inflate IDAT, verify raw scanline size.
    let off = 8; const idat: number[] = [];
    while (off < png.length) {
      const len = new DataView(png.buffer, png.byteOffset + off).getUint32(0);
      const type = String.fromCharCode(...png.subarray(off + 4, off + 8));
      if (type === 'IDAT') idat.push(...png.subarray(off + 8, off + 8 + len));
      off += 12 + len;
    }
    const raw = zlib.inflateSync(Buffer.from(idat));
    expect(raw.length).toBe(3 * (1 + 4 * 4));
    expect(raw[1]).toBe(255); // first pixel R
  });
  it('background placeholder picks a waterside palette for a river scene', () => {
    const { dataUri, palette } = makeBackgroundPlaceholder('A quiet river bank at dawn');
    expect(palette).toBe('waterside');
    expect(dataUri.startsWith('data:image/png;base64,')).toBe(true);
  });
  it('character placeholder is a PNG data URI', () => {
    expect(makeCharacterPlaceholder(['#FF0000']).startsWith('data:image/png;base64,')).toBe(true);
  });
});

/* ---------------- timeline building ---------------- */

const walkingResolver = (nameOrId: string, clipStart: number): Keyframe[] | undefined =>
  nameOrId === 'walking'
    ? [
        { id: uid(), time: clipStart, property: 'root.x', value: 0, easing: 'linear' },
        { id: uid(), time: clipStart + 1, property: 'root.x', value: 40, easing: 'linear' },
      ]
    : undefined;

function villageAsset(): Asset {
  return { id: 'asset-village', name: 'village_bg.jpg', kind: 'image', sourcePath: '/tmp/village_bg.jpg', storedPath: '', duration: 30, width: 640, height: 360, sizeBytes: 10, thumbnail: null, mime: 'jpg' };
}

function fullSession(): DirectorSession {
  let s = createDirectorSession('Two friends in a village', 'Cartoon Style', 'English');
  s = setStageData(s, 'story', { title: 'Village Friends', logline: 'Two friends', synopsis: 'Rafi and Mitu play.' });
  s = approveStage(s, 'story');
  s = setStageData(s, 'screenplay', [{ id: uid(), heading: 'EXT. VILLAGE', action: 'They meet.', dialogue: [{ character: 'Rafi', line: 'Hello!' }] }]);
  s = approveStage(s, 'screenplay');
  s = setStageData(s, 'characters', [
    { id: uid(), name: 'Rafi', description: 'Boy', clothing: 'Red hoodie', personality: 'Cheerful', colors: ['#D63A2F'], expressionPresetId: '', posePresetId: '', profileId: null },
    { id: uid(), name: 'Mitu', description: 'Girl', clothing: 'Pink dress', personality: 'Kind', colors: ['#EC4899'], expressionPresetId: '', posePresetId: '', profileId: null },
  ]);
  s = approveStage(s, 'characters');
  s = setStageData(s, 'storyboard', [
    { id: uid(), name: 'Morning in the village', backgroundDescription: 'A peaceful village in the morning', characterNames: ['Rafi', 'Mitu'], action: 'They meet', dialogue: ['Rafi: Hello Mitu!', 'Mitu: Hello Rafi!'], durationSec: 6, animationPreset: 'walking', modified: false, builtClipIds: [], proposal: null },
    { id: uid(), name: 'Into the forest', backgroundDescription: 'A dark pine forest at night', characterNames: ['Rafi'], action: 'Rafi walks', dialogue: [], durationSec: 4, animationPreset: 'flying', modified: false, builtClipIds: [], proposal: null },
  ]);
  s = approveStage(s, 'storyboard');
  return s;
}

function projectWith(session: DirectorSession): Project {
  const p = createEmptyProject('Untitled Project');
  p.assets = [villageAsset()];
  p.director = session;
  return p;
}

describe('buildDirectorTimeline', () => {
  it('maps scenes to separate background/character/text clips, sequentially', () => {
    const { project: built, report } = buildDirectorTimeline(projectWith(fullSession()), { presetKeyframes: walkingResolver });
    const s = built.director!;
    expect(s.builtAt).toBeTruthy();
    expect(built.name).toBe('Village Friends'); // untitled project takes the story title
    expect(report.scenesBuilt).toBe(2);
    expect(report.totalDurationSec).toBe(10);

    const [sc1, sc2] = s.scenes!;
    const clipsOf = (ids: string[]) => built.clips.filter(c => ids.includes(c.id));
    const sc1Clips = clipsOf(sc1.builtClipIds);
    // Scene 1: 1 background + 2 characters + 2 dialogue lines = 5 clips
    expect(sc1Clips).toHaveLength(5);
    const bg = sc1Clips.find(c => c.type === 'image')!;
    expect(bg.assetId).toBe('asset-village'); // keyword-matched real asset
    expect(bg.start).toBe(0); expect(bg.duration).toBe(6);
    const chars = sc1Clips.filter(c => c.type === 'character');
    expect(chars).toHaveLength(2);
    expect(chars.every(c => c.start === 0 && c.duration === 6)).toBe(true);
    // Character clips link to real Character Studio profiles
    const rafi = built.characters.find(c => c.name === 'Rafi')!;
    expect(chars.some(c => c.characterId === rafi.id)).toBe(true);
    // Walking preset keyframes applied to the first character clip only
    const withKf = chars.filter(c => c.keyframes.length > 0);
    expect(withKf).toHaveLength(1);
    expect(withKf[0].keyframes.map(k => k.time)).toEqual([0, 1]);
    // Dialogue split evenly across the scene
    const texts = sc1Clips.filter(c => c.type === 'text').sort((a, b) => a.start - b.start);
    expect(texts.map(t => [t.start, t.duration])).toEqual([[0, 3], [3, 3]]);
    expect(texts[0].properties.text).toBe('Rafi: Hello Mitu!');

    // Scene 2 starts right after scene 1; unmatched background → placeholder
    const sc2Clips = clipsOf(sc2.builtClipIds);
    const bg2 = sc2Clips.find(c => c.type === 'image')!;
    expect(bg2.start).toBe(6);
    const bg2Asset = built.assets.find(a => a.id === bg2.assetId)!;
    expect(bg2Asset.name).toContain('Placeholder background');
    expect(bg2Asset.sourcePath.startsWith('data:image/png;base64,')).toBe(true);
    expect(report.placeholderBackgrounds).toEqual(['Into the forest']);
    // Unknown preset is reported as skipped, never faked
    expect(report.presetsApplied).toEqual([{ scene: 'Morning in the village', preset: 'walking' }]);
    expect(report.presetsSkipped.join(' ')).toContain('flying');
    // Both AI-proposed characters had no art → placeholder stand-ins created
    expect(report.placeholderCharacters.sort()).toEqual(['Mitu', 'Rafi']);
    expect(report.charactersCreated.sort()).toEqual(['Mitu', 'Rafi']);
  });

  it('appends after existing timeline content instead of destroying it', () => {
    const p = projectWith(fullSession());
    p.clips = [{ id: 'existing', trackId: 'track-video', assetId: 'asset-village', name: 'old', type: 'image', start: 0, duration: 10, in: 0, out: 10, properties: { x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, volume: 1, text: '', fontSize: 48, color: '#fff', fontFamily: '' }, keyframes: [] }];
    const { project: built } = buildDirectorTimeline(p, { presetKeyframes: walkingResolver });
    expect(built.clips.some(c => c.id === 'existing')).toBe(true);
    const firstSceneBg = built.clips.find(c => built.director!.scenes![0].builtClipIds.includes(c.id) && c.type === 'image')!;
    expect(firstSceneBg.start).toBe(10);
  });

  it('reuses a profile that already has real artwork — no placeholder for it', () => {
    const p = projectWith(fullSession());
    const art: Asset = { id: 'asset-rafi', name: 'rafi.png', kind: 'image', sourcePath: '/tmp/rafi.png', storedPath: '', duration: 0, width: 100, height: 100, sizeBytes: 5, thumbnail: null, mime: 'png' };
    p.assets.push(art);
    p.characters = [createCharacterProfile({ name: 'Rafi', primaryAssetId: 'asset-rafi', assetIds: ['asset-rafi'], views: { front: 'asset-rafi', side: null, back: null, threeQuarter: null } })];
    const { project: built, report } = buildDirectorTimeline(p, { presetKeyframes: walkingResolver });
    expect(report.placeholderCharacters).toEqual(['Mitu']);
    expect(report.charactersReused).toContain('Rafi');
    const rafiClip = built.clips.find(c => c.type === 'character' && c.characterId === built.characters.find(x => x.name === 'Rafi')!.id)!;
    expect(rafiClip.assetId).toBe('asset-rafi');
  });

  it('throws when there is no storyboard (no silent empty build)', () => {
    const p = createEmptyProject();
    expect(() => buildDirectorTimeline(p)).toThrow(/No storyboard/);
  });
});

describe('materialiseCharacters', () => {
  it('creates profiles once and reuses them on a second run', () => {
    const first = materialiseCharacters(projectWith(fullSession()));
    expect(first.report.charactersCreated.sort()).toEqual(['Mitu', 'Rafi']);
    expect(first.project.director!.characters!.every(c => c.profileId)).toBe(true);
    const second = materialiseCharacters(first.project);
    expect(second.report.charactersCreated).toEqual([]);
    expect(second.report.charactersReused.sort()).toEqual(['Mitu', 'Rafi']);
    expect(second.project.characters).toHaveLength(2);
  });
});

describe('matchBackgroundAsset', () => {
  it('matches by keyword and never matches placeholders', () => {
    const assets: Asset[] = [
      { id: 'ph', name: 'Placeholder background — Forest.png', kind: 'image', sourcePath: 'data:x', storedPath: '', duration: 0, width: 0, height: 0, sizeBytes: 0, thumbnail: null, mime: 'png' },
      villageAsset(),
    ];
    expect(matchBackgroundAsset(assets, 'A forest path', 'Forest')?.id).toBeUndefined;
    expect(matchBackgroundAsset(assets, 'Morning in the village', 'Village')?.id).toBe('asset-village');
    expect(matchBackgroundAsset(assets, 'Underwater cave', 'Cave')).toBeNull();
  });
});

/* ---------------- per-scene regeneration isolation ---------------- */

describe('per-scene regeneration', () => {
  const proposal = { name: 'New version', backgroundDescription: 'A river bank', characterNames: ['Rafi'], action: 'New action', dialogue: ['Rafi: New line'], durationSec: 8, animationPreset: '' };

  it('a user-edited scene keeps its data; the regen waits as a proposal', () => {
    let s = fullSession();
    const scene2 = s.scenes![1];
    s = editScene(s, scene2.id, { action: 'MY hand-written action' });
    expect(s.scenes![1].modified).toBe(true);
    const { session: next, outcome } = storeSceneProposal(s, scene2.id, proposal);
    expect(outcome).toBe('proposal');
    expect(next.scenes![1].action).toBe('MY hand-written action'); // untouched
    expect(next.scenes![1].proposal?.name).toBe('New version');
    // Other scenes completely untouched
    expect(next.scenes![0]).toEqual(s.scenes![0]);
    // Apply = explicit user choice
    const applied = applySceneProposal(next, scene2.id);
    expect(applied.scenes![1].name).toBe('New version');
    expect(applied.scenes![1].modified).toBe(false);
    expect(applied.scenes![1].proposal).toBeNull();
    // Discard path
    const discarded = discardSceneProposal(next, scene2.id);
    expect(discarded.scenes![1].proposal).toBeNull();
    expect(discarded.scenes![1].action).toBe('MY hand-written action');
  });

  it('an untouched scene takes the regeneration immediately', () => {
    const s = fullSession();
    const { session: next, outcome } = storeSceneProposal(s, s.scenes![0].id, proposal);
    expect(outcome).toBe('applied');
    expect(next.scenes![0].name).toBe('New version');
    expect(next.scenes![0].proposal).toBeNull();
  });

  it('runSceneRegeneration validates and repair-retries', async () => {
    const s = fullSession();
    let calls = 0;
    const generate = async () => (++calls === 1 ? 'garbage' : JSON.stringify(proposal));
    const r = await runSceneRegeneration(generate, s, s.scenes![0]);
    expect(r.ok).toBe(true);
    expect(calls).toBe(2);
  });
});

describe('rebuildSceneSegment', () => {
  it('replaces only the target scene segment and shifts later scenes on duration change', () => {
    const { project: built } = buildDirectorTimeline(projectWith(fullSession()), { presetKeyframes: walkingResolver });
    const s0 = built.director!.scenes![0];
    const s1 = built.director!.scenes![1];
    const s1ClipIdsBefore = [...s1.builtClipIds].sort();
    const s1StartsBefore = built.clips.filter(c => s1.builtClipIds.includes(c.id)).map(c => c.start).sort((a, b) => a - b);

    // Edit scene 1: longer (6s → 9s) and new dialogue, then rebuild it.
    let edited = editScene(built.director!, s0.id, { durationSec: 9, dialogue: ['Rafi: A much longer hello!'] });
    const editedProject = { ...built, director: edited };
    const { project: rebuilt } = rebuildSceneSegment(editedProject, s0.id, { presetKeyframes: walkingResolver });

    const rScenes = rebuilt.director!.scenes!;
    const newS0Clips = rebuilt.clips.filter(c => rScenes[0].builtClipIds.includes(c.id));
    // Old scene-1 clips are gone; new ones span 0..9
    expect(s0.builtClipIds.every(id => !rebuilt.clips.some(c => c.id === id))).toBe(true);
    expect(Math.max(...newS0Clips.map(c => c.start + c.duration))).toBe(9);
    expect(newS0Clips.filter(c => c.type === 'text')).toHaveLength(1);
    // Scene 2 clips: SAME ids, shifted by +3
    const s1After = rebuilt.clips.filter(c => rScenes[1].builtClipIds.includes(c.id));
    expect(s1After.map(c => c.id).sort()).toEqual(s1ClipIdsBefore);
    const s1StartsAfter = s1After.map(c => c.start).sort((a, b) => a - b);
    expect(s1StartsAfter).toEqual(s1StartsBefore.map(t => t + 3));
    void s1;
  });
});

/* ---------------- session persistence round-trip ---------------- */

describe('director session persistence', () => {
  it('survives the project.json JSON round-trip byte-for-value', () => {
    const { project: built } = buildDirectorTimeline(projectWith(fullSession()), { presetKeyframes: walkingResolver });
    const revived = JSON.parse(JSON.stringify(built)) as Project;
    expect(revived.director).toEqual(built.director);
    expect(revived.director!.scenes).toHaveLength(2);
    expect(revived.director!.approvals.storyboard).toBe(true);
    // And the revived session can rebuild a segment (ids intact)
    const { project: rebuilt } = rebuildSceneSegment(revived, revived.director!.scenes![0].id, { presetKeyframes: walkingResolver });
    expect(rebuilt.clips.length).toBeGreaterThan(0);
  });
  it('a project without a director field stays valid (pre-Phase-7 file)', () => {
    const p = JSON.parse(JSON.stringify(createEmptyProject())) as Project;
    expect(p.director).toBeUndefined();
    expect(() => buildDirectorTimeline(p)).toThrow(/No storyboard/);
  });
});
