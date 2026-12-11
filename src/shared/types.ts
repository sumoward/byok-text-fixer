export type ProviderId = 'openai' | 'anthropic' | 'gemini' | 'ollama' | 'openai-compatible';
export type ModeId = 'fix' | 'tighten' | 'polite' | 'custom';

export interface ProviderConfig {
  apiKey: string;
  model: string;
  baseUrl: string;
}

export interface Settings {
  provider: ProviderId;
  providers: Record<ProviderId, ProviderConfig>;
  defaultMode: ModeId;
  /** System prompt used by the "custom" mode. */
  customPrompt: string;
  /** Extra instructions appended to every mode (e.g. "Use British spelling"). */
  extraInstructions: string;
  maxChars: number;
  timeoutMs: number;
}

export interface FixRequestMessage {
  type: 'tidy:fix';
  text: string;
  mode: ModeId;
}

export interface TriggerMessage {
  type: 'tidy:trigger';
  mode: ModeId;
  maxChars: number;
}

export type FixResult = { ok: true; text: string } | { ok: false; error: string };
