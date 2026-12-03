import type { TtsSettings } from './types';

/**
 * Phase 8 — TTS provider adapter (consent-based, NO fake voices).
 *
 * The user configures an OpenAI-compatible speech endpoint (base URL,
 * API key, model, voice). "Generate narration" POSTs {baseUrl}/audio/speech
 * and saves the returned audio bytes as a real project asset. Until the
 * provider is fully configured, generation is BLOCKED with setup
 * instructions — this module never synthesises, records or pretends to
 * generate a voice locally.
 *
 * The core is transport-agnostic (a fetch implementation is injected) so
 * the Electron main process and the web bridge shim run the identical
 * code, and unit tests drive it with a mocked endpoint.
 */

export const TTS_DEFAULTS: TtsSettings = {
  baseUrl: '', model: '', voice: '', format: 'wav', hasKey: false,
};

export function normalizeTtsSettings(raw: Partial<TtsSettings> | null | undefined, hasKey: boolean): TtsSettings {
  const r = raw && typeof raw === 'object' ? raw : {};
  const fmt = ['wav', 'mp3', 'opus'].includes(String(r.format)) ? String(r.format) : 'wav';
  return {
    baseUrl: typeof r.baseUrl === 'string' ? r.baseUrl.trim().replace(/\/$/, '') : '',
    model: typeof r.model === 'string' ? r.model.trim() : '',
    voice: typeof r.voice === 'string' ? r.voice.trim() : '',
    format: fmt,
    hasKey,
  };
}

/** Every field a real request needs. Missing pieces are listed so the UI
 * can tell the user exactly what to configure. */
export function ttsMissingConfig(s: TtsSettings): string[] {
  const missing: string[] = [];
  if (!s.baseUrl) missing.push('provider base URL');
  if (!s.hasKey) missing.push('API key');
  if (!s.model) missing.push('model');
  if (!s.voice) missing.push('voice');
  return missing;
}

export function isTtsConfigured(s: TtsSettings): boolean {
  return ttsMissingConfig(s).length === 0;
}

export interface SpeechRequest {
  url: string;
  init: { method: string; headers: Record<string, string>; body: string };
}

/** Build the OpenAI-compatible /audio/speech request. */
export function buildSpeechRequest(s: TtsSettings, apiKey: string, text: string): SpeechRequest {
  return {
    url: `${s.baseUrl.replace(/\/$/, '')}/audio/speech`,
    init: {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: s.model, voice: s.voice, input: text, response_format: s.format }),
    },
  };
}

export interface SpeechResult {
  bytes: Uint8Array;
  contentType: string;
  /** File extension derived from the response (or the requested format). */
  ext: string;
}

type FetchLike = (url: string, init: SpeechRequest['init']) => Promise<{
  ok: boolean; status: number;
  headers: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
  text(): Promise<string>;
}>;

const EXT_BY_MIME: Record<string, string> = {
  'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/wave': 'wav',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/opus': 'opus', 'audio/ogg': 'ogg',
};

/**
 * Run one speech generation against the configured provider. Throws with
 * the provider's real error message on failure; throws a config error
 * listing what's missing when unconfigured (callers surface it verbatim —
 * generation is blocked, never faked).
 */
export async function generateSpeech(fetchImpl: FetchLike, s: TtsSettings, apiKey: string | null, text: string): Promise<SpeechResult> {
  const missing = ttsMissingConfig({ ...s, hasKey: !!apiKey });
  if (missing.length) throw new Error(`TTS provider is not configured — missing: ${missing.join(', ')}. Add them in the Audio Studio's TTS provider section.`);
  const clean = (text || '').trim();
  if (!clean) throw new Error('Enter the narration text first.');
  const req = buildSpeechRequest(s, apiKey!, clean);
  const res = await fetchImpl(req.url, req.init);
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).slice(0, 300); } catch { /* keep status only */ }
    throw new Error(`TTS provider returned HTTP ${res.status}${detail ? `: ${detail}` : ''}`);
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (buf.length === 0) throw new Error('TTS provider returned an empty audio response.');
  const contentType = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const ext = EXT_BY_MIME[contentType] || s.format || 'wav';
  return { bytes: buf, contentType: contentType || `audio/${ext}`, ext };
}
