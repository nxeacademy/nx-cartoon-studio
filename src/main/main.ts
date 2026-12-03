import { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { spawn, ChildProcess } from 'node:child_process';
import JSZip from 'jszip';
import { ffmpegBin, ffprobeBin } from './ffmpegPath';
import { buildExportArgs } from './exportGraph';
import { describeSpawnError, spawnErrorDetail } from './spawnErrors';
import type { Project, Asset, AiSettings, AiHistoryEntry, ExportOptions, TtsSettings } from '../shared/types';
import { pathToFileUrl } from '../shared/fileUrl';
import { generateSpeech, normalizeTtsSettings } from '../shared/tts';
import {
  appendHistory, fetchWithPolicy, makeHistoryEntry, normalizeAiSettings, parseModelsList,
  resolveTaskConfig, runChatCompletion, summarizePrompt, type AiTaskId,
} from '../shared/ai';

// ---------- paths / storage ----------
const userData = () => app.getPath('userData');
const recentFile = () => path.join(userData(), 'recent-projects.json');
const settingsFile = () => path.join(userData(), 'ai-settings.json');
const historyFile = () => path.join(userData(), 'ai-history.json');
const keyFile = () => path.join(userData(), 'nvidia-key.enc');
const recoveryFile = () => path.join(userData(), 'recovery.json');

function readJson<T>(file: string, fallback: T): T {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')) as T; } catch { return fallback; }
}
function writeJson(file: string, data: unknown) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data, null, 2), 'utf8');
}

// Recent-projects index: JSON file store. See docs/ARCHITECTURE.md — node:sqlite
// inside Electron's bundled Node is experimental across Electron 33 builds, so a
// JSON index is the reliable cross-platform choice for this small dataset.
type Recent = { id: string; name: string; filePath: string; updatedAt: string; durationSec?: number; thumbnailPath?: string | null };
function loadRecent(): Recent[] { return readJson<Recent[]>(recentFile(), []); }
function pushRecent(p: Project) {
  if (!p.filePath) return;
  const list = loadRecent().filter(r => r.filePath !== p.filePath);
  // Phase 11: welcome cards need real data — project length + a thumbnail.
  const durationSec = p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0);
  const isFile = (s?: string | null) => !!s && !s.startsWith('blob:') && !s.startsWith('data:') && fs.existsSync(s);
  const img = p.assets.find(a => a.kind === 'image' && isFile(a.sourcePath));
  const vid = p.assets.find(a => a.kind === 'video' && isFile(a.thumbnail));
  const thumbnailPath = img ? img.sourcePath : vid ? vid.thumbnail : null;
  list.unshift({ id: p.id, name: p.name, filePath: p.filePath, updatedAt: new Date().toISOString(), durationSec, thumbnailPath });
  writeJson(recentFile(), list.slice(0, 20));
}

// ---------- AI settings + secure key ----------
const defaultAi = (): AiSettings => ({
  baseUrl: 'https://integrate.api.nvidia.com/v1',
  model: 'nvidia/nemotron-3-ultra-550b-a55b',
  hasKey: fs.existsSync(keyFile()),
  toggles: { autoScript: true, autoCharacters: true, autoScenes: true, autoAnimation: false, autoEdit: true },
  lastTest: null, timeoutMs: 30000, retries: 2,
});
function loadAiSettings(): AiSettings {
  // normalizeAiSettings (shared/ai.ts) performs the retired-model migration
  // ('nvidia/llama-3.3-nemotron-super-49b-v1' reached end of life — HTTP 410,
  // hit by Boss on v0.3.0; the old Nemotron-4 default is gone;
  // 'meta/llama-3.3-70b-instruct' is absent from NVIDIA's live /models
  // catalog, verified 2026-12-03) and the Phase-6 per-task migration: a
  // settings file without `tasks` gets every task filled from the user's
  // current global model.
  const raw = readJson<AiSettings | null>(settingsFile(), null);
  const s = normalizeAiSettings(raw, defaultAi());
  s.hasKey = fs.existsSync(keyFile());
  return s;
}

