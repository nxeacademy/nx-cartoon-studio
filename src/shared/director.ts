/**
 * AI Director pipeline (Phase 7) — the staged flow that turns a user's
 * idea into a full editable cartoon project:
 *
 *   Idea → Story → Screenplay → Characters → Storyboard → Build Timeline
 *
 * Design rules (Boss's standing orders):
 * - REAL generation only: every stage calls the configured NVIDIA model
 *   through the Phase 6 shared core (per-task configs). This module never
 *   fabricates stage data — parsing/validation either yields the model's
 *   structured output or an explicit error.
 * - Structured output is validated against a per-stage schema. Malformed
 *   output gets ONE repair retry (the model is shown its error and asked
 *   again); if it is still invalid the stage fails with a clear message —
 *   never a crash, never silently invented content.
 * - The built timeline is REAL project data: separate background /
 *   character / text clips per scene, characters linked to Character
 *   Studio profiles via Clip.characterId. Nothing is flattened.
 * - Backgrounds/characters without artwork get LOCALLY GENERATED
 *   placeholder assets (src/shared/placeholderArt.ts), always labelled
 *   "Placeholder …" in the asset name and the build report.
 *
 * Everything here is pure/transport-agnostic: generation is injected as a
 * `GenerateFn` (the app wires it to the bridge; tests wire mocks), and the
 * animation-preset lookup is injected as a resolver (the renderer passes
 * the real preset library; this module stays free of feature imports).
 */
import type {
  Asset, CharacterProfile, Clip, DirectorCharacterProposal, DirectorDialogueLine,
  DirectorScene, DirectorSceneProposal, DirectorScreenplayScene, DirectorSession,
  DirectorStageId, DirectorStory, Keyframe, Project,
} from './types';
import { defaultProperties, uid } from './types';
import { characterPrimaryAssetId, createCharacterProfile, normalizeCharacter } from './characters';
import { makeBackgroundPlaceholder, makeCharacterPlaceholder } from './placeholderArt';
import type { AiTaskId, ChatMessage } from './ai';

/* ---------------- stages ---------------- */

export interface DirectorStageDef {
  id: DirectorStageId;
  label: string;
  /** Phase 6 task whose model config runs this stage. */
  task: AiTaskId;
  /** Stages that must be APPROVED before this one can run. */
  requires: DirectorStageId[];
}

export const DIRECTOR_STAGES: DirectorStageDef[] = [
  { id: 'story', label: 'Story', task: 'story', requires: [] },
  { id: 'screenplay', label: 'Screenplay', task: 'script', requires: ['story'] },
  { id: 'characters', label: 'Characters', task: 'character', requires: ['screenplay'] },
  { id: 'storyboard', label: 'Storyboard', task: 'storyboard', requires: ['characters'] },
];

/** Per-scene regeneration runs on the Scene Design task config. */
export const SCENE_REGEN_TASK: AiTaskId = 'scene';

export type StageStatus = 'locked' | 'ready' | 'generated' | 'approved';

export function createDirectorSession(idea = '', style = 'Cartoon Style', language = 'English'): DirectorSession {
  return {
    idea, style, language,
    story: null, screenplay: null, characters: null, scenes: null,
    approvals: {}, builtAt: null, updatedAt: new Date().toISOString(),
  };
}

export function stageHasData(session: DirectorSession, stage: DirectorStageId): boolean {
  switch (stage) {
    case 'story': return !!session.story;
    case 'screenplay': return !!(session.screenplay && session.screenplay.length);
    case 'characters': return !!(session.characters && session.characters.length);
    case 'storyboard': return !!(session.scenes && session.scenes.length);
  }
}

export function stageStatus(session: DirectorSession, stage: DirectorStageId): StageStatus {
  const def = DIRECTOR_STAGES.find(d => d.id === stage)!;
  if (session.approvals[stage]) return 'approved';
  if (stageHasData(session, stage)) return 'generated';
  if (!session.idea.trim()) return 'locked';
  return def.requires.every(r => session.approvals[r]) ? 'ready' : 'locked';
}

/** Store freshly generated stage data. Regenerating a stage invalidates
 * everything downstream of it (that data was derived from the old stage),
 * which is the honest pipeline behaviour — the UI warns before regenerating
 * an approved stage. */
