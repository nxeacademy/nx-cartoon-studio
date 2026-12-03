import { describe, it, expect, beforeAll, beforeEach } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { createEmptyProject, defaultProperties, type Asset, type Clip, type Project } from '../src/shared/types';
import {
  atempoChain, clampTransitionDuration, clipEffectsOf, cssClipPathFor, cssFilterFor,
  defaultClipEffects, effectiveDuration, normalizeClipEffects, normalizeTransition,
} from '../src/shared/effects';
import { computePeaks, estimateSpeechDuration, fadeGainAt, normalizePeaks } from '../src/shared/audio';
import { buildSpeechRequest, generateSpeech, isTtsConfigured, normalizeTtsSettings, ttsMissingConfig } from '../src/shared/tts';
import { buildDocumentaryTimeline, createDocumentarySession, placeNarration, splitScriptToScenes } from '../src/shared/documentary';
import { groupBounds, groupMembers } from '../src/shared/timeline';
import { buildExportArgs } from '../src/main/exportGraph';

// Browser-global stubs so the Zustand store loads under Node (same
// pattern as tests/editor-hardening.test.ts).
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

function clip(partial: Partial<Clip>): Clip {
  return {
    id: 'x', trackId: 'track-video', assetId: null, name: 'c', type: 'video', start: 0, duration: 4, in: 0, out: 4,
    properties: defaultProperties(), keyframes: [], ...partial,
  };
}
function asset(partial: Partial<Asset>): Asset {
  return {
    id: 'a', name: 'a.mp4', kind: 'video', sourcePath: '/tmp/a.mp4', storedPath: '', duration: 4,
    width: 640, height: 360, sizeBytes: 1, thumbnail: null, mime: 'mp4', ...partial,
  };
}
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-p8-'));
const OPTS = { format: 'MP4', width: 640, height: 360, fps: 30, quality: 'High', outputPath: '/tmp/out.mp4' };
function graph(p: Project): string {
  const { args, filterGraph } = buildExportArgs(p, OPTS, tmp, () => true);
  return filterGraph;
}

/* ---------------- effects model ---------------- */
describe('Phase 8 effects model', () => {
  it('defaults are neutral and legacy clips read as defaults', () => {
    expect(clipEffectsOf(clip({}))).toEqual(defaultClipEffects());
    expect(clipEffectsOf(clip({ effects: null }))).toEqual(defaultClipEffects());
  });
  it('normalisation clamps out-of-range values (hand-edited files cannot inject filter syntax)', () => {
    const fx = normalizeClipEffects({ brightness: 9, contrast: -3, saturation: 99, blur: 400, speed: 100 });
    expect(fx.brightness).toBe(1); expect(fx.contrast).toBe(0); expect(fx.saturation).toBe(3);
    expect(fx.blur).toBe(40); expect(fx.speed).toBe(4);
    const bad = normalizeClipEffects({ chromaKey: { enabled: true, color: 'red;drop', tolerance: 30 } });
    expect(bad.chromaKey?.color).toBe('#00ff00'); // invalid colour replaced, never interpolated raw
  });
  it('CSS preview strings track the same numbers', () => {
    const fx = normalizeClipEffects({ brightness: 0.2, contrast: 1.5, saturation: 0.5, blur: 8 });
    const css = cssFilterFor(fx);
    expect(css).toContain('brightness(1.200)');
    expect(css).toContain('contrast(1.500)');
    expect(css).toContain('saturate(0.500)');
    expect(css).toContain('blur(2.00px)');
    expect(cssFilterFor(defaultClipEffects())).toBe('');
    const masked = normalizeClipEffects({ mask: { shape: 'rectangle', x: 10, y: 20, width: 50, height: 40 } });
    expect(cssClipPathFor(masked)).toBe('inset(20.00% 40.00% 40.00% 10.00%)');
    const ell = normalizeClipEffects({ mask: { shape: 'ellipse', x: 10, y: 10, width: 80, height: 80 } });
    expect(cssClipPathFor(ell)).toContain('ellipse(40.00% 40.00% at 50.00% 50.00%)');
  });
  it('atempo chains stay inside the filter’s 0.5..100 window', () => {
    expect(atempoChain(1)).toBe('');
    expect(atempoChain(2)).toBe('atempo=2');
    expect(atempoChain(0.25)).toBe('atempo=0.5,atempo=0.5');
    expect(atempoChain(0.5)).toBe('atempo=0.5');
  });
  it('effective duration divides by speed; reverse keeps duration', () => {
    expect(effectiveDuration(clip({ duration: 4, effects: { ...defaultClipEffects(), speed: 2 } }))).toBe(2);
    expect(effectiveDuration(clip({ duration: 4, effects: { ...defaultClipEffects(), reverse: true } }))).toBe(4);
  });
  it('transition durations clamp so xfade offsets stay valid', () => {
    expect(clampTransitionDuration(5, 4, 4)).toBeCloseTo(3.6);
    expect(clampTransitionDuration(0.5, 4, 4)).toBe(0.5);
    expect(normalizeTransition({ type: 'bogus' as never, duration: 1 })?.type).toBe('fade');
    expect(normalizeTransition(null)).toBeNull();
  });
});

