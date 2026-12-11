import { loadSettings } from '../shared/settings';
import type { FixRequestMessage, FixResult, ModeId, TriggerMessage } from '../shared/types';
import { fixText } from './fix';

const COMMAND_MODES: Record<string, ModeId | 'default'> = {
  'fix-text': 'default',
  'mode-fix': 'fix',
  'mode-tighten': 'tighten',
  'mode-polite': 'polite',
  'mode-custom': 'custom',
};

async function flashBadge(text: string, color: string) {
  await chrome.action.setBadgeBackgroundColor({ color });
  await chrome.action.setBadgeText({ text });
  setTimeout(() => void chrome.action.setBadgeText({ text: '' }), 3000);
}

/** Injects the content script into the active tab and asks it to fix the focused field. */
export async function triggerFix(tabId: number, mode: ModeId | 'default'): Promise<void> {
  const settings = await loadSettings();
  const resolved = mode === 'default' ? settings.defaultMode : mode;
  try {
    await chrome.scripting.executeScript({ target: { tabId }, files: ['content.js'] });
    await chrome.tabs.sendMessage<TriggerMessage>(tabId, { type: 'tidy:trigger', mode: resolved, maxChars: settings.maxChars });
  } catch (err) {
    // chrome://, the Web Store and PDF viewers cannot be scripted.
    console.warn('BYOK Text Fixer: cannot run on this page', err);
    await flashBadge('!', '#b3261e');
  }
}

chrome.commands.onCommand.addListener((command, tab) => {
  const mode = COMMAND_MODES[command];
  if (!mode) return;
  void (async () => {
    const tabId = tab?.id ?? (await chrome.tabs.query({ active: true, currentWindow: true }))[0]?.id;
    if (tabId !== undefined) await triggerFix(tabId, mode);
  })();
});

chrome.runtime.onMessage.addListener((msg: FixRequestMessage | { type: 'tidy:trigger-active'; mode: ModeId | 'default' }, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return;
  if (msg?.type === 'tidy:fix') {
    void loadSettings()
      .then((settings) => fixText(msg.text, msg.mode, settings))
      .then(sendResponse, (err: unknown) => sendResponse({ ok: false, error: String(err) } satisfies FixResult));
    return true;
  }
  if (msg?.type === 'tidy:trigger-active') {
    void chrome.tabs.query({ active: true, currentWindow: true }).then(async ([tab]) => {
      if (tab?.id !== undefined) await triggerFix(tab.id, msg.mode);
      sendResponse({ ok: true });
    });
    return true;
  }
  return;
});

chrome.runtime.onInstalled.addListener((details) => {
  if (details.reason === 'install') void chrome.runtime.openOptionsPage();
});
