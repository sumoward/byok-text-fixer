import type { ModeId, ProviderConfig, ProviderId, Settings } from './types';

export const PROVIDER_IDS: ProviderId[] = ['openai', 'anthropic', 'gemini', 'ollama', 'openai-compatible'];
export const MODE_IDS: ModeId[] = ['fix', 'tighten', 'polite', 'custom'];

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  openai: 'OpenAI',
  anthropic: 'Anthropic (Claude)',
  gemini: 'Google Gemini',
  ollama: 'Ollama (local)',
  'openai-compatible': 'OpenAI-compatible endpoint',
};

export const PROVIDER_DEFAULTS: Record<ProviderId, ProviderConfig> = {
  openai: { apiKey: '', model: 'gpt-4.1-mini', baseUrl: 'https://api.openai.com/v1' },
  anthropic: { apiKey: '', model: 'claude-haiku-4-5', baseUrl: 'https://api.anthropic.com' },
  gemini: { apiKey: '', model: 'gemini-2.5-flash', baseUrl: 'https://generativelanguage.googleapis.com/v1beta' },
  ollama: { apiKey: '', model: 'llama3.2', baseUrl: 'http://localhost:11434' },
  'openai-compatible': { apiKey: '', model: '', baseUrl: 'http://localhost:1234/v1' },
};

/** Providers that cannot work without an API key. */
export const KEY_REQUIRED: Record<ProviderId, boolean> = {
  openai: true,
  anthropic: true,
  gemini: true,
  ollama: false,
  'openai-compatible': false,
};

export const DEFAULT_SETTINGS: Settings = {
  provider: 'openai',
  providers: structuredClone(PROVIDER_DEFAULTS),
  defaultMode: 'fix',
  customPrompt: '',
  extraInstructions: '',
  maxChars: 8000,
  timeoutMs: 60000,
};

const STORAGE_KEY = 'settings';

function str(value: unknown, fallback: string): string {
  return typeof value === 'string' ? value : fallback;
}

function num(value: unknown, fallback: number, min: number, max: number): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

/** Merges possibly partial/corrupt stored data with defaults. */
export function normalizeSettings(raw: unknown): Settings {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const rawProviders = (input.providers && typeof input.providers === 'object' ? input.providers : {}) as Record<
    string,
    Record<string, unknown> | undefined
  >;
  const providers = {} as Record<ProviderId, ProviderConfig>;
  for (const id of PROVIDER_IDS) {
    const d = PROVIDER_DEFAULTS[id];
    const p = rawProviders[id] ?? {};
    providers[id] = {
      apiKey: str(p.apiKey, d.apiKey).trim(),
      model: str(p.model, d.model).trim(),
      baseUrl: str(p.baseUrl, d.baseUrl).trim().replace(/\/+$/, ''),
    };
  }
  return {
    provider: PROVIDER_IDS.includes(input.provider as ProviderId) ? (input.provider as ProviderId) : DEFAULT_SETTINGS.provider,
    providers,
    defaultMode: MODE_IDS.includes(input.defaultMode as ModeId) ? (input.defaultMode as ModeId) : DEFAULT_SETTINGS.defaultMode,
    customPrompt: str(input.customPrompt, DEFAULT_SETTINGS.customPrompt),
    extraInstructions: str(input.extraInstructions, DEFAULT_SETTINGS.extraInstructions),
    maxChars: num(input.maxChars, DEFAULT_SETTINGS.maxChars, 100, 100000),
    timeoutMs: num(input.timeoutMs, DEFAULT_SETTINGS.timeoutMs, 5000, 600000),
  };
}

export async function loadSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  return normalizeSettings(stored[STORAGE_KEY]);
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEY]: normalizeSettings(settings) });
}

/** Returns a user-facing problem with the active provider config, or null if usable. */
export function validateProviderConfig(provider: ProviderId, cfg: ProviderConfig): string | null {
  if (KEY_REQUIRED[provider] && !cfg.apiKey) return `Add your ${PROVIDER_LABELS[provider]} API key in the extension options.`;
  if (!cfg.model) return `Set a model for ${PROVIDER_LABELS[provider]} in the extension options.`;
  if (!cfg.baseUrl) return `Set a base URL for ${PROVIDER_LABELS[provider]} in the extension options.`;
  try {
    const url = new URL(cfg.baseUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('bad protocol');
  } catch {
    return `The base URL "${cfg.baseUrl}" is not a valid http(s) URL.`;
  }
  return null;
}

/** Origin match pattern used for optional host permission requests. */
export function originPattern(baseUrl: string): string | null {
  try {
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    return `${url.protocol}//${url.hostname}/*`;
  } catch {
    return null;
  }
}
