import { describe, expect, it, vi } from 'vitest';
import {
  ProviderError,
  buildCompletionRequest,
  describeHttpError,
  listModels,
  parseCompletionResponse,
  requestCompletion,
  type CompletionParams,
} from '../src/shared/providers';
import { PROVIDER_DEFAULTS } from '../src/shared/settings';
import type { ProviderId } from '../src/shared/types';

function params(provider: ProviderId, over: Partial<CompletionParams> = {}): CompletionParams {
  return { provider, ...PROVIDER_DEFAULTS[provider], apiKey: 'KEY', system: 'SYS', user: 'USER', maxTokens: 500, ...over };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('buildCompletionRequest', () => {
  it('builds an OpenAI chat completions request', () => {
    const { url, init } = buildCompletionRequest(params('openai', { model: 'gpt-4.1-mini' }));
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init.method).toBe('POST');
    expect(init.headers.Authorization).toBe('Bearer KEY');
    const body = JSON.parse(init.body!);
    expect(body).toMatchObject({
      model: 'gpt-4.1-mini',
      temperature: 0,
      stream: false,
      messages: [
        { role: 'system', content: 'SYS' },
        { role: 'user', content: 'USER' },
      ],
    });
  });

  it('omits temperature for OpenAI reasoning models', () => {
    for (const model of ['o3-mini', 'o4-mini', 'gpt-5-mini']) {
      const body = JSON.parse(buildCompletionRequest(params('openai', { model })).init.body!);
      expect(body).not.toHaveProperty('temperature');
    }
  });

  it('builds an OpenAI-compatible request without auth when no key is set and trims slashes', () => {
    const { url, init } = buildCompletionRequest(
      params('openai-compatible', { apiKey: '', baseUrl: 'http://localhost:1234/v1/', model: 'qwen' }),
    );
    expect(url).toBe('http://localhost:1234/v1/chat/completions');
    expect(init.headers).not.toHaveProperty('Authorization');
  });

  it('builds an Anthropic messages request with browser-access header', () => {
    const { url, init } = buildCompletionRequest(params('anthropic', { model: 'claude-haiku-4-5' }));
    expect(url).toBe('https://api.anthropic.com/v1/messages');
    expect(init.headers).toMatchObject({
      'x-api-key': 'KEY',
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true',
    });
    expect(JSON.parse(init.body!)).toEqual({
      model: 'claude-haiku-4-5',
      max_tokens: 500,
      temperature: 0,
      system: 'SYS',
      messages: [{ role: 'user', content: 'USER' }],
    });
  });

  it('builds a Gemini generateContent request with the key in a header, not the URL', () => {
    const { url, init } = buildCompletionRequest(params('gemini', { model: 'gemini-2.5-flash' }));
    expect(url).toBe('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent');
    expect(url).not.toContain('KEY');
    expect(init.headers['x-goog-api-key']).toBe('KEY');
    expect(JSON.parse(init.body!)).toEqual({
      systemInstruction: { parts: [{ text: 'SYS' }] },
      contents: [{ role: 'user', parts: [{ text: 'USER' }] }],
      generationConfig: { temperature: 0 },
    });
  });

  it('builds an Ollama /api/chat request', () => {
    const { url, init } = buildCompletionRequest(params('ollama', { apiKey: '', model: 'llama3.2' }));
    expect(url).toBe('http://localhost:11434/api/chat');
    expect(init.headers).not.toHaveProperty('Authorization');
    expect(JSON.parse(init.body!)).toMatchObject({ model: 'llama3.2', stream: false, options: { temperature: 0 } });
  });
});

describe('parseCompletionResponse', () => {
  it('parses OpenAI responses (string and content-part arrays)', () => {
    expect(parseCompletionResponse('openai', { choices: [{ message: { content: 'hi' } }] })).toBe('hi');
    expect(
      parseCompletionResponse('openai-compatible', {
        choices: [{ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }],
      }),
    ).toBe('ab');
  });

  it('parses Anthropic responses, ignoring non-text blocks', () => {
    expect(
      parseCompletionResponse('anthropic', {
        content: [
          { type: 'thinking', thinking: '...' },
          { type: 'text', text: 'Hello' },
          { type: 'text', text: ' world' },
        ],
      }),
    ).toBe('Hello world');
  });

  it('parses Gemini responses and skips thought parts', () => {
    expect(
      parseCompletionResponse('gemini', {
        candidates: [{ content: { parts: [{ text: 'plan', thought: true }, { text: 'Fixed.' }] } }],
      }),
    ).toBe('Fixed.');
  });

  it('reports Gemini safety blocks', () => {
    expect(() => parseCompletionResponse('gemini', { candidates: [{ finishReason: 'SAFETY' }] })).toThrow(/SAFETY/);
    expect(() => parseCompletionResponse('gemini', { promptFeedback: { blockReason: 'OTHER' } })).toThrow(/OTHER/);
  });

  it('parses Ollama responses', () => {
    expect(parseCompletionResponse('ollama', { message: { role: 'assistant', content: 'ok' } })).toBe('ok');
  });

  it('rejects responses truncated by the output limit', () => {
    const cases: Array<[ProviderId, Record<string, unknown>]> = [
      ['openai', { choices: [{ message: { content: 'The qu' }, finish_reason: 'length' }] }],
      ['anthropic', { content: [{ type: 'text', text: 'The qu' }], stop_reason: 'max_tokens' }],
      ['gemini', { candidates: [{ content: { parts: [{ text: 'The qu' }] }, finishReason: 'MAX_TOKENS' }] }],
      ['ollama', { message: { content: 'The qu' }, done_reason: 'length' }],
    ];
    for (const [provider, data] of cases) {
      expect(() => parseCompletionResponse(provider, data)).toThrow(/cut off/);
    }
    expect(parseCompletionResponse('openai', { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] })).toBe('ok');
  });

  it('throws on unexpected shapes', () => {
    expect(() => parseCompletionResponse('openai', { foo: 1 })).toThrow(ProviderError);
    expect(() => parseCompletionResponse('ollama', {})).toThrow(/Unexpected/);
  });
});

