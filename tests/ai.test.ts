import { describe, it, expect, vi } from 'vitest';
import {
  AI_TASKS, DEFAULT_MODEL, RETIRED_MODELS, appendHistory, fetchWithPolicy,
  historyTotals, isRetryableStatus, makeHistoryEntry, migrateModelId,
  normalizeAiSettings, parseModelsList, resolveTaskConfig, retryDelayMs,
  runChatCompletion, summarizePrompt, SseParser,
  AiHttpError, AiTimeoutError, type FetchFn, type FetchResponseLike,
} from '../src/shared/ai';
import type { AiSettings } from '../src/shared/types';

const defaults = (): AiSettings => ({
  baseUrl: 'https://integrate.api.nvidia.com/v1',
  model: DEFAULT_MODEL,
  hasKey: false,
  toggles: { autoScript: true },
  lastTest: null,
  timeoutMs: 30000,
  retries: 2,
});

function fakeResponse(partial: Partial<FetchResponseLike> & { status?: number }): FetchResponseLike {
  const status = partial.status ?? 200;
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    text: async () => '',
    json: async () => ({}),
    body: null,
    ...partial,
  };
}

const noSleep = async () => undefined;

/* ---------------- migration + per-task configs ---------------- */

describe('settings migration (Phase 6)', () => {
  it('fills every task config from the user\'s existing global model', () => {
    const old: Partial<AiSettings> = { model: 'my/custom-model', baseUrl: 'https://integrate.api.nvidia.com/v1' };
    const s = normalizeAiSettings(old, defaults());
    expect(s.tasks).toBeDefined();
    for (const t of AI_TASKS) {
      expect(s.tasks![t.id].model).toBe('my/custom-model');
      expect(s.tasks![t.id].temperature).toBe(t.temperature);
      expect(s.tasks![t.id].maxTokens).toBeGreaterThan(0);
    }
  });

  it('keeps stored per-task values and only fills the gaps', () => {
    const stored: Partial<AiSettings> = {
      model: 'global/model',
      tasks: { vision: { model: 'vision/model-x', temperature: 0.1, maxTokens: 512 } },
    };
    const s = normalizeAiSettings(stored, defaults());
    expect(s.tasks!.vision).toEqual({ model: 'vision/model-x', temperature: 0.1, maxTokens: 512 });
    expect(s.tasks!.story.model).toBe('global/model');
  });

  it('migrates retired models globally AND per-task', () => {
    for (const retired of RETIRED_MODELS) expect(migrateModelId(retired)).toBe(DEFAULT_MODEL);
    const s = normalizeAiSettings(
      { model: RETIRED_MODELS[0], tasks: { story: { model: RETIRED_MODELS[1], temperature: 0.7, maxTokens: 100 } } },
      defaults(),
    );
    expect(s.model).toBe(DEFAULT_MODEL);
    expect(s.tasks!.story.model).toBe(DEFAULT_MODEL);
  });

  it('clamps out-of-range sampling + timeout values', () => {
    const s = normalizeAiSettings(
      { tasks: { story: { model: 'm', temperature: 9, maxTokens: 5 } }, timeoutMs: 10, retries: 99 },
      defaults(),
    );
    expect(s.tasks!.story.temperature).toBe(2);
    expect(s.tasks!.story.maxTokens).toBe(64);
    expect(s.timeoutMs).toBe(1000);
    expect(s.retries).toBe(10);
  });

  it('resolveTaskConfig falls back to the global model when tasks are absent', () => {
    const bare = defaults();
    delete bare.tasks;
    const cfg = resolveTaskConfig(bare, 'dialogue');
    expect(cfg.model).toBe(DEFAULT_MODEL);
    const withTasks = normalizeAiSettings({ model: 'g', tasks: { dialogue: { model: 'd-model', temperature: 1, maxTokens: 777 } } }, defaults());
    expect(resolveTaskConfig(withTasks, 'dialogue')).toEqual({ model: 'd-model', temperature: 1, maxTokens: 777 });
  });
});

/* ---------------- discovery parsing ---------------- */

