/**
 * NVIDIA AI core (Phase 6) — shared by the Electron main process and the
 * web bridge shim so both run the EXACT same logic: per-task model configs,
 * settings migration, live model-discovery parsing, timeout/retry policy,
 * SSE streaming parsing, chat completion (streaming + non-streaming
 * fallback) and the local usage-history model.
 *
 * Everything here is transport-agnostic: functions take a `FetchFn`, so the
 * unit tests drive them with mocked fetch responses and the app drives them
 * with the real global fetch against https://integrate.api.nvidia.com/v1.
 * Nothing in this module fabricates a provider result.
 */
import type { AiHistoryEntry, AiSettings, AiTaskConfig, AiTokenUsage } from './types';

/* ---------------- tasks ---------------- */

export type AiTaskId =
  | 'story' | 'script' | 'storyboard' | 'character' | 'scene'
  | 'animation' | 'vision' | 'dialogue' | 'translation' | 'autoEdit';

export interface AiTaskDef { id: AiTaskId; label: string; hint: string; temperature: number; maxTokens: number }

export const AI_TASKS: AiTaskDef[] = [
  { id: 'story', label: 'Story', hint: 'Story ideas, outlines and plot development', temperature: 0.8, maxTokens: 2048 },
  { id: 'script', label: 'Script / Screenplay', hint: 'Full screenplay writing from an outline', temperature: 0.7, maxTokens: 4096 },
  { id: 'storyboard', label: 'Storyboard', hint: 'Scene breakdowns and shot planning', temperature: 0.6, maxTokens: 2048 },
  { id: 'character', label: 'Character Design', hint: 'Character concepts, personalities, looks', temperature: 0.7, maxTokens: 2048 },
  { id: 'scene', label: 'Scene Design', hint: 'Locations, backgrounds and mood descriptions', temperature: 0.7, maxTokens: 2048 },
  { id: 'animation', label: 'Animation Direction', hint: 'Motion, timing and posing direction', temperature: 0.5, maxTokens: 2048 },
  { id: 'vision', label: 'Image Understanding', hint: 'Vision models that describe or analyse images', temperature: 0.2, maxTokens: 1024 },
  { id: 'dialogue', label: 'Dialogue', hint: 'Character lines and conversation polish', temperature: 0.8, maxTokens: 2048 },
  { id: 'translation', label: 'Translation', hint: 'Bangla ⇄ English and other language pairs', temperature: 0.3, maxTokens: 2048 },
  { id: 'autoEdit', label: 'Auto Editing', hint: 'AI Auto Edit / AI Director scene-plan generation', temperature: 0.4, maxTokens: 2048 },
];

export const AI_TASK_IDS: AiTaskId[] = AI_TASKS.map(t => t.id);

export function taskLabel(task: string): string {
  if (task === 'connection') return 'Connection test';
  if (task === 'models') return 'Model discovery';
  return AI_TASKS.find(t => t.id === task)?.label || task;
}

/* ---------------- models / migration ---------------- */

export const DEFAULT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

/** Model ids that must never survive as a saved setting: the Nemotron Super
 * 49B reached end of life (HTTP 410, hit by Boss on v0.3.0), the old
 * Nemotron-4 default is gone, and 'meta/llama-3.3-70b-instruct' is absent
 * from NVIDIA's live /models catalog (verified 2026-12-03). */
export const RETIRED_MODELS = [
  'nvidia/llama-3.3-nemotron-super-49b-v1',
  'nvidia/nemotron-4-340b-instruct',
  'meta/llama-3.3-70b-instruct',
];

export function migrateModelId(id: string | undefined | null): string {
  if (!id || RETIRED_MODELS.includes(id)) return DEFAULT_MODEL;
  return id;
}

export function defaultTaskConfigs(model: string): Record<AiTaskId, AiTaskConfig> {
  const out = {} as Record<AiTaskId, AiTaskConfig>;
  for (const t of AI_TASKS) out[t.id] = { model, temperature: t.temperature, maxTokens: t.maxTokens };
  return out;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}

/**
 * Fill + repair a stored AiSettings: retired global/per-task models migrate
 * to the live default, and any task missing a config inherits the user's
 * current global model (this is the pre-Phase-6 → Phase-6 migration: the
 * model the user already had becomes every task's starting value).
 */
