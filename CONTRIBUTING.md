# Contributing to MingMing

Thanks for your interest. MingMing is a free, offline-first study companion.

## Ground rules
- The app ships **code only**. Never commit third-party content (question
  banks, libraries, flashcard decks) or copyrighted material.
- Keep changes focused: one concern per commit.
- Run `npm run gate` before submitting; all gates must pass.
- Commit author must be `GulRungKhan <gulrungkhan@mingming.app>` for
  project commits.

## Development
- `npm run dev` — Vite dev server on port 5123 (primary testing method).
- `npm run tauri:dev` — Tauri desktop dev.
- `npm run gate` — full pre-commit gate.

## Reporting issues
Open an issue with reproduction steps, OS, and app version.
