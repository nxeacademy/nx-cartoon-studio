import { app, BrowserWindow, ipcMain, dialog, shell, safeStorage } from 'electron';
import * as path from 'node:path';
import * as fs from 'node:fs';
import * as os from 'node:os';
import { spawn, ChildProcess } from 'node:child_process';
import JSZip from 'jszip';
import { ffmpegBin, ffprobeBin } from './ffmpegPath';
import { buildExportArgs } from './exportGraph';
import type { Project, Asset, AiSettings, ExportOptions } from '../shared/types';
import { pathToFileUrl } from '../shared/fileUrl';

// ---------- paths / storage ----------
const userData = () => app.getPath('userData');
const recentFile = () => path.join(userData(), 'recent-projects.json');
const settingsFile = () => path.join(userData(), 'ai-settings.json');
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
type Recent = { id: string; name: string; filePath: string; updatedAt: string };
function loadRecent(): Recent[] { return readJson<Recent[]>(recentFile(), []); }
function pushRecent(p: Project) {
  if (!p.filePath) return;
  const list = loadRecent().filter(r => r.filePath !== p.filePath);
  list.unshift({ id: p.id, name: p.name, filePath: p.filePath, updatedAt: new Date().toISOString() });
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
  const s = readJson<AiSettings>(settingsFile(), defaultAi());
  // Retired / not-served model ids must never survive as a saved setting:
  // 'nvidia/llama-3.3-nemotron-super-49b-v1' reached end of life (HTTP 410 from
  // the provider, hit by Boss on v0.3.0), the old Nemotron-4 default is gone,
  // and 'meta/llama-3.3-70b-instruct' is absent from NVIDIA's live /models
  // catalog (verified 2026-12-03). Migrate any of them to the live default.
  const RETIRED_MODELS = ['nvidia/llama-3.3-nemotron-super-49b-v1', 'nvidia/nemotron-4-340b-instruct', 'meta/llama-3.3-70b-instruct'];
  if (RETIRED_MODELS.includes(s.model)) s.model = defaultAi().model;
  s.hasKey = fs.existsSync(keyFile());
  return s;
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

async function runExport(win: { webContents: Electron.WebContents }, project: Project, opts: ExportOptions): Promise<{ ok: boolean; message: string; outputPath?: string; probe?: unknown }> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'nx-export-'));
  const built = buildExportArgs(project, opts, tmpDir);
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
    proc.on('error', e => { currentExport = null; resolve({ ok: false, message: `FFmpeg failed to start: ${e.message}` }); });
    proc.on('close', async code => {
      currentExport = null;
      built.cleanup.forEach(f => { try { fs.unlinkSync(f); } catch { /* noop */ } });
      if (code !== 0) { resolve({ ok: false, message: `FFmpeg exited with code ${code}. ${errTail.slice(-600)}` }); return; }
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
  mainWindow.webContents.on('will-navigate', (e, url) => {
    const dev = process.env.VITE_DEV_SERVER_URL;
    if (!url.startsWith('file://') && url !== dev) e.preventDefault();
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
    const next = { ...cur, ...s }; delete (next as Partial<AiSettings>).hasKey;
    writeJson(settingsFile(), next);
    if (typeof key === 'string') setApiKey(key);
    return loadAiSettings();
  });
  ipcMain.handle('ai:test-connection', async () => {
    const s = loadAiSettings(); const key = getApiKey();
    if (!key) { const r = { ok: false, message: 'No API key saved. Enter a key first.', at: new Date().toISOString() }; s.lastTest = r; writeJson(settingsFile(), { ...s }); return r; }
    const started = Date.now();
    try {
      const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), s.timeoutMs);
      const res = await fetch(`${s.baseUrl.replace(/\/$/, '')}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: ctrl.signal });
      clearTimeout(t);
      const ms = Date.now() - started;
      if (!res.ok) { const body = (await res.text()).slice(0, 300); const r = { ok: false, message: `HTTP ${res.status}: ${body}`, at: new Date().toISOString() }; s.lastTest = r; writeJson(settingsFile(), s); return r; }
      const json = await res.json() as { data?: unknown[] };
      const count = Array.isArray(json.data) ? json.data.length : 0;
      const r = { ok: true, message: `Connected in ${ms}ms — ${count} models available.`, at: new Date().toISOString() };
      s.lastTest = r; writeJson(settingsFile(), s); return r;
    } catch (e) {
      const r = { ok: false, message: `Request failed: ${(e as Error).message}`, at: new Date().toISOString() };
      s.lastTest = r; writeJson(settingsFile(), s); return r;
    }
  });
  ipcMain.handle('ai:generate-plan', async (_e, idea: string, style: string) => {
    const s = loadAiSettings(); const key = getApiKey();
    if (!key) return { ok: false, message: 'NVIDIA AI is not configured. Add an API key in NVIDIA Settings and test the connection first.' };
    try {
      const res = await fetch(`${s.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: s.model, temperature: 0.7,
          messages: [
            { role: 'system', content: 'You are a cartoon production director. Reply with ONLY valid JSON: {"title":string,"scenes":[{"name":string,"durationSec":number,"dialogue":string,"description":string}]} with 3-6 scenes.' },
            { role: 'user', content: `Story idea: ${idea}\nStyle: ${style}` },
          ],
        }),
      });
      if (!res.ok) return { ok: false, message: `HTTP ${res.status}: ${(await res.text()).slice(0, 300)}` };
      const json = await res.json() as { choices?: { message?: { content?: string } }[] };
      const content = json.choices?.[0]?.message?.content || '';
      const match = content.match(/\{[\s\S]*\}/);
      if (!match) return { ok: false, message: 'Model did not return a JSON scene plan.' };
      return { ok: true, plan: JSON.parse(match[0]) };
    } catch (e) { return { ok: false, message: `Request failed: ${(e as Error).message}` }; }
  });

  // ----- export IPC -----
  ipcMain.handle('export:pick-output', async (_e, name: string, format?: string) => {
    const fmt = (format || 'MP4').toUpperCase();
    const ext = fmt === 'MOV' ? 'mov' : fmt === 'WEBM' ? 'webm' : fmt === 'GIF' ? 'gif' : 'mp4';
    const r = await dialog.showSaveDialog({ defaultPath: `${name || 'export'}.${ext}`, filters: [{ name: `${fmt} file`, extensions: [ext] }] });
    return r.canceled ? { ok: false } : { ok: true, path: r.filePath };
  });
  ipcMain.handle('export:start', async (e, project: Project, opts: ExportOptions) => {
    if (currentExport) return { ok: false, message: 'An export is already running.' };
    return runExport({ webContents: e.sender }, project, opts).catch(err => ({ ok: false, message: (err as Error).message }));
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