export function setStageData<T>(session: DirectorSession, stage: DirectorStageId, data: T): DirectorSession {
  const next: DirectorSession = { ...session, approvals: { ...session.approvals }, updatedAt: new Date().toISOString() };
  const order = DIRECTOR_STAGES.map(d => d.id);
  const idx = order.indexOf(stage);
  if (stage === 'story') next.story = data as DirectorStory;
  if (stage === 'screenplay') next.screenplay = data as DirectorScreenplayScene[];
  if (stage === 'characters') next.characters = data as DirectorCharacterProposal[];
  if (stage === 'storyboard') next.scenes = data as DirectorScene[];
  delete next.approvals[stage];
  for (const later of order.slice(idx + 1)) {
    delete next.approvals[later];
    if (later === 'screenplay') next.screenplay = null;
    if (later === 'characters') next.characters = null;
    if (later === 'storyboard') { next.scenes = null; next.builtAt = null; }
  }
  return next;
}

export function approveStage(session: DirectorSession, stage: DirectorStageId): DirectorSession {
  if (!stageHasData(session, stage)) return session;
  return { ...session, approvals: { ...session.approvals, [stage]: true }, updatedAt: new Date().toISOString() };
}

/** A manual edit to a stage's data un-approves that stage (downstream data
 * is kept — scenes carry their own `modified` markers). */
export function markStageEdited(session: DirectorSession, stage: DirectorStageId): DirectorSession {
  if (!session.approvals[stage]) return session;
  const approvals = { ...session.approvals };
  delete approvals[stage];
  return { ...session, approvals, updatedAt: new Date().toISOString() };
}

/* ---------------- prompts ---------------- */

const JSON_ONLY = 'Reply with ONLY valid JSON — no markdown fences, no commentary before or after.';

function langLine(session: DirectorSession): string {
  return `Write all story text and dialogue in this language: ${session.language}.`;
}

export function buildStageMessages(stage: DirectorStageId, session: DirectorSession): ChatMessage[] {
  const head = `[NX-STAGE:${stage}]`;
  const base = `Story idea: ${session.idea}\nStyle: ${session.style}\n${langLine(session)}`;
  switch (stage) {
    case 'story':
      return [
        { role: 'system', content: `${head} You are a cartoon story writer. ${JSON_ONLY} Shape: {"title": string, "logline": string, "synopsis": string}. The synopsis is 4-8 sentences.` },
        { role: 'user', content: base },
      ];
    case 'screenplay':
      return [
        { role: 'system', content: `${head} You are a screenwriter for 2D cartoons. ${JSON_ONLY} Shape: {"scenes": [{"heading": string, "action": string, "dialogue": [{"character": string, "line": string}]}]}. Write 3-6 scenes based on the approved story. "action" describes what happens visually; dialogue lines are short.` },
        { role: 'user', content: `${base}\nApproved story: ${JSON.stringify(session.story)}` },
      ];
    case 'characters':
      return [
        { role: 'system', content: `${head} You are a character designer for 2D cartoons. ${JSON_ONLY} Shape: {"characters": [{"name": string, "description": string, "clothing": string, "personality": string, "colors": ["#RRGGBB"], "expressionPresetId": string, "posePresetId": string}]}. Propose every character who speaks or appears in the screenplay. colors: 3-5 hex colours. expressionPresetId / posePresetId: a short lowercase slug like "happy" or "walking" (best guess is fine — the app only applies ids that exist).` },
        { role: 'user', content: `${base}\nApproved screenplay: ${JSON.stringify(session.screenplay)}` },
      ];
    case 'storyboard':
      return [
        { role: 'system', content: `${head} You are a storyboard artist for 2D cartoons. ${JSON_ONLY} Shape: {"scenes": [{"name": string, "backgroundDescription": string, "characterNames": [string], "action": string, "dialogue": [string], "durationSec": number, "animationPreset": string}]}. One storyboard scene per screenplay scene. characterNames must use the approved character names exactly. dialogue entries are "Name: line" strings. durationSec between 3 and 20. animationPreset: a preset slug like "walking", "talking" or "" for none.` },
        { role: 'user', content: `${base}\nApproved screenplay: ${JSON.stringify(session.screenplay)}\nApproved characters: ${JSON.stringify((session.characters || []).map(c => c.name))}` },
      ];
  }
}

export function buildSceneRegenMessages(session: DirectorSession, scene: DirectorScene): ChatMessage[] {
  return [
    { role: 'system', content: `[NX-STAGE:scene-regen] You are a storyboard artist for 2D cartoons. ${JSON_ONLY} Shape: {"name": string, "backgroundDescription": string, "characterNames": [string], "action": string, "dialogue": [string], "durationSec": number, "animationPreset": string}. Propose a FRESH alternative version of the one scene described — same characters and story beat, different staging/wording. durationSec between 3 and 20.` },
    { role: 'user', content: `Story idea: ${session.idea}\nStyle: ${session.style}\n${langLine(session)}\nApproved characters: ${JSON.stringify((session.characters || []).map(c => c.name))}\nCurrent scene: ${JSON.stringify({ name: scene.name, backgroundDescription: scene.backgroundDescription, characterNames: scene.characterNames, action: scene.action, dialogue: scene.dialogue, durationSec: scene.durationSec })}` },
  ];
}

