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
| `Q` | Leave the session view (same as the bottom-bar Home button; the session stays saved) |

The same bindings run in all three session screens (`AmbossSessionScreen`,
`UWorldSessionScreen`, `MingmingSessionScreen`) in `qbank.js`. Choice keys map
through `answerIndexForKey`, which caps at the real choice count, so banks with
more than E choices (up to L) work unchanged. `G` shows a floating hint
(`.mm-goto-hint` in `mm-ui-legacy.css`); `Esc` cancels it and a half-typed
sequence auto-clears after 3 seconds.

## Navigation (desktop builds)

| Key | Action |
|---|---|
| `Backspace` | Go back: closes the topmost surface or returns to the previous screen |
| `Q` | Go back in the reader (in a quiz session it leaves the session, or exits review) |

The back shortcut is handled by the deepest mounted surface first (a session or reader outranks the app shell; the shell falls back to its own screen history). It is hidden and inert on mobile, where the system back button does the same job. Typing targets are never intercepted, and `Backspace` removing an armed highlight in the reader takes priority over going back. `Alt + ←` stays "previous question" in quiz sessions.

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
- `Alt`-modified keys are left to the question-bank navigation handler (`Alt + ←` is previous question). Back is `Backspace` (and `Q` in the reader).
- In the USMLE simulation the block timer cannot be paused, so `P` does nothing there.
- Settings modals suppress quiz shortcuts while open (except `S`, which
  closes them).
- Do not re-type key lists in UI code: import from `app-shortcuts.js`.

## Implementation map

| Piece | Location |
|---|---|
| Registry + helpers (`answerIndexForKey`, `isTypingTarget`, `onOpenSettings`, `setGoToBuffer`) | `public/assets/app-shortcuts.js` |
| Quiz key handlers (3 session screens) | `public/assets/qbank.js` (`AmbossSessionScreen`, `UWorldSessionScreen`, `MingmingSessionScreen`) |
| Article reader `S` listener | `public/assets/DatabaseReaderAdapter.js` (`ArticleReader`) |
| Lexi `S` listener | `public/assets/ArticleMode.js` (`LexiDrugDetailScreen`) |
| Preferences card | `public/assets/UserSettings.js` (`AppShortcutsCard`, rendered inline - every section is listed in the card, no dialog) |
| Hint + modal styles | `public/assets/mm-ui-legacy.css` (`.mm-goto-hint`, `.mm-shortcuts-*`) |

Notes:

- `S` dispatches the `mm:open-app-settings` event once (guarded by
  `window.__mmAppShortcutsInstalled`); each mounted surface toggles its own
  settings state, so `S` opens and closes.
- The `G` buffer is module state (only one quiz screen is mounted at a time) so
  the three minified session screens need no extra React state. The floating
  hint shows the typed number and the `Enter`/`Esc` hint.
- In exam mode `Enter` submits the selected choice; in study mode the choice
  click/letter already records the answer, matching the existing UI behaviour.
- The answer letter maps to display position, not to `answer_key` text:
  `currentAnswerOptions[n]` is the nth rendered choice.
