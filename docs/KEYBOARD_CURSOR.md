# Keyboard cursor (read-only caret)

A global reading mode that puts a visible caret on article and quiz content so
the user can read, select and highlight without touching the mouse. It is off
by default and toggled from **Settings → Preferences → Keyboard cursor**.

- Engine: `public/assets/keyboard-caret.js`
- Prefs: `keyboardCaret`, `selectToHighlight` and `multicolorCaret` inside `LS_KEYS.QBANK_QUIZ_SETTINGS` (`MM_qbank_quiz_settings`), read/written by `readKeyboardCaretEnabled` / `writeKeyboardCaretEnabled`, `readSelectToHighlight` / `writeSelectToHighlight` and `readMulticolorCaret` / `writeMulticolorCaret`. `readHighlightFullWords()` (`highlight-word.js`) decides horizontal word movement.
- Init: `index.js` calls `initKeyboardCaret()` once at boot
- Settings card: `KeyboardCursorSettingsCard` in `UserSettings.js`. The key list
  is not inline any more — the `?` button in the card header opens a popup
  (`.mm-shortcuts-overlay` / `.mm-shortcuts-card`, class-based so the global
  `[style*="--bg-primary"]` neutralizer cannot make it transparent).
- Styles: `.mm-keyboard-caret` block at the end of `mm-ui-legacy.css`

## Why an overlay

The app never focuses content as `contenteditable` — that would change how
highlights, copy and the selection toolbar work. Instead the caret drives the
**native DOM selection** and a `position: fixed` overlay div draws the visible
bar at the selection's focus end. The native selection stays the single source
of truth: highlight storage, clipboard copy, the highlight toolbar and the
existing highlight-word preference all behave exactly as they do with the
mouse.

Critical geometry and colour are also set inline on the element, so a stale
cached stylesheet or a theme override cannot make it zero-width or transparent.

The caret is a slim 2 px bar (no glow) that blinks via a `display` flip driven
by the engine, never a CSS opacity animation. An animated opacity on a fixed
overlay can sit stuck at `opacity: 0` on WebKitGTK (the Tauri Linux WebView),
which made the caret invisible even though every key worked. `display` is a
layout change, so every engine repaints it. Any arrow key wakes the caret to
its visible phase immediately; `prefers-reduced-motion: reduce` keeps it solid.
Holding Shift (extending/highlighting) also keeps it solid. With *Multicolor
cursor* on, each visible blink advances the caret through a palette of distinct
readable colours; the first is always `--content-bold`, so the default still
matches emphasised text.

## Keys

| Key | Action |
|---|---|
| `←` / `→` | Character, or **word** when *Highlight full words* is on (no Ctrl needed) |
| `↑` / `↓` | Visual line (keeps a sticky goal column) |
| `Ctrl + ←/→` | Word (always, regardless of *Highlight full words*) — always lands at the **start** of the word |
| `Ctrl + ↑/↓` | Paragraph |
| `Home` / `End` | Line start / end |
| `Ctrl + Home` / `Ctrl + End` | Content start / end |
| `PageUp` / `PageDown` | Page |
| `Shift + any movement` | Extend the selection |
| `Enter` | Highlight the selection with the default colour |
| `Backspace` / `Delete` | Remove highlight under the cursor |
| `Esc` | Clear the selection |

Word movement is computed over the reading root's text by `nextWordCaret()`:
`Selection.modify(..., "word")` can stop at the *end* of a word on some engines,
which would make a "snap to start" correction move backwards forever. Forward
moves skip the rest of the current word, then the whitespace, and land on the
next word's **start**; backward moves land on the previous word's start.
Consecutive jumps read start → start → start, and `Shift + ←/→` extends from
that same boundary. Block boundaries (table cells, paragraphs, list items) count
as word separators: the raw text concatenation has no space between them, which
used to merge the end of one cell with the start of the next.

While a selection is being extended with Shift, the arrow keys stay owned by
the caret even when it cannot move (start of content, a covered position), so
the screen's question-navigation shortcut can never fire mid-selection and
drop it.

`Alt + ←/→` is deliberately **not** intercepted: it stays the question-bank
previous/next-question shortcut. The module listens in the capture phase and
`stopImmediatePropagation()`s only the keys it owns, so `Alt`-modified arrows
reach the app's own bubble-phase handlers.

## Where it activates

`CONTENT_SELECTOR` in `keyboard-caret.js` lists the reading surfaces:

```
.article-content-area
.uworld-question-content   .uworld-answer-content   .uworld-explanation-content
.nbme-question-content     .nbme-answer-content     .nbme-explanation-content
.amboss-question-content   .amboss-explanation-content
.explanation-content
.prose
```

Keep it in sync with the highlight selector list in `qbank.js`
`collectRangeTextNodes` — a caret is only placed where a highlight can be
created. Nested matches collapse into the outer root.

The caret does **not** appear in:

- form controls, `contenteditable`, or widgets that own arrow keys
  (`WIDGET_SELECTOR` — menus, listboxes, tablists, sliders, …)
- a screen covered by a real modal (`[aria-modal='true']`, `[role='dialog']`,
  the About overlay, the update overlay). Overlapping chrome — sticky headers,
  floating toolbars, the scrollbar gutter — does **not** hide it.