/* ---------------- JSON extraction / repair / validation ---------------- */

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** Pull the JSON payload out of a model reply: strips markdown fences and
 * any prose around the first balanced {…} / […] block. */
export function extractJsonText(text: string): string | null {
  if (!text) return null;
  let t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const starts = [t.indexOf('{'), t.indexOf('[')].filter(i => i >= 0);
  if (!starts.length) return null;
  const start = Math.min(...starts);
  const open = t[start];
  const close = open === '{' ? '}' : ']';
  let depth = 0, inStr = false, esc = false, end = -1;
  for (let i = start; i < t.length; i++) {
    const ch = t[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') inStr = true;
    else if (ch === open) depth++;
    else if (ch === close) { depth--; if (depth === 0) { end = i; break; } }
  }
  if (end < 0) return null;
  return t.slice(start, end + 1);
}

/** Conservative repairs for the JSON mistakes models actually make:
 * trailing commas and smart quotes. Nothing semantic is invented. */
export function repairJsonText(s: string): string {
  return s
    .replace(/^\uFEFF/, '')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/,\s*([}\]])/g, '$1');
}

export function parseJsonLoose(text: string): ParseResult<unknown> {
  const candidate = extractJsonText(text);
  if (candidate === null) return { ok: false, error: 'The reply contained no JSON object.' };
  try { return { ok: true, value: JSON.parse(candidate) }; }
  catch (e1) {
    try { return { ok: true, value: JSON.parse(repairJsonText(candidate)) }; }
    catch { return { ok: false, error: `JSON parse failed: ${(e1 as Error).message}` }; }
  }
}

const asObj = (v: unknown): Record<string, unknown> | null =>
  v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
const asStr = (v: unknown): string => (typeof v === 'string' ? v : v == null ? '' : String(v)).trim();
const asNum = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const clampDuration = (v: unknown, fallback = 6): number => {
  const n = asNum(v);
  return Math.min(60, Math.max(2, n === null ? fallback : n));
};
const HEX = /^#[0-9a-fA-F]{6}$/;
export const isHexColor = (s: string): boolean => HEX.test(s);

export function validateStory(v: unknown): ParseResult<DirectorStory> {
  const o = asObj(v);
  if (!o) return { ok: false, error: 'Story reply was not a JSON object.' };
  const title = asStr(o.title);
  const synopsis = asStr(o.synopsis);
  if (!title) return { ok: false, error: 'Story JSON is missing a non-empty "title".' };
  if (!synopsis) return { ok: false, error: 'Story JSON is missing a non-empty "synopsis".' };
  return { ok: true, value: { title, logline: asStr(o.logline), synopsis } };
}

export function validateScreenplay(v: unknown): ParseResult<DirectorScreenplayScene[]> {
  const o = asObj(v);
  const raw = Array.isArray(v) ? v : o && Array.isArray(o.scenes) ? o.scenes : null;
  if (!raw) return { ok: false, error: 'Screenplay JSON has no "scenes" array.' };
  const scenes: DirectorScreenplayScene[] = [];
  raw.forEach((item, i) => {
    const s = asObj(item); if (!s) return;
    const dialogue: DirectorDialogueLine[] = [];
    const rawDlg = Array.isArray(s.dialogue) ? s.dialogue : [];
    for (const d of rawDlg) {
      const do_ = asObj(d);
      if (do_) { const line = asStr(do_.line); if (line) dialogue.push({ character: asStr(do_.character) || 'Narrator', line }); }
      else if (typeof d === 'string' && d.trim()) {
        const m = d.match(/^([^:]{1,40}):\s*(.+)$/s);
        dialogue.push(m ? { character: m[1].trim(), line: m[2].trim() } : { character: 'Narrator', line: d.trim() });
      }
    }
    const action = asStr(s.action);
    const heading = asStr(s.heading) || `Scene ${i + 1}`;
    if (!action && dialogue.length === 0) return; // an empty shell is not a scene
    scenes.push({ id: uid(), heading, action, dialogue });
  });
  if (!scenes.length) return { ok: false, error: 'Screenplay JSON contained no usable scenes.' };
  return { ok: true, value: scenes.slice(0, 12) };
}

