import { describe, expect, it, vi } from 'vitest';
import { fixText } from '../src/background/fix';
import { normalizeSettings } from '../src/shared/settings';

const ollama = normalizeSettings({ provider: 'ollama' });

function ollamaReply(content: string) {
  return vi.fn(async () => new Response(JSON.stringify({ message: { role: 'assistant', content } }), { status: 200 }));
}

describe('fixText', () => {
  it('calls the provider with the mode prompt and returns cleaned text', async () => {
    const fetchImpl = ollamaReply('<think>hmm</think>\nThe fox.');
    const result = await fixText(' teh fox\n', 'tighten', ollama, fetchImpl);
    expect(result).toEqual({ ok: true, text: ' The fox.\n' });
    const body = JSON.parse((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].body as string);
    expect(body.messages[0].content).toMatch(/concise/);
    expect(body.messages[1].content).toBe('<text>\n teh fox\n\n</text>');
  });

  it('reports configuration problems before calling the network', async () => {
    const fetchImpl = vi.fn();
    expect(await fixText('teh', 'fix', normalizeSettings({ provider: 'openai' }), fetchImpl)).toEqual({
      ok: false,
      error: expect.stringMatching(/API key/),
    });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('enforces maxChars', async () => {
    const res = await fixText('x'.repeat(200), 'fix', normalizeSettings({ provider: 'ollama', maxChars: 100 }), vi.fn());
    expect(res).toMatchObject({ ok: false, error: expect.stringMatching(/longer than 100/) });
  });

  it('returns provider errors as results', async () => {
    const fetchImpl = vi.fn(async () => new Response(JSON.stringify({ error: 'model "x" not found' }), { status: 404 }));
    expect(await fixText('teh', 'fix', ollama, fetchImpl)).toEqual({
      ok: false,
      error: 'Not found (404): check the model name and base URL. model "x" not found',
    });
  });

  it('short-circuits whitespace-only text', async () => {
    const fetchImpl = vi.fn();
    expect(await fixText('  ', 'fix', ollama, fetchImpl)).toEqual({ ok: true, text: '  ' });
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
