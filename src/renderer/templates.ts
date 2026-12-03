import type { Asset, Clip, Project } from '@shared/types';
import { createEmptyProject, defaultProperties, defaultTracks, uid } from '@shared/types';
import { createCharacterProfile } from '@shared/characters';
import { makeBackgroundPlaceholder, makeCharacterPlaceholder } from '@shared/placeholderArt';
import { createDocumentarySession, splitScriptToScenes, buildDocumentaryTimeline } from '@shared/documentary';

// Template Library (Phase 10) — a BUILT-IN, fully local gallery. Every
// template builds a REAL project: ordinary assets, clips, characters and
// sessions that the editor, animation engine and export graph treat exactly
// like hand-made work. There is no network, no marketplace and no download —
// "Use template" simply loads the built project. Templates that rely on
// placeholder art say so in their description (the art itself is labelled
// "Placeholder …" in the project, same as AI Director output).

const A = (p: string) => `sample-assets/${p}`;

function fileAsset(name: string, kind: Asset['kind'], file: string, duration: number, w = 0, h = 0): Asset {
  return {
    id: uid(), name, kind, sourcePath: A(file), storedPath: '', duration,
    width: w, height: h, sizeBytes: 0,
    thumbnail: kind === 'image' || kind === 'video' ? A(file === 'effect.mp4' ? 'scene.jpg' : file) : null,
    mime: file.split('.').pop() || '',
  };
}

function placeholderAsset(name: string, dataUri: string, duration: number): Asset {
  return {
    id: uid(), name, kind: 'image', sourcePath: dataUri, storedPath: '', duration,
    width: 640, height: 360, sizeBytes: dataUri.length, thumbnail: dataUri, mime: 'png',
  };
}

function clip(trackId: string, assetId: string | null, name: string, type: Clip['type'], start: number, duration: number, props = {}, characterId: string | null = null): Clip {
  return {
    id: uid(), trackId, assetId, name, type, start, duration, in: 0, out: duration,
    properties: defaultProperties(props), keyframes: [], characterId,
  };
}

function base(name: string): Project {
  const p = createEmptyProject(name);
  p.tracks = defaultTracks();
  return p;
}

/* ---------------- Village Friends — episode starter ---------------- */

function buildVillageFriends(): Project {
  const p = base('Village Friends — Episode Starter');
  const bg = fileAsset('village_scene.jpg', 'image', 'scene.jpg', 30, 2048, 1152);
  const boy = fileAsset('boy.png', 'image', 'boy.png', 0, 500, 500);
  const girl = fileAsset('girl.png', 'image', 'girl.png', 0, 500, 500);
  const music = fileAsset('bg_music.mp3', 'audio', 'bg_music.mp3', 12);
  p.assets = [bg, boy, girl, music];

  const rafi = createCharacterProfile({
    id: uid(), name: 'Rafi', description: 'Cheerful village boy in a red hoodie.',
    clothing: 'Red hoodie, white t-shirt, denim shorts',
    colorPalette: ['#D63A2F', '#1F2937', '#F5C99B', '#3A241A'],
    face: { eyes: 'Large round brown eyes', mouth: 'Open cheerful smile', hair: 'Messy dark brown hair' },
    proportions: { heightCm: 128, build: 35, headSize: 62 },
    voiceProfile: 'Child male, cheerful (assignment only)', expressions: ['happy', 'talking'],
    defaultExpressionPresetId: 'expr-happy', defaultPosePresetId: 'walking',
    views: { front: boy.id, side: null, back: null, threeQuarter: null },
    primaryAssetId: boy.id, assetIds: [boy.id],
  });
  const mitu = createCharacterProfile({
    id: uid(), name: 'Mitu', description: 'Kind village girl in a pink dress.',
    clothing: 'Pink dress with white collar',
    colorPalette: ['#EC4899', '#3B2A20', '#F5C99B', '#7C2D12'],
    face: { eyes: 'Large warm brown eyes with lashes', mouth: 'Gentle smile', hair: 'Long dark brown hair' },
    proportions: { heightCm: 124, build: 32, headSize: 64 },
    voiceProfile: 'Child female, gentle (assignment only)', expressions: ['happy', 'talking'],
    defaultExpressionPresetId: 'expr-talking', defaultPosePresetId: 'idle',
    views: { front: girl.id, side: null, back: null, threeQuarter: null },
    primaryAssetId: girl.id, assetIds: [girl.id],
  });
  p.characters = [rafi, mitu];

  const boyClip = clip('track-character', boy.id, 'boy.png', 'character', 2, 6, {}, rafi.id);
  // Hand-authored transform keyframes (absolute times): Rafi walks in from
  // the left during his clip — real keyframe data the preview and the
  // export bake both sample.
  boyClip.keyframes = [
    { id: uid(), time: 2, property: 'x', value: -160, easing: 'linear' },
    { id: uid(), time: 8, property: 'x', value: 40, easing: 'linear' },
  ];
  p.clips = [
    clip('track-video', bg.id, 'village_scene.jpg', 'image', 0, 20),
    boyClip,
    clip('track-character', girl.id, 'girl.png', 'character', 9, 6, {}, mitu.id),
    clip('track-text', null, 'Title', 'text', 0, 5, { text: 'Village Friends', fontSize: 64 }),
    clip('track-text', null, 'Dialogue', 'text', 3, 4, { text: 'Rafi: Hello, Mitu!', fontSize: 40 }),
    clip('track-audio', music.id, 'bg_music.mp3', 'audio', 0, 12),
    { ...clip('track-audio', music.id, 'bg_music.mp3', 'audio', 12, 8), out: 8 },
  ];
  return p;
}

