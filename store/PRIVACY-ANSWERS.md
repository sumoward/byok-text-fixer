# Chrome Web Store Privacy Practices — BYOK Text Fixer

## Single Purpose Statement
Fix typos, grammar, and tone in place inside the user's currently focused browser text field when explicitly triggered by a keyboard shortcut or popup button, using the user's own LLM API key or local Ollama server.

## Permission Justifications
- **`storage`**: Stores the user's selected provider, model, custom prompt, mode preference, and API key locally in `chrome.storage.local`.
- **`activeTab`**: Grants temporary access to the active tab only when the user invokes the extension via hotkey or toolbar popup so it can read and replace text in the focused field.
- **`scripting`**: Injects the content script on demand into the active tab to read the focused text field/selection and apply the minimal diff in place.
- **Optional host permissions (`https://*/*`, `http://*/*`)**: Requested only when the user saves a provider endpoint (e.g., OpenAI, Anthropic, Gemini, custom OpenAI-compatible URL, or local `http://127.0.0.1:11434` Ollama) so the background service worker can call that endpoint directly.

## Remote Code
No. All extension JavaScript is bundled locally in the submitted package.

## Data Usage Disclosures
- **User data collected by the developer**: None. No developer-operated backend, analytics, telemetry, or crash reporting exists.
- **Text transmission**: Only the text in the active field/selection when the user explicitly triggers a fix, sent directly from the user's browser to the AI provider endpoint configured by the user.
- **Privacy Policy URL**: https://github.com/sumoward/byok-text-fixer/blob/master/PRIVACY.md