export function validateCharacters(v: unknown): ParseResult<DirectorCharacterProposal[]> {
  const o = asObj(v);
  const raw = Array.isArray(v) ? v : o && Array.isArray(o.characters) ? o.characters : null;
  if (!raw) return { ok: false, error: 'Characters JSON has no "characters" array.' };
  const out: DirectorCharacterProposal[] = [];
  for (const item of raw) {
    const c = asObj(item); if (!c) continue;
    const name = asStr(c.name);
    if (!name) continue;
    const colors = (Array.isArray(c.colors) ? c.colors : []).map(asStr).filter(isHexColor).slice(0, 6);
    out.push({
      id: uid(), name,
      description: asStr(c.description), clothing: asStr(c.clothing), personality: asStr(c.personality),
      colors,
      expressionPresetId: asStr(c.expressionPresetId), posePresetId: asStr(c.posePresetId),
      profileId: null,
    });
  }
  if (!out.length) return { ok: false, error: 'Characters JSON contained no named characters.' };
  return { ok: true, value: out.slice(0, 10) };
}

function coerceScene(o: Record<string, unknown>, i: number): DirectorScene {
  const namesRaw = o.characterNames;
  const characterNames = Array.isArray(namesRaw)
    ? namesRaw.map(asStr).filter(Boolean)
    : asStr(namesRaw).split(',').map(s => s.trim()).filter(Boolean);
  const dlgRaw = o.dialogue;
  const dialogue = Array.isArray(dlgRaw)
    ? dlgRaw.map(asStr).filter(Boolean)
    : asStr(dlgRaw) ? [asStr(dlgRaw)] : [];
  return {
    id: uid(),
    name: asStr(o.name) || `Scene ${i + 1}`,
    backgroundDescription: asStr(o.backgroundDescription),
    characterNames,
    action: asStr(o.action),
    dialogue,
    durationSec: clampDuration(o.durationSec),
    animationPreset: asStr(o.animationPreset),
    modified: false,
    builtClipIds: [],
    proposal: null,
  };
}

export function validateStoryboard(v: unknown): ParseResult<DirectorScene[]> {
  const o = asObj(v);
  const raw = Array.isArray(v) ? v : o && Array.isArray(o.scenes) ? o.scenes : null;
  if (!raw) return { ok: false, error: 'Storyboard JSON has no "scenes" array.' };
  const scenes = raw.map((item, i) => { const s = asObj(item); return s ? coerceScene(s, i) : null; }).filter(Boolean) as DirectorScene[];
  if (!scenes.length) return { ok: false, error: 'Storyboard JSON contained no usable scenes.' };
  return { ok: true, value: scenes.slice(0, 12) };
}

export function validateSceneProposal(v: unknown): ParseResult<DirectorSceneProposal> {
  const o = asObj(v);
  if (!o) return { ok: false, error: 'Scene reply was not a JSON object.' };
  const s = coerceScene(o, 0);
  return {
    ok: true,
    value: {
      name: s.name, backgroundDescription: s.backgroundDescription, characterNames: s.characterNames,
      action: s.action, dialogue: s.dialogue, durationSec: s.durationSec, animationPreset: s.animationPreset,
    },
  };
}

export function parseStageOutput(stage: DirectorStageId, text: string): ParseResult<DirectorStory | DirectorScreenplayScene[] | DirectorCharacterProposal[] | DirectorScene[]> {
  const parsed = parseJsonLoose(text);
  if (!parsed.ok) return parsed;
  switch (stage) {
    case 'story': return validateStory(parsed.value);
    case 'screenplay': return validateScreenplay(parsed.value);
    case 'characters': return validateCharacters(parsed.value);
    case 'storyboard': return validateStoryboard(parsed.value);
  }
}

/* ---------------- generation runner (one repair retry) ---------------- */

/** Injected transport: given chat messages, return the model's reply text.
 * The app wires this to the Phase 6 core via the bridge; tests wire mocks.
 * Implementations must throw on transport/HTTP errors. */
export type GenerateFn = (messages: ChatMessage[]) => Promise<string>;

/**
 * Run one pipeline stage: generate → validate. On a validation failure the
 * model gets ONE repair retry that shows it the exact problem; a second
 * failure returns the error — the stage data is never fabricated.
 */
export async function runStageGeneration(
  generate: GenerateFn, stage: DirectorStageId, session: DirectorSession,
): Promise<ParseResult<DirectorStory | DirectorScreenplayScene[] | DirectorCharacterProposal[] | DirectorScene[]>> {
  const messages = buildStageMessages(stage, session);
  const first = await generate(messages);
  const parsed = parseStageOutput(stage, first);
  if (parsed.ok) return parsed;
  const repair: ChatMessage[] = [
    ...messages,
    { role: 'assistant', content: first.slice(0, 4000) },
    { role: 'user', content: `That reply was not usable: ${parsed.error} Reply again with ONLY the corrected JSON in exactly the shape requested — no markdown, no commentary.` },
  ];
  const second = await generate(repair);
  const reparsed = parseStageOutput(stage, second);
  if (reparsed.ok) return reparsed;
  return { ok: false, error: `The model returned unusable output twice. First error: ${parsed.error} Second error: ${reparsed.error}` };
}