/* ---------------- export graph: transitions + effects ---------------- */
describe('Phase 8 export graph — transitions', () => {
  function twoClips(second: Partial<Clip>): Project {
    const p = createEmptyProject();
    p.assets = [asset({ id: 'v1' }), asset({ id: 'v2', sourcePath: '/tmp/b.mp4' })];
    p.clips = [clip({ id: '1', assetId: 'v1', start: 0 }), clip({ id: '2', assetId: 'v2', start: 4, ...second })];
    return p;
  }
  it('xfade offset = accumulated duration − transition length', () => {
    const g = graph(twoClips({ transitionIn: { type: 'fade', duration: 1 } }));
    expect(g).toContain('xfade=transition=fade:duration=1:offset=3');
    expect(g).not.toContain('concat');
  });
  it('all four transition types map to real xfade names', () => {
    expect(graph(twoClips({ transitionIn: { type: 'dissolve', duration: 0.5 } }))).toContain('xfade=transition=dissolve');
    expect(graph(twoClips({ transitionIn: { type: 'slide-left', duration: 0.5 } }))).toContain('xfade=transition=slideleft');
    expect(graph(twoClips({ transitionIn: { type: 'wipe', duration: 0.5 } }))).toContain('xfade=transition=wipeleft');
  });
  it('mixed junctions: concat then xfade with the accumulated offset', () => {
    const p = createEmptyProject();
    p.assets = [asset({ id: 'v1' }), asset({ id: 'v2', sourcePath: '/tmp/b.mp4' }), asset({ id: 'v3', sourcePath: '/tmp/c.mp4' })];
    p.clips = [
      clip({ id: '1', assetId: 'v1', start: 0 }),
      clip({ id: '2', assetId: 'v2', start: 4 }),
      clip({ id: '3', assetId: 'v3', start: 8, transitionIn: { type: 'fade', duration: 2 } }),
    ];
    const g = graph(p);
    expect(g).toContain('concat=n=2');
    expect(g).toContain('xfade=transition=fade:duration=2:offset=6'); // acc 8 − 2
  });
  it('an over-long transition is clamped to 90% of the shorter segment', () => {
    const g = graph(twoClips({ transitionIn: { type: 'fade', duration: 30 } }));
    expect(g).toContain('xfade=transition=fade:duration=3.6:offset=0.4');
  });
});

describe('Phase 8 export graph — clip effects', () => {
  it('eq / gblur / setpts / reverse land in the per-clip chain', () => {
    const p = createEmptyProject();
    p.assets = [asset({ id: 'v1' })];
    p.clips = [clip({ id: '1', assetId: 'v1', effects: { brightness: 0.2, contrast: 1.4, saturation: 0.6, blur: 6, chromaKey: null, speed: 2, reverse: true, mask: null } })];
    const g = graph(p);
    expect(g).toContain('eq=brightness=0.2:contrast=1.4:saturation=0.6');
    expect(g).toContain('gblur=sigma=6');
    expect(g).toContain('setpts=PTS/2');
    expect(g).toContain('reverse');
  });
  it('chroma key composites over a black color source', () => {
    const p = createEmptyProject();
    p.assets = [asset({ id: 'v1', kind: 'image', sourcePath: '/tmp/a.png' })];
    p.clips = [clip({ id: '1', assetId: 'v1', type: 'image', effects: { ...defaultClipEffects(), chromaKey: { enabled: true, color: '#00ff00', tolerance: 30 } } })];
    const g = graph(p);
    expect(g).toContain('chromakey=0x00ff00:similarity=0.157:blend=0.1');
    expect(g).toContain('color=c=black');
    expect(g).toContain('overlay=format=auto');
  });
  it('a default clip produces the plain chain (no effect filters)', () => {
    const p = createEmptyProject();
    p.assets = [asset({ id: 'v1' })];
    p.clips = [clip({ id: '1', assetId: 'v1' })];
    const g = graph(p);
    expect(g).not.toContain('eq=');
    expect(g).not.toContain('gblur');
    expect(g).not.toContain('setpts=PTS/');
    expect(g).not.toContain('chromakey');
  });
});

