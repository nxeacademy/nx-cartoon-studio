import { contextBridge, ipcRenderer } from 'electron';

const api = {
  platform: process.platform,
  projectNew: () => ipcRenderer.invoke('project:new'),
  projectSave: (project: unknown, saveAs: boolean) => ipcRenderer.invoke('project:save', project, saveAs),
  projectOpen: () => ipcRenderer.invoke('project:open'),
  projectAutosave: (project: unknown) => ipcRenderer.invoke('project:autosave', project),
  projectRecovery: () => ipcRenderer.invoke('project:recovery'),
  projectClearRecovery: () => ipcRenderer.invoke('project:clear-recovery'),
  recentList: () => ipcRenderer.invoke('recent:list'),
  mediaPick: () => ipcRenderer.invoke('media:pick'),
  mediaImportPaths: (paths: string[]) => ipcRenderer.invoke('media:import-paths', paths),
  mediaProbe: (p: string) => ipcRenderer.invoke('media:probe', p),
  fileUrl: (p: string) => ipcRenderer.invoke('media:file-url', p),
  aiGetSettings: () => ipcRenderer.invoke('ai:get-settings'),
  aiSaveSettings: (s: unknown, key?: string) => ipcRenderer.invoke('ai:save-settings', s, key),
  aiTest: () => ipcRenderer.invoke('ai:test-connection'),
  aiGeneratePlan: (idea: string, style: string) => ipcRenderer.invoke('ai:generate-plan', idea, style),
  aiDirectorGenerate: (task: string, messages: unknown) => ipcRenderer.invoke('ai:director-generate', task, messages),
  aiListModels: () => ipcRenderer.invoke('ai:list-models'),
  aiChatStart: (requestId: string, payload: unknown) => ipcRenderer.invoke('ai:chat-start', requestId, payload),
  aiChatStop: (requestId: string) => ipcRenderer.invoke('ai:chat-stop', requestId),
  aiGetHistory: () => ipcRenderer.invoke('ai:get-history'),
  aiClearHistory: () => ipcRenderer.invoke('ai:clear-history'),
  ttsGetSettings: () => ipcRenderer.invoke('tts:get-settings'),
  ttsSaveSettings: (s: unknown, key?: string) => ipcRenderer.invoke('tts:save-settings', s, key),
  ttsGenerate: (text: string) => ipcRenderer.invoke('tts:generate', text),
  mediaSaveRecording: (name: string, mime: string, data: ArrayBuffer) => ipcRenderer.invoke('media:save-recording', name, mime, data),
  onAiChatEvent: (cb: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => cb(p);
    ipcRenderer.on('ai:chat-event', handler as never);
    return () => ipcRenderer.removeListener('ai:chat-event', handler as never);
  },
  subtitlesImport: () => ipcRenderer.invoke('subtitles:import'),
  subtitlesExport: (content: string, name: string) => ipcRenderer.invoke('subtitles:export', content, name),
  exportStart: (project: unknown, opts: unknown) => ipcRenderer.invoke('export:start', project, opts),
  exportCancel: () => ipcRenderer.invoke('export:cancel'),
  exportPickOutput: (name: string, format?: string) => ipcRenderer.invoke('export:pick-output', name, format),
  shellOpenFolder: (p: string) => ipcRenderer.invoke('shell:open-folder', p),
  perfStats: () => ipcRenderer.invoke('perf:stats'),
  onExportProgress: (cb: (p: unknown) => void) => {
    const handler = (_e: unknown, p: unknown) => cb(p);
    ipcRenderer.on('export:progress', handler as never);
    return () => ipcRenderer.removeListener('export:progress', handler as never);
  },
};

contextBridge.exposeInMainWorld('nx', api);
export type NxApi = typeof api;