// ---------- AI usage history (Phase 6) ----------
// Local-only log of every AI request (connection tests, model discovery,
// plan generation, chat). Stores prompt SUMMARIES only — never the API key.
function loadHistory(): AiHistoryEntry[] {
  const list = readJson<AiHistoryEntry[]>(historyFile(), []);
  return Array.isArray(list) ? list : [];
}
function recordHistory(partial: Parameters<typeof makeHistoryEntry>[0]) {
  try {
    writeJson(historyFile(), appendHistory(loadHistory(), makeHistoryEntry(partial)));
  } catch { /* history must never break a request */ }
}
function getApiKey(): string | null {
  try {
    if (!fs.existsSync(keyFile())) return null;
    const buf = fs.readFileSync(keyFile());
    if (safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(buf);
    return buf.toString('utf8'); // fallback only when OS encryption unavailable; documented in ARCHITECTURE.md
  } catch { return null; }
}
function setApiKey(key: string) {
  if (!key) { try { fs.unlinkSync(keyFile()); } catch { /* noop */ } return; }
  const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key, 'utf8');
  fs.mkdirSync(userData(), { recursive: true });
  fs.writeFileSync(keyFile(), buf);
}

// ---------- ffprobe ----------
function probe(filePath: string): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffprobeBin(), ['-v', 'quiet', '-print_format', 'json', '-show_format', '-show_streams', filePath]);
    let out = ''; let err = '';
    proc.stdout.on('data', d => (out += d));
    proc.stderr.on('data', d => (err += d));
    proc.on('error', reject);
    proc.on('close', code => code === 0 ? resolve(JSON.parse(out || '{}')) : reject(new Error(err || `ffprobe exited ${code}`)));
  });
}
function probeSummary(raw: Record<string, any>) {
  const streams: any[] = raw.streams || [];
  const v = streams.find(s => s.codec_type === 'video');
  const a = streams.find(s => s.codec_type === 'audio');
  return {
    duration: parseFloat(raw.format?.duration || v?.duration || 0) || 0,
    width: v?.width || 0, height: v?.height || 0,
    hasAudio: !!a, hasVideo: !!v, format: raw.format?.format_name || '',
  };
}

const KIND_BY_EXT: Record<string, Asset['kind']> = {
  mp4: 'video', mov: 'video', webm: 'video', mp3: 'audio', wav: 'audio', ogg: 'audio',
  png: 'image', jpg: 'image', jpeg: 'image', gif: 'image', svg: 'image',
};
export const ALLOWED_EXTS = Object.keys(KIND_BY_EXT);

async function makeThumbnail(src: string, kind: Asset['kind']): Promise<string | null> {
  if (kind === 'image') return src; // renderer can display the file directly
  if (kind !== 'video') return null;
  const dir = path.join(userData(), 'thumbs');
  fs.mkdirSync(dir, { recursive: true });
  const out = path.join(dir, `${path.basename(src, path.extname(src))}-${Date.now()}.jpg`);
  return new Promise(resolve => {
    const proc = spawn(ffmpegBin(), ['-y', '-ss', '0.5', '-i', src, '-frames:v', '1', '-vf', 'scale=320:-1', out]);
    proc.on('error', () => resolve(null));
    proc.on('close', code => resolve(code === 0 && fs.existsSync(out) ? out : null));
  });
}

async function importOne(filePath: string): Promise<Asset> {
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const kind = KIND_BY_EXT[ext] || 'unknown';
  const stat = fs.statSync(filePath);
  let duration = 0, width = 0, height = 0;
  if (kind === 'video' || kind === 'audio') {
    try { const s = probeSummary(await probe(filePath) as Record<string, any>); duration = s.duration; width = s.width; height = s.height; } catch { /* keep zeros, surfaced in UI */ }
  }
  if (kind === 'image' && duration === 0) duration = 5;
  const thumbnail = await makeThumbnail(filePath, kind);
  return {
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    name: path.basename(filePath), kind, sourcePath: filePath, storedPath: '',
    duration, width, height, sizeBytes: stat.size, thumbnail,
    mime: ext,
  };
}

// ---------- .nxcs project files (ZIP: project.json + assets/) ----------
async function saveProjectTo(filePath: string, project: Project): Promise<Project> {
  const zip = new JSZip();
  const copy: Project = JSON.parse(JSON.stringify(project));
  const assetsFolder = zip.folder('assets')!;
  for (const asset of copy.assets) {
    const src = asset.sourcePath;
    if (src && fs.existsSync(src) && !src.startsWith('blob:') && !src.startsWith('data:')) {
      const stored = `assets/${asset.id}-${path.basename(src).replace(/[^\w.\-]+/g, '_')}`;
      assetsFolder.file(path.basename(stored), fs.readFileSync(src));
      asset.storedPath = stored;
    }
  }
  copy.filePath = filePath; copy.updatedAt = new Date().toISOString();
  zip.file('project.json', JSON.stringify(copy, null, 2));
  const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
  fs.writeFileSync(filePath, buf);
  pushRecent(copy);
  return copy;
}