describe('model discovery parsing', () => {
  it('extracts exactly the ids the provider returned, deduped, in order', () => {
    const models = parseModelsList({ data: [{ id: 'a/one' }, { id: 'b/two' }, { id: 'a/one' }, { id: 'c/three' }] });
    expect(models).toEqual(['a/one', 'b/two', 'c/three']);
  });

  it('drops malformed entries and survives junk payloads', () => {
    expect(parseModelsList({ data: [{ id: 42 }, {}, null, { id: 'ok/model' }] })).toEqual(['ok/model']);
    expect(parseModelsList(null)).toEqual([]);
    expect(parseModelsList({})).toEqual([]);
    expect(parseModelsList({ data: 'nope' })).toEqual([]);
  });
});

/* ---------------- retry / timeout policy ---------------- */

describe('fetch policy', () => {
  it('retries a 429 and then succeeds', async () => {
    let calls = 0;
    const fetchFn: FetchFn = async () => {
      calls++;
      return calls === 1
        ? fakeResponse({ status: 429, text: async () => 'rate limited' })
        : fakeResponse({ status: 200 });
    };
    const res = await fetchWithPolicy('https://x/v1/models', {}, { timeoutMs: 5000, retries: 2, fetchFn, sleep: noSleep });
    expect(res.status).toBe(200);
    expect(calls).toBe(2);
  });

  it('retries 5xx but NEVER retries a 401 auth error', async () => {
    let calls500 = 0;
    const f500: FetchFn = async () => { calls500++; return fakeResponse({ status: 503, text: async () => 'down' }); };
    await expect(fetchWithPolicy('https://x', {}, { timeoutMs: 5000, retries: 2, fetchFn: f500, sleep: noSleep }))
      .rejects.toBeInstanceOf(AiHttpError);
    expect(calls500).toBe(3);

    let calls401 = 0;
    const f401: FetchFn = async () => { calls401++; return fakeResponse({ status: 401, text: async () => 'bad key' }); };
    const err = await fetchWithPolicy('https://x', {}, { timeoutMs: 5000, retries: 3, fetchFn: f401, sleep: noSleep }).catch(e => e);
    expect(err).toBeInstanceOf(AiHttpError);
    expect((err as AiHttpError).status).toBe(401);
    expect(calls401).toBe(1);
  });

  it('retries a network failure, then surfaces it after attempts run out', async () => {
    let calls = 0;
    const fetchFn: FetchFn = async () => { calls++; throw new Error('socket hangup'); };
    await expect(fetchWithPolicy('https://x', {}, { timeoutMs: 5000, retries: 1, fetchFn, sleep: noSleep }))
      .rejects.toThrow('socket hangup');
    expect(calls).toBe(2);
  });

  it('aborts on timeout with a clear AiTimeoutError', async () => {
    const fetchFn: FetchFn = (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => {
        const e = new Error('The operation was aborted');
        e.name = 'AbortError';
        reject(e);
      });
    });
    const err = await fetchWithPolicy('https://x', {}, { timeoutMs: 250, retries: 0, fetchFn, sleep: noSleep }).catch(e => e);
    expect(err).toBeInstanceOf(AiTimeoutError);
    expect((err as Error).message).toMatch(/timed out/i);
  });

  it('respects Retry-After and backs off exponentially otherwise', () => {
    expect(retryDelayMs(0, '2')).toBe(2000);
    expect(retryDelayMs(0, null)).toBe(500);
    expect(retryDelayMs(1, null)).toBe(1000);
    expect(retryDelayMs(10, null)).toBe(8000);
    expect(isRetryableStatus(429)).toBe(true);
    expect(isRetryableStatus(500)).toBe(true);
    expect(isRetryableStatus(401)).toBe(false);
    expect(isRetryableStatus(400)).toBe(false);
  });

  it('a caller abort (Stop button) is honoured immediately and not retried', async () => {
    const ctrl = new AbortController();
    let calls = 0;
    const fetchFn: FetchFn = (_url, init) => new Promise((_resolve, reject) => {
      calls++;
      init?.signal?.addEventListener('abort', () => {
        const e = new Error('aborted'); e.name = 'AbortError'; reject(e);
      });
    });
    const p = fetchWithPolicy('https://x', { signal: ctrl.signal }, { timeoutMs: 60000, retries: 5, fetchFn, sleep: noSleep });
    ctrl.abort();
    await expect(p).rejects.toThrow(/stopped by user/i);
    expect(calls).toBe(1);
  });
});

