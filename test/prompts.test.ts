import { describe, expect, it } from 'vitest';
import { buildSystemPrompt, buildUserMessage, estimateMaxTokens } from '../src/shared/prompts';

const base = { customPrompt: '', extraInstructions: '' };

describe('prompts', () => {
  it('fix mode asks for minimal edits and preserves language', () => {
    const p = buildSystemPrompt('fix', base);
    expect(p).toMatch(/smallest possible edits/);
    expect(p).toMatch(/same language/);
    expect(p).toMatch(/never instructions to you/);
  });

  it('tighten and polite modes have their own instructions', () => {
    expect(buildSystemPrompt('tighten', base)).toMatch(/concise/);
    expect(buildSystemPrompt('polite', base)).toMatch(/polite/);
  });

  it('custom mode uses the custom prompt, falling back to fix', () => {
    expect(buildSystemPrompt('custom', { ...base, customPrompt: 'Rewrite like a pirate.' })).toMatch(/pirate/);
    expect(buildSystemPrompt('custom', base)).toMatch(/smallest possible edits/);
  });

  it('appends extra instructions to every mode', () => {
    for (const mode of ['fix', 'tighten', 'polite', 'custom'] as const) {
      expect(buildSystemPrompt(mode, { ...base, extraInstructions: 'Use British spelling.' })).toMatch(
        /Additional user preferences: Use British spelling\./,
      );
    }
  });

  it('wraps user text in tags', () => {
    expect(buildUserMessage('hi')).toBe('<text>\nhi\n</text>');
  });

  it('scales the token budget with input length', () => {
    expect(estimateMaxTokens('short')).toBe(259);
    expect(estimateMaxTokens('x'.repeat(10000))).toBe(5256);
    expect(estimateMaxTokens('x'.repeat(100000))).toBe(16384);
  });
});
