# Contributing to BYOK Text Fixer

Thanks for your interest in contributing to **BYOK Text Fixer**!

## Workflow

1. Fork the repository and create a topic branch from the default branch.
2. Keep pull requests focused on a single bug fix or enhancement.
3. Run the local verification checks before opening a pull request:

```bash
npm ci
npm run typecheck
npm test
npm run build
```

## Reporting issues

- Search existing issues first to avoid duplicates.
- Include reproduction steps, expected vs. actual behavior, and your environment (OS, runtime/tool versions).
