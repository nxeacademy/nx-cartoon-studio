import type { AiSettings, Asset, Project, RecentProject } from '@shared/types';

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
  mediaPick(): Promise<{ ok: boolean; assets: Asset[] }>;
  mediaImportFiles(files: FileList | File[]): Promise<Asset[]>;
  fileUrl(p: string): Promise<string>;
  aiGetSettings(): Promise<AiSettings>;
  aiSaveSettings(s: Partial<AiSettings>, key?: string): Promise<AiSettings>;
  aiTest(): Promise<{ ok: boolean; message: string; at: string }>;
  aiGeneratePlan(idea: string, style: string): Promise<{ ok: boolean; message?: string; plan?: { title: string; scenes: { name: string; durationSec: number; dialogue: string; description: string }[] } }>;
  exportPickOutput(name: string, format?: string): Promise<{ ok: boolean; path?: string }>;
  exportStart(p: Project, opts: unknown): Promise<{ ok: boolean; message: string; outputPath?: string; probe?: unknown }>;
  exportCancel(): Promise<{ ok: boolean; message?: string }>;
  shellOpenFolder(p: string): Promise<unknown>;
  perfStats(): Promise<Record<string, unknown>>;
  onExportProgress(cb: (p: { percent: number; stage: string }) => void): () => void;
}

declare global { interface Window { nx?: Record<string, (...args: never[]) => Promise<unknown>> } }

const LS_RECENT = 'nx-recent'; const LS_AI = 'nx-ai-settings';

function webBridge(): NxBridge {
  const listeners = new Set<(p: { percent: number; stage: string }) => void>();
  return {
    isElectron: false,
    async projectSave(p) {
      const blob = new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = `${p.name}.nxcs.json`; a.click();
      const recents: RecentProject[] = JSON.parse(localStorage.getItem(LS_RECENT) || '[]');
      recents.unshift({ id: p.id, name: p.name, filePath: '(browser download)', updatedAt: new Date().toISOString() });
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
    async mediaPick() {
      return new Promise(resolve => {
        const input = document.createElement('input'); input.type = 'file'; input.multiple = true;
        input.accept = '.mp4,.mov,.webm,.mp3,.wav,.ogg,.png,.jpg,.jpeg,.gif,.svg,.glb,.gltf';
        input.onchange = async () => resolve({ ok: true, assets: await this.mediaImportFiles(input.files || []) });
        input.click();
      });
    },
    async mediaImportFiles(files) {
      const out: Asset[] = [];
      for (const f of Array.from(files)) {
        const ext = f.name.split('.').pop()?.toLowerCase() || '';
        const kind = ['mp4', 'mov', 'webm'].includes(ext) ? 'video' : ['mp3', 'wav', 'ogg'].includes(ext) ? 'audio'
          : ['png', 'jpg', 'jpeg', 'gif', 'svg'].includes(ext) ? 'image' : ['glb', 'gltf'].includes(ext) ? 'model' : 'unknown';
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
      return s || { baseUrl: 'https://integrate.api.nvidia.com/v1', model: 'nvidia/llama-3.3-nemotron-super-49b-v1', hasKey: !!sessionStorage.getItem('nx-key'), toggles: { autoScript: true, autoCharacters: true, autoScenes: true, autoAnimation: false, autoEdit: true }, lastTest: null, timeoutMs: 30000, retries: 2 };
    },
    async aiSaveSettings(s, key) {
      const cur = await this.aiGetSettings();
      const next = { ...cur, ...s };
      localStorage.setItem(LS_AI, JSON.stringify(next));
      if (typeof key === 'string') { if (key) sessionStorage.setItem('nx-key', key); else sessionStorage.removeItem('nx-key'); next.hasKey = !!key; }
      return next;
    },
    async aiTest() {
      const s = await this.aiGetSettings(); const key = sessionStorage.getItem('nx-key');
      if (!key) return { ok: false, message: 'No API key saved. Enter a key first.', at: new Date().toISOString() };
      try {
        const res = await fetch(`${s.baseUrl.replace(/\/$/, '')}/models`, { headers: { Authorization: `Bearer ${key}` } });
        if (!res.ok) return { ok: false, message: `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`, at: new Date().toISOString() };
        const j = await res.json() as { data?: unknown[] };
        return { ok: true, message: `Connected — ${Array.isArray(j.data) ? j.data.length : 0} models available.`, at: new Date().toISOString() };
      } catch (e) { return { ok: false, message: `Request failed (browser preview may be blocked by CORS; use the desktop app): ${(e as Error).message}`, at: new Date().toISOString() }; }
    },
    async aiGeneratePlan() { return { ok: false, message: 'AI plan generation runs in the desktop app (key is stored securely there). In browser preview, use Test Connection only.' }; },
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
    mediaPick: () => call('mediaPick'),
    mediaImportFiles: async () => { throw new Error('Use mediaPick in desktop app'); },
    fileUrl: p => call('fileUrl', p),
    aiGetSettings: () => call('aiGetSettings'),
    aiSaveSettings: (s, k) => call('aiSaveSettings', s, k),
    aiTest: () => call('aiTest'),
    aiGeneratePlan: (i, s) => call('aiGeneratePlan', i, s),
    exportPickOutput: (n, f) => call('exportPickOutput', n, f),
    exportStart: (p, o) => call('exportStart', p, o),
    exportCancel: () => call('exportCancel'),
    shellOpenFolder: p => call('shellOpenFolder', p),
    perfStats: () => call('perfStats'),
    onExportProgress: cb => (nx.onExportProgress as unknown as (c: (p: { percent: number; stage: string }) => void) => () => void)(cb),
  };
  return cached;
}
