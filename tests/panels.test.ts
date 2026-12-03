import { describe, it, expect, beforeAll } from 'vitest';

// The renderer store expects a browser-ish global; stub the minimum so the
// web bridge shim loads under Node. The web shim never fakes export success,
// which is exactly what these tests rely on.
(globalThis as Record<string, unknown>).window = { nx: undefined };
(globalThis as Record<string, unknown>).localStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};
(globalThis as Record<string, unknown>).sessionStorage = {
  getItem: () => null, setItem: () => undefined, removeItem: () => undefined,
};

type Store = typeof import('../src/renderer/store');
let useStore: Store['useStore'];

beforeAll(async () => {
  ({ useStore } = await import('../src/renderer/store'));
});

describe('floating panel state — FINAL scope: NVIDIA + Export only', () => {
  it('starts with no float open and the Welcome view docked', () => {
    expect(useStore.getState().openPanel).toBeNull();
    expect(useStore.getState().view).toBe('home');
  });
  it('switches between the two floats and closes', () => {
    useStore.getState().setOpenPanel('export');
    expect(useStore.getState().openPanel).toBe('export');
    useStore.getState().setOpenPanel('nvidia');
    expect(useStore.getState().openPanel).toBe('nvidia');
    useStore.getState().setOpenPanel(null);
    expect(useStore.getState().openPanel).toBeNull();
  });
});

describe('docked animation panel: transform keyframes', () => {
  it('setClipProps updates a character clip transform', () => {
    const st = useStore.getState();
    const clip = st.project.clips.find(c => c.type === 'character')!;
    st.setClipProps(clip.id, { x: 120, scale: 1.5 });
    const after = useStore.getState().project.clips.find(c => c.id === clip.id)!;
    expect(after.properties.x).toBe(120);
    expect(after.properties.scale).toBe(1.5);
  });
  it('addTransformKeyframes writes editable keyframes and the preview sampler interpolates them', async () => {
    const { sampleTransformProps } = await import('../src/shared/timeline');
    const st = useStore.getState();
    const clip = st.project.clips.find(c => c.type === 'character')!;
    st.addTransformKeyframes(clip.id, { x: 0 }, 0);
    st.addTransformKeyframes(clip.id, { x: 200 }, 10);
    const after = useStore.getState().project.clips.find(c => c.id === clip.id)!;
    const xKfs = after.keyframes.filter(k => k.property === 'x');
    expect(xKfs.map(k => k.time)).toEqual([0, 10]);
    expect(sampleTransformProps(after, 5).x).toBe(100); // midpoint interpolation
    expect(sampleTransformProps(after, 0).x).toBe(0);
    expect(sampleTransformProps(after, 10).x).toBe(200);
    // replacing a keyframe at the same time+property does not duplicate it
    st.addTransformKeyframes(clip.id, { x: 50 }, 0);
    const again = useStore.getState().project.clips.find(c => c.id === clip.id)!;
    expect(again.keyframes.filter(k => k.property === 'x' && k.time === 0)).toHaveLength(1);
    expect(sampleTransformProps(again, 0).x).toBe(50);
    // deleteKeyframe removes it
    const kf = again.keyframes.find(k => k.property === 'x' && k.time === 10)!;
    st.deleteKeyframe(clip.id, kf.id);
    expect(useStore.getState().project.clips.find(c => c.id === clip.id)!.keyframes.some(k => k.id === kf.id)).toBe(false);
  });
  it('keyframe record toggle + side panel tab are store state', () => {
    useStore.getState().setKeyframeRecord(true);
    expect(useStore.getState().keyframeRecord).toBe(true);
    useStore.getState().setKeyframeRecord(false);
    useStore.getState().setSidePanelTab('properties');
    expect(useStore.getState().sidePanelTab).toBe('properties');
    useStore.getState().setSidePanelTab('animate');
  });
});

describe('export runtime state', () => {
  it('starts idle with an empty history', () => {
    const rt = useStore.getState().exportRt;
    expect(rt.status).toBe('idle');
    expect(rt.history).toEqual([]);
    expect(useStore.getState().exportOutputPath).toBeNull();
  });
  it('records the chosen output path', () => {
    useStore.getState().setExportOutputPath('/tmp/movie.mp4');
    expect(useStore.getState().exportOutputPath).toBe('/tmp/movie.mp4');
    useStore.getState().setExportOutputPath(null);
  });
  it('in the browser shim, startExport surfaces the real desktop-only limitation instead of faking success', async () => {
    await useStore.getState().startExport();
    const rt = useStore.getState().exportRt;
    expect(rt.status).toBe('error');
    expect(rt.message).toContain('desktop app');
    expect(rt.history).toEqual([]); // no fake history entries
  });
  it('cancelExport with nothing running does not fabricate a cancelled state', async () => {
    await useStore.getState().cancelExport();
    expect(useStore.getState().exportRt.status).toBe('error'); // unchanged from previous test
  });
});