/* ---------------- Three-Scene Storyboard ---------------- */

function buildStoryboardScenes(): Project {
  const p = base('Three-Scene Storyboard');
  const scenes = [
    { bg: 'A peaceful village pond in the morning', line: 'Rafi: What a beautiful morning!', dur: 5 },
    { bg: 'A dark pine forest under storm clouds', line: 'Rafi: It looks like rain…', dur: 5 },
    { bg: 'A cosy village home at sunset', line: 'Mitu: Home at last!', dur: 5 },
  ];
  const heroArt = placeholderAsset('Placeholder character — Hero', makeCharacterPlaceholder(['#D63A2F', '#1F2937', '#F5C99B']), 0);
  p.assets = [heroArt];
  const hero = createCharacterProfile({
    id: uid(), name: 'Hero', description: 'Placeholder hero — replace with real art in Character Studio.',
    clothing: 'Red hoodie', colorPalette: ['#D63A2F', '#1F2937', '#F5C99B'],
    face: { eyes: 'Round eyes', mouth: 'Smile', hair: 'Dark hair' },
    proportions: { heightCm: 128, build: 35, headSize: 62 },
    voiceProfile: 'Unassigned', expressions: ['happy'],
    defaultExpressionPresetId: 'expr-happy', defaultPosePresetId: 'idle',
    views: { front: heroArt.id, side: null, back: null, threeQuarter: null },
    primaryAssetId: heroArt.id, assetIds: [heroArt.id],
  });
  p.characters = [hero];
  let t = 0;
  scenes.forEach((s, i) => {
    const bgAsset = placeholderAsset(`Placeholder background — Scene ${i + 1}`, makeBackgroundPlaceholder(s.bg).dataUri, s.dur);
    p.assets.push(bgAsset);
    p.clips.push(clip('track-video', bgAsset.id, bgAsset.name, 'image', t, s.dur));
    p.clips.push(clip('track-character', heroArt.id, 'Hero', 'character', t, s.dur, {}, hero.id));
    p.clips.push(clip('track-text', null, `Scene ${i + 1} dialogue`, 'text', t, s.dur, { text: s.line, fontSize: 40 }));
    t += s.dur;
  });
  return p;
}

/* ---------------- Documentary starter ---------------- */

