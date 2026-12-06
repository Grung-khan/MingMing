# Keyboard shortcuts (quiz, readers, keyboard cursor)

Single vocabulary lives in `public/assets/app-shortcuts.js`. The Preferences
"Keyboard shortcuts" card and every surface read the same registry, so a
displayed shortcut and the implemented one cannot drift.

## Quiz session

| Key | Action |
|---|---|
| `A` – `L` (or `1` – `9`) | Select answer choice by position |
| `Enter` | Submit the selected answer |
| `S` | Open / close session settings |
| `P` | Pause / resume the timer |
| `G`, then a number, then `Enter` | Jump to a question by its navigation-bar number |
| `←` / `→` | Previous / next question |
| `M` | Mark / unmark the current question |

The same bindings run in all three session screens (`AmbossSessionScreen`,
`UWorldSessionScreen`, `MingmingSessionScreen`) in `qbank.js`. Choice keys map
through `answerIndexForKey`, which caps at the real choice count, so banks with
more than E choices (up to L) work unchanged. `G` shows a floating hint
(`.mm-goto-hint` in `mm-ui-legacy.css`); `Esc` cancels it and a half-typed
sequence auto-clears after 3 seconds.

## Readers

`S` opens / closes the settings surface in the article reader
(`DatabaseReaderAdapter.js`), the Lexi drug viewer (`ArticleMode.js`) and quiz
sessions. The shared module dispatches `mm:open-app-settings`; each surface
subscribes with `onOpenSettings(...)` and toggles its own modal.

## Keyboard cursor

See `docs/KEYBOARD_CURSOR.md`. Its shortcuts are part of the same registry
(`KEYBOARD_CURSOR_SHORTCUTS`) and appear in the same modal.

## Rules

- Shortcuts never fire while typing in `input` / `textarea` / `select` /
  contenteditable (`isTypingTarget`).
- `Alt`-modified keys are left to the question-bank navigation handler.
- Settings modals suppress quiz shortcuts while open (except `S`, which
  closes them).
- Do not re-type key lists in UI code: import from `app-shortcuts.js`.
