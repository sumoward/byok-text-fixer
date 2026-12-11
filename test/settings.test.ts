import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, normalizeSettings, originPattern, validateProviderConfig } from '../src/shared/settings';

describe('normalizeSettings', () => {
  it('returns defaults for missing or invalid data', () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings('junk')).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings({ provider: 'nope', defaultMode: 'loud' })).toEqual(DEFAULT_SETTINGS);
  });

  it('merges partial provider config and trims values', () => {
    const s = normalizeSettings({
      provider: 'ollama',
      providers: { ollama: { model: ' qwen3:4b ', baseUrl: 'http://127.0.0.1:11434/' }, openai: { apiKey: ' sk-1 ' } },
    });
    expect(s.provider).toBe('ollama');
    expect(s.providers.ollama).toEqual({ apiKey: '', model: 'qwen3:4b', baseUrl: 'http://127.0.0.1:11434' });
    expect(s.providers.openai.apiKey).toBe('sk-1');
    expect(s.providers.openai.model).toBe(DEFAULT_SETTINGS.providers.openai.model);
  });

  it('clamps numeric settings', () => {
    expect(normalizeSettings({ maxChars: 5, timeoutMs: 'abc' })).toMatchObject({ maxChars: 100, timeoutMs: 60000 });
    expect(normalizeSettings({ maxChars: 1e9, timeoutMs: 1e9 })).toMatchObject({ maxChars: 100000, timeoutMs: 600000 });
  });
});

describe('validateProviderConfig', () => {
  it('requires keys for hosted providers only', () => {
    expect(validateProviderConfig('openai', { ...DEFAULT_SETTINGS.providers.openai })).toMatch(/API key/);
    expect(validateProviderConfig('ollama', { ...DEFAULT_SETTINGS.providers.ollama })).toBeNull();
  });

  it('requires a model and a valid URL', () => {
    expect(validateProviderConfig('openai-compatible', { apiKey: '', model: '', baseUrl: 'http://x' })).toMatch(/model/);
    expect(validateProviderConfig('ollama', { apiKey: '', model: 'm', baseUrl: 'file:///etc' })).toMatch(/not a valid/);
    expect(validateProviderConfig('ollama', { apiKey: '', model: 'm', baseUrl: 'nope' })).toMatch(/not a valid/);
  });
});

describe('originPattern', () => {
  it('builds host permission patterns (ports are not part of match patterns)', () => {
    expect(originPattern('http://localhost:11434')).toBe('http://localhost/*');
    expect(originPattern('https://api.openai.com/v1')).toBe('https://api.openai.com/*');
    expect(originPattern('ftp://x')).toBeNull();
    expect(originPattern('bad')).toBeNull();
  });
});