/** Regenerate ONE storyboard scene. Returns the proposal payload; the
 * caller decides (via applySceneProposal / the modified marker) whether it
 * replaces the scene immediately or waits for the user. */
export async function runSceneRegeneration(
  generate: GenerateFn, session: DirectorSession, scene: DirectorScene,
): Promise<ParseResult<DirectorSceneProposal>> {
  const messages = buildSceneRegenMessages(session, scene);
  const first = await generate(messages);
  const parsed = parseJsonLoose(first);
  const v1 = parsed.ok ? validateSceneProposal(parsed.value) : { ok: false as const, error: parsed.error };
  if (v1.ok) return v1;
  const repair: ChatMessage[] = [
    ...messages,
    { role: 'assistant', content: first.slice(0, 4000) },
    { role: 'user', content: `That reply was not usable: ${v1.error} Reply again with ONLY the corrected JSON scene object — no markdown, no commentary.` },
  ];
  const second = await generate(repair);
  const p2 = parseJsonLoose(second);
  const v2 = p2.ok ? validateSceneProposal(p2.value) : { ok: false as const, error: p2.error };
  if (v2.ok) return v2;
  return { ok: false, error: `The model returned an unusable scene twice. First error: ${v1.error} Second error: ${v2.error}` };
}

/* ---------------- per-scene proposal handling ---------------- */

/** Store a regenerated scene. A user-modified scene is NEVER overwritten:
 * the regeneration waits as `scene.proposal` for an explicit Replace.
 * An untouched scene takes the new data immediately. */
export function storeSceneProposal(session: DirectorSession, sceneId: string, proposal: DirectorSceneProposal): { session: DirectorSession; outcome: 'applied' | 'proposal' | 'missing' } {
  if (!session.scenes) return { session, outcome: 'missing' };
  const scene = session.scenes.find(s => s.id === sceneId);
  if (!scene) return { session, outcome: 'missing' };
  const scenes = session.scenes.map(s => {
    if (s.id !== sceneId) return s;
    if (s.modified) return { ...s, proposal };
    return { ...s, ...proposal, proposal: null };
  });
  return { session: { ...session, scenes, updatedAt: new Date().toISOString() }, outcome: scene.modified ? 'proposal' : 'applied' };
}

export function applySceneProposal(session: DirectorSession, sceneId: string): DirectorSession {
  if (!session.scenes) return session;
  return {
    ...session,
    scenes: session.scenes.map(s => (s.id === sceneId && s.proposal ? { ...s, ...s.proposal, proposal: null, modified: false } : s)),
    updatedAt: new Date().toISOString(),
  };
}

export function discardSceneProposal(session: DirectorSession, sceneId: string): DirectorSession {
  if (!session.scenes) return session;
  return {
    ...session,
    scenes: session.scenes.map(s => (s.id === sceneId ? { ...s, proposal: null } : s)),
    updatedAt: new Date().toISOString(),
  };
}

/** Apply a manual edit to one storyboard scene — always sets the
 * `modified` marker so later regeneration respects the user's work. */
export function editScene(session: DirectorSession, sceneId: string, patch: Partial<DirectorSceneProposal>): DirectorSession {
  if (!session.scenes) return session;
  return {
    ...session,
    scenes: session.scenes.map(s => (s.id === sceneId ? { ...s, ...patch, modified: true } : s)),
    updatedAt: new Date().toISOString(),
  };
}

/* ---------------- timeline building ---------------- */

export interface DirectorBuildOptions {
  /** Resolve a preset id/name to clip keyframes starting at `clipStart`
   * (absolute timeline seconds). Return undefined when no such preset. */
  presetKeyframes?: (nameOrId: string, clipStart: number) => Keyframe[] | undefined;
  /** Whether an animation-preset id actually exists (for character
   * default-preset fields). Defaults to trusting the id. */
  presetExists?: (id: string) => boolean;
}

export interface DirectorBuildReport {
  scenesBuilt: number;
  clipsCreated: number;
  totalDurationSec: number;
  charactersCreated: string[];
  charactersReused: string[];
  placeholderBackgrounds: string[];
  placeholderCharacters: string[];
  presetsApplied: { scene: string; preset: string }[];
  presetsSkipped: string[];
  charactersSkipped: string[];
}