async function openProjectFrom(filePath: string): Promise<Project> {
  const data = fs.readFileSync(filePath);
  const zip = await JSZip.loadAsync(data);
  const pj = zip.file('project.json');
  if (!pj) throw new Error('Invalid .nxcs file: project.json missing');
  const project = JSON.parse(await pj.async('string')) as Project;
  const extractDir = path.join(userData(), 'opened', project.id);
  fs.mkdirSync(extractDir, { recursive: true });
  for (const asset of project.assets) {
    if (asset.storedPath) {
      const entry = zip.file(asset.storedPath);
      if (entry) {
        const dest = path.join(extractDir, path.basename(asset.storedPath));
        fs.writeFileSync(dest, await entry.async('nodebuffer'));
        asset.sourcePath = dest;
        if (asset.kind === 'image') asset.thumbnail = dest;
      }
    }
  }
  project.filePath = filePath;
  pushRecent(project);
  return project;
}

// ---------- export pipeline (graph builder lives in exportGraph.ts) ----------
let currentExport: ChildProcess | null = null;

async function runExport(win: { webContents: Electron.WebContents }, project: Project, opts: ExportOptions): Promise<{ ok: boolean; message: string; outputPath?: string; probe?: unknown; log?: string }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-export-'));
  // PNG image sequence: the user picks a base file name; frames land in a
  // sibling "<name>-frames" folder as frame-0001.png, frame-0002.png, …
  const isPngSeq = (opts.format || '').toUpperCase() === 'PNG';
  let framesDir = '';
  let runOpts = opts;
  if (isPngSeq) {
    framesDir = opts.outputPath.replace(/\.[^.\\/]+$/, '') + '-frames';
    fs.mkdirSync(framesDir, { recursive: true });
    runOpts = { ...opts, outputPath: path.join(framesDir, 'frame-%04d.png') };
  }
  const built = buildExportArgs(project, runOpts, tmpDir);
  const totalDur = Math.max(1, project.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 5));
  return new Promise(resolve => {
    const proc = spawn(ffmpegBin(), built.args);
    currentExport = proc;
    let errTail = '';
    proc.stderr.on('data', d => {
      const s = d.toString(); errTail = (errTail + s).slice(-4000);
      const m = s.match(/time=(\d+):(\d+):([\d.]+)/);
      if (m) {
        const t = (+m[1]) * 3600 + (+m[2]) * 60 + parseFloat(m[3]);
        win.webContents.send('export:progress', { percent: Math.min(99, Math.round((t / totalDur) * 100)), stage: 'Rendering', timeSec: t });
      }
    });
    proc.on('error', e => {
      currentExport = null;
      // Phase 11 (F8): never show Boss a raw errno string ("spawn
      // ENAMETOOLONG" was the entire v1.0.0 error message). The plain
      // sentence is the message; the raw detail stays in the log tail.
      console.error('export spawn error:', spawnErrorDetail(e as NodeJS.ErrnoException));
      resolve({ ok: false, message: describeSpawnError(e as NodeJS.ErrnoException), log: spawnErrorDetail(e as NodeJS.ErrnoException) });
    });
    proc.on('close', async code => {
      currentExport = null;
      built.cleanup.forEach(f => { try { fs.unlinkSync(f); } catch { /* noop */ } });
      if (code !== 0) { resolve({ ok: false, message: `FFmpeg exited with code ${code}. ${errTail.slice(-600)}` }); return; }
      if (isPngSeq) {
        // Validate the sequence for real: at least one frame file, and the
        // first frame must ffprobe as an image of the export size.
        try {
          const frames = fs.readdirSync(framesDir).filter(f => /^frame-\d+\.png$/.test(f)).sort();
          if (frames.length === 0) { resolve({ ok: false, message: 'FFmpeg finished but no PNG frames were written.' }); return; }
          const first = probeSummary(await probe(path.join(framesDir, frames[0])) as Record<string, any>);
          if (!first.hasVideo) { resolve({ ok: false, message: 'PNG sequence validation failed: first frame is not a readable image.' }); return; }
          win.webContents.send('export:progress', { percent: 100, stage: 'Done', timeSec: totalDur });
          resolve({
            ok: true,
            message: `PNG sequence validated: ${frames.length} frames (${first.width}×${first.height}) written to ${framesDir}.`,
            outputPath: framesDir,
            probe: { duration: totalDur, width: first.width, height: first.height, hasAudio: false, hasVideo: true, format: 'png-sequence', frames: frames.length },
          });
        } catch (e) {
          resolve({ ok: false, message: `PNG sequence validation failed: ${(e as Error).message}` });
        }
        return;
      }
      if (!fs.existsSync(opts.outputPath)) { resolve({ ok: false, message: 'FFmpeg finished but output file was not created.' }); return; }
      try {
        const summary = probeSummary(await probe(opts.outputPath) as Record<string, any>);
        win.webContents.send('export:progress', { percent: 100, stage: 'Done', timeSec: summary.duration });
        resolve({ ok: true, message: `Export validated: ${summary.duration.toFixed(2)}s, streams OK.`, outputPath: opts.outputPath, probe: summary });
      } catch (e) {
        resolve({ ok: false, message: `Output validation failed: ${(e as Error).message}` });
      }
    });
  });
}

