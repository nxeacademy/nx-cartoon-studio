import type { AiHistoryEntry, AiSettings, AiTokenUsage, Asset, Project, RecentProject, TtsSettings } from '@shared/types';
import {
  appendHistory, fetchWithPolicy, makeHistoryEntry, normalizeAiSettings,
  parseModelsList, resolveTaskConfig, runChatCompletion, type AiTaskId, type ChatMessage,
} from '@shared/ai';
import { generateSpeech, normalizeTtsSettings } from '@shared/tts';

export interface AiChatResult { ok: boolean; message?: string; text?: string; usage?: AiTokenUsage; stopped?: boolean }
export interface AiChatHandle { promise: Promise<AiChatResult>; stop(): void }

// Bridge to Electron preload API. When running in a plain browser (Vite preview
// for QA screenshots), a web shim is used: project save/open use download +
// file picker, media import uses <input type=file>, and export reports that it
// requires the desktop app. Nothing in the shim fakes success.

export interface NxBridge {
  isElectron: boolean;
  projectSave(p: Project, saveAs: boolean): Promise<{ ok: boolean; message?: string; project?: Project }>;
  projectOpen(): Promise<{ ok: boolean; message?: string; project?: Project }>;
  projectAutosave(p: Project): Promise<unknown>;
  projectRecovery(): Promise<{ ok: boolean; data?: { project: Project; at: string } }>;
  projectClearRecovery(): Promise<unknown>;
  recentList(): Promise<RecentProject[]>;
  /** Phase 11: welcome-card actions. */
  projectOpenPath(filePath: string): Promise<{ ok: boolean; message?: string; project?: Project }>;
  recentRemove(filePath: string): Promise<unknown>;
  recentRename(filePath: string, name: string): Promise<{ ok: boolean; message?: string }>;
  /** Phase 11: resolve a dropped OS File to its real path (Electron
   * webUtils). Returns '' in the browser shim / when unavailable. */
  getPathForFile(file: File): string;
  mediaPick(): Promise<{ ok: boolean; assets: Asset[] }>;
  mediaImportFiles(files: FileList | File[]): Promise<Asset[]>;
  /** Phase 11: import files already on disk by absolute path (the
   * drag-and-drop landing path in Electron — paths come from
   * getPathForFile, never from File.path). */
  mediaImportPaths(paths: string[]): Promise<{ ok: boolean; assets: Asset[] }>;
  fileUrl(p: string): Promise<string>;
  aiGetSettings(): Promise<AiSettings>;
  aiSaveSettings(s: Partial<AiSettings>, key?: string): Promise<AiSettings>;
  aiTest(): Promise<{ ok: boolean; message: string; at: string }>;
  aiGeneratePlan(idea: string, style: string): Promise<{ ok: boolean; message?: string; plan?: { title: string; scenes: { name: string; durationSec: number; dialogue: string; description: string }[] } }>;
  /** Phase 7: one Director stage generation on the task's config; returns
   * the model's raw reply text (validation lives in shared/director.ts). */
  aiDirectorGenerate(task: AiTaskId, messages: ChatMessage[]): Promise<{ ok: boolean; message?: string; text?: string }>;
  aiListModels(): Promise<{ ok: boolean; message?: string; models?: string[]; at: string }>;
  aiChatStream(req: { task: AiTaskId; prompt: string }, onDelta: (d: string) => void): AiChatHandle;
  aiGetHistory(): Promise<AiHistoryEntry[]>;
  aiClearHistory(): Promise<AiHistoryEntry[]>;
  /** Phase 8: TTS provider (user-configured /audio/speech endpoint). */
  ttsGetSettings(): Promise<TtsSettings>;
  ttsSaveSettings(s: Partial<TtsSettings>, key?: string): Promise<TtsSettings>;
  ttsGenerate(text: string): Promise<{ ok: boolean; message?: string; asset?: Asset }>;
  /** Phase 8: persist a MediaRecorder blob as a real media asset. */
  mediaSaveRecording(name: string, blob: Blob): Promise<{ ok: boolean; message?: string; asset?: Asset }>;
  /** Phase 10: SubRip subtitle import/export (see shared/subtitles.ts). */
  subtitlesImport(): Promise<{ ok: boolean; text?: string; name?: string; message?: string }>;
  subtitlesExport(content: string, name: string): Promise<{ ok: boolean; path?: string; message?: string }>;
  exportPickOutput(name: string, format?: string): Promise<{ ok: boolean; path?: string }>;
  exportStart(p: Project, opts: unknown): Promise<{ ok: boolean; message: string; outputPath?: string; probe?: unknown }>;
  exportCancel(): Promise<{ ok: boolean; message?: string }>;
  shellOpenFolder(p: string): Promise<unknown>;
  perfStats(): Promise<Record<string, unknown>>;
  onExportProgress(cb: (p: { percent: number; stage: string }) => void): () => void;
}

