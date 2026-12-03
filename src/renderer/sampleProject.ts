import type { Asset, Clip, Project } from '@shared/types';
import { defaultProperties, defaultTracks } from '@shared/types';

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

function clip(id: string, trackId: string, assetId: string | null, name: string, type: Clip['type'], start: number, duration: number, props = {}): Clip {
  return {
    id, trackId, assetId, name, type, start, duration, in: 0, out: duration,
    properties: defaultProperties(props), keyframes: [],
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
    // Character track: boy / girl / boy / girl / boy at intervals, like the reference
    clip('sample-clip-char-1', 'track-character', 'sample-boy', 'boy.png', 'character', 2, 4),
    clip('sample-clip-char-2', 'track-character', 'sample-girl', 'girl.png', 'character', 8, 4),
    clip('sample-clip-char-3', 'track-character', 'sample-boy', 'boy.png', 'character', 15, 4),
    clip('sample-clip-char-4', 'track-character', 'sample-girl', 'girl.png', 'character', 21, 4),
    clip('sample-clip-char-5', 'track-character', 'sample-boy', 'boy.png', 'character', 26.5, 3.5),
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
      { id: 'sample-char-boy', name: 'Rafi (boy, red hoodie)', description: 'Sample character from boy.png', colorPalette: ['#D63A2F', '#1F2937'], expressions: ['happy'], assetIds: ['sample-boy'] },
      { id: 'sample-char-girl', name: 'Mitu (girl, pink dress)', description: 'Sample character from girl.png', colorPalette: ['#EC4899', '#3B2A20'], expressions: ['happy'], assetIds: ['sample-girl'] },
    ],
    settings: { aspectRatio: '16:9', resolutionLabel: '1080p', exportFormat: 'MP4', exportQuality: 'High', autoOpenFolder: true },
    createdAt: now, updatedAt: now, filePath: null,
  };
}
