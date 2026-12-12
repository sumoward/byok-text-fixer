# Architecture — BYOK Text Fixer

BYOK Text Fixer is a TypeScript Manifest V3 Chrome extension engineered around **on-demand injection** (`activeTab` + `scripting`) and a service-worker boundary that keeps user API keys completely isolated from web pages.

## Request & In-Place Replacement Flow

```mermaid
flowchart TD
    KEY["Alt+Shift+F (or Popup Fix button)"] --> BG["src/background/index.ts (MV3 Service Worker)"]
    BG -->|On-demand chrome.scripting| CONTENT["src/content/ (target.ts -> textmap.ts -> controller.ts)"]
    CONTENT -->|Selection or field/paragraph| BG
    BG --> FIX["src/background/fix.ts + src/shared/prompts.ts"]
    FIX --> PROV["src/shared/providers.ts (OpenAI / Anthropic / Gemini / Ollama / OpenAI-Compatible)"]
    PROV -->|Cleaned text via parse.ts| BG
    BG -->|Word-level diff via diff.ts| CONTENT
    CONTENT -->|execCommand insertText + Undo Toast| PAGE["Focused Input / Textarea / Contenteditable"]
```

## Module Layout

| Path | Responsibility |
| --- | --- |
| `src/background/index.ts`, `fix.ts` | MV3 service worker: shortcut routing, on-demand content injection, and provider API calls |
| `src/content/` (`controller`, `replace`, `target`, `textmap`, `toast`) | Active-element & shadow-DOM/same-origin iframe targeting, rich-text mapping, word-level replacement, and one-click Undo toast |
| `src/shared/` (`providers`, `prompts`, `parse`, `diff`, `settings`, `types`) | Multi-provider clients, mode prompts (`Fix`, `Tighten`, `Polite`, `Custom`), response parsing, word diffs, and local storage helpers |
| `src/options/`, `src/popup/` | Provider/model configuration UI and quick mode switcher |
| `static/` | MV3 `manifest.json`, icons, and shared CSS |
| `test/` & `e2e/run.mjs` | 10 Vitest unit suites (jsdom) + headed real-Chrome Playwright/`xdotool` E2E test |