export function normalizeAiSettings(raw: Partial<AiSettings> | null | undefined, defaults: AiSettings): AiSettings {
  const base: AiSettings = { ...defaults, ...(raw || {}) };
  base.model = migrateModelId(base.model);
  base.timeoutMs = clampNum(base.timeoutMs, 1000, 600000, defaults.timeoutMs);
  base.retries = Math.round(clampNum(base.retries, 0, 10, defaults.retries));
  const tasks: Record<string, AiTaskConfig> = {};
  const stored = (raw && typeof raw === 'object' ? (raw as AiSettings).tasks : undefined) || {};
  for (const t of AI_TASKS) {
    const s = stored[t.id];
    tasks[t.id] = {
      model: migrateModelId(s && typeof s.model === 'string' && s.model ? s.model : base.model),
      temperature: clampNum(s?.temperature, 0, 2, t.temperature),
      maxTokens: Math.round(clampNum(s?.maxTokens, 64, 32768, t.maxTokens)),
    };
  }
  base.tasks = tasks;
  return base;
}

/** The effective config for a task — the per-task entry when present, else
 * a config derived from the global model (never undefined). */
export function resolveTaskConfig(settings: AiSettings, task: AiTaskId): AiTaskConfig {
  const t = settings.tasks?.[task];
  if (t && t.model) return t;
  const def = AI_TASKS.find(d => d.id === task);
  return { model: settings.model, temperature: def?.temperature ?? 0.7, maxTokens: def?.maxTokens ?? 2048 };
}

/* ---------------- model discovery ---------------- */

/** Parse a GET /v1/models response body into the list of model ids it
 * actually contains. Anything that is not a string id is dropped — the UI
 * shows exactly what the provider returned, nothing hard-coded. */