const emptyReport = (): DirectorBuildReport => ({
  scenesBuilt: 0, clipsCreated: 0, totalDurationSec: 0,
  charactersCreated: [], charactersReused: [], placeholderBackgrounds: [],
  placeholderCharacters: [], presetsApplied: [], presetsSkipped: [], charactersSkipped: [],
});

const STOPWORDS = new Set(['the', 'a', 'an', 'in', 'on', 'at', 'of', 'with', 'and', 'or', 'scene', 'background', 'view', 'during', 'near', 'over', 'under', 'day', 'night', 'morning']);
function tokens(text: string): Set<string> {
  return new Set((text || '').toLowerCase().split(/[^a-z0-9\u0980-\u09FF]+/).map(t => t.trim()).filter(t => t.length >= 3 && !STOPWORDS.has(t)));
}

/** Best keyword match for a scene background among the project's image
 * assets. Placeholder assets never match (a placeholder must not become
 * another scene's "found" background). */
export function matchBackgroundAsset(assets: Asset[], description: string, sceneName: string): Asset | null {
  const want = tokens(`${description} ${sceneName}`);
  if (!want.size) return null;
  let best: Asset | null = null;
  let bestScore = 0;
  for (const a of assets) {
    if (a.kind !== 'image') continue;
    if (a.name.startsWith('Placeholder')) continue;
    const have = tokens(a.name.replace(/\.[a-z0-9]+$/i, ''));
    let score = 0;
    for (const t of want) if (have.has(t)) score++;
    if (score > bestScore) { bestScore = score; best = a; }
  }
  return bestScore > 0 ? best : null;
}

interface BuildCtx {
  videoTrackId: string;
  characterTrackId: string;
  textTrackId: string;
  opts: DirectorBuildOptions;
  report: DirectorBuildReport;
}

function ensureTrack(project: Project, kind: 'video' | 'character' | 'text', name: string): string {
  const found = project.tracks.find(t => t.kind === kind);
  if (found) return found.id;
  const track = { id: uid(), name, kind, locked: false, visible: true, muted: false };
  project.tracks.push(track);
  return track.id;
}

/** Create (or find) the Character Studio profile for a proposal, giving it
 * a placeholder stand-in asset when it has no artwork at all. Mutates the
 * cloned project + the proposal's profileId. */
function ensureProfile(project: Project, proposal: DirectorCharacterProposal, ctx: BuildCtx): CharacterProfile {
  const byId = proposal.profileId ? project.characters.find(c => c.id === proposal.profileId) : undefined;
  const byName = project.characters.find(c => c.name.trim().toLowerCase() === proposal.name.trim().toLowerCase());
  let profile = byId || byName;
  if (!profile) {
    const exists = ctx.opts.presetExists || (() => true);
    profile = createCharacterProfile({
      name: proposal.name,
      description: [proposal.description, proposal.personality ? `Personality: ${proposal.personality}` : ''].filter(Boolean).join(' '),
      clothing: proposal.clothing,
      colorPalette: proposal.colors.length ? proposal.colors : ['#7C3AED'],
      expressions: [],
      defaultExpressionPresetId: proposal.expressionPresetId && exists(proposal.expressionPresetId) ? proposal.expressionPresetId : null,
      defaultPosePresetId: proposal.posePresetId && exists(proposal.posePresetId) ? proposal.posePresetId : null,
    });
    project.characters.push(profile);
    ctx.report.charactersCreated.push(profile.name);
  } else {
    ctx.report.charactersReused.push(profile.name);
  }
  proposal.profileId = profile.id;
  const normalized = normalizeCharacter(profile);
  if (!characterPrimaryAssetId(normalized)) {
    const asset: Asset = {
      id: uid(), name: `Placeholder character — ${profile.name}.png`, kind: 'image',
      sourcePath: makeCharacterPlaceholder(proposal.colors.length ? proposal.colors : normalized.colorPalette),
      storedPath: '', duration: 0, width: 300, height: 300, sizeBytes: 0, thumbnail: null, mime: 'png',
    };
    project.assets.push(asset);
    const profileId = profile.id;
    const idx = project.characters.findIndex(c => c.id === profileId);
    const updatedProfile = normalizeCharacter({
      ...normalized, primaryAssetId: asset.id, assetIds: [...normalized.assetIds, asset.id],
      views: { ...normalized.views!, front: asset.id },
    });
    if (idx >= 0) project.characters[idx] = updatedProfile;
    profile = updatedProfile;
    ctx.report.placeholderCharacters.push(updatedProfile.name);
  }
  return project.characters.find(c => c.id === profile!.id)!;
}