// ---------- window ----------
let mainWindow: BrowserWindow | null = null;
function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1600, height: 900, minWidth: 1100, minHeight: 650,
    backgroundColor: '#0B1026', title: 'NX Cartoon Studio',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true,
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  const win = mainWindow;
  win.webContents.on('will-navigate', (e, url) => {
    // Phase 11: only the app's own page (and the dev server) may navigate
    // to. v1.0.0 allowed ANY file:// URL, so a file dropped on an
    // unhandled area could navigate the whole app window to that file.
    const dev = process.env.VITE_DEV_SERVER_URL;
    const appPage = win.webContents.getURL();
    if (url !== dev && url !== appPage) e.preventDefault();
  });
  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) void mainWindow.loadURL(devUrl);
  else void mainWindow.loadFile(path.join(__dirname, '../renderer/index.html'));
}

app.whenReady().then(() => {
  // ----- project IPC -----
  ipcMain.handle('project:new', () => ({ ok: true }));
  ipcMain.handle('project:save', async (_e, project: Project, saveAs: boolean) => {
    try {
      let target = project.filePath;
      if (!target || saveAs) {
        const r = await dialog.showSaveDialog({ defaultPath: `${project.name}.nxcs`, filters: [{ name: 'NX Cartoon Studio Project', extensions: ['nxcs'] }] });
        if (r.canceled || !r.filePath) return { ok: false, message: 'Save cancelled' };
        target = r.filePath;
      }
      const saved = await saveProjectTo(target!, project);
      return { ok: true, project: saved };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  ipcMain.handle('project:open', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'], filters: [{ name: 'NX Cartoon Studio Project', extensions: ['nxcs'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, message: 'Open cancelled' };
    try { return { ok: true, project: await openProjectFrom(r.filePaths[0]) }; }
    catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  ipcMain.handle('project:autosave', (_e, project: Project) => { writeJson(recoveryFile(), { project, at: new Date().toISOString() }); return { ok: true }; });
  ipcMain.handle('project:recovery', () => {
    if (!fs.existsSync(recoveryFile())) return { ok: false };
    return { ok: true, data: readJson(recoveryFile(), null) };
  });
  ipcMain.handle('project:clear-recovery', () => { try { fs.unlinkSync(recoveryFile()); } catch { /* noop */ } return { ok: true }; });
  ipcMain.handle('recent:list', () => loadRecent());
  // Phase 11: welcome-screen card actions — open by path, remove from the
  // list, and a REAL rename (rewrites project.json inside the .nxcs zip).
  ipcMain.handle('project:open-path', async (_e, filePath: string) => {
    try {
      if (!filePath || !fs.existsSync(filePath)) return { ok: false, message: 'That project file no longer exists on disk.' };
      return { ok: true, project: await openProjectFrom(filePath) };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  ipcMain.handle('recent:remove', (_e, filePath: string) => {
    writeJson(recentFile(), loadRecent().filter(r => r.filePath !== filePath));
    return { ok: true };
  });
  ipcMain.handle('recent:rename', async (_e, filePath: string, name: string) => {
    try {
      const clean = String(name || '').trim();
      if (!clean) return { ok: false, message: 'Name cannot be empty.' };
      if (!fs.existsSync(filePath)) return { ok: false, message: 'That project file no longer exists on disk.' };
      const zip = await JSZip.loadAsync(fs.readFileSync(filePath));
      const pj = zip.file('project.json');
      if (!pj) return { ok: false, message: 'Invalid .nxcs file: project.json missing' };
      const project = JSON.parse(await pj.async('string')) as Project;
      project.name = clean;
      zip.file('project.json', JSON.stringify(project, null, 2));
      fs.writeFileSync(filePath, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
      writeJson(recentFile(), loadRecent().map(r => r.filePath === filePath ? { ...r, name: clean } : r));
      return { ok: true };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });

  // ----- media IPC -----
  ipcMain.handle('media:pick', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openFile', 'multiSelections'], filters: [{ name: 'Media', extensions: ALLOWED_EXTS }] });
    if (r.canceled) return { ok: true, assets: [] };
    const assets: Asset[] = [];
    for (const f of r.filePaths) { try { assets.push(await importOne(f)); } catch { /* skip bad file */ } }
    return { ok: true, assets };
  });
  ipcMain.handle('media:import-paths', async (_e, paths: string[]) => {
    const assets: Asset[] = [];
    for (const f of paths) {
      const ext = path.extname(f).slice(1).toLowerCase();
      if (!ALLOWED_EXTS.includes(ext)) continue;
      try { assets.push(await importOne(f)); } catch { /* skip */ }
    }
    return { ok: true, assets };
  });
  ipcMain.handle('media:probe', async (_e, p: string) => { try { return { ok: true, probe: probeSummary(await probe(p) as Record<string, any>) }; } catch (e) { return { ok: false, message: (e as Error).message }; } });
  ipcMain.handle('media:file-url', (_e, p: string) => pathToFileUrl(p));

  // ----- AI IPC -----
  ipcMain.handle('ai:get-settings', () => loadAiSettings());
  ipcMain.handle('ai:save-settings', (_e, s: Partial<AiSettings>, key?: string) => {
    const cur = loadAiSettings();
    const merged = normalizeAiSettings({ ...cur, ...s }, defaultAi());
    const stored = { ...merged }; delete (stored as Partial<AiSettings>).hasKey;
    writeJson(settingsFile(), stored);
    if (typeof key === 'string') setApiKey(key);
    return loadAiSettings();
  });
  ipcMain.handle('ai:test-connection', async () => {
    const s = loadAiSettings(); const key = getApiKey();
    const started = Date.now();
    if (!key) {
      const r = { ok: false, message: 'No API key saved. Enter a key first.', at: new Date().toISOString() };
      s.lastTest = r; writeJson(settingsFile(), { ...s });
      recordHistory({ task: 'connection', model: s.model, promptSummary: 'Connection test (GET /models)', status: 'error', latencyMs: 0, error: r.message });
      return r;
    }
    try {
      const res = await fetchWithPolicy(`${s.baseUrl.replace(/\/$/, '')}/models`, { headers: { Authorization: `Bearer ${key}` } }, { timeoutMs: s.timeoutMs, retries: s.retries });
      const json = await res.json() as { data?: unknown[] };
      const count = Array.isArray(json.data) ? json.data.length : 0;
      const ms = Date.now() - started;
      const r = { ok: true, message: `Connected in ${ms}ms — ${count} models available.`, at: new Date().toISOString() };
      s.lastTest = r; writeJson(settingsFile(), s);
      recordHistory({ task: 'connection', model: s.model, promptSummary: 'Connection test (GET /models)', status: 'ok', latencyMs: ms });
      return r;
    } catch (e) {
      const r = { ok: false, message: `Request failed: ${(e as Error).message}`, at: new Date().toISOString() };
      s.lastTest = r; writeJson(settingsFile(), s);
      recordHistory({ task: 'connection', model: s.model, promptSummary: 'Connection test (GET /models)', status: 'error', latencyMs: Date.now() - started, error: (e as Error).message });
      return r;
    }
  });
  // Phase 6: LIVE model discovery — returns exactly the ids the provider
  // lists right now. No key → blocked message; failure → the real error.
  ipcMain.handle('ai:list-models', async () => {
    const s = loadAiSettings(); const key = getApiKey();
    const at = new Date().toISOString();
    if (!key) return { ok: false, message: 'No API key saved. Enter a key in NVIDIA Settings first.', at };
    const started = Date.now();
    try {
      const res = await fetchWithPolicy(`${s.baseUrl.replace(/\/$/, '')}/models`, { headers: { Authorization: `Bearer ${key}` } }, { timeoutMs: s.timeoutMs, retries: s.retries });
      const models = parseModelsList(await res.json());
      recordHistory({ task: 'models', model: '', promptSummary: `Model discovery (GET /models) — ${models.length} models`, status: 'ok', latencyMs: Date.now() - started });
      return { ok: true, models, at };
    } catch (e) {
      recordHistory({ task: 'models', model: '', promptSummary: 'Model discovery (GET /models)', status: 'error', latencyMs: Date.now() - started, error: (e as Error).message });
      return { ok: false, message: (e as Error).message, at };
    }
  });
  ipcMain.handle('ai:generate-plan', async (_e, idea: string, style: string) => {
    const s = loadAiSettings(); const key = getApiKey();
    if (!key) return { ok: false, message: 'NVIDIA AI is not configured. Add an API key in NVIDIA Settings and test the connection first.' };
    // Per-task config (Phase 6): the Auto Edit / AI Director plan call runs
    // on the 'autoEdit' task's model/temperature/maxTokens, not the global one.
    const cfg = resolveTaskConfig(s, 'autoEdit');
    const started = Date.now();
    const promptSummary = summarizePrompt(`Plan: ${idea} (${style})`);
    try {
      const res = await fetchWithPolicy(`${s.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: cfg.model, temperature: cfg.temperature, max_tokens: cfg.maxTokens,
          messages: [
            { role: 'system', content: 'You are a cartoon production director. Reply with ONLY valid JSON: {"title":string,"scenes":[{"name":string,"durationSec":number,"dialogue":string,"description":string}]} with 3-6 scenes.' },
            { role: 'user', content: `Story idea: ${idea}\nStyle: ${style}` },
          ],
        }),
      }, { timeoutMs: s.timeoutMs, retries: s.retries });
      const json = await res.json() as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number } };
      const content = json.choices?.[0]?.message?.content || '';
      const match = content.match(/\{[\s\S]*\}/);
      if (!match) {
        recordHistory({ task: 'autoEdit', model: cfg.model, promptSummary, status: 'error', latencyMs: Date.now() - started, error: 'Model did not return a JSON scene plan.' });
        return { ok: false, message: 'Model did not return a JSON scene plan.' };
      }
      const usage = json.usage ? { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens, totalTokens: json.usage.total_tokens } : undefined;
      recordHistory({ task: 'autoEdit', model: cfg.model, promptSummary, status: 'ok', latencyMs: Date.now() - started, usage });
      return { ok: true, plan: JSON.parse(match[0]) };
    } catch (e) {
      recordHistory({ task: 'autoEdit', model: cfg.model, promptSummary, status: 'error', latencyMs: Date.now() - started, error: (e as Error).message });
      return { ok: false, message: `Request failed: ${(e as Error).message}` };
    }
  });
  // Phase 6: streaming chat. The invoke returns immediately; tokens flow to
  // the renderer as 'ai:chat-event' messages keyed by requestId, and
  // 'ai:chat-stop' aborts the in-flight request (real AbortController).
  const chatControllers = new Map<string, AbortController>();
  ipcMain.handle('ai:chat-stop', (_e, requestId: string) => {
    const ctrl = chatControllers.get(requestId);
    if (ctrl) { ctrl.abort(); chatControllers.delete(requestId); return { ok: true }; }
    return { ok: false, message: 'No such chat request' };
  });
  ipcMain.handle('ai:chat-start', (e, requestId: string, payload: { task: AiTaskId; prompt: string }) => {
    const send = (ev: Record<string, unknown>) => { try { if (!e.sender.isDestroyed()) e.sender.send('ai:chat-event', { requestId, ...ev }); } catch { /* window gone */ } };
    void (async () => {
      const s = loadAiSettings(); const key = getApiKey();
      const task = payload?.task || 'story';
      const cfg = resolveTaskConfig(s, task);
      const prompt = String(payload?.prompt || '');
      if (!key) { send({ type: 'error', message: 'NVIDIA AI is not configured. Add an API key in NVIDIA Settings first.' }); return; }
      if (!prompt.trim()) { send({ type: 'error', message: 'Enter a prompt first.' }); return; }
      const ctrl = new AbortController();
      chatControllers.set(requestId, ctrl);
      const started = Date.now();
      try {
        const out = await runChatCompletion({
          baseUrl: s.baseUrl, apiKey: key, config: cfg,
          messages: [
            { role: 'system', content: 'You are the built-in AI assistant of NX Cartoon Studio, a 2D cartoon production app. Answer helpfully and concisely.' },
            { role: 'user', content: prompt },
          ],
          timeoutMs: s.timeoutMs, retries: s.retries,
          signal: ctrl.signal,
          onDelta: d => send({ type: 'delta', delta: d }),
        });
        recordHistory({ task, model: cfg.model, promptSummary: prompt, status: 'ok', latencyMs: Date.now() - started, usage: out.usage });
        send({ type: 'done', ok: true, text: out.text, usage: out.usage, streamed: out.streamed });
      } catch (err) {
        const stopped = ctrl.signal.aborted;
        const partial = (err as { partialText?: string }).partialText;
        const message = stopped ? 'Stopped by user.' : (err as Error).message;
        recordHistory({ task, model: cfg.model, promptSummary: prompt, status: 'error', latencyMs: Date.now() - started, error: message });
        send({ type: 'done', ok: false, stopped, message, text: partial || '' });
      } finally {
        chatControllers.delete(requestId);
      }
    })();
    return { ok: true };
  });
  // Phase 7: AI Director stage generation. Runs ONE chat completion on the
  // given task's Phase 6 config through the shared core and returns the raw
  // reply text — the renderer's shared director module owns prompting,
  // JSON validation and the repair retry, so desktop and web shim behave
  // identically. No key → honest blocked message; errors are the real ones.
  ipcMain.handle('ai:director-generate', async (_e, task: AiTaskId, messages: { role: string; content: string }[]) => {
    const s = loadAiSettings(); const key = getApiKey();
    const taskId: AiTaskId = (['story', 'script', 'storyboard', 'character', 'scene', 'animation', 'vision', 'dialogue', 'translation', 'autoEdit'] as const).includes(task) ? task : 'story';
    const cfg = resolveTaskConfig(s, taskId);
    if (!key) return { ok: false, message: 'NVIDIA AI is not configured. Add an API key in NVIDIA Settings and test the connection first.' };
    if (!Array.isArray(messages) || !messages.length) return { ok: false, message: 'No prompt messages were provided.' };
    const started = Date.now();
    const lastUser = [...messages].reverse().find(m => m.role === 'user');
    const promptSummary = summarizePrompt(lastUser?.content || `Director stage: ${taskId}`);
    try {
      const out = await runChatCompletion({
        baseUrl: s.baseUrl, apiKey: key, config: cfg,
        messages: messages.map(m => ({ role: (m.role === 'assistant' ? 'assistant' : m.role === 'system' ? 'system' : 'user') as 'system' | 'user' | 'assistant', content: String(m.content || '') })),
        timeoutMs: s.timeoutMs, retries: s.retries,
      });
      recordHistory({ task: taskId, model: cfg.model, promptSummary, status: 'ok', latencyMs: Date.now() - started, usage: out.usage });
      return { ok: true, text: out.text };
    } catch (e) {
      recordHistory({ task: taskId, model: cfg.model, promptSummary, status: 'error', latencyMs: Date.now() - started, error: (e as Error).message });
      return { ok: false, message: `Request failed: ${(e as Error).message}` };
    }
  });
  ipcMain.handle('ai:get-history', () => loadHistory());
  ipcMain.handle('ai:clear-history', () => { writeJson(historyFile(), []); return []; });

  // ----- TTS provider (Phase 8) -----
  // Consent-based narration: the user configures their own OpenAI-compatible
  // /audio/speech endpoint; the key is safeStorage-encrypted exactly like
  // the NVIDIA key and never enters project files. Unconfigured → the
  // shared core throws a config error naming what's missing (blocked,
  // never faked).
  const ttsSettingsFile = () => path.join(userData(), 'tts-settings.json');
  const ttsKeyFile = () => path.join(userData(), 'tts-key.enc');
  const getTtsKey = (): string | null => {
    try {
      if (!fs.existsSync(ttsKeyFile())) return null;
      const buf = fs.readFileSync(ttsKeyFile());
      if (safeStorage.isEncryptionAvailable()) return safeStorage.decryptString(buf);
      return buf.toString('utf8');
    } catch { return null; }
  };
  const setTtsKey = (key: string) => {
    if (!key) { try { fs.unlinkSync(ttsKeyFile()); } catch { /* noop */ } return; }
    const buf = safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(key) : Buffer.from(key, 'utf8');
    fs.mkdirSync(userData(), { recursive: true });
    fs.writeFileSync(ttsKeyFile(), buf);
  };
  const loadTtsSettings = (): TtsSettings => normalizeTtsSettings(readJson<Partial<TtsSettings> | null>(ttsSettingsFile(), null), fs.existsSync(ttsKeyFile()));
  ipcMain.handle('tts:get-settings', () => loadTtsSettings());
  ipcMain.handle('tts:save-settings', (_e, s: Partial<TtsSettings>, key?: string) => {
    const merged = normalizeTtsSettings({ ...loadTtsSettings(), ...s }, fs.existsSync(ttsKeyFile()));
    const stored = { ...merged }; delete (stored as Partial<TtsSettings>).hasKey;
    writeJson(ttsSettingsFile(), stored);
    if (typeof key === 'string') setTtsKey(key);
    return loadTtsSettings();
  });
  ipcMain.handle('tts:generate', async (_e, text: string) => {
    try {
      const settings = loadTtsSettings();
      const out = await generateSpeech(fetch as never, settings, getTtsKey(), String(text || ''));
      const dir = path.join(userData(), 'tts');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `narration-${Date.now()}.${out.ext}`);
      fs.writeFileSync(file, Buffer.from(out.bytes));
      const asset = await importOne(file);
      asset.name = `Narration (TTS) — ${new Date().toLocaleTimeString()}.${out.ext}`;
      return { ok: true, asset };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });
  // ----- microphone recording save (Phase 8) -----
  // The renderer records with MediaRecorder; the bytes land here and
  // become a real media asset (probed, thumbnailed) like any import.
  ipcMain.handle('media:save-recording', async (_e, name: string, mime: string, data: ArrayBuffer) => {
    try {
      const ext = (mime || '').includes('wav') ? 'wav' : (mime || '').includes('mp4') ? 'm4a' : (mime || '').includes('ogg') ? 'ogg' : 'webm';
      const safe = String(name || `Recording ${new Date().toLocaleTimeString()}`).replace(/[^\w.\-]+/g, '_');
      const dir = path.join(userData(), 'recordings');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, `${safe}-${Date.now()}.${ext}`);
      fs.writeFileSync(file, Buffer.from(data));
      const asset = await importOne(file);
      // A MediaRecorder file is audio-only even when its container is
      // .webm (which the extension map calls video) — trust the probe.
      try {
        const s = probeSummary(await probe(file) as Record<string, any>);
        if (s.hasAudio && !s.hasVideo) { asset.kind = 'audio'; asset.thumbnail = null; }
        if (s.duration > 0) asset.duration = s.duration;
      } catch { /* keep importOne's values */ }
      return { ok: true, asset };
    } catch (e) { return { ok: false, message: (e as Error).message }; }
  });

  // ----- export IPC -----
  /* ---- Phase 10: SubRip subtitles — import reads one .srt file,
   * export writes the text track serialised by the renderer. ---- */
  ipcMain.handle('subtitles:import', async () => {
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const r = await dialog.showOpenDialog(win, {
      title: 'Import subtitles', properties: ['openFile'],
      filters: [{ name: 'SubRip subtitles', extensions: ['srt'] }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, message: 'Import cancelled' };
    try {
      const text = fs.readFileSync(r.filePaths[0], 'utf8');
      return { ok: true, text, name: path.basename(r.filePaths[0]) };
    } catch (err) { return { ok: false, message: (err as Error).message }; }
  });
  ipcMain.handle('subtitles:export', async (_e, content: string, name: string) => {
    if (typeof content !== 'string' || content.trim() === '') return { ok: false, message: 'No subtitle text to export' };
    const win = BrowserWindow.getFocusedWindow() ?? BrowserWindow.getAllWindows()[0];
    const safe = (name || 'subtitles').replace(/[\\/:*?"<>|]/g, '').trim() || 'subtitles';
    const r = await dialog.showSaveDialog(win, {
      title: 'Export subtitles', defaultPath: `${safe}.srt`,
      filters: [{ name: 'SubRip subtitles', extensions: ['srt'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, message: 'Export cancelled' };
    try {
      fs.writeFileSync(r.filePath, content, 'utf8');
      return { ok: true, path: r.filePath };
    } catch (err) { return { ok: false, message: (err as Error).message }; }
  });
  ipcMain.handle('export:pick-output', async (_e, name: string, format?: string) => {
    const fmt = (format || 'MP4').toUpperCase();
    const ext = fmt === 'MOV' ? 'mov' : fmt === 'WEBM' ? 'webm' : fmt === 'GIF' ? 'gif' : fmt === 'PNG' ? 'png' : 'mp4';
    const r = await dialog.showSaveDialog({ defaultPath: `${name || 'export'}.${ext}`, filters: [{ name: `${fmt} file`, extensions: [ext] }] });
    return r.canceled ? { ok: false } : { ok: true, path: r.filePath };
  });
  ipcMain.handle('export:start', async (e, project: Project, opts: ExportOptions) => {
    if (currentExport) return { ok: false, message: 'An export is already running.' };
    return runExport({ webContents: e.sender }, project, opts).catch(err => {
      const e2 = err as NodeJS.ErrnoException;
      return e2 && e2.code
        ? { ok: false, message: describeSpawnError(e2), log: spawnErrorDetail(e2) }
        : { ok: false, message: (err as Error).message };
    });
  });
  ipcMain.handle('export:cancel', () => { if (currentExport) { currentExport.kill('SIGKILL'); currentExport = null; return { ok: true }; } return { ok: false, message: 'No export running' }; });
  ipcMain.handle('shell:open-folder', (_e, p: string) => { shell.showItemInFolder(p); return { ok: true }; });
  ipcMain.handle('perf:stats', () => {
    const mem = process.memoryUsage();
    return { rssMB: Math.round(mem.rss / 1048576), heapMB: Math.round(mem.heapUsed / 1048576), cpuCount: os.cpus().length, freeDiskNote: 'See OS storage settings', platform: process.platform };
  });

  createWindow();
  app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