/* ---------------- export graph: audio mixing ---------------- */
describe('Phase 8 export graph — audio mixing', () => {
  it('two audio clips are delayed, faded, panned and amix’ed under the master volume', () => {
    const p = createEmptyProject();
    p.settings.masterVolume = 0.8;
    p.assets = [
      asset({ id: 'au1', kind: 'audio', sourcePath: '/tmp/a.mp3', duration: 6 }),
      asset({ id: 'au2', kind: 'audio', sourcePath: '/tmp/b.mp3', duration: 4 }),
    ];
    p.clips = [
      clip({ id: 'a1', trackId: 'track-audio', assetId: 'au1', type: 'audio', start: 0, duration: 6, out: 6, properties: defaultProperties({ volume: 0.9, fadeIn: 1, fadeOut: 2, pan: -0.5 }) }),
      clip({ id: 'a2', trackId: 'track-audio', assetId: 'au2', type: 'audio', start: 5, duration: 4, out: 4 }),
    ];
    const g = graph(p);
    expect(g).toContain('afade=t=in:st=0:d=1');
    expect(g).toContain('afade=t=out:st=4:d=2'); // effDur 6 − fadeOut 2
    expect(g).toContain('stereotools=balance_out=-0.5');
    expect(g).toContain('adelay=5000|5000');
    expect(g).toContain('amix=inputs=2:duration=longest:normalize=0');
    expect(g).toContain('volume=0.8');
  });
  it('audio speed uses an atempo chain and reverse uses areverse', () => {
    const p = createEmptyProject();
    p.assets = [asset({ id: 'au1', kind: 'audio', sourcePath: '/tmp/a.mp3', duration: 8 })];
    p.clips = [clip({ id: 'a1', trackId: 'track-audio', assetId: 'au1', type: 'audio', duration: 8, out: 8, effects: { ...defaultClipEffects(), speed: 0.25, reverse: true } })];
    const g = graph(p);
    expect(g).toContain('areverse');
    expect(g).toContain('atempo=0.5,atempo=0.5');
  });
  it('no audio clips still falls back to the silent track', () => {
    const p = createEmptyProject();
    const { args, filterGraph } = buildExportArgs(p, OPTS, tmp, () => true);
    expect((args.join(' ') + ' ' + filterGraph)).toContain('anullsrc');
  });
});

/* ---------------- audio helpers ---------------- */
describe('Phase 8 audio helpers', () => {
  it('computePeaks finds the real per-bucket maxima', () => {
    const ch = new Float32Array([0, 0.5, 0, 0, 0, -1, 0, 0]);
    expect(computePeaks([ch], 2)).toEqual([0.5, 1]);
    expect(computePeaks([new Float32Array(0)], 4)).toEqual([0, 0, 0, 0]);
    expect(normalizePeaks([0.25, 0.5])).toEqual([0.5, 1]);
    expect(normalizePeaks([0, 0])).toEqual([0, 0]);
  });
  it('fadeGainAt ramps in and out and is 0 outside the clip', () => {
    const c = clip({ type: 'audio', duration: 10, properties: defaultProperties({ fadeIn: 2, fadeOut: 2 }) });
    expect(fadeGainAt(c, 0)).toBe(0);
    expect(fadeGainAt(c, 1)).toBeCloseTo(0.5);
    expect(fadeGainAt(c, 5)).toBe(1);
    expect(fadeGainAt(c, 9)).toBeCloseTo(0.5);
    expect(fadeGainAt(c, 11)).toBe(0);
  });
  it('speech estimates grow with text length and handle empty text', () => {
    expect(estimateSpeechDuration('')).toBe(0);
    const short = estimateSpeechDuration('Hello world.');
    const long = estimateSpeechDuration('Hello world. '.repeat(20));
    expect(long).toBeGreaterThan(short);
  });
});