function buildDocumentaryStarter(): Project {
  const p = base('Documentary Starter');
  const sceneImg = fileAsset('village_scene.jpg', 'image', 'scene.jpg', 30, 2048, 1152);
  const broll = fileAsset('effect.mp4', 'video', 'effect.mp4', 3, 640, 360);
  p.assets = [sceneImg, broll];
  const script = [
    'Our village wakes with the sun. Farmers walk to the fields while children gather by the pond, ready for another day of stories.',
    'When the rains come, the whole village works together. That is the lesson the elders pass down, year after year.',
  ].join('\n\n');
  const scenes = splitScriptToScenes(script).map((s, i) => ({
    ...s,
    brollAssetId: i === 0 ? sceneImg.id : broll.id,
    lowerThird: i === 0 ? 'The Village — Morning' : 'The Village — Monsoon',
  }));
  p.documentary = { ...createDocumentarySession(), script, scenes };
  // Pre-build the timeline with the shipped documentary builder: B-roll and
  // lower-third clips appear immediately; narration slots stay empty (the
  // build report lists them) until the user records or generates narration.
  return buildDocumentaryTimeline(p).project;
}

/* ---------------- Photo slideshow ---------------- */

function buildSlideshow(): Project {
  const p = base('Photo Slideshow — Our Village');
  const s1 = fileAsset('village_scene.jpg', 'image', 'scene.jpg', 30, 2048, 1152);
  const s2 = fileAsset('village_bg.jpg', 'image', 'village_bg.jpg', 30, 614, 345);
  const music = fileAsset('bg_music.mp3', 'audio', 'bg_music.mp3', 12);
  p.assets = [s1, s2, music];
  const c2 = clip('track-video', s2.id, 'village_bg.jpg', 'image', 5, 5);
  c2.transitionIn = { type: 'fade', duration: 1 };
  const c3 = clip('track-video', s1.id, 'village_scene.jpg', 'image', 10, 5);
  c3.transitionIn = { type: 'fade', duration: 1 };
  p.clips = [
    clip('track-video', s1.id, 'village_scene.jpg', 'image', 0, 5),
    c2, c3,
    clip('track-text', null, 'Title', 'text', 0, 4, { text: 'Our Village', fontSize: 64 }),
    clip('track-text', null, 'Caption', 'text', 5, 5, { text: 'A peaceful morning', fontSize: 40 }),
    clip('track-audio', music.id, 'bg_music.mp3', 'audio', 0, 12),
  ];
  return p;
}

/* ---------------- Registry ---------------- */

export interface TemplateDef {
  id: string;
  name: string;
  category: string;
  description: string;
  summary: string;
  build: () => Project;
}

export const TEMPLATES: TemplateDef[] = [
  {
    id: 'village-friends', name: 'Village Friends — Episode Starter', category: 'Cartoon episode',
    description: 'A 20-second two-character village scene with real sample art: Rafi walks in on keyframes, Mitu joins, title + dialogue text and music are already on the timeline.',
    summary: '7 clips · 2 characters · 20 s',
    build: buildVillageFriends,
  },
  {
    id: 'storyboard-scenes', name: 'Three-Scene Storyboard', category: 'Cartoon episode',
    description: 'Three storyboard scenes with placeholder backgrounds and a placeholder hero (labelled as placeholders, exactly like AI Director output) — swap in real art in Character Studio when ready.',
    summary: '9 clips · 3 scenes · 15 s',
    build: buildStoryboardScenes,
  },
  {
    id: 'documentary-starter', name: 'Documentary Starter', category: 'Documentary',
    description: 'A two-scene documentary with the narration script already split in the Documentary workspace, B-roll and lower-thirds on the timeline. Narration slots are empty on purpose — record your voice or configure TTS; nothing is faked.',
    summary: '2 scenes · script included · narration not recorded',
    build: buildDocumentaryStarter,
  },
  {
    id: 'music-slideshow', name: 'Photo Slideshow — Our Village', category: 'Slideshow',
    description: 'Three photos with fade transitions, a title, a caption and background music. Replace the photos with your own from the Media Library.',
    summary: '6 clips · 2 transitions · 15 s',
    build: buildSlideshow,
  },
  {
    id: 'blank-canvas', name: 'Blank Canvas', category: 'Starter',
    description: 'An empty 1080p project with the five standard tracks and nothing on them. Start completely from zero.',
    summary: '0 clips · 5 tracks',
    build: () => base('Blank Canvas'),
  },
];

export function buildTemplateProject(id: string): Project | null {
  const t = TEMPLATES.find(x => x.id === id);
  return t ? t.build() : null;
}
