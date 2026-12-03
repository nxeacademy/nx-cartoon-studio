import type { Asset, DocumentaryScene, DocumentarySession, Project, TrackKind } from './types';
import { defaultProperties, uid } from './types';
import { estimateSpeechDuration } from './audio';

/**
 * Phase 8 — Documentary mode logic.
 *
 * A documentary is a narration script split into scenes; every scene has
 * a narration slot (a RECORDED or TTS-GENERATED audio asset — never a
 * fake voice), a B-roll slot (image/video asset) and a lower-third
 * caption. buildDocumentaryTimeline turns the scenes into ordinary,
 * separate, editable timeline clips — the same append-only,
 * report-everything pattern as the AI Director builder (Phase 7).
 */

export function createDocumentarySession(): DocumentarySession {
  return { script: '', scenes: [], builtAt: null, updatedAt: new Date().toISOString() };
}

/** Split a narration script into scenes on blank lines. Each segment's
 * title is its first few words; duration is a labelled speech estimate. */
export function splitScriptToScenes(script: string): DocumentaryScene[] {
  const segments = (script || '').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean);
  return segments.map((text, i) => {
    const firstWords = text.replace(/\s+/g, ' ').split(' ').slice(0, 5).join(' ');
    return {
      id: uid(),
      title: segments.length > 1 ? `Scene ${i + 1} — ${firstWords}…` : firstWords,
      narration: text,
      narrationAssetId: null,
      brollAssetId: null,
      lowerThird: '',
      durationSec: Math.round(estimateSpeechDuration(text) * 10) / 10,
      builtClipIds: [],
    };
  });
}

/**
 * Place a narration asset on a scene. When the asset has a real probed
 * duration it becomes the scene's duration (narration drives the cut);
 * the scene's estimate is replaced, not blended.
 */
export function placeNarration(scene: DocumentaryScene, asset: Asset): DocumentaryScene {
  return {
    ...scene,
    narrationAssetId: asset.id,
    durationSec: asset.duration > 0 ? Math.round(asset.duration * 100) / 100 : scene.durationSec,
  };
}

export interface DocumentaryBuildReport {
  scenesBuilt: number;
  clipsCreated: number;
  /** Scenes built without narration audio (listed, never faked). */
  scenesWithoutNarration: string[];
  scenesWithoutBroll: string[];
  totalDurationSec: number;
}

function ensureTrack(project: Project, kind: TrackKind, name: string): string {
  const found = project.tracks.find(t => t.kind === kind);
  if (found) return found.id;
  const track = { id: uid(), name, kind, locked: false, visible: true, muted: false };
  project.tracks.push(track);
  return track.id;
}

function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p)) as Project;
}

/**
 * Build a real editable timeline from the documentary session. Appends
 * after existing timeline content (existing work is never destroyed).
 * Per scene: a B-roll clip on the video track, the narration clip on
 * the audio track and a lower-third text clip — all separate layers.
 * A scene with no narration asset still builds its visuals and is named
 * in the report; no voice is ever invented for it.
 */
export function buildDocumentaryTimeline(project: Project): { project: Project; report: DocumentaryBuildReport } {
  const session = project.documentary;
  if (!session || !session.scenes.length) {
    throw new Error('No documentary scenes to build — write a narration script and split it into scenes first.');
  }
  const next = cloneProject(project);
  const s = next.documentary!;
  const report: DocumentaryBuildReport = {
    scenesBuilt: 0, clipsCreated: 0, scenesWithoutNarration: [], scenesWithoutBroll: [], totalDurationSec: 0,
  };
  const videoTrackId = ensureTrack(next, 'video', 'Video 1');
  const audioTrackId = ensureTrack(next, 'audio', 'Audio');
  const textTrackId = ensureTrack(next, 'text', 'Text');
  const byId = new Map(next.assets.map(a => [a.id, a]));

  let cursor = next.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  for (const scene of s.scenes) {
    const clips: Project['clips'] = [];
    const sceneDur = Math.max(1, scene.durationSec || estimateSpeechDuration(scene.narration) || 3);

    const broll = scene.brollAssetId ? byId.get(scene.brollAssetId) : undefined;
    if (broll && (broll.kind === 'image' || broll.kind === 'video')) {
      clips.push({
        id: uid(), trackId: videoTrackId, assetId: broll.id, name: `${scene.title} — B-roll`,
        type: broll.kind, start: cursor, duration: sceneDur, in: 0, out: sceneDur,
        properties: defaultProperties(), keyframes: [], characterId: null,
      });
    } else {
      report.scenesWithoutBroll.push(scene.title);
    }

    const narration = scene.narrationAssetId ? byId.get(scene.narrationAssetId) : undefined;
    let narrationDur = 0;
    if (narration && narration.kind === 'audio') {
      narrationDur = narration.duration > 0 ? narration.duration : sceneDur;
      clips.push({
        id: uid(), trackId: audioTrackId, assetId: narration.id, name: `${scene.title} — Narration`,
        type: 'audio', start: cursor, duration: narrationDur, in: 0, out: narrationDur,
        properties: defaultProperties(), keyframes: [], characterId: null,
      });
    } else {
      report.scenesWithoutNarration.push(scene.title);
    }

    const lowerThird = (scene.lowerThird || '').trim() || scene.title;
    const ltDur = Math.min(4, sceneDur);
    clips.push({
      id: uid(), trackId: textTrackId, assetId: null, name: `${scene.title} — Lower third`,
      type: 'text', start: cursor, duration: ltDur, in: 0, out: ltDur,
      properties: defaultProperties({ text: lowerThird, fontSize: 34 }), keyframes: [], characterId: null,
    });

    next.clips.push(...clips);
    scene.builtClipIds = clips.map(c => c.id);
    report.scenesBuilt++;
    report.clipsCreated += clips.length;
    // The scene occupies the longer of its planned length and its real
    // narration, so an over-long voice never overlaps the next scene.
    cursor += Math.max(sceneDur, narrationDur);
  }
  report.totalDurationSec = Math.round(cursor * 100) / 100;
  s.builtAt = new Date().toISOString();
  s.updatedAt = new Date().toISOString();
  next.updatedAt = new Date().toISOString();
  return { project: next, report };
}
