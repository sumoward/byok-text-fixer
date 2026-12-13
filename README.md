# BYOK Text Fixer

[![CI](https://github.com/sumoward/byok-text-fixer/actions/workflows/ci.yml/badge.svg)](https://github.com/sumoward/byok-text-fixer/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-1f7a4c.svg)](LICENSE)
[![Wiki](https://img.shields.io/badge/Docs-Wiki-2b6777.svg)](https://github.com/sumoward/byok-text-fixer/wiki)
[![Learning Lab](https://img.shields.io/badge/Lab-sumoward.github.io-1f7a4c.svg)](https://sumoward.github.io)

A Manifest V3 Chrome extension: press **Alt+Shift+F** in any text field to fix typos, spelling, grammar and punctuation **in place**, using **your own API key** (OpenAI, Anthropic, Gemini, any OpenAI-compatible endpoint) or a **local Ollama** model. No overlays, no underlines, nothing injected into pages until you press the hotkey.

![BYOK Text Fixer fixing typos in place while preserving bold and link formatting](docs/images/demo.gif)

Inspired by the Omarchy plugin [Tidy](https://omarchyarchive.com/plugins/io-github-dries-robuxio-tidy/).

## Why BYOK Text Fixer?

| | BYOK Text Fixer | Typical cloud grammar extensions |
| --- | --- | --- |
| **Pricing** | Free & open source (MIT) — pay only your own API usage or $0 with local Ollama | Monthly subscription |
| **Page impact** | Zero DOM / content scripts injected until you press **Alt+Shift+F** | Always-on overlays, underlines, and DOM observers |
| **Privacy** | Keys stay in `chrome.storage.local`; text goes only to your chosen provider | Keystrokes sent to third-party servers continuously |
| **Rich text** | Word-level diff keeps bold, links, and mentions intact + native **Ctrl+Z** | Often strips formatting or breaks undo stack |
| **Permissions** | Only `storage`, `activeTab`, `scripting` + optional host permission for your provider | Broad `<all_urls>` read/write access |

## Features

- **One hotkey, in place.** Works in `<input>`, `<textarea>` and `contenteditable` editors (Gmail, Slack web, GitHub comments, Notion, …), including fields in open shadow roots and same-origin iframes.
- **Selection or whole field.** With a selection, only the selection is fixed. Without one, the whole field is fixed (or, in very large editors, the paragraph containing the caret).
- **Undo.** Edits go through `document.execCommand('insertText')`, so the browser's native **Ctrl+Z** works. A toast also offers a one-click **Undo** that reverts the whole fix.
- **Formatting-preserving.** Rich-text editors receive word-level edits only where the text changed, so bold, links and mentions on untouched words survive.
- **Modes.** Fix only (default), Tighten, Polite, or a Custom prompt, plus optional extra instructions for every mode (e.g. "Use British spelling"). Pick the default in the popup or options; each mode also has its own bindable shortcut.
- **BYOK, local-first.** Keys are stored in `chrome.storage.local` and sent only to the provider you configure, from the extension's service worker (never to the page).
- **Minimal permissions.** Install-time permissions are `storage`, `activeTab` and `scripting`. The content script is injected only when you press the hotkey (or click **Fix focused field** in the popup). Provider hosts are requested as optional host permissions when you click **Save**.

## Install

### Option A — Download a release (no Node.js required)

1. Download the latest `byok-text-fixer-v*.zip` from [GitHub Releases](https://github.com/sumoward/byok-text-fixer/releases) and unzip it.
2. Open `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the unzipped folder.

### Option B — Build from source

```bash
npm ci
npm run build          # outputs dist/
```

1. Open `chrome://extensions` and enable **Developer mode**.
2. Click **Load unpacked** and choose the `dist/` folder.

### Setup

1. The options page opens automatically: pick a provider, paste your API key (not needed for Ollama), set a model, and click **Save** (Chrome asks for access to the provider's host). **Test connection** runs a sample fix.
2. Focus any text field and press **Alt+Shift+F**. Change shortcuts at `chrome://extensions/shortcuts`.

## Screenshots

| Options (local Ollama or any API provider) | Toolbar popup |
| --- | --- |
| <img src="docs/images/options.png" alt="BYOK Text Fixer options page" width="460" /> | <img src="docs/images/popup.png" alt="BYOK Text Fixer popup" width="260" /> |

### Providers

| Provider | Default base URL | Default model | Key |
| --- | --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `gpt-4.1-mini` | required |
| Anthropic | `https://api.anthropic.com` | `claude-haiku-4-5` | required |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta` | `gemini-2.5-flash` | required |
| Ollama | `http://localhost:11434` | `llama3.2` | optional |
| OpenAI-compatible | `http://localhost:1234/v1` | (set one) | optional |

Use **Fetch models** in the options page to list available models. The OpenAI-compatible option works with LM Studio, llama.cpp server, vLLM, OpenRouter, Groq, Mistral and others.

**Ollama:** Ollama rejects requests from browser extensions unless their origin is allowed. Start it with:

```bash
OLLAMA_ORIGINS="chrome-extension://*" ollama serve
```

(On macOS app installs: `launchctl setenv OLLAMA_ORIGINS "chrome-extension://*"` then restart Ollama.)

## Development

```bash
npm run typecheck   # tsc --noEmit
npm test            # vitest unit tests (jsdom)
npm run build       # esbuild -> dist/
npm run watch       # rebuild on change
npm run e2e         # real-Chrome end-to-end test (see below)
```

Layout:

- `src/shared/` – settings, prompts, provider clients (`providers.ts`), response cleanup (`parse.ts`), word diff (`diff.ts`).
- `src/background/` – service worker: commands, on-demand injection, provider calls.
- `src/content/` – focus/target detection, contenteditable text mapping, in-place replacement, undo, toast.
- `src/options/`, `src/popup/` – UI.
- `static/` – manifest, icons, CSS.

### End-to-end test

`e2e/run.mjs` loads `dist/` into a headed Chrome, points it at a mock OpenAI-compatible server, presses the real **Alt+Shift+F** with `xdotool`, and checks textarea/input/contenteditable fixes, selection mode, native Ctrl+Z, the toast Undo, formatting preservation and error toasts. It needs an X display, `xdotool`, and a Chrome that allows `--load-extension` (Chrome for Testing or Chromium; branded Chrome 137+ does not):

```bash
CHROME_PATH=/path/to/chrome-for-testing npm run e2e
```

## Notes and limits

- Chrome does not allow extensions on `chrome://` pages, the Chrome Web Store, or the built-in PDF viewer; the toolbar badge shows `!` there.
- Cross-origin iframes are not reached (they would need broad host permissions).
- In rich-text editors native Ctrl+Z steps back one corrected word at a time; the toast **Undo** reverts the whole fix at once.
- Text is limited to 8,000 characters per fix by default (configurable).

## Documentation

- **[GitHub Wiki](https://github.com/sumoward/byok-text-fixer/wiki)** — Setup, Ollama CORS guide, architecture, and FAQ
- **[Architecture](docs/ARCHITECTURE.md)** — On-demand injection & multi-provider Mermaid flow diagram
- **[Privacy Policy](PRIVACY.md)** — BYOK key isolation and minimal permissions summary
- **[Changelog](CHANGELOG.md)** — Version history and documentation updates

## License

MIT
