import type { Asset, Clip, Project } from '@shared/types';
import { defaultProperties, defaultTracks } from '@shared/types';
import { createCharacterProfile } from '@shared/characters';

// Sample project seeded on first run (and whenever the store has no saved
// project yet). It is REAL project data — every asset is a real file under
// public/sample-assets/ and every clip is an ordinary editable timeline clip.
// Clearly labelled as a sample in the project name.

const A = (p: string) => `sample-assets/${p}`;

function asset(id: string, name: string, kind: Asset['kind'], file: string, duration: number, w = 0, h = 0): Asset {
  return {
    id, name, kind, sourcePath: A(file), storedPath: '', duration,
    width: w, height: h, sizeBytes: 0, thumbnail: kind === 'image' || kind === 'video' ? A(file === 'effect.mp4' ? 'scene.jpg' : file) : null,
    mime: file.split('.').pop() || '',
  };
}

function clip(id: string, trackId: string, assetId: string | null, name: string, type: Clip['type'], start: number, duration: number, props = {}, characterId: string | null = null): Clip {
  return {
    id, trackId, assetId, name, type, start, duration, in: 0, out: duration,
    properties: defaultProperties(props), keyframes: [], characterId,
  };
}

export function createSampleProject(): Project {
  const now = new Date().toISOString();
  const assets: Asset[] = [
    asset('sample-village-bg', 'village_bg.jpg', 'image', 'village_bg.jpg', 30, 614, 345),
    asset('sample-boy', 'boy.png', 'image', 'boy.png', 0, 500, 500),
    asset('sample-girl', 'girl.png', 'image', 'girl.png', 0, 500, 500),
    asset('sample-tree', 'tree.png', 'image', 'tree.png', 0, 500, 500),
    asset('sample-music', 'bg_music.mp3', 'audio', 'bg_music.mp3', 12),
    asset('sample-effect', 'effect.mp4', 'video', 'effect.mp4', 3, 640, 360),
    asset('sample-scene', 'village_scene.jpg', 'image', 'scene.jpg', 30, 2048, 1152),
  ];
  const clips: Clip[] = [
    // Video track: the village scene runs the full 30 s (filmstrip in the UI)
    clip('sample-clip-video', 'track-video', 'sample-scene', 'village_scene.jpg', 'image', 0, 30),
    // Character track: boy / girl / boy / girl / boy at intervals, like the reference.
    // Each clip carries characterId — it is an instance of the Character Studio
    // profile below, so the Animation panel animates the profile's character.
    clip('sample-clip-char-1', 'track-character', 'sample-boy', 'boy.png', 'character', 2, 4, {}, 'sample-char-boy'),
    clip('sample-clip-char-2', 'track-character', 'sample-girl', 'girl.png', 'character', 8, 4, {}, 'sample-char-girl'),
    clip('sample-clip-char-3', 'track-character', 'sample-boy', 'boy.png', 'character', 15, 4, {}, 'sample-char-boy'),
    clip('sample-clip-char-4', 'track-character', 'sample-girl', 'girl.png', 'character', 21, 4, {}, 'sample-char-girl'),
    clip('sample-clip-char-5', 'track-character', 'sample-boy', 'boy.png', 'character', 26.5, 3.5, {}, 'sample-char-boy'),
    // Text track
    clip('sample-clip-text', 'track-text', null, 'Title', 'text', 1, 24, { text: 'Best Friends Forever!', fontSize: 56 }),
    // Audio track: music loops across the timeline (two editable clips)
    clip('sample-clip-audio-1', 'track-audio', 'sample-music', 'bg_music.mp3', 'audio', 0, 12),
    clip('sample-clip-audio-2', 'track-audio', 'sample-music', 'bg_music.mp3', 'audio', 12, 12),
    // Effects track: sparkle effect clips
    clip('sample-clip-fx-1', 'track-effects', 'sample-effect', 'effect.mp4', 'effect', 3, 3),
    clip('sample-clip-fx-2', 'track-effects', 'sample-effect', 'effect.mp4', 'effect', 13, 3),
    clip('sample-clip-fx-3', 'track-effects', 'sample-effect', 'effect.mp4', 'effect', 24, 3),
  ];
  return {
    id: 'sample-project', name: 'MyCartoonProject — Sample', width: 1920, height: 1080, fps: 30,
    tracks: defaultTracks(), clips, assets,
    characters: [
      createCharacterProfile({
        id: 'sample-char-boy', name: 'Rafi',
        description: 'Sample character — cheerful village boy in a red hoodie, best friend of Mitu.',
        clothing: 'Red hoodie, white t-shirt, denim shorts',
        colorPalette: ['#D63A2F', '#1F2937', '#F5C99B', '#3A241A'],
        face: { eyes: 'Large round brown eyes', mouth: 'Open cheerful smile', hair: 'Messy dark brown hair' },
        proportions: { heightCm: 128, build: 35, headSize: 62 },
        voiceProfile: 'Child male, cheerful (assignment only)',
        expressions: ['happy', 'talking'],
        defaultExpressionPresetId: 'expr-happy', defaultPosePresetId: 'walking',
        views: { front: 'sample-boy', side: null, back: null, threeQuarter: null },
        primaryAssetId: 'sample-boy', assetIds: ['sample-boy'],
        // Phase 11: anchors fitted to the actual bust-portrait art, so
        // lip-sync/blink land on Rafi's face out of the box.
        faceAnchors: {
          mouth: { x: 0.51, y: 0.655, size: 0.17 },
          eyeL: { x: 0.44, y: 0.47, size: 0.1 },
          eyeR: { x: 0.585, y: 0.47, size: 0.1 },
        },
      }),
      createCharacterProfile({
        id: 'sample-char-girl', name: 'Mitu',
        description: 'Sample character — kind village girl in a pink dress, best friend of Rafi.',
        clothing: 'Pink dress with white collar',
        colorPalette: ['#EC4899', '#3B2A20', '#F5C99B', '#7C2D12'],
        face: { eyes: 'Large warm brown eyes with lashes', mouth: 'Gentle smile', hair: 'Long dark brown hair' },
        proportions: { heightCm: 124, build: 32, headSize: 64 },
        voiceProfile: 'Child female, gentle (assignment only)',
        expressions: ['happy', 'talking'],
        defaultExpressionPresetId: 'expr-talking', defaultPosePresetId: 'idle',
        views: { front: 'sample-girl', side: null, back: null, threeQuarter: null },
        primaryAssetId: 'sample-girl', assetIds: ['sample-girl'],
        faceAnchors: {
          mouth: { x: 0.5, y: 0.475, size: 0.13 },
          eyeL: { x: 0.435, y: 0.395, size: 0.095 },
          eyeR: { x: 0.565, y: 0.395, size: 0.095 },
        },
      }),
    ],
    settings: { aspectRatio: '16:9', resolutionLabel: '1080p', exportFormat: 'MP4', exportQuality: 'High', autoOpenFolder: true },
    createdAt: now, updatedAt: now, filePath: null,
  };
}