/* ---------------- TTS adapter ---------------- */
describe('Phase 8 TTS adapter (mocked endpoint)', () => {
  const wavBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4]); // "RIFF"…
  const okFetch = async (url: string, init: { headers: Record<string, string>; body: string }) => {
    expect(url).toBe('https://tts.example.com/v1/audio/speech');
    expect(init.headers.Authorization).toBe('Bearer secret-key');
    const body = JSON.parse(init.body) as Record<string, string>;
    expect(body).toMatchObject({ model: 'tts-1', voice: 'alloy', input: 'Hello documentary', response_format: 'wav' });
    return {
      ok: true, status: 200,
      headers: { get: (n: string) => (n === 'content-type' ? 'audio/wav' : null) },
      arrayBuffer: async () => wavBytes.buffer as ArrayBuffer,
      text: async () => '',
    };
  };
  it('builds the OpenAI-compatible request and returns the real bytes', async () => {
    const s = normalizeTtsSettings({ baseUrl: 'https://tts.example.com/v1/', model: 'tts-1', voice: 'alloy', format: 'wav' }, true);
    expect(isTtsConfigured(s)).toBe(true);
    const out = await generateSpeech(okFetch as never, s, 'secret-key', 'Hello documentary');
    expect(Array.from(out.bytes)).toEqual(Array.from(wavBytes));
    expect(out.ext).toBe('wav');
    const req = buildSpeechRequest(s, 'k', 'x');
    expect(req.url).toBe('https://tts.example.com/v1/audio/speech');
  });
  it('blocks honestly when unconfigured, listing what is missing', async () => {
    const s = normalizeTtsSettings({ baseUrl: '', model: '', voice: '' }, false);
    expect(ttsMissingConfig(s)).toEqual(['provider base URL', 'API key', 'model', 'voice']);
    await expect(generateSpeech(okFetch as never, s, null, 'hi')).rejects.toThrow(/not configured/);
  });
  it('surfaces the provider’s real HTTP error', async () => {
    const s = normalizeTtsSettings({ baseUrl: 'https://x.test', model: 'm', voice: 'v' }, true);
    const failFetch = async () => ({
      ok: false, status: 500, headers: { get: () => null },
      arrayBuffer: async () => new ArrayBuffer(0), text: async () => 'provider exploded',
    });
    await expect(generateSpeech(failFetch as never, s, 'k', 'hi')).rejects.toThrow(/HTTP 500: provider exploded/);
  });
});

/* ---------------- documentary builder ---------------- */
describe('Phase 8 documentary builder', () => {
  it('splits a script on blank lines into estimated scenes', () => {
    const scenes = splitScriptToScenes('First scene narration here.\n\nSecond scene talks about rivers and boats.');
    expect(scenes).toHaveLength(2);
    expect(scenes[0].narration).toContain('First scene');
    expect(scenes[0].durationSec).toBeGreaterThan(0);
    expect(scenes[0].narrationAssetId).toBeNull();
  });
  it('placing narration replaces the estimate with the real duration', () => {
    const [scene] = splitScriptToScenes('A short line.');
    const placed = placeNarration(scene, asset({ id: 'n1', kind: 'audio', duration: 7.25 }));
    expect(placed.narrationAssetId).toBe('n1');
    expect(placed.durationSec).toBe(7.25);
  });
  it('builds separate B-roll / narration / lower-third clips and reports gaps honestly', () => {
    const p = createEmptyProject();
    p.assets = [
      asset({ id: 'b1', kind: 'image', sourcePath: '/tmp/b.png', duration: 5 }),
      asset({ id: 'n1', kind: 'audio', sourcePath: '/tmp/n.wav', duration: 6 }),
    ];
    const s = createDocumentarySession();
    s.script = 'One.\n\nTwo.';
    s.scenes = splitScriptToScenes(s.script);
    s.scenes[0].brollAssetId = 'b1';
    s.scenes[0].narrationAssetId = 'n1';
    s.scenes[0].durationSec = 6;
    s.scenes[0].lowerThird = 'The Village';
    p.documentary = s;
    const { project: built, report } = buildDocumentaryTimeline(p);
    expect(report.scenesBuilt).toBe(2);
    expect(report.scenesWithoutNarration).toHaveLength(1); // scene 2 named, not faked
    expect(report.scenesWithoutBroll).toHaveLength(1);
    const kinds = built.clips.map(c => `${c.type}@${c.trackId}`);
    expect(kinds).toContain('image@track-video');
    expect(kinds).toContain('audio@track-audio');
    const lt = built.clips.find(c => c.type === 'text' && c.properties.text === 'The Village');
    expect(lt).toBeTruthy();
    expect(built.documentary?.scenes[0].builtClipIds.length).toBe(3);
    // Round-trip: the session (with built ids) survives JSON exactly.
    const round = JSON.parse(JSON.stringify(built)) as Project;
    expect(round.documentary?.scenes).toHaveLength(2);
    expect(round.documentary?.builtAt).toBeTruthy();
  });
  it('refuses to build with no scenes', () => {
    const p = createEmptyProject();
    p.documentary = createDocumentarySession();
    expect(() => buildDocumentaryTimeline(p)).toThrow(/No documentary scenes/);
  });
});

