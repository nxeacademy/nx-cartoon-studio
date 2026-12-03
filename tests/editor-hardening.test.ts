import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

// Editor-hardening (v0.4.1) store-level regression tests. Same browser-global
// stub pattern as panels.test.ts so the store loads under Node.
(globalThis as Record<string, unknown>).window = { nx: undefined };
(globalThis as Record<string, unknown>).localStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};
(globalThis as Record<string, unknown>).sessionStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};

type Store = typeof import('../src/renderer/store');
type Types = typeof import('../src/shared/types');
let useStore: Store['useStore'];
let createEmptyProject: Types['createEmptyProject'];
let defaultProperties: Types['defaultProperties'];
let uid: Types['uid'];

beforeAll(async () => {
  ({ useStore } = await import('../src/renderer/store'));
  ({ createEmptyProject, defaultProperties, uid } = await import('../src/shared/types'));
});

function clip(id: string, trackId: string, start: number, duration: number, type: 'image' | 'audio' | 'text' = 'image') {
  return {
    id, trackId, assetId: null, name: id, type, start, duration, in: 0, out: duration,
    properties: defaultProperties(), keyframes: [], characterId: null,
  };
}

/** Fresh project: one video-track image clip (0–10s) + one audio clip. */
function seed() {
  const p = createEmptyProject('Hardening');
  p.clips = [clip('c1', 'track-video', 0, 10), clip('a1', 'track-audio', 0, 8, 'audio')];
  useStore.getState().loadProject(p);
  useStore.setState({ clipboard: null, notice: null });
  return useStore.getState();
}

beforeEach(() => { seed(); });

const S = () => useStore.getState();
const clipById = (id: string) => S().project.clips.find(c => c.id === id);

describe('track lock is enforced at store level (v0.4.0: only mouse-drag checked it)', () => {
  beforeEach(() => {
    S().toggleTrack('track-video', 'locked');
    S().select('c1');
  });

  it('blocks move / trim / property edits', () => {
    S().moveClipTo('c1', 5);
    expect(clipById('c1')!.start).toBe(0);
    S().trimClipTo('c1', 'end', 4);
    expect(clipById('c1')!.duration).toBe(10);
    S().updateClipProps('c1', { opacity: 0.3 });
    expect(clipById('c1')!.properties.opacity).toBe(1);
    expect(S().notice).toContain('locked');
  });

  it('blocks delete / duplicate / split / cut', () => {
    S().deleteSelected();
    expect(clipById('c1')).toBeTruthy();
    S().duplicateSelected();
    expect(S().project.clips.filter(c => c.trackId === 'track-video')).toHaveLength(1);
    S().setPlayhead(5);
    S().splitAtPlayhead();
    expect(clipById('c1')!.duration).toBe(10);
    S().cutSelected();
    expect(clipById('c1')).toBeTruthy();
    expect(S().clipboard).toBeNull();
  });

  it('blocks paste onto the locked track and adding clips to it', () => {
    // Clipboard holding a clip whose home track is the locked video track.
    useStore.setState({ clipboard: clip('tmp', 'track-video', 0, 3) as never });
    S().paste();
    expect(S().project.clips).toHaveLength(2);
    S().addClipFromAsset({ id: 'ax', name: 'x.png', kind: 'image', sourcePath: '/x.png', storedPath: '', duration: 4, width: 10, height: 10, sizeBytes: 1, thumbnail: null, mime: 'png' });
    expect(S().project.clips).toHaveLength(2);
  });

  it('still allows edits on OTHER (unlocked) tracks', () => {
    S().select('a1');
    S().moveClipTo('a1', 2);
    expect(clipById('a1')!.start).toBe(2);
  });

  it('unlocking restores editing', () => {
    S().toggleTrack('track-video', 'locked');
    S().moveClipTo('c1', 3);
    expect(clipById('c1')!.start).toBe(3);
  });
});

describe('drag history transaction (v0.4.0 bug: undo after any drag was a no-op)', () => {
  it('beginHistory + commit=false moves undo in ONE step to the pre-drag state', () => {
    S().beginHistory();
    S().moveClipTo('c1', 2, false);
    S().moveClipTo('c1', 4.5, false);
    S().moveClipTo('c1', 7, false);
    expect(clipById('c1')!.start).toBe(7);
    S().undo();
    expect(clipById('c1')!.start).toBe(0);
    S().redo();
    expect(clipById('c1')!.start).toBe(7);
  });

  it('same for a trim drag', () => {
    S().beginHistory();
    S().trimClipTo('c1', 'end', 6, false);
    S().trimClipTo('c1', 'end', 5, false);
    expect(clipById('c1')!.duration).toBe(5);
    S().undo();
    expect(clipById('c1')!.duration).toBe(10);
  });
});