export function parseModelsList(json: unknown): string[] {
  const data = (json as { data?: unknown })?.data;
  if (!Array.isArray(data)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of data) {
    const id = (item as { id?: unknown })?.id;
    if (typeof id === 'string' && id && !seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

/* ---------------- fetch policy: timeout + retry ---------------- */

export interface FetchResponseLike {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
  json(): Promise<unknown>;
  body?: { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }>; cancel(): Promise<void> } } | null;
}

export interface FetchInitLike {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

export type FetchFn = (url: string, init?: FetchInitLike) => Promise<FetchResponseLike>;

export interface FetchPolicyOptions {
  timeoutMs: number;
  retries: number;
  fetchFn?: FetchFn;
  /** Injectable for tests; defaults to a real timer. */
  sleep?: (ms: number) => Promise<void>;
}

export class AiHttpError extends Error {
  status: number;
  body: string;
  constructor(status: number, body: string) {
    super(`HTTP ${status}: ${body.slice(0, 300)}`);
    this.name = 'AiHttpError';
    this.status = status;
    this.body = body;
  }
}

export class AiTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Request timed out after ${Math.round(timeoutMs / 1000)}s — increase the timeout in NVIDIA Settings or try again.`);
    this.name = 'AiTimeoutError';
  }
}

/** 429 (rate limit) and 5xx (provider trouble) are transient. Other 4xx
 * (401 bad key, 400 bad request, 404 unknown model…) will fail identically
 * on a retry, so they are NEVER retried. */
export function isRetryableStatus(status: number): boolean {
  return status === 429 || status >= 500;
}

export function retryDelayMs(attempt: number, retryAfterHeader: string | null): number {
  if (retryAfterHeader) {
    const secs = Number(retryAfterHeader);
    if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 60000);
  }
  return Math.min(500 * 2 ** attempt, 8000);
}

const realSleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
const globalFetch: FetchFn = (url, init) => (globalThis.fetch as unknown as FetchFn)(url, init);

/**
 * fetch with a per-attempt timeout and the retry policy above. The caller's
 * own AbortSignal (e.g. the chat Stop button) always wins and is never
 * retried. Throws AiHttpError / AiTimeoutError / the caller's abort error.
 */
export async function fetchWithPolicy(url: string, init: FetchInitLike, opts: FetchPolicyOptions): Promise<FetchResponseLike> {
  const fetchFn = opts.fetchFn || globalFetch;
  const sleep = opts.sleep || realSleep;
  const timeoutMs = Math.max(250, opts.timeoutMs || 30000);
  const maxAttempts = 1 + Math.max(0, Math.floor(opts.retries || 0));
  let lastError: Error | null = null;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (init.signal?.aborted) throw abortError();
    const ctrl = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, timeoutMs);
    const onCallerAbort = () => ctrl.abort();
    init.signal?.addEventListener('abort', onCallerAbort, { once: true });
    try {
      const res = await fetchFn(url, { ...init, signal: ctrl.signal });
      if (res.ok) return res;
      const body = await safeText(res);
      if (!isRetryableStatus(res.status) || attempt === maxAttempts - 1) {
        throw new AiHttpError(res.status, body);
      }
      await sleep(retryDelayMs(attempt, res.headers.get('retry-after')));
    } catch (e) {
      if (init.signal?.aborted) throw abortError();
      if (e instanceof AiHttpError) throw e;
      // Network failure or our own timeout — both transient, both retryable.
      lastError = timedOut ? new AiTimeoutError(timeoutMs) : (e as Error);
      if (attempt === maxAttempts - 1) throw lastError;
      await sleep(retryDelayMs(attempt, null));
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener('abort', onCallerAbort);
    }
  }
  throw lastError || new Error('Request failed');
}

function abortError(): Error {
  const e = new Error('Request stopped by user.');
  e.name = 'AbortError';
  return e;
}

async function safeText(res: FetchResponseLike): Promise<string> {
  try { return (await res.text()).slice(0, 2000); } catch { return ''; }
}

/* ---------------- SSE streaming ---------------- */

export interface SseEvent {
  content?: string;
  usage?: AiTokenUsage;
  done?: boolean;
}

function mapUsage(u: unknown): AiTokenUsage | undefined {
  if (!u || typeof u !== 'object') return undefined;
  const r = u as Record<string, unknown>;
  const out: AiTokenUsage = {};
  if (typeof r.prompt_tokens === 'number') out.promptTokens = r.prompt_tokens;
  if (typeof r.completion_tokens === 'number') out.completionTokens = r.completion_tokens;
  if (typeof r.total_tokens === 'number') out.totalTokens = r.total_tokens;
  return Object.keys(out).length ? out : undefined;
}

export function parseSseDataLine(line: string): SseEvent | null {
  const t = line.trim();
  if (!t.startsWith('data:')) return null;
  const payload = t.slice(5).trim();
  if (!payload) return null;
  if (payload === '[DONE]') return { done: true };
  try {
    const json = JSON.parse(payload) as { choices?: { delta?: { content?: unknown } }[]; usage?: unknown };
    const content = json.choices?.[0]?.delta?.content;
    const ev: SseEvent = {};
    if (typeof content === 'string' && content) ev.content = content;
    const usage = mapUsage(json.usage);
    if (usage) ev.usage = usage;
    return Object.keys(ev).length ? ev : null;
  } catch { return null; }
}

/** Incremental SSE parser: feed it decoded text chunks in any split (even
 * mid-line) and it returns the events completed by that chunk. */
export class SseParser {
  private buf = '';
  push(chunk: string): SseEvent[] {
    this.buf += chunk;
    const out: SseEvent[] = [];
    let idx: number;
    while ((idx = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, idx);
      this.buf = this.buf.slice(idx + 1);
      const ev = parseSseDataLine(line);
      if (ev) out.push(ev);
    }
    return out;
  }
  flush(): SseEvent[] {
    if (!this.buf.trim()) { this.buf = ''; return []; }
    const ev = parseSseDataLine(this.buf);
    this.buf = '';
    return ev ? [ev] : [];
  }
}

/* ---------------- chat completion ---------------- */

export interface ChatMessage { role: 'system' | 'user' | 'assistant'; content: string }

export interface ChatRunOptions extends FetchPolicyOptions {
  baseUrl: string;
  apiKey: string;
  config: AiTaskConfig;
  messages: ChatMessage[];
  onDelta?: (delta: string) => void;
  /** Caller abort (Stop button). */
  signal?: AbortSignal;
}

export interface ChatOutcome {
  text: string;
  usage?: AiTokenUsage;
  /** True when tokens were streamed; false for the non-streaming fallback. */
  streamed: boolean;
}

function chatUrl(baseUrl: string): string {
  return `${baseUrl.replace(/\/$/, '')}/chat/completions`;
}

function chatBody(config: AiTaskConfig, messages: ChatMessage[], stream: boolean): string {
  const body: Record<string, unknown> = {
    model: config.model,
    temperature: config.temperature,
    max_tokens: config.maxTokens,
    messages,
  };
  if (stream) { body.stream = true; body.stream_options = { include_usage: true }; }
  return JSON.stringify(body);
}

function extractJsonContent(json: unknown): { text: string; usage?: AiTokenUsage } {
  const j = json as { choices?: { message?: { content?: unknown } }[]; usage?: unknown };
  const content = j.choices?.[0]?.message?.content;
  return { text: typeof content === 'string' ? content : '', usage: mapUsage(j.usage) };
}

/**
 * Run one chat completion. Tries SSE streaming first; if the endpoint
 * rejects streaming (HTTP 400/422 before any token) it falls back to a
 * plain request and delivers the full text as a single delta. A failure
 * mid-stream is NOT retried (partial text is attached to the error as
 * `partialText`) — re-running would duplicate the beginning.
 */
export async function runChatCompletion(opts: ChatRunOptions): Promise<ChatOutcome> {
  const headers = { Authorization: `Bearer ${opts.apiKey}`, 'Content-Type': 'application/json' };
  let res: FetchResponseLike;
  try {
    res = await fetchWithPolicy(chatUrl(opts.baseUrl), {
      method: 'POST', headers, body: chatBody(opts.config, opts.messages, true), signal: opts.signal,
    }, opts);
  } catch (e) {
    if (e instanceof AiHttpError && (e.status === 400 || e.status === 422)) {
      // Endpoint/model rejected the streaming request — plain fallback.
      const plain = await fetchWithPolicy(chatUrl(opts.baseUrl), {
        method: 'POST', headers, body: chatBody(opts.config, opts.messages, false), signal: opts.signal,
      }, opts);
      const { text, usage } = extractJsonContent(await plain.json());
      if (text) opts.onDelta?.(text);
      return { text, usage, streamed: false };
    }
    throw e;
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    // Provider ignored stream:true and answered with plain JSON.
    const { text, usage } = extractJsonContent(await res.json());
    if (text) opts.onDelta?.(text);
    return { text, usage, streamed: false };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  const parser = new SseParser();
  let text = '';
  let usage: AiTokenUsage | undefined;
  const handle = (events: SseEvent[]) => {
    for (const ev of events) {
      if (ev.content) { text += ev.content; opts.onDelta?.(ev.content); }
      if (ev.usage) usage = ev.usage;
    }
  };
  // fetchWithPolicy's internal AbortController only covers the fetch()
  // call itself (up to response headers) — once streaming starts, the
  // caller's Stop signal must cancel the body reader directly, or tokens
  // keep flowing after Stop (bug caught by the Phase 6 QA driver).
  const onAbort = () => { void reader.cancel().catch(() => undefined); };
  if (opts.signal?.aborted) {
    const err = abortError() as Error & { partialText?: string };
    err.partialText = text;
    throw err;
  }
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) handle(parser.push(decoder.decode(value, { stream: true })));
    }
    handle(parser.flush());
  } catch (e) {
    if (opts.signal?.aborted) {
      const err = abortError() as Error & { partialText?: string };
      err.partialText = text;
      throw err;
    }
    const err = e as Error & { partialText?: string };
    err.partialText = text;
    throw err;
  } finally {
    opts.signal?.removeEventListener('abort', onAbort);
  }
  if (opts.signal?.aborted) {
    // reader.cancel() resolves the pending read as "done" instead of
    // rejecting — surface the stop honestly rather than reporting success.
    const err = abortError() as Error & { partialText?: string };
    err.partialText = text;
    throw err;
  }
  return { text, usage, streamed: true };
}

/* ---------------- usage history ---------------- */

export const AI_HISTORY_CAP = 200;

/** Short, single-line prompt summary for the history list — never the full
 * prompt, and obviously never the API key (keys are never passed here). */
export function summarizePrompt(text: string, max = 90): string {
  const oneLine = (text || '').replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max - 1)}…` : oneLine;
}

export function makeHistoryEntry(partial: Omit<AiHistoryEntry, 'id' | 'at'> & { at?: string }): AiHistoryEntry {
  return {
    id: Math.random().toString(36).slice(2, 10) + Date.now().toString(36),
    at: partial.at || new Date().toISOString(),
    task: partial.task,
    model: partial.model,
    promptSummary: summarizePrompt(partial.promptSummary),
    status: partial.status,
    latencyMs: Math.max(0, Math.round(partial.latencyMs || 0)),
    usage: partial.usage,
    error: partial.error ? partial.error.slice(0, 300) : undefined,
  };
}

/** Newest-first list, capped — appending past the cap drops the oldest. */
export function appendHistory(entries: AiHistoryEntry[], entry: AiHistoryEntry, cap = AI_HISTORY_CAP): AiHistoryEntry[] {
  return [entry, ...entries].slice(0, Math.max(1, cap));
}

export function historyTotals(entries: AiHistoryEntry[]): { requests: number; failures: number; totalTokens: number } {
  let failures = 0;
  let totalTokens = 0;
  for (const e of entries) {
    if (e.status === 'error') failures++;
    if (e.usage?.totalTokens) totalTokens += e.usage.totalTokens;
  }
  return { requests: entries.length, failures, totalTokens };
}
