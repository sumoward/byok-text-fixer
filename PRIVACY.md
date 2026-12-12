# Privacy Policy — BYOK Text Fixer

BYOK Text Fixer is **Bring-Your-Own-Key and local-first**: no developer-operated relay servers, no telemetry, no analytics, and no background page scraping.

## How Your Data & API Keys Are Handled

- **API keys & settings:** Stored locally in `chrome.storage.local` on your browser profile. Keys are read only by the extension's background service worker and are never exposed to web page scripts.
- **Text you fix:** Text is read from the active field **only** when you explicitly press the hotkey (e.g. `Alt+Shift+F`) or click **Fix focused field** in the popup. It is sent directly from the service worker to the provider endpoint you configured (OpenAI, Anthropic, Google Gemini, an OpenAI-compatible server, or local Ollama).
- **Permissions:** Install-time permissions are minimal (`storage`, `activeTab`, `scripting`). Provider host permissions are requested optionally only for the endpoint you save.
- **Zero tracking:** No third-party analytics, ads, or accounts exist.