describe('undo/redo covers every clip operation', () => {
  const ops: [string, () => void, () => boolean][] = [
    ['move (committed)', () => S().moveClipTo('c1', 3), () => clipById('c1')!.start === 3],
    ['trim', () => S().trimClipTo('c1', 'end', 6), () => clipById('c1')!.duration === 6],
    ['split', () => { S().select('c1'); S().setPlayhead(4); S().splitAtPlayhead(); }, () => S().project.clips.length === 3],
    ['delete', () => { S().select('c1'); S().deleteSelected(); }, () => !clipById('c1')],
    ['duplicate', () => { S().select('c1'); S().duplicateSelected(); }, () => S().project.clips.length === 3],
    ['paste', () => { S().select('c1'); S().copySelected(); S().setPlayhead(12); S().paste(); }, () => S().project.clips.length === 3],
    ['cut', () => { S().select('c1'); S().cutSelected(); }, () => !clipById('c1') && !!S().clipboard],
    ['add track', () => S().addTrack('video'), () => S().project.tracks.some(t => t.name === 'Video 2')],
    ['toggle track visibility', () => S().toggleTrack('track-video', 'visible'), () => S().project.tracks.find(t => t.id === 'track-video')!.visible === false],
    ['add text clip', () => S().addTextClip(), () => S().project.clips.some(c => c.type === 'text')],
  ];
  for (const [name, op, applied] of ops) {
    it(`undo + redo: ${name}`, () => {
      const before = JSON.stringify(S().project);
      op();
      expect(applied()).toBe(true);
      S().undo();
      expect(JSON.stringify(S().project)).toBe(before);
      S().redo();
      expect(applied()).toBe(true);
    });
  }
});

describe('addTrack (CapCut + menu)', () => {
  it('adds numbered tracks grouped after the same kind and selects them', () => {
    S().addTrack('video');
    const tracks = S().project.tracks;
    const v2 = tracks.find(t => t.name === 'Video 2')!;
    expect(v2).toBeTruthy();
    expect(v2.kind).toBe('video');
    expect(tracks.indexOf(v2)).toBe(tracks.findIndex(t => t.id === 'track-video') + 1);
    expect(S().selectedTrackId).toBe(v2.id);
    S().addTrack('video');
    expect(S().project.tracks.some(t => t.name === 'Video 3')).toBe(true);
    S().addTrack('audio');
    expect(S().project.tracks.some(t => t.name === 'Audio 2')).toBe(true);
  });

  it('a clip can really be placed on the new track', () => {
    S().addTrack('video');
    const v2 = S().project.tracks.find(t => t.name === 'Video 2')!;
    S().select('c1');
    S().copySelected();
    useStore.setState({ clipboard: { ...S().clipboard!, trackId: v2.id } });
    S().setPlayhead(20);
    S().paste();
    expect(S().project.clips.some(c => c.trackId === v2.id)).toBe(true);
  });
});

describe('play-at-end restart (v0.4.0: Play at the end stopped instantly)', () => {
  it('setPlaying(true) at the end rewinds to 0 first', () => {
    S().setPlayhead(10); // == project duration (clip c1 ends at 10)
    S().setPlaying(true);
    expect(S().playhead).toBe(0);
    expect(S().playing).toBe(true);
  });
  it('setPlaying(true) mid-project keeps the playhead', () => {
    S().setPlayhead(3);
    S().setPlaying(true);
    expect(S().playhead).toBe(3);
  });
});

describe('project save → open round-trip keeps the timeline identical', () => {
  it('JSON round-trip through loadProject is lossless', () => {
    S().addTrack('audio');
    S().select('c1'); S().setPlayhead(4); S().splitAtPlayhead();
    S().toggleTrack('track-text', 'visible');
    const before = JSON.parse(JSON.stringify(S().project)) as ReturnType<typeof S>['project'];
    // Simulate the .nxcs save/load path (JSON on disk, then loadProject).
    S().loadProject(JSON.parse(JSON.stringify(before)));
    const after = S().project;
    expect(after.clips).toEqual(before.clips);
    expect(after.tracks).toEqual(before.tracks);
    expect(after.assets).toEqual(before.assets);
  });
});

describe('selection tracks the clip\'s track (selected-track highlight)', () => {
  it('select() updates selectedTrackId', () => {
    S().select('a1');
    expect(S().selectedTrackId).toBe('track-audio');
    S().selectTrack('track-text');
    expect(S().selectedTrackId).toBe('track-text');
  });
});