declare global { interface Window { nx?: Record<string, (...args: never[]) => Promise<unknown>> } }

const LS_RECENT = 'nx-recent'; const LS_AI = 'nx-ai-settings'; const LS_HISTORY = 'nx-ai-history';

const WEB_AI_DEFAULTS: AiSettings = {
  baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/nemotron-3-ultra-550b-a55b', hasKey: false,
  toggles: { autoScript: true, autoCharacters: true, autoScenes: true, autoAnimation: false, autoEdit: true },
  lastTest: null, timeoutMs: 30000, retries: 2,
};

function webHistory(): AiHistoryEntry[] {
  try { const l = JSON.parse(localStorage.getItem(LS_HISTORY) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}
function webRecordHistory(partial: Parameters<typeof makeHistoryEntry>[0]) {
  try { localStorage.setItem(LS_HISTORY, JSON.stringify(appendHistory(webHistory(), makeHistoryEntry(partial)))); } catch { /* ignore */ }
}

function webBridge(): NxBridge {
  const listeners = new Set<(p: { percent: number; stage: string }) => void>();
  return {
    isElectron: false,
    async projectSave(p) {
      const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${p.name}.nxcs.json`; a.click();
      const recents: RecentProject[] = JSON.parse(localStorage.getItem(LS_RECENT) || '[]');
      recents.unshift({ id: p.id, name: p.name, filePath: '(browser download)', updatedAt: new Date().toISOString(), durationSec: p.clips.reduce((m, c) => Math.max(m, c.start + c.duration), 0), thumbnailPath: null });
      localStorage.setItem(LS_RECENT, JSON.stringify(recents.slice(0, 20)));
      return { ok: true, project: { ...p, filePath: '(browser download)' } };
    },
    async projectOpen() {
      return new Promise(resolve => {
        const input = document.createElement('input'); input.type = 'file'; input.accept = '.json,.nxcs';
        input.onchange = async () => {
          const f = input.files?.[0];
          if (!f) return resolve({ ok: false, message: 'Open cancelled' });
          try { resolve({ ok: true, project: JSON.parse(await f.text()) as Project }); }
          catch (e) { resolve({ ok: false, message: `Could not parse file: ${(e as Error).message} (ZIP .nxcs files open in the desktop app)` }); }
        };
        input.click();
      });
    },
    async projectAutosave(p) { localStorage.setItem('nx-recovery', JSON.stringify({ project: p, at: new Date().toISOString() })); },
    async projectRecovery() {
      const raw = localStorage.getItem('nx-recovery');
      return raw ? { ok: true, data: JSON.parse(raw) } : { ok: false };
    },
    async projectClearRecovery() { localStorage.removeItem('nx-recovery'); },
    async recentList() { return JSON.parse(localStorage.getItem(LS_RECENT) || '[]'); },
    async projectOpenPath() { return { ok: false, message: 'In the browser preview, projects are JSON downloads — use Open and pick the downloaded file.' }; },
    async recentRemove(filePath: string) {
      const list = (JSON.parse(localStorage.getItem(LS_RECENT) || '[]') as RecentProject[]).filter(r => r.filePath !== filePath);
      localStorage.setItem(LS_RECENT, JSON.stringify(list));
      return { ok: true };
    },
    async recentRename(filePath: string, name: string) {
      const list = (JSON.parse(localStorage.getItem(LS_RECENT) || '[]') as RecentProject[]).map(r => r.filePath === filePath ? { ...r, name } : r);
      localStorage.setItem(LS_RECENT, JSON.stringify(list));
      return { ok: true };
    },
    getPathForFile() { return ''; },
    async mediaImportPaths() { return { ok: false, assets: [] }; },
    async mediaPick() {
      return new Promise(resolve => {
        const input = document.createElement('input'); input.type = 'file'; input.multiple = true;
        input.accept = '.mp4,.mov,.webm,.mp3,.wav,.ogg,.png,.jpg,.jpeg,.gif,.svg';
        input.onchange = async () => resolve({ ok: true, assets: await this.mediaImportFiles(input.files || []) });
        input.click();
      });
    },
    async mediaImportFiles(files) {
      const out: Asset[] = [];
      for (const f of Array.from(files)) {
        const ext = f.name.split('.').pop()?.toLowerCase() || '';
        const kind = ['mp4', 'mov', 'webm'].includes(ext) ? 'video' : ['mp3', 'wav', 'ogg'].includes(ext) ? 'audio'
          : ['png', 'jpg', 'jpeg', 'gif', 'svg'].includes(ext) ? 'image' : 'unknown';
        if (kind === 'unknown') continue;
        const url = URL.createObjectURL(f);
        const asset: Asset = {
          id: Math.random().toString(36).slice(2, 10), name: f.name, kind: kind as Asset['kind'],
          sourcePath: url, storedPath: '', duration: kind === 'image' ? 5 : 0, width: 0, height: 0,
          sizeBytes: f.size, thumbnail: kind === 'image' ? url : null, mime: ext,
        };
        if (kind === 'video' || kind === 'audio') {
          asset.duration = await new Promise<number>(res => {
            const el = document.createElement(kind === 'video' ? 'video' : 'audio');
            el.preload = 'metadata'; el.src = url;
            el.onloadedmetadata = () => res(isFinite(el.duration) ? el.duration : 0);
            el.onerror = () => res(0);
          });
        }
        out.push(asset);
      }
      return out;
    },
    async fileUrl(p) { return p; },
    async aiGetSettings() {
      const s = JSON.parse(localStorage.getItem(LS_AI) || 'null') as AiSettings | null;
      const normalized = normalizeAiSettings(s, WEB_AI_DEFAULTS);
      normalized.hasKey = !!sessionStorage.getItem('nx-key');
      return normalized;
    },
    async aiSaveSettings(s, key) {
      const cur = await this.aiGetSettings();
      const next = normalizeAiSettings({ ...cur, ...s }, WEB_AI_DEFAULTS);
      if (typeof key === 'string') { if (key) sessionStorage.setItem('nx-key', key); else sessionStorage.removeItem('nx-key'); }
      next.hasKey = !!sessionStorage.getItem('nx-key');
      localStorage.setItem(LS_AI, JSON.stringify(next));
      return next;
    },
    async aiTest() {
      const s = await this.aiGetSettings(); const key = sessionStorage.getItem('nx-key');
      const started = Date.now();
      if (!key) { webRecordHistory({ task: 'connection', model: s.model, promptSummary: 'Connection test (GET /models)', status: 'error', latencyMs: 0, error: 'No API key saved' }); return { ok: false, message: 'No API key saved. Enter a key first.', at: new Date().toISOString() }; }
      try {
        const res = await fetchWithPolicy(`${s.baseUrl.replace(/\/$/, '')}/models`, { headers: { Authorization: `Bearer ${key}` } }, { timeoutMs: s.timeoutMs, retries: s.retries });
        const j = await res.json() as { data?: unknown[] };
        webRecordHistory({ task: 'connection', model: s.model, promptSummary: 'Connection test (GET /models)', status: 'ok', latencyMs: Date.now() - started });
        return { ok: true, message: `Connected — ${Array.isArray(j.data) ? j.data.length : 0} models available.`, at: new Date().toISOString() };
      } catch (e) {
        webRecordHistory({ task: 'connection', model: s.model, promptSummary: 'Connection test (GET /models)', status: 'error', latencyMs: Date.now() - started, error: (e as Error).message });
        return { ok: false, message: `Request failed (browser preview may be blocked by CORS; use the desktop app): ${(e as Error).message}`, at: new Date().toISOString() };
      }
    },
    async aiListModels() {
      const s = await this.aiGetSettings(); const key = sessionStorage.getItem('nx-key');
      const at = new Date().toISOString();
      if (!key) return { ok: false, message: 'No API key saved. Enter a key in NVIDIA Settings first.', at };
      const started = Date.now();
      try {
        const res = await fetchWithPolicy(`${s.baseUrl.replace(/\/$/, '')}/models`, { headers: { Authorization: `Bearer ${key}` } }, { timeoutMs: s.timeoutMs, retries: s.retries });
        const models = parseModelsList(await res.json());
        webRecordHistory({ task: 'models', model: '', promptSummary: `Model discovery (GET /models) — ${models.length} models`, status: 'ok', latencyMs: Date.now() - started });
        return { ok: true, models, at };
      } catch (e) {
        webRecordHistory({ task: 'models', model: '', promptSummary: 'Model discovery (GET /models)', status: 'error', latencyMs: Date.now() - started, error: (e as Error).message });
        return { ok: false, message: (e as Error).message, at };
      }
    },
    aiChatStream(req, onDelta) {
      const ctrl = new AbortController();
      const promise = (async (): Promise<AiChatResult> => {
        const s = await this.aiGetSettings(); const key = sessionStorage.getItem('nx-key');
        const cfg = resolveTaskConfig(s, req.task);
        if (!key) return { ok: false, message: 'NVIDIA AI is not configured. Add an API key in NVIDIA Settings first.' };
        const started = Date.now();
        try {
          const out = await runChatCompletion({
            baseUrl: s.baseUrl, apiKey: key, config: cfg,
            messages: [
              { role: 'system', content: 'You are the built-in AI assistant of NX Cartoon Studio, a 2D cartoon production app. Answer helpfully and concisely.' },
              { role: 'user', content: req.prompt },
            ],
            timeoutMs: s.timeoutMs, retries: s.retries, signal: ctrl.signal, onDelta,
          });
          webRecordHistory({ task: req.task, model: cfg.model, promptSummary: req.prompt, status: 'ok', latencyMs: Date.now() - started, usage: out.usage });
          return { ok: true, text: out.text, usage: out.usage };
        } catch (e) {
          const stopped = ctrl.signal.aborted;
          const partial = (e as { partialText?: string }).partialText;
          webRecordHistory({ task: req.task, model: cfg.model, promptSummary: req.prompt, status: 'error', latencyMs: Date.now() - started, error: stopped ? 'Stopped by user.' : (e as Error).message });
          return { ok: false, stopped, message: stopped ? 'Stopped by user.' : (e as Error).message, text: partial || '' };
        }
      })();
      return { promise, stop: () => ctrl.abort() };
    },
    async aiGetHistory() { return webHistory(); },
    async aiClearHistory() { localStorage.removeItem(LS_HISTORY); return []; },
    async ttsGetSettings() {
      const raw = JSON.parse(localStorage.getItem('nx-tts-settings') || 'null') as Partial<TtsSettings> | null;
      return normalizeTtsSettings(raw, !!sessionStorage.getItem('nx-tts-key'));
    },
    async ttsSaveSettings(s, key) {
      const cur = await this.ttsGetSettings();
      const next = normalizeTtsSettings({ ...cur, ...s }, cur.hasKey);
      if (typeof key === 'string') { if (key) sessionStorage.setItem('nx-tts-key', key); else sessionStorage.removeItem('nx-tts-key'); }
      const stored = { ...next }; delete (stored as Partial<TtsSettings>).hasKey;
      localStorage.setItem('nx-tts-settings', JSON.stringify(stored));
      return normalizeTtsSettings(next, !!sessionStorage.getItem('nx-tts-key'));
    },
    async ttsGenerate(text) {
      // Web shim: the SAME shared core the desktop main process runs,
      // with the session key. Unconfigured → the core's config error.
      try {
        const s = await this.ttsGetSettings();
        const out = await generateSpeech(fetch as never, s, sessionStorage.getItem('nx-tts-key'), text);
        const blob = new Blob([out.bytes as BlobPart], { type: out.contentType });
        const r = await this.mediaSaveRecording(`Narration (TTS) — ${new Date().toLocaleTimeString()}`, blob);
        if (!r.ok || !r.asset) return { ok: false, message: r.message || 'Could not store the generated audio.' };
        return { ok: true, asset: r.asset };
      } catch (e) { return { ok: false, message: (e as Error).message }; }
    },
    async mediaSaveRecording(name, blob) {
      const url = URL.createObjectURL(blob);
      const ext = blob.type.includes('wav') ? 'wav' : blob.type.includes('mp4') ? 'm4a' : blob.type.includes('ogg') ? 'ogg' : 'webm';
      const asset: Asset = {
        id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36), name: `${name}.${ext}`, kind: 'audio',
        sourcePath: url, storedPath: '', duration: 0, width: 0, height: 0,
        sizeBytes: blob.size, thumbnail: null, mime: ext,
      };
      asset.duration = await new Promise<number>(res => {
        const el = document.createElement('audio');
        el.preload = 'metadata'; el.src = url;
        el.onloadedmetadata = () => res(isFinite(el.duration) ? el.duration : 0);
        el.onerror = () => res(0);
      });
      return { ok: true, asset };
    },
    async aiGeneratePlan() { return { ok: false, message: 'AI plan generation runs in the desktop app (key is stored securely there). In browser preview, use Test Connection only.' }; },
    async aiDirectorGenerate(task, messages) {
      // Web shim: run the SAME shared core the desktop main process runs,
      // with the session key — used by the QA harness against a local mock
      // endpoint. No key → honest blocked message, nothing fabricated.
      const s = await this.aiGetSettings(); const key = sessionStorage.getItem('nx-key');
      const cfg = resolveTaskConfig(s, task);
      if (!key) return { ok: false, message: 'NVIDIA AI is not configured. Add an API key in NVIDIA Settings first.' };
      const started = Date.now();
      const lastUser = [...messages].reverse().find(m => m.role === 'user');
      try {
        const out = await runChatCompletion({
          baseUrl: s.baseUrl, apiKey: key, config: cfg, messages,
          timeoutMs: s.timeoutMs, retries: s.retries,
        });
        webRecordHistory({ task, model: cfg.model, promptSummary: lastUser?.content || `Director stage: ${task}`, status: 'ok', latencyMs: Date.now() - started, usage: out.usage });
        return { ok: true, text: out.text };
      } catch (e) {
        webRecordHistory({ task, model: cfg.model, promptSummary: lastUser?.content || `Director stage: ${task}`, status: 'error', latencyMs: Date.now() - started, error: (e as Error).message });
        return { ok: false, message: `Request failed: ${(e as Error).message}` };
      }
    },
    async subtitlesImport() {
      return new Promise(resolve => {
        const input = document.createElement('input'); input.type = 'file'; input.accept = '.srt';
        input.onchange = async () => {
          const f = input.files?.[0];
          if (!f) { resolve({ ok: false, message: 'No file selected' }); return; }
          resolve({ ok: true, text: await f.text(), name: f.name });
        };
        input.click();
      });
    },
    async subtitlesExport(content, name) {
      const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
      const a = document.createElement('a'); a.href = url; a.download = `${name}.srt`; a.click();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      return { ok: true, path: `${name}.srt (browser download)` };
    },
    async exportPickOutput() { return { ok: false }; },
    async exportStart() { return { ok: false, message: 'FFmpeg export requires the NX Cartoon Studio desktop app. The render pipeline is verified by the automated sample-export test (see README).' }; },
    async exportCancel() { return { ok: false, message: 'No export running' }; },
    async shellOpenFolder() { return { ok: false }; },
    async perfStats() { return { platform: 'browser-preview', note: 'Desktop app shows live process stats' }; },
    onExportProgress(cb) { listeners.add(cb); return () => listeners.delete(cb); },
  };
}

let cached: NxBridge | null = null;
export function bridge(): NxBridge {
  if (cached) return cached;
  const nx = window.nx;
  if (!nx) { cached = webBridge(); return cached; }
  const call = <T,>(name: string, ...args: unknown[]) => (nx[name] as (...a: unknown[]) => Promise<T>)(...args);
  cached = {
    isElectron: true,
    projectSave: (p, s) => call('projectSave', p, s),
    projectOpen: () => call('projectOpen'),
    projectAutosave: p => call('projectAutosave', p),
    projectRecovery: () => call('projectRecovery'),
    projectClearRecovery: () => call('projectClearRecovery'),
    recentList: () => call('recentList'),
    projectOpenPath: fp => call('projectOpenPath', fp),
    recentRemove: fp => call('recentRemove', fp),
    recentRename: (fp, n) => call('recentRename', fp, n),
    getPathForFile: f => {
      try { return (nx.getPathForFile as unknown as (file: File) => string)(f) || ''; }
      catch { return ''; }
    },
    mediaPick: () => call('mediaPick'),
    mediaImportPaths: (paths: string[]) => call('mediaImportPaths', paths),
    mediaImportFiles: async () => { throw new Error('Use mediaPick in desktop app'); },
    fileUrl: p => call('fileUrl', p),
    aiGetSettings: () => call('aiGetSettings'),
    aiSaveSettings: (s, k) => call('aiSaveSettings', s, k),
    aiTest: () => call('aiTest'),
    aiGeneratePlan: (i, s) => call('aiGeneratePlan', i, s),
    aiDirectorGenerate: (t, m) => call('aiDirectorGenerate', t, m),
    aiListModels: () => call('aiListModels'),
    aiChatStream: (req, onDelta) => {
      const requestId = Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
      let stopped = false;
      const promise = new Promise<AiChatResult>(resolve => {
        const subscribe = nx.onAiChatEvent as unknown as (c: (p: Record<string, unknown>) => void) => () => void;
        const unsub = subscribe(ev => {
          if (!ev || ev.requestId !== requestId) return;
          if (ev.type === 'delta') { onDelta(String(ev.delta || '')); return; }
          if (ev.type === 'error') { unsub(); resolve({ ok: false, message: String(ev.message || 'Request failed') }); return; }
          if (ev.type === 'done') {
            unsub();
            resolve(ev.ok
              ? { ok: true, text: String(ev.text || ''), usage: ev.usage as AiTokenUsage | undefined }
              : { ok: false, stopped: !!ev.stopped || stopped, message: String(ev.message || 'Request failed'), text: String(ev.text || '') });
          }
        });
        call('aiChatStart', requestId, req).catch(err => { unsub(); resolve({ ok: false, message: (err as Error).message }); });
      });
      return { promise, stop: () => { stopped = true; void call('aiChatStop', requestId).catch(() => undefined); } };
    },
    aiGetHistory: () => call('aiGetHistory'),
    aiClearHistory: () => call('aiClearHistory'),
    ttsGetSettings: () => call('ttsGetSettings'),
    ttsSaveSettings: (s, k) => call('ttsSaveSettings', s, k),
    ttsGenerate: t => call('ttsGenerate', t),
    mediaSaveRecording: async (name, blob) => {
      const buf = await blob.arrayBuffer();
      return call('mediaSaveRecording', name, blob.type, buf);
    },
    subtitlesImport: () => call('subtitlesImport'),
    subtitlesExport: (c, n) => call('subtitlesExport', c, n),
    exportPickOutput: (n, f) => call('exportPickOutput', n, f),
    exportStart: (p, o) => call('exportStart', p, o),
    exportCancel: () => call('exportCancel'),
    shellOpenFolder: p => call('shellOpenFolder', p),
    perfStats: () => call('perfStats'),
    onExportProgress: cb => (nx.onExportProgress as unknown as (c: (p: { percent: number; stage: string }) => void) => () => void)(cb),
  };
  return cached;
}