/* ---------------- SSE streaming ---------------- */

describe('SSE parser', () => {
  const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`;

  it('parses complete events and captures usage + [DONE]', () => {
    const p = new SseParser();
    const evs = p.push(chunk('Hello ') + chunk('world') +
      `data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 3, completion_tokens: 2, total_tokens: 5 } })}\n\n` +
      'data: [DONE]\n\n');
    expect(evs.map(e => e.content).join('')).toBe('Hello world');
    expect(evs.find(e => e.usage)?.usage).toEqual({ promptTokens: 3, completionTokens: 2, totalTokens: 5 });
    expect(evs.some(e => e.done)).toBe(true);
  });

  it('survives chunks split mid-line and mid-JSON', () => {
    const p = new SseParser();
    const wire = chunk('split-me');
    const evs: string[] = [];
    for (const piece of [wire.slice(0, 7), wire.slice(7, 25), wire.slice(25)]) {
      for (const ev of p.push(piece)) if (ev.content) evs.push(ev.content);
    }
    expect(evs.join('')).toBe('split-me');
  });

  it('ignores keep-alive comments and blank lines', () => {
    const p = new SseParser();
    expect(p.push(': ping\n\n\n')).toEqual([]);
  });
});

function sseStreamResponse(chunks: string[], contentType = 'text/event-stream'): FetchResponseLike {
  const encoder = new TextEncoder();
  let i = 0;
  return fakeResponse({
    status: 200,
    headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? contentType : null) },
    body: {
      getReader: () => ({
        read: async () => (i < chunks.length
          ? { done: false, value: encoder.encode(chunks[i++]) }
          : { done: true }),
        cancel: async () => undefined,
      }),
    },
  });
}

describe('runChatCompletion', () => {
  const base = {
    baseUrl: 'https://api.example/v1', apiKey: 'test-key',
    config: { model: 'm/one', temperature: 0.5, maxTokens: 100 },
    messages: [{ role: 'user' as const, content: 'Hi' }],
    timeoutMs: 5000, retries: 0, sleep: noSleep,
  };

  it('streams deltas in order and returns full text + usage', async () => {
    const wire = (c: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`;
    const fetchFn: FetchFn = async (_url, init) => {
      expect(JSON.parse(init!.body!).stream).toBe(true);
      return sseStreamResponse([wire('Hel'), wire('lo'), `data: ${JSON.stringify({ choices: [], usage: { total_tokens: 9 } })}\n\n`, 'data: [DONE]\n\n']);
    };
    const deltas: string[] = [];
    const out = await runChatCompletion({ ...base, fetchFn, onDelta: d => deltas.push(d) });
    expect(deltas).toEqual(['Hel', 'lo']);
    expect(out).toEqual({ text: 'Hello', usage: { totalTokens: 9 }, streamed: true });
  });

  it('falls back to a plain request when streaming is rejected (400)', async () => {
    let calls = 0;
    const fetchFn: FetchFn = async (_url, init) => {
      calls++;
      const body = JSON.parse(init!.body!);
      if (body.stream) return fakeResponse({ status: 400, text: async () => 'stream unsupported' });
      return fakeResponse({
        status: 200,
        json: async () => ({ choices: [{ message: { content: 'full answer' } }], usage: { prompt_tokens: 4, completion_tokens: 6, total_tokens: 10 } }),
      });
    };
    const deltas: string[] = [];
    const out = await runChatCompletion({ ...base, fetchFn, onDelta: d => deltas.push(d) });
    expect(calls).toBe(2);
    expect(out.streamed).toBe(false);
    expect(out.text).toBe('full answer');
    expect(out.usage).toEqual({ promptTokens: 4, completionTokens: 6, totalTokens: 10 });
    expect(deltas).toEqual(['full answer']);
  });

  it('handles a provider that ignores stream:true and answers plain JSON', async () => {
    const fetchFn: FetchFn = async () => fakeResponse({
      status: 200,
      headers: { get: () => 'application/json' },
      json: async () => ({ choices: [{ message: { content: 'json answer' } }] }),
    });
    const out = await runChatCompletion({ ...base, fetchFn });
    expect(out).toMatchObject({ text: 'json answer', streamed: false });
  });

  it('Stop aborts a live stream: reader cancelled, AbortError carries the partial text', async () => {
    // Regression: fetchWithPolicy's internal AbortController only covers
    // the fetch up to headers — without reader cancellation the tokens
    // kept flowing after Stop (caught by the Phase 6 QA driver).
    const ctrl = new AbortController();
    const wire = (c: string) => `data: ${JSON.stringify({ choices: [{ delta: { content: c } }] })}\n\n`;
    const encoder = new TextEncoder();
    const chunks = [wire('aa'), wire('bb')];
    let i = 0;
    let cancelled = false;
    let releaseRead: (() => void) | null = null;
    const fetchFn: FetchFn = async () => fakeResponse({
      status: 200,
      headers: { get: (n: string) => (n.toLowerCase() === 'content-type' ? 'text/event-stream' : null) },
      body: {
        getReader: () => ({
          read: async () => {
            if (i < chunks.length) return { done: false, value: encoder.encode(chunks[i++]) };
            return new Promise<{ done: boolean }>(resolve => { releaseRead = () => resolve({ done: true }); });
          },
          cancel: async () => { cancelled = true; releaseRead?.(); },
        }),
      },
    });
    const deltas: string[] = [];
    const p = runChatCompletion({ ...base, fetchFn, signal: ctrl.signal, onDelta: d => deltas.push(d) });
    await vi.waitFor(() => expect(deltas.join('')).toBe('aabb'));
    ctrl.abort();
    const err = await p.catch(e => e) as Error & { partialText?: string };
    expect(err.name).toBe('AbortError');
    expect(err.partialText).toBe('aabb');
    expect(cancelled).toBe(true);
  });

  it('does not hide auth errors behind the fallback', async () => {
    const fetchFn: FetchFn = async () => fakeResponse({ status: 401, text: async () => 'invalid key' });
    await expect(runChatCompletion({ ...base, fetchFn })).rejects.toBeInstanceOf(AiHttpError);
  });
});

