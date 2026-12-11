import { fixText } from '../background/fix';
import { MODE_LABELS } from '../shared/prompts';
import { listModels } from '../shared/providers';
import {
  KEY_REQUIRED,
  MODE_IDS,
  PROVIDER_IDS,
  PROVIDER_LABELS,
  loadSettings,
  normalizeSettings,
  originPattern,
  saveSettings,
} from '../shared/settings';
import type { ModeId, ProviderId, Settings } from '../shared/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const providerSel = $<HTMLSelectElement>('provider');
const apiKey = $<HTMLInputElement>('apiKey');
const model = $<HTMLInputElement>('model');
const baseUrl = $<HTMLInputElement>('baseUrl');
const status = $<HTMLSpanElement>('status');

const HINTS: Record<ProviderId, string> = {
  openai: 'Default: https://api.openai.com/v1',
  anthropic: 'Default: https://api.anthropic.com',
  gemini: 'Default: https://generativelanguage.googleapis.com/v1beta',
  ollama: 'Start Ollama with OLLAMA_ORIGINS=chrome-extension://* so it accepts requests from the extension.',
  'openai-compatible': 'Any /chat/completions API: LM Studio, llama.cpp, vLLM, OpenRouter, Groq, Mistral, …',
};

let settings: Settings;

function setStatus(text: string, tone: 'ok' | 'error' | '' = '') {
  status.textContent = text;
  status.className = tone;
}

function fillSelect<T extends string>(sel: HTMLSelectElement, ids: T[], labels: Record<T, string>) {
  sel.replaceChildren(...ids.map((id) => new Option(labels[id], id)));
}

/** Copies the visible provider fields into `settings`. */
function captureProvider(id: ProviderId) {
  settings.providers[id] = { apiKey: apiKey.value.trim(), model: model.value.trim(), baseUrl: baseUrl.value.trim() };
}

function showProvider(id: ProviderId) {
  const cfg = settings.providers[id];
  apiKey.value = cfg.apiKey;
  model.value = cfg.model;
  baseUrl.value = cfg.baseUrl;
  apiKey.placeholder = KEY_REQUIRED[id] ? 'Required' : 'Optional';
  $('base-hint').textContent = HINTS[id];
  $<HTMLDataListElement>('models').replaceChildren();
}

function readForm(): Settings {
  captureProvider(providerSel.value as ProviderId);
  return normalizeSettings({
    ...settings,
    provider: providerSel.value,
    defaultMode: $<HTMLSelectElement>('defaultMode').value,
    customPrompt: $<HTMLTextAreaElement>('customPrompt').value,
    extraInstructions: $<HTMLTextAreaElement>('extraInstructions').value,
    maxChars: Number($<HTMLInputElement>('maxChars').value),
    timeoutMs: Number($<HTMLInputElement>('timeoutSec').value) * 1000,
  });
}

/** Must run synchronously inside a click handler to keep the user gesture. */
function requestOriginAccess(url: string): Promise<boolean> {
  const pattern = originPattern(url);
  if (!pattern) return Promise.resolve(false);
  return chrome.permissions.request({ origins: [pattern] }).catch(() => false);
}

async function init() {
  settings = await loadSettings();
  fillSelect(providerSel, PROVIDER_IDS, PROVIDER_LABELS);
  fillSelect($<HTMLSelectElement>('defaultMode'), MODE_IDS, MODE_LABELS as Record<ModeId, string>);
  providerSel.value = settings.provider;
  $<HTMLSelectElement>('defaultMode').value = settings.defaultMode;
  $<HTMLTextAreaElement>('customPrompt').value = settings.customPrompt;
  $<HTMLTextAreaElement>('extraInstructions').value = settings.extraInstructions;
  $<HTMLInputElement>('maxChars').value = String(settings.maxChars);
  $<HTMLInputElement>('timeoutSec').value = String(Math.round(settings.timeoutMs / 1000));
  showProvider(settings.provider);

  const command = (await chrome.commands.getAll()).find((c) => c.name === 'fix-text');
  $('shortcut').textContent = command?.shortcut || 'not set';

  let current = settings.provider;
  providerSel.addEventListener('change', () => {
    captureProvider(current);
    current = providerSel.value as ProviderId;
    showProvider(current);
  });

  $('shortcuts-link').addEventListener('click', (e) => {
    e.preventDefault();
    void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
  });

  $('form').addEventListener('submit', (e) => {
    e.preventDefault();
    const next = readForm();
    const access = requestOriginAccess(next.providers[next.provider].baseUrl);
    void (async () => {
      settings = next;
      await saveSettings(next);
      const granted = await access;
      setStatus(
        granted ? 'Saved.' : 'Saved, but access to the provider URL was not granted; requests may fail.',
        granted ? 'ok' : 'error',
      );
    })();
  });

  $('test').addEventListener('click', () => {
    const next = readForm();
    const access = requestOriginAccess(next.providers[next.provider].baseUrl);
    void (async () => {
      await access;
      setStatus('Testing…');
      const sample = 'teh quick brown fox jump over the lazy dog';
      const result = await fixText(sample, 'fix', next);
      if (result.ok) setStatus(`Works: "${result.text}"`, 'ok');
      else setStatus(result.error, 'error');
    })();
  });

  $('fetch-models').addEventListener('click', () => {
    const next = readForm();
    const cfg = next.providers[next.provider];
    const access = requestOriginAccess(cfg.baseUrl);
    void (async () => {
      await access;
      setStatus('Fetching models…');
      try {
        const ids = await listModels(next.provider, cfg);
        $<HTMLDataListElement>('models').replaceChildren(...ids.map((id) => new Option(id, id)));
        setStatus(ids.length ? `${ids.length} models found; pick one in the Model field.` : 'No models found.', 'ok');
      } catch (err) {
        setStatus(err instanceof Error ? err.message : String(err), 'error');
      }
    })();
  });
}

void init();
