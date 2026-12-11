import { MODE_LABELS } from '../shared/prompts';
import { MODE_IDS, PROVIDER_LABELS, loadSettings, saveSettings, validateProviderConfig } from '../shared/settings';
import type { ModeId } from '../shared/types';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

async function init() {
  const settings = await loadSettings();
  const modeSel = $<HTMLSelectElement>('mode');
  modeSel.replaceChildren(...MODE_IDS.map((id) => new Option(MODE_LABELS[id], id)));
  modeSel.value = settings.defaultMode;
  modeSel.addEventListener('change', () => {
    settings.defaultMode = modeSel.value as ModeId;
    void saveSettings(settings);
  });

  const cfg = settings.providers[settings.provider];
  $('provider').textContent = `${PROVIDER_LABELS[settings.provider]} · ${cfg.model || 'no model'}`;
  const problem = validateProviderConfig(settings.provider, cfg);
  if (problem) {
    $('warning').textContent = problem;
    $('warning').hidden = false;
  }

  const command = (await chrome.commands.getAll()).find((c) => c.name === 'fix-text');
  $('shortcut').textContent = command?.shortcut || 'Shortcut not set';

  $('fix').addEventListener('click', () => {
    void chrome.runtime.sendMessage({ type: 'tidy:trigger-active', mode: modeSel.value });
    // Closing the popup hands focus back to the page's field.
    window.close();
  });
  $('options').addEventListener('click', () => void chrome.runtime.openOptionsPage());
}

void init();
