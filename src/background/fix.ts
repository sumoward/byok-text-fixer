import { cleanModelOutput } from '../shared/parse';
import { buildSystemPrompt, buildUserMessage, estimateMaxTokens } from '../shared/prompts';
import { requestCompletion, type FetchLike } from '../shared/providers';
import { validateProviderConfig } from '../shared/settings';
import type { FixResult, ModeId, Settings } from '../shared/types';

export async function fixText(text: string, mode: ModeId, settings: Settings, fetchImpl: FetchLike = fetch): Promise<FixResult> {
  if (!text.trim()) return { ok: true, text };
  if (text.length > settings.maxChars) {
    return { ok: false, error: `Text is longer than ${settings.maxChars} characters; select a smaller part.` };
  }
  const cfg = settings.providers[settings.provider];
  const problem = validateProviderConfig(settings.provider, cfg);
  if (problem) return { ok: false, error: problem };
  try {
    const raw = await requestCompletion(
      {
        provider: settings.provider,
        ...cfg,
        system: buildSystemPrompt(mode, settings),
        user: buildUserMessage(text),
        maxTokens: estimateMaxTokens(text),
      },
      fetchImpl,
      settings.timeoutMs,
    );
    return { ok: true, text: cleanModelOutput(raw, text) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
