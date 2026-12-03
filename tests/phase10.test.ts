import { describe, it, expect, beforeAll, beforeEach } from 'vitest';

// Phase 10 regression tests: duplicate/paste keyframe shifting (Phase 5
// leftover — copies kept the ORIGINAL's absolute keyframe times) and the
// built-in Template Library (projects must be real, self-consistent data).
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

beforeAll(async () => {
  ({ useStore } = await import('../src/renderer/store'));
  ({ createEmptyProject, defaultProperties } = await import('../src/shared/types'));
});

const S = () => useStore.getState();

function keyframedClip() {
  const p = createEmptyProject('Phase10');
  p.clips = [{
    id: 'k1', trackId: 'track-character', assetId: null, name: 'hero', type: 'character',
    start: 4, duration: 6, in: 0, out: 6, properties: defaultProperties(), characterId: null,
    keyframes: [
      { id: 'kf-a', time: 4, property: 'x', value: 0, easing: 'linear' },
      { id: 'kf-b', time: 7, property: 'x', value: 120, easing: 'linear' },
      { id: 'kf-c', time: 10, property: 'opacity', value: 0.4, easing: 'linear' },
    ],
  }];
  useStore.getState().loadProject(p);
  useStore.setState({ clipboard: null, notice: null });
  return S();
}

beforeEach(() => { keyframedClip(); });

describe('duplicate carries keyframes shifted to the duplicate (Phase 5 leftover)', () => {
  it('single-clip duplicate: keyframes move by the clip duration, ids regenerated', () => {
    S().select('k1');
    S().duplicateSelected();
    const clips = S().project.clips;
    expect(clips).toHaveLength(2);
    const copy = clips.find(c => c.id !== 'k1')!;
    expect(copy.start).toBe(10); // 4 + 6
    expect(copy.keyframes.map(k => k.time)).toEqual([10, 13, 16]);
    expect(copy.keyframes.map(k => k.value)).toEqual([0, 120, 0.4]);
    const origIds = new Set(['kf-a', 'kf-b', 'kf-c']);
    expect(copy.keyframes.every(k => !origIds.has(k.id))).toBe(true);
    // The original is untouched.
    const orig = clips.find(c => c.id === 'k1')!;
    expect(orig.keyframes.map(k => k.time)).toEqual([4, 7, 10]);
  });

  it('paste: keyframes shift by (playhead − clipboard start), ids regenerated', () => {
    S().select('k1');
    S().copySelected();
    S().setPlayhead(20);
    S().paste();
    const clips = S().project.clips;
    expect(clips).toHaveLength(2);
    const pasted = clips.find(c => c.id !== 'k1')!;
    expect(pasted.start).toBe(20);
    expect(pasted.keyframes.map(k => k.time)).toEqual([20, 23, 26]);
    const origIds = new Set(['kf-a', 'kf-b', 'kf-c']);
    expect(pasted.keyframes.every(k => !origIds.has(k.id))).toBe(true);
  });

  it('paste at the original start keeps keyframe times (zero shift)', () => {
    S().select('k1');
    S().copySelected();
    S().setPlayhead(4);
    S().paste();
    const pasted = S().project.clips.find(c => c.id !== 'k1')!;
    expect(pasted.keyframes.map(k => k.time)).toEqual([4, 7, 10]);
  });
});

describe('render queue drains strictly in order (Phase 10)', () => {
  it('two queued jobs run one at a time and settle with the bridge outcome', async () => {
    const mkItem = (id: string) => ({
      id, projectName: 'Q', format: 'MP4', width: 640, height: 360, fps: 30,
      quality: 'High', audioBitrate: '160k', outputPath: `/tmp/${id}.mp4`,
      status: 'queued' as const, message: null, enqueuedAt: new Date().toISOString(),
      project: S().project,
    });
    useStore.setState({ exportQueue: [mkItem('q1'), mkItem('q2')] as never });
    await S().processExportQueue();
    // The web-shim bridge refuses exports (desktop-only) — each job must
    // settle as 'error' with that honest message, in enqueue order, and
    // the processor must drain the whole queue (its completion re-kicks).
    const deadline = Date.now() + 3000;
    while (Date.now() < deadline) {
      const q = S().exportQueue;
      if (q.length === 2 && q.every(i => i.status === 'error')) break;
      await new Promise(r => setTimeout(r, 25));
    }
    const q = S().exportQueue;
    expect(q.map(i => i.id)).toEqual(['q1', 'q2']);
    expect(q.every(i => i.status === 'error')).toBe(true);
    expect(q[0].message).toContain('desktop app');
    // Finished jobs can be cleared; queued/rendering ones are kept.
    S().clearFinishedQueue();
    expect(S().exportQueue).toHaveLength(0);
  });

  it('removeQueueItem refuses to remove a rendering job', () => {
    const item = {
      id: 'qr', projectName: 'Q', format: 'MP4', width: 640, height: 360, fps: 30,
      quality: 'High', audioBitrate: '160k', outputPath: '/tmp/qr.mp4',
      status: 'rendering' as const, message: null, enqueuedAt: new Date().toISOString(),
      project: S().project,
    };
    useStore.setState({ exportQueue: [item] as never });
    S().removeQueueItem('qr');
    expect(S().exportQueue).toHaveLength(1);
    useStore.setState({ exportQueue: [] });
  });
});