/** Build all clips for ONE scene at an absolute start time. Shared by the
 * full build and the per-scene rebuild so both produce identical layering:
 * background (video track) + one character clip per present character
 * (character track, characterId-linked) + one text clip per dialogue line
 * (text track, splitting the scene duration evenly). */
function buildSceneClips(project: Project, scene: DirectorScene, start: number, profiles: Map<string, CharacterProfile>, ctx: BuildCtx): Clip[] {
  const clips: Clip[] = [];
  const dur = clampDuration(scene.durationSec);

  // Background layer
  const matched = matchBackgroundAsset(project.assets, scene.backgroundDescription, scene.name);
  let bgAsset = matched;
  if (!bgAsset) {
    const { dataUri } = makeBackgroundPlaceholder(scene.backgroundDescription || scene.name);
    bgAsset = {
      id: uid(), name: `Placeholder background — ${scene.name}.png`, kind: 'image',
      sourcePath: dataUri, storedPath: '', duration: dur, width: 480, height: 270, sizeBytes: 0, thumbnail: dataUri, mime: 'png',
    };
    project.assets.push(bgAsset);
    ctx.report.placeholderBackgrounds.push(scene.name);
  }
  clips.push({
    id: uid(), trackId: ctx.videoTrackId, assetId: bgAsset.id, name: `${scene.name} — background`,
    type: 'image', start, duration: dur, in: 0, out: dur,
    properties: defaultProperties(), keyframes: [], characterId: null,
  });

  // Character layer(s)
  const present = scene.characterNames
    .map(n => ({ name: n, profile: profiles.get(n.trim().toLowerCase()) }))
    .filter(x => x.profile);
  present.forEach((entry, i) => {
    const profile = entry.profile!;
    const assetId = characterPrimaryAssetId(normalizeCharacter(profile));
    if (!assetId) { ctx.report.charactersSkipped.push(`${scene.name}: ${entry.name}`); return; }
    const xOffset = present.length > 1 ? Math.round((i - (present.length - 1) / 2) * 340) : 0;
    let keyframes: Keyframe[] = [];
    if (i === 0 && scene.animationPreset && ctx.opts.presetKeyframes) {
      const kf = ctx.opts.presetKeyframes(scene.animationPreset, start);
      if (kf && kf.length) {
        keyframes = kf;
        ctx.report.presetsApplied.push({ scene: scene.name, preset: scene.animationPreset });
      } else {
        ctx.report.presetsSkipped.push(`${scene.name}: "${scene.animationPreset}"`);
      }
    } else if (i === 0 && scene.animationPreset && !ctx.opts.presetKeyframes) {
      ctx.report.presetsSkipped.push(`${scene.name}: "${scene.animationPreset}"`);
    }
    clips.push({
      id: uid(), trackId: ctx.characterTrackId, assetId, name: `${profile.name} — ${scene.name}`,
      type: 'character', start, duration: dur, in: 0, out: dur,
      properties: defaultProperties({ x: xOffset }), keyframes, characterId: profile.id,
    });
  });
  for (const n of scene.characterNames) {
    if (!profiles.get(n.trim().toLowerCase())) ctx.report.charactersSkipped.push(`${scene.name}: ${n} (not in Characters stage)`);
  }

  // Dialogue layer — one text clip per line, splitting the scene evenly.
  const lines = scene.dialogue.filter(l => l.trim());
  lines.forEach((line, i) => {
    const seg = dur / lines.length;
    clips.push({
      id: uid(), trackId: ctx.textTrackId, assetId: null, name: `${scene.name} — line ${i + 1}`,
      type: 'text', start: start + i * seg, duration: seg, in: 0, out: seg,
      properties: defaultProperties({ text: line, fontSize: 44 }), keyframes: [], characterId: null,
    });
  });

  ctx.report.clipsCreated += clips.length;
  return clips;
}

function cloneProject(p: Project): Project {
  return JSON.parse(JSON.stringify(p)) as Project;
}

function makeCtx(project: Project, opts: DirectorBuildOptions, report: DirectorBuildReport): BuildCtx {
  return {
    videoTrackId: ensureTrack(project, 'video', 'Video 1'),
    characterTrackId: ensureTrack(project, 'character', 'Character'),
    textTrackId: ensureTrack(project, 'text', 'Text'),
    opts, report,
  };
}

/**
 * Create/find the Character Studio profiles for the session's character
 * proposals (called when the Characters stage is approved, and again —
 * idempotently — by the timeline build). Proposals gain their profileId;
 * characters without any artwork receive a labelled placeholder stand-in
 * asset so they can appear on the timeline.
 */