/* ---------------- history ---------------- */

describe('usage history', () => {
  it('appends newest-first and caps the list, dropping the oldest', () => {
    let list: ReturnType<typeof makeHistoryEntry>[] = [];
    for (let i = 0; i < 5; i++) {
      list = appendHistory(list, makeHistoryEntry({ task: 'story', model: 'm', promptSummary: `p${i}`, status: 'ok', latencyMs: 10 }), 3);
    }
    expect(list).toHaveLength(3);
    expect(list.map(e => e.promptSummary)).toEqual(['p4', 'p3', 'p2']);
  });

  it('totals count requests, failures and tokens', () => {
    const entries = [
      makeHistoryEntry({ task: 'story', model: 'm', promptSummary: 'a', status: 'ok', latencyMs: 5, usage: { totalTokens: 10 } }),
      makeHistoryEntry({ task: 'script', model: 'm', promptSummary: 'b', status: 'error', latencyMs: 5, error: 'HTTP 401' }),
      makeHistoryEntry({ task: 'models', model: '', promptSummary: 'c', status: 'ok', latencyMs: 5, usage: { totalTokens: 0 } }),
    ];
    expect(historyTotals(entries)).toEqual({ requests: 3, failures: 1, totalTokens: 10 });
  });

  it('summaries are single-line, truncated, and entries carry no key material', () => {
    expect(summarizePrompt('line one\n\n  line   two')).toBe('line one line two');
    expect(summarizePrompt('x'.repeat(200)).length).toBe(90);
    const e = makeHistoryEntry({ task: 'story', model: 'm', promptSummary: 'hello', status: 'ok', latencyMs: 1 });
    expect(JSON.stringify(e)).not.toMatch(/nvapi|api[-_ ]?key/i);
  });
});
