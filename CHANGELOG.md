# Changelog

All notable changes to **BYOK Text Fixer** are documented in this file.

## [Unreleased]

### Added
- Project documentation: `docs/ARCHITECTURE.md` (with Mermaid flow diagram), `PRIVACY.md`, `CHANGELOG.md`, and a 5-page [GitHub Wiki](https://github.com/sumoward/byok-text-fixer/wiki).
- Repository discovery topics (`byok`, `chrome-extension`, `manifest-v3`, `productivity`, `typescript`).

## [0.1.0]

### Added
- Manifest V3 Chrome extension with `Alt+Shift+F` in-place text fixing across `<input>`, `<textarea>`, and `contenteditable` editors.
- Multi-provider BYOK support: OpenAI, Anthropic, Google Gemini, local Ollama, and custom OpenAI-compatible endpoints.
- Formatting-preserving word-level diffs, native `Ctrl+Z` support, and floating one-click Undo toast.
- Four modes (`Fix`, `Tighten`, `Polite`, `Custom`) with individual bindable shortcuts and custom instructions.
- Strict TypeScript typechecking, Vitest unit suite, headed Chrome E2E suite, and GitHub Actions CI (`CI`).