export function materialiseCharacters(project: Project, opts: DirectorBuildOptions = {}): { project: Project; report: DirectorBuildReport } {
  const session = project.director;
  if (!session || !session.characters || !session.characters.length) {
    throw new Error('No character proposals to materialise — generate the Characters stage first.');
  }
  const next = cloneProject(project);
  const report = emptyReport();
  const ctx = makeCtx(next, opts, report);
  for (const proposal of next.director!.characters!) ensureProfile(next, proposal, ctx);
  next.director!.updatedAt = new Date().toISOString();
  next.updatedAt = new Date().toISOString();
  return { project: next, report };
}

/**
 * Build the full timeline from the approved storyboard. Appends after any
 * existing timeline content (existing work is never destroyed) and returns
 * the new project plus a build report. All clips stay separate/editable.
 */
export function buildDirectorTimeline(project: Project, opts: DirectorBuildOptions = {}): { project: Project; report: DirectorBuildReport } {
  const session = project.director;
  if (!session || !session.scenes || !session.scenes.length) {
    throw new Error('No storyboard to build — generate and approve the Storyboard stage first.');
  }
  const next = cloneProject(project);
  const s = next.director!;
  const report = emptyReport();
  const ctx = makeCtx(next, opts, report);
  const profiles = new Map<string, CharacterProfile>();
  for (const proposal of s.characters || []) {
    profiles.set(proposal.name.trim().toLowerCase(), ensureProfile(next, proposal, ctx));
  }
  // Append after existing content so a build never destroys user work.
  let cursor = next.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  for (const scene of s.scenes!) {
    const clips = buildSceneClips(next, scene, cursor, profiles, ctx);
    next.clips.push(...clips);
    scene.builtClipIds = clips.map(c => c.id);
    scene.proposal = null;
    cursor += clampDuration(scene.durationSec);
    report.scenesBuilt++;
  }
  report.totalDurationSec = cursor;
  s.builtAt = new Date().toISOString();
  s.updatedAt = new Date().toISOString();
  if (s.story?.title && next.name === 'Untitled Project') next.name = s.story.title;
  next.updatedAt = new Date().toISOString();
  return { project: next, report };
}

/**
 * Rebuild ONLY one scene's timeline segment (after a regeneration was
 * applied or the scene was edited): the scene's old clips are removed, new
 * clips are built at the same start time, and when the scene's duration
 * changed, every later scene's built clips shift by the difference
 * (keyframes included — they use absolute times). Other scenes' clip ids,
 * and all non-Director clips, are untouched.
 */
export function rebuildSceneSegment(project: Project, sceneId: string, opts: DirectorBuildOptions = {}): { project: Project; report: DirectorBuildReport } {
  const session = project.director;
  if (!session || !session.scenes) throw new Error('No Director storyboard in this project.');
  const sceneIdx = session.scenes.findIndex(s => s.id === sceneId);
  if (sceneIdx < 0) throw new Error('Scene not found in the storyboard.');
  const next = cloneProject(project);
  const s = next.director!;
  const sScenes = s.scenes!;
  const scene = sScenes[sceneIdx];
  const report = emptyReport();
  const ctx = makeCtx(next, opts, report);
  const profiles = new Map<string, CharacterProfile>();
  for (const proposal of s.characters || []) {
    profiles.set(proposal.name.trim().toLowerCase(), ensureProfile(next, proposal, ctx));
  }
  const oldIds = new Set(scene.builtClipIds);
  const oldClips = next.clips.filter(c => oldIds.has(c.id));
  const start = oldClips.length ? Math.min(...oldClips.map(c => c.start)) : next.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const oldSpan = oldClips.length ? Math.max(...oldClips.map(c => c.start + c.duration)) - start : 0;
  next.clips = next.clips.filter(c => !oldIds.has(c.id));
  const clips = buildSceneClips(next, scene, start, profiles, ctx);
  next.clips.push(...clips);
  scene.builtClipIds = clips.map(c => c.id);
  scene.proposal = null;
  report.scenesBuilt = 1;

  const delta = clampDuration(scene.durationSec) - oldSpan;
  if (delta !== 0 && oldClips.length) {
    const laterIds = new Set(sScenes.slice(sceneIdx + 1).flatMap(x => x.builtClipIds));
    next.clips = next.clips.map(c => {
      if (!laterIds.has(c.id)) return c;
      return {
        ...c, start: Math.max(0, c.start + delta),
        keyframes: c.keyframes.map(k => ({ ...k, time: Math.max(0, k.time + delta) })),
      };
    });
  }
  report.totalDurationSec = next.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  s.updatedAt = new Date().toISOString();
  next.updatedAt = new Date().toISOString();
  return { project: next, report };
}