describe('requestCompletion', () => {
  it('sends the request and returns parsed text', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ choices: [{ message: { content: 'Fixed text' } }] }));
    await expect(requestCompletion(params('openai'), fetchImpl)).resolves.toBe('Fixed text');
    expect(fetchImpl).toHaveBeenCalledOnce();
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.openai.com/v1/chat/completions');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it('maps HTTP errors to friendly messages including provider detail', async () => {
    const fetchImpl = async () => jsonResponse({ error: { message: 'Incorrect API key provided' } }, 401);
    await expect(requestCompletion(params('openai'), fetchImpl)).rejects.toThrow(
      'Authentication failed (401): check your API key. Incorrect API key provided',
    );
  });

  it('explains Ollama CORS 403s', async () => {
    const fetchImpl = async () => new Response('', { status: 403 });
    await expect(requestCompletion(params('ollama'), fetchImpl)).rejects.toThrow(/OLLAMA_ORIGINS/);
  });

  it('explains network failures', async () => {
    const fetchImpl = async () => {
      throw new TypeError('Failed to fetch');
    };
    await expect(requestCompletion(params('ollama'), fetchImpl)).rejects.toThrow(/Could not reach localhost:11434/);
    await expect(requestCompletion(params('anthropic'), fetchImpl)).rejects.toThrow(/api\.anthropic\.com/);
  });

  it('times out', async () => {
    const fetchImpl = (_url: string, init: RequestInit) =>
      new Promise<Response>((_, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
    await expect(requestCompletion(params('openai'), fetchImpl, 20)).rejects.toThrow(/did not respond/);
  });

  it('times out while the body is still streaming', async () => {
    const fetchImpl = async (_url: string, init: RequestInit) => {
      const body = new ReadableStream({
        start(ctrl) {
          init.signal!.addEventListener('abort', () => ctrl.error(new DOMException('aborted', 'AbortError')));
        },
      });
      return new Response(body, { status: 200 });
    };
    await expect(requestCompletion(params('openai'), fetchImpl, 20)).rejects.toThrow(/did not respond/);
  });

  it('rejects non-JSON success bodies', async () => {
    const fetchImpl = async () => new Response('<html>proxy</html>', { status: 200 });
    await expect(requestCompletion(params('openai-compatible'), fetchImpl)).rejects.toThrow(/non-JSON/);
  });
});

describe('describeHttpError', () => {
  it('covers common statuses', () => {
    expect(describeHttpError('gemini', 404, { error: { message: 'model x not found' } })).toBe(
      'Not found (404): check the model name and base URL. model x not found',
    );
    expect(describeHttpError('openai', 429, {})).toMatch(/Rate limited/);
    expect(describeHttpError('anthropic', 529, { type: 'error', error: { message: 'Overloaded' } })).toBe(
      'Provider error (529). Overloaded',
    );
    expect(describeHttpError('ollama', 400, { error: 'model "x" not found, try pulling it first' })).toMatch(/pulling/);
  });
});

describe('listModels', () => {
  it('lists Ollama tags', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ models: [{ name: 'llama3.2:latest' }, { name: 'qwen3:4b' }] }));
    await expect(listModels('ollama', PROVIDER_DEFAULTS.ollama, fetchImpl)).resolves.toEqual(['llama3.2:latest', 'qwen3:4b']);
    expect((fetchImpl.mock.calls[0] as unknown as [string])[0]).toBe('http://localhost:11434/api/tags');
  });

  it('lists OpenAI-style models with auth', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({ data: [{ id: 'b' }, { id: 'a' }, { id: 'a' }] }));
    await expect(listModels('openai', { ...PROVIDER_DEFAULTS.openai, apiKey: 'K' }, fetchImpl)).resolves.toEqual(['a', 'b']);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer K');
  });

  it('lists Gemini models that support generateContent', async () => {
    const fetchImpl = async () =>
      jsonResponse({
        models: [
          { name: 'models/gemini-2.5-flash', supportedGenerationMethods: ['generateContent'] },
          { name: 'models/text-embedding-004', supportedGenerationMethods: ['embedContent'] },
        ],
      });
    await expect(listModels('gemini', { ...PROVIDER_DEFAULTS.gemini, apiKey: 'K' }, fetchImpl)).resolves.toEqual([
      'gemini-2.5-flash',
    ]);
  });
});