- flashcards. They are a separate capability and out of scope for this mode.

## Answer submit → explanation

Submitting an answer focuses the explanation. Both quiz submit handlers in
`qbank.js` dispatch `mm:focus-caret-on-explanation`; `keyboard-caret.js`
handles it with `focusCaretOnExplanation()`, which places the caret at the
start of the **first visible paragraph** (`p` / `li`) of the first visible
explanation root in document order, falling back to its first non-empty text
node. The
submit re-render is async, so the handler retries for a few seconds until the
explanation exists. A focused button or tab does not block placement; only a
real text editor does. Nothing happens when the preference is off.

## Links and images

When the caret lands inside a hyperlink, or beside an image (inline images
included, even when wrapped in a span), that element is outlined
(`.mm-caret-media`). The selection is **not** changed: arrows keep moving
normally through the link and past it, and the outline follows. Images count as
word separators in the text stream, so the words on both sides never merge.
`Enter` activates the outlined element (`element.click()`), which opens links
and the app's image viewer. `Enter` re-finds the media from the selection, so it
still opens when the outline state was cleared. The target is cleared on other
movement, pointer input or `Esc`. Never auto-select the element: a live
selection gets turned into a highlight when a modal closes, and arrow movement
gets trapped.

## Enter → highlight

`Enter` dispatches `mm:default-highlight` on `window`. `SelectionToolbar`
(`DatabaseReaderAdapter.js`) listens for it and calls its existing
`onHighlight(defaultHighlighter)`. When no toolbar is mounted yet, the module
polls briefly for `.highlighting-toolbar`; in auto-highlight mode it falls back
to a synthetic `mouseup` on `document`. After highlighting, the caret returns
to the **document-order end** of the range. The position is captured as a
character offset in the reading root before the highlight is applied and mapped
back after the marks are rebuilt (node identity is not stable across that
rebuild). The restore is retried over a few frames to survive the screens'
async re-render; any key or pointer input cancels the retries so the caret
never fights the user.

`SelectionToolbar` also handles `Enter`/`Esc` itself, so a keyboard selection
highlights correctly even when the caret overlay is disabled.

## Select to highlight

When *Select to highlight* is on (Preferences → Keyboard cursor), a selection
made with `Shift + Arrow` is highlighted as soon as **Shift is released** — no
`Enter` and no timer. Holding Shift lets one gesture extend the selection as
far as needed; releasing it commits the highlight. It reuses the same
`requestHighlight()` path, so the default colour, overlap merge and caret
restore behave exactly as with `Enter`.

Scoped to **caret/keyboard selections only**: mouse selections keep the
screens' own toolbar and existing per-surface `autoHighlight` setting. The
pending gesture is cancelled by Esc, plain arrows (collapse), Backspace/Delete,
pointer input, toggling either preference, or hiding the overlay.

A boundary that is already on a word edge is never widened by *Highlight full
words*: if the caret lands just before a word, that word is not pulled into the
highlight. `expandRangeToWord()` only expands boundaries that sit **inside** a
word.

## Lifecycle

- `document.hasFocus()` is **not** used as a visibility guard — WebKitGTK
  reports it unreliably in Tauri. Visibility is driven by the pref, a valid
  content root, an on-screen caret rect, and the modal check.
- The overlay repaints synchronously inside `setCaret()` and again on the next
  `requestAnimationFrame`, because WebKitGTK can delay rAF while the compositor
  is busy.
- `MutationObserver` + `resize` + `scroll` (capture) keep the bar aligned when
  content reflows.
- The blink is a JS `display` flip, not CSS `opacity`. Do not reintroduce an
  opacity animation — it is the reason the caret was invisible on WebKitGTK.
- The overlay uses `z-index: 10000`: above the full-screen content portals
  (session/reader at 9998/9999), below the note editor (10020) and the
  about/update overlays. `caretIsCovered` hit-tests the caret's own point with
  `elementFromPoint` and hides the caret whenever anything else is on top
  (sticky top/bottom bars, image or note modals), so it reads as part of the
  text instead of floating over chrome.
- Shift held means no blink: the caret stays solid for the whole select/highlight
  gesture, then resumes blinking on release.
- **A focused text editor owns the selection.** When an `input`, `textarea`,
  `select`, `contenteditable`, or a widget that owns its keys has focus, the
  caret never calls `setBaseAndExtent` and hides itself. On WebKitGTK,
  `document.activeElement` can still report the editor while its insertion
  focus is gone: keydowns arrive but nothing is typed. This guard keeps the AI
  chat, notebook editor and flashcard creation tool working with the caret on.
- The overlay paint path (`updateOverlay`) applies the same guard: while an
  editor is focused the caret is hidden (`data-mm-caret-reason="editing-surface"`),
  so the editor's own blinking caret is never doubled by the overlay's
  multicolor one.

## Testing

`npm run gate` covers syntax/import contracts only. Behaviour was verified with
a Playwright probe against a synthetic content page and against the real app
DOM (Chromium), 29/29 checks: overlay visibility on load without a click,
character/word/line/paragraph movement, `Shift` selection, `Enter` highlight,
`Esc`, `Alt`-arrow passthrough, input isolation, modal hiding, and pref-off
passthrough.

A real `npm run tauri:dev` run is still the only proof on Linux WebKitGTK.
