import type { FixRequestMessage, FixResult, TriggerMessage } from '../shared/types';
import { FixController } from './controller';

declare global {
  interface Window {
    __byokTextFixer?: boolean;
  }
}

// Injected on demand (activeTab); guard against double registration on repeat hotkeys.
if (!window.__byokTextFixer) {
  window.__byokTextFixer = true;
  const controller = new FixController(
    (text, mode) => chrome.runtime.sendMessage<FixRequestMessage, FixResult>({ type: 'tidy:fix', text, mode }),
    document,
  );
  chrome.runtime.onMessage.addListener((msg: TriggerMessage, sender) => {
    if (sender.id !== chrome.runtime.id || msg?.type !== 'tidy:trigger') return;
    void controller.run(msg.mode, msg.maxChars);
  });
}
