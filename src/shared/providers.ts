import type { ProviderConfig, ProviderId } from './types';

export interface CompletionParams extends ProviderConfig {
  provider: ProviderId;
  system: string;
  user: string;
  maxTokens: number;
}

export interface HttpRequest {
  url: string;
  init: { method: string; headers: Record<string, string>; body?: string };
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

const ANTHROPIC_VERSION = '2023-06-01';

/** Reasoning models reject a custom temperature on the OpenAI API. */
function supportsTemperature(model: string): boolean {
  return !/^(o\d|gpt-5)/i.test(model);
}

function trimSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

export function buildCompletionRequest(p: CompletionParams): HttpRequest {
  const base = trimSlash(p.baseUrl);
  const json = { 'Content-Type': 'application/json' };
  switch (p.provider) {
    case 'openai':
    case 'openai-compatible': {
      const body: Record<string, unknown> = {
        model: p.model,
        messages: [
          { role: 'system', content: p.system },
          { role: 'user', content: p.user },
        ],
        stream: false,
      };
      if (supportsTemperature(p.model)) body.temperature = 0;
      const headers: Record<string, string> = { ...json };
      if (p.apiKey) headers.Authorization = `Bearer ${p.apiKey}`;
      return { url: `${base}/chat/completions`, init: { method: 'POST', headers, body: JSON.stringify(body) } };
    }
    case 'anthropic':
      return {
        url: `${base}/v1/messages`,
        init: {
          method: 'POST',
          headers: {
            ...json,
            'x-api-key': p.apiKey,
            'anthropic-version': ANTHROPIC_VERSION,
            'anthropic-dangerous-direct-browser-access': 'true',
          },
          body: JSON.stringify({
            model: p.model,
            max_tokens: p.maxTokens,
            temperature: 0,
            system: p.system,
            messages: [{ role: 'user', content: p.user }],
          }),
        },
      };
    case 'gemini':
      return {
        url: `${base}/models/${encodeURIComponent(p.model)}:generateContent`,
        init: {
          method: 'POST',
          headers: { ...json, 'x-goog-api-key': p.apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: p.system }] },
            contents: [{ role: 'user', parts: [{ text: p.user }] }],
            generationConfig: { temperature: 0 },
          }),
        },
      };
    case 'ollama': {
      const headers: Record<string, string> = { ...json };
      if (p.apiKey) headers.Authorization = `Bearer ${p.apiKey}`;
      return {
        url: `${base}/api/chat`,
        init: {
          method: 'POST',
          headers,
          body: JSON.stringify({
            model: p.model,
            messages: [
              { role: 'system', content: p.system },
              { role: 'user', content: p.user },
            ],
            stream: false,
            options: { temperature: 0 },
          }),
        },
      };
    }
  }
}

type Json = Record<string, any>;

function finishReason(provider: ProviderId, data: Json): unknown {
  switch (provider) {
    case 'openai':
    case 'openai-compatible':
      return data?.choices?.[0]?.finish_reason;
    case 'anthropic':
      return data?.stop_reason;
    case 'gemini':
      return data?.candidates?.[0]?.finishReason;
    case 'ollama':
      return data?.done_reason;
  }
}

const TRUNCATED = new Set(['length', 'max_tokens', 'MAX_TOKENS']);

export function parseCompletionResponse(provider: ProviderId, data: Json): string {
  if (TRUNCATED.has(finishReason(provider, data) as string)) {
    throw new ProviderError('The response hit the model\'s output limit and was cut off; select a smaller part and try again.');
  }
  let text: unknown;
  switch (provider) {
    case 'openai':
    case 'openai-compatible': {
      const content = data?.choices?.[0]?.message?.content;
      text = Array.isArray(content) ? content.map((c: Json) => c?.text ?? '').join('') : content;
      break;
    }
    case 'anthropic':
      text = Array.isArray(data?.content)
        ? data.content
            .filter((c: Json) => c?.type === 'text')
            .map((c: Json) => c.text)
            .join('')
        : undefined;
      break;
    case 'gemini': {
      const candidate = data?.candidates?.[0];
      const parts = candidate?.content?.parts;
      if (!Array.isArray(parts)) {
        const reason = candidate?.finishReason ?? data?.promptFeedback?.blockReason;
        throw new ProviderError(reason ? `Gemini returned no text (${reason}).` : 'Gemini returned no text.');
      }
      text = parts
        .filter((part: Json) => typeof part?.text === 'string' && !part.thought)
        .map((part: Json) => part.text)
        .join('');
      break;
    }
    case 'ollama':
      text = data?.message?.content;
      break;
  }
  if (typeof text !== 'string') throw new ProviderError('Unexpected response format from the provider.');
  return text;
}