describe('Template Library builds real, self-consistent projects (Phase 10)', () => {
  it('every template: unique ids, resolvable refs, sane timing', async () => {
    const { TEMPLATES, buildTemplateProject } = await import('../src/renderer/templates');
    expect(TEMPLATES.length).toBeGreaterThanOrEqual(5);
    for (const t of TEMPLATES) {
      const p = buildTemplateProject(t.id);
      expect(p, t.id).toBeTruthy();
      const ids = new Set<string>();
      for (const a of p!.assets) { expect(ids.has(a.id), `${t.id} asset ${a.id}`).toBe(false); ids.add(a.id); }
      for (const c of p!.characters) { expect(ids.has(c.id), `${t.id} character ${c.id}`).toBe(false); ids.add(c.id); }
      const trackIds = new Set(p!.tracks.map(tr => tr.id));
      expect(trackIds.size, t.id).toBe(5);
      for (const c of p!.clips) {
        expect(ids.has(c.id), `${t.id} clip ${c.id}`).toBe(false); ids.add(c.id);
        expect(trackIds.has(c.trackId), `${t.id} clip track`).toBe(true);
        if (c.assetId) expect(p!.assets.some(a => a.id === c.assetId), `${t.id} clip asset ${c.assetId}`).toBe(true);
        if (c.characterId) expect(p!.characters.some(ch => ch.id === c.characterId), `${t.id} clip character`).toBe(true);
        expect(c.duration, `${t.id} clip duration`).toBeGreaterThan(0);
        for (const k of c.keyframes) {
          expect(k.time, `${t.id} keyframe inside its clip`).toBeGreaterThanOrEqual(c.start);
          expect(k.time, `${t.id} keyframe inside its clip`).toBeLessThanOrEqual(c.start + c.duration);
        }
      }
      // Character profiles must point at assets that exist.
      for (const ch of p!.characters) {
        if (ch.primaryAssetId) expect(p!.assets.some(a => a.id === ch.primaryAssetId), `${t.id} profile art`).toBe(true);
      }
    }
  });

  it('building the same template twice yields distinct projects (fresh ids)', async () => {
    const { buildTemplateProject } = await import('../src/renderer/templates');
    const a = buildTemplateProject('village-friends')!;
    const b = buildTemplateProject('village-friends')!;
    expect(a.id).not.toBe(b.id);
    expect(a.clips[0].id).not.toBe(b.clips[0].id);
  });

  it('documentary template: session scenes match the built timeline', async () => {
    const { buildTemplateProject } = await import('../src/renderer/templates');
    const p = buildTemplateProject('documentary-starter')!;
    expect(p.documentary?.scenes).toHaveLength(2);
    expect(p.documentary?.builtAt).toBeTruthy();
    // B-roll + lower-third clips exist; narration was NOT faked in.
    expect(p.clips.length).toBeGreaterThanOrEqual(4);
    expect(p.clips.some(c => c.type === 'audio')).toBe(false);
    for (const s of p.documentary!.scenes) {
      expect(s.narrationAssetId).toBeNull();
      expect(s.brollAssetId).toBeTruthy();
      expect(s.builtClipIds.length).toBeGreaterThanOrEqual(2);
      for (const id of s.builtClipIds) expect(p.clips.some(c => c.id === id), `scene clip ${id}`).toBe(true);
    }
  });

  it('slideshow template carries real fade transitions; blank canvas is honestly empty', async () => {
    const { buildTemplateProject } = await import('../src/renderer/templates');
    const show = buildTemplateProject('music-slideshow')!;
    const withTransitions = show.clips.filter(c => c.transitionIn?.type === 'fade');
    expect(withTransitions).toHaveLength(2);
    const blank = buildTemplateProject('blank-canvas')!;
    expect(blank.clips).toHaveLength(0);
    expect(blank.tracks).toHaveLength(5);
  });

  it('unknown template id returns null (no fabricated project)', async () => {
    const { buildTemplateProject } = await import('../src/renderer/templates');
    expect(buildTemplateProject('does-not-exist')).toBeNull();
  });
});