/* ---------------- compound groups (store level) ---------------- */
describe('Phase 8 compound groups — store', () => {
  const S = () => useStore.getState();
  function seed() {
    const p = createEmptyProject('Groups');
    p.clips = [
      clip({ id: 'g1', trackId: 'track-video', start: 0, duration: 4 }),
      clip({ id: 'g2', trackId: 'track-text', type: 'text', start: 1, duration: 4 }),
      clip({ id: 'solo', trackId: 'track-video', start: 10, duration: 2 }),
    ];
    S().loadProject(p);
    useStore.setState({ notice: null });
  }
  beforeEach(seed);
  const byId = (id: string) => S().project.clips.find(c => c.id === id);

  it('group helpers report members and bounds', () => {
    const clips = [clip({ id: 'a', groupId: 'G', start: 2, duration: 3 }), clip({ id: 'b', groupId: 'G', start: 0, duration: 1 }), clip({ id: 'c', start: 9, duration: 1 })];
    expect(groupMembers(clips, 'G').map(c => c.id)).toEqual(['a', 'b']);
    expect(groupBounds(groupMembers(clips, 'G'))).toEqual({ start: 0, end: 5 });
    expect(groupMembers(clips, null)).toEqual([]);
  });
  it('grouping needs two selected clips', () => {
    S().select('g1');
    S().groupSelected();
    expect(byId('g1')!.groupId).toBeFalsy();
    expect(S().notice).toContain('at least two');
  });
  it('grouped clips move, block-trim and delete as one; ungroup is lossless', () => {
    S().select('g1');
    S().toggleSelectClip('g2');
    S().groupSelected();
    const gid = byId('g1')!.groupId;
    expect(gid).toBeTruthy();
    expect(byId('g2')!.groupId).toBe(gid);
    // Move: dragging g1 shifts g2 by the same delta; solo untouched.
    S().moveClipTo('g1', 3);
    expect(byId('g1')!.start).toBe(3);
    expect(byId('g2')!.start).toBe(4);
    expect(byId('solo')!.start).toBe(10);
    // Block-edge trim: g2 touches the block end (4+4=8) — trimming its end
    // to 9 extends only the touching member.
    S().trimClipTo('g2', 'end', 9);
    expect(byId('g2')!.duration).toBe(5);
    expect(byId('g1')!.duration).toBe(4);
    // Ungroup: lossless — positions/durations identical, ids cleared.
    const before = S().project.clips.map(c => ({ id: c.id, start: c.start, duration: c.duration }));
    S().select('g1');
    S().ungroupSelected();
    expect(byId('g1')!.groupId).toBeNull();
    expect(byId('g2')!.groupId).toBeNull();
    expect(S().project.clips.map(c => ({ id: c.id, start: c.start, duration: c.duration }))).toEqual(before);
    // Re-group and delete as one.
    S().select('g1');
    S().toggleSelectClip('g2');
    S().groupSelected();
    S().select('g2');
    S().deleteSelected();
    expect(S().project.clips.map(c => c.id)).toEqual(['solo']);
  });
  it('group edits are a single undo step', () => {
    S().select('g1');
    S().toggleSelectClip('g2');
    S().groupSelected();
    S().moveClipTo('g1', 5);
    expect(byId('g2')!.start).toBe(6);
    S().undo();
    expect(byId('g1')!.start).toBe(0);
    expect(byId('g2')!.start).toBe(1);
    expect(byId('g1')!.groupId).toBeTruthy(); // the move is undone, not the grouping
  });
  it('effects and transitions write onto the clip through the store', () => {
    S().updateClipEffects('g1', { brightness: 0.3, speed: 2 });
    expect(byId('g1')!.effects?.brightness).toBe(0.3);
    expect(byId('g1')!.effects?.speed).toBe(2);
    expect(byId('g1')!.effects?.contrast).toBe(1); // defaults filled
    S().setClipTransition('g1', { type: 'wipe', duration: 0.75 });
    expect(byId('g1')!.transitionIn).toEqual({ type: 'wipe', duration: 0.75 });
    S().setClipTransition('g1', null);
    expect(byId('g1')!.transitionIn).toBeNull();
  });
});