function extractErrorMessage(data: unknown): string | undefined {
  if (!data || typeof data !== 'object') return typeof data === 'string' && data ? data : undefined;
  const d = data as Json;
  if (typeof d.error === 'string') return d.error;
  if (d.error && typeof d.error.message === 'string') return d.error.message;
  if (typeof d.message === 'string') return d.message;
  if (Array.isArray(d) && d[0]?.error?.message) return d[0].error.message;
  return undefined;
}

export function describeHttpError(provider: ProviderId, status: number, data: unknown): string {
  const detail = extractErrorMessage(data);
  const suffix = detail ? ` ${detail}` : '';
  if (provider === 'ollama' && status === 403) {
    return 'Ollama rejected the request (403). Allow the extension origin, e.g. set OLLAMA_ORIGINS=chrome-extension://* and restart Ollama.';
  }
  if (status === 401 || status === 403) return `Authentication failed (${status}): check your API key.${suffix}`;
  if (status === 404) return `Not found (404): check the model name and base URL.${suffix}`;
  if (status === 429) return `Rate limited or out of quota (429).${suffix}`;
  if (status >= 500) return `Provider error (${status}).${suffix}`;
  return `Request failed (${status}).${suffix}`;
}

async function readBody(res: Response): Promise<unknown> {
  const raw = await res.text();
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

async function send(provider: ProviderId, req: HttpRequest, fetchImpl: FetchLike, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const timeoutError = () => new ProviderError(`The provider did not respond within ${Math.round(timeoutMs / 1000)}s.`);
  let res: Response;
  let data: unknown;
  try {
    try {
      res = await fetchImpl(req.url, { ...req.init, signal: controller.signal });
    } catch {
      if (controller.signal.aborted) throw timeoutError();
      const hint =
        provider === 'ollama'
          ? ' Is Ollama running, and is OLLAMA_ORIGINS set to allow chrome-extension://* ?'
          : ' Check the base URL and your network connection, then click Save in the options page to grant access.';
      throw new ProviderError(`Could not reach ${new URL(req.url).host}.${hint}`);
    }
    try {
      data = await readBody(res);
    } catch {
      if (controller.signal.aborted) throw timeoutError();
      throw new ProviderError('The connection to the provider was interrupted.');
    }
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok) throw new ProviderError(describeHttpError(provider, res.status, data), res.status);
  return data;
}

export async function requestCompletion(
  params: CompletionParams,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 60000,
): Promise<string> {
  const req = buildCompletionRequest(params);
  const data = await send(params.provider, req, fetchImpl, timeoutMs);
  if (!data || typeof data !== 'object') throw new ProviderError('The provider returned a non-JSON response.');
  return parseCompletionResponse(params.provider, data as Json);
}

/** Lists model ids for providers that expose a model listing endpoint. */
export async function listModels(
  provider: ProviderId,
  cfg: ProviderConfig,
  fetchImpl: FetchLike = fetch,
  timeoutMs = 15000,
): Promise<string[]> {
  const base = trimSlash(cfg.baseUrl);
  const headers: Record<string, string> = {};
  let url: string;
  switch (provider) {
    case 'ollama':
      url = `${base}/api/tags`;
      break;
    case 'openai':
    case 'openai-compatible':
      url = `${base}/models`;
      if (cfg.apiKey) headers.Authorization = `Bearer ${cfg.apiKey}`;
      break;
    case 'anthropic':
      url = `${base}/v1/models?limit=100`;
      headers['x-api-key'] = cfg.apiKey;
      headers['anthropic-version'] = ANTHROPIC_VERSION;
      headers['anthropic-dangerous-direct-browser-access'] = 'true';
      break;
    case 'gemini':
      url = `${base}/models?pageSize=200`;
      headers['x-goog-api-key'] = cfg.apiKey;
      break;
  }
  const data = (await send(provider, { url, init: { method: 'GET', headers } }, fetchImpl, timeoutMs)) as Json;
  let ids: unknown[] = [];
  if (provider === 'ollama') ids = (data?.models ?? []).map((m: Json) => m?.name ?? m?.model);
  else if (provider === 'gemini')
    ids = (data?.models ?? [])
      .filter((m: Json) => !m?.supportedGenerationMethods || m.supportedGenerationMethods.includes('generateContent'))
      .map((m: Json) => String(m?.name ?? '').replace(/^models\//, ''));
  else ids = (data?.data ?? []).map((m: Json) => m?.id);
  return [...new Set(ids.filter((id): id is string => typeof id === 'string' && id.length > 0))].sort();
}
