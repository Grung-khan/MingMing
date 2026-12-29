# Contributing to MingMing

Thanks for your interest in improving MingMing. The project is licensed under
the [GNU AGPL v3.0](LICENSE); by contributing you agree that your changes are
released under the same license.

## Ground rules

- The app ships **code only**. Never commit third-party content (question
  banks, libraries, flashcard decks) or copyrighted material.
- See the [README Disclaimer](README.md#disclaimer): this project distributes no
  databases or content, and responsibility for user-supplied resources rests solely with the user.
- Keep changes focused: one concern per commit.
- Run `npm run gate` before submitting; all gates must pass.
- Keep your own authorship. Commits made by the maintainer's automation or
  assistant use the project identity
  `GulRungKhan <gulrungkhan@mingming.app>`; that is not a rule for human
  contributors. If a maintainer co-writes your work, credit them with a
  `Co-authored-by:` trailer instead of replacing you as the author.

## Before you start

- Read the [README](README.md) for build requirements and the dev commands.
- For user-facing questions (installing, importing databases, using the app),
  use the [Releases page](https://github.com/Grung-khan/MingMing/releases) or the
  [Telegram community](https://t.me/mingming_khan) instead of the issue tracker.
  Database schema docs for building resource packages live in [`schema/`](schema/).
- Never commit content databases, signing keys or API keys. `public/local-databases/`
  is gitignored on purpose.

## Development setup

```bash
npm install
npm run dev        # web/PWA-mode dev server at http://localhost:5123
npm run tauri:dev  # desktop app with devtools
```

The renderer lives in `public/assets/`, the native backend in `src-tauri/`, and
shared Rust logic used by the browser database worker in `wasm/`. Internal
architecture notes are in `docs/`.

## Before opening a pull request

Run the full gate:

```bash
npm run gate
```

It checks syntax, export/import/mapDeps integrity, Tauri runtime tripwires and
the unit tests. A PR that fails the gate will not be merged.

For UI changes, include a screenshot or short recording and say which surface
you tested (article reader, a drug reference, a quiz screen, Preferences, ...). For
question-bank changes, mention the bank/platform you tested with.

## Pull requests

- Keep one concern per PR.
- Describe the problem, the fix and how you verified it.
- Link the issue it closes, if any.
- Do not bump the version or edit `CHANGELOG.md` for a normal PR; releases are
  cut by maintainers.
