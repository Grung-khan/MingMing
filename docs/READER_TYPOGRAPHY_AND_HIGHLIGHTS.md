# Reader typography, highlights and Preferences (2026-12)

Contract for the article reader, AMBOSS/Lexi library readers and the Preferences
screen. Source of truth is the code; this doc records the judgement calls that
were easy to break during the 2026-12 pass.

## Text size

- `ReaderSettingsModal` (`public/assets/DatabaseReaderAdapter.js`) owns the scale:
  **12 / 14 / 16 / 18 / 20 / 24 / 28 px**, labeled in px.
- The article body, AMBOSS body and Lexi drug content all follow the setting.
- AMBOSS content carries an inline `font-size:16px` wrapper. DOMPurify strips
  `name`, so the override targets `div[style*="font-size"]` in
  `mm-ui-legacy.css` and makes it `font-size: inherit !important`.
- The library TOC/sidebar follows the same setting. `LibraryNavigationSidebar`
  receives `fontSize={readerSettings.fontSize}` and sets it as an **inline**
  root style; `mm-ui-legacy.css` then applies
  `html .mm-reader-nav-sidebar * { font-size: inherit !important; }` so
  `.text-sm` / `.text-xs` cannot pin a fixed size. The small count badge keeps
  `10px`. Do **not** put `font-size: inherit !important` on the sidebar root —
  that overwrites the inline value and silently restores 16px.

## Page colour

- `public/assets/page-themes.js` is the single palette registry; canonical pref
  is `LS_KEYS.PAGE_THEME` (`MM_page_theme`), with compat reads/writes for
  `MM_qbank_quiz_settings.mingmingPageTheme` and `MM_reader_settings.pageTheme`.
- Shared `ReaderSettingsModal` renders the picker when `pageThemeOption` is
  passed. The article reader, **Lexi drug reader** and NBME/Mingming quiz skins
  pass it; AMBOSS stays presentation-only.
- Lexi applies `getPageThemeCssVars(...)` on `.lexi-drugs-viewer` root and keeps
  `MM_reader_settings.pageTheme` in sync through `writePageTheme`.

## Lexi highlighting

`public/assets/ArticleMode.js` → `LexiDrugDetailScreen`. Highlights are stored
by `articleHighlightsStore` under `lexi:<configId>:<documentId>`.

- **Auto-highlight**: when `autoHighlight` is on, a selection applies
  `defaultHighlighter` immediately through `mmApplyHighlight` and never opens
  the selection toolbar. When it is off, the toolbar opens; if
  `multicolorHighlighting` is off there is still one default-colour
  **Highlight** button, never a colourless toolbar.
- **Toolbar position**: `SelectionToolbar` (`DatabaseReaderAdapter.js`) is
  centred with `translateX(-50%)`. Its anchor is clamped using the **measured**
  half-width in `useLayoutEffect`; clamping only to 16px put the first
  (Yellow) colour button off-screen for Lexi's left-side article column.
- **Multi-line / multi-node selections**: `mmMarkHighlight` wraps **each
  intersecting text node** in its own `<mark data-highlight>` instead of
  wrapping the whole `Range`. One wrapper breaks across bold runs, list items
  and line breaks. `box-decoration-break: clone` paints the background on each
  visual line. The restore effect and the immediate apply share this helper.
- **Visibility**: `public/assets/ArticleMode.css` neutralises source-database
  inline colours with `background-color: transparent !important`; those rules
  all exclude `mark[data-highlight]`. `.lexi-drug-content mark[data-highlight]`
  forces `color: #000 !important` (inline marks also set it), matching every
  other highlight surface in the app. Always verify **computed** style, not
  just `mark.style.backgroundColor`: the transparent override hid marks that
  looked correct inline.

## Article highlight anchoring

Article highlights are anchored to the **live DOM selection** at the moment a
colour is applied, not to the debounced `selectedRange` state. Shift+arrows can
keep growing a selection after the 100 ms `selectionchange` debounce last
fired, so the state copy can lag by a word or two — with multicolor highlighting
that could highlight just one word.

Offsets for a repeated phrase are disambiguated by the **whole section prefix**
before the selection (a `Range` from the section start), not by the immediately
preceding text node alone. A phrase occurring several times in a long article
therefore highlights the occurrence the user actually selected. Anchor offsets
are absolute over the root's full text: marks keep their text in the DOM, so
offset arithmetic and the wrapping walk must never skip them (only the decision
to wrap a node skips marked text), or a later restore is short by every earlier
highlight's length.

Question-bank highlights use the same anchoring rules through
`public/assets/highlight-anchor.js`. Their old restore path ignored stored
offsets and used `textContent.indexOf(text)`, which hit the first copy of a
repeated phrase. Qbank now saves `{globalStart, globalEnd, prefix, suffix}` in
the per-question record and resolves that anchor back to a DOM range; legacy
records with no global offsets fall back to prefix/suffix matching. The
toolbar, colour presets, full-word expansion and black mark text remain shared
— only the storage scope (article vs per-question) differs.

## Highlight toolbar

`SelectionToolbar` in `public/assets/DatabaseReaderAdapter.js` is shared by
the article reader, Lexi and the quiz screens.

- `HIGHLIGHT_COLOR_PRESETS` has seven pastel colours, all with black text:
  Yellow, Green, Blue, Orange, Purple, **Pink** (`#f8bbd0`) and **Red**
  (`#ef9a9a`). Highlights store the hex value, so changing a preset never
  recolours existing highlights.
- Toolbar layout is a global preference: `highlightToolbarLayout` in
  `LS_KEYS.QBANK_QUIZ_SETTINGS`, read/written through
  `readHighlightToolbarLayout` / `writeHighlightToolbarLayout`
  (`highlight-word.js`). `slide` (default) keeps one row and scrolls the
  swatches horizontally; `wrap` shows them on multiple rows. The action
  buttons stay visible in both. The control lives in Preferences →
  Highlights.
- Swatches are ordered by most-recent use (`highlightRecentColors` in the
  same settings store, capped at `MAX_RECENT_HIGHLIGHT_COLORS = 5`). The
  slide layout is capped to five swatches wide, so the recent five are
  visible and the rest are one swipe away; `wrap` shows all of them.
- There is no close button. The toolbar dismisses on `Escape` or on any
  `mousedown` / `touchstart` outside it.
- `.highlighting-toolbar { width: max-content }`: with `left` + `translateX`
  centring, the fixed element's shrink-to-fit width was capped at half the
  viewport, which pushed the action buttons onto extra rows.
- Sizes are responsive (`.mm-highlight-*` in `mm-ui-legacy.css`): at
  `≤768px` swatches clamp to `22–28px`, padding/icon sizes shrink, and the
  global 44px mobile touch-target rule is overridden only inside this
  toolbar. In `wrap` mode on mobile the swatches take the full row with the
  actions below, so colours never collapse into a one-per-line vertical
  strip.

## User content fonts

- BYO only, `.woff2/.woff/.ttf/.otf`. Store shape in `LS_KEYS.CONTENT_FONT` is
  `{ fonts: [...], activeId }`; several fonts can be imported, one is active.
- `public/assets/content-fonts.js` injects the active family as
  `MMUserContentFont` behind `html.mm-content-font`; `content-fonts.css` scopes
  overrides to article/quiz content **and the reader TOC sidebar**, never app
  chrome.
- Settings → Preferences → Content fonts shows an immutable preview
  ("The quick brown fox jumps over the lazy dog 123") **only for the active
  font**. Preview faces use separate `MMPreview_*` families via
  `getFontPreviewFamily` / `releaseFontPreviews`, so previewing never changes
  what the reader uses.
- Disabling or deleting the active font sets `activeId = null` → the app's
  default font returns. It does **not** fall back to another imported font.
- Imported families are **weight-normalised**: `buildFaceRules` declares the
  face nearest 400 as regular and the face nearest 700 as bold, per style
  (normal/italic). A family with a single face is declared as the
  `400 700` range so the browser uses it everywhere instead of synthesising
  extra-bold text. The original hint comes from the file name
  (`sourceWeight`, stored on import); old entries fall back to their role.
- Native font bytes live under the app data directory in `fonts/<id>/<file>`
  (`~/.local/share/MingMing` on Linux, `%APPDATA%\MingMing` on Windows). On
  Android that directory is the app's external files directory
  (`/storage/emulated/0/Android/data/com.mingming.app/files/fonts`), resolved by
  `get_app_files_dir()` in `src-tauri/src/commands.rs` — never `dirs::data_dir()`,
  which is not writable there.

## Preferences screen

- `SettingsCard` (`public/assets/UserSettings.js`) is the single compact shell.
  `collapsible` cards start closed and show a small count badge; the bank
  mapping cards ("Question bank libraries", "Default session screen") and
  "AI features" use it, so imported publishers no longer inflate the page.
- Keyboard-cursor shortcuts live in a `?` popup (`mm-shortcuts-overlay` /
  `mm-shortcuts-card` in `mm-ui-legacy.css`), not inline in the card. The
  overlay/card use **classes**: inline `background-color: var(--bg-primary)`
  matches the global `[style*="--bg-primary"]` neutralizer and renders
  transparent. The card also has a "Keyboard shortcuts" entry that opens the
  same modal with the quiz, reader and keyboard-cursor sections; the card is
  capped to the viewport and scrolls. Full list: `docs/KEYBOARD_SHORTCUTS.md`.
- The footer note states that preferences are universal: quiz sessions **and**
  the article/Lexi readers use them, stored on this device.
- The "Highlights" card holds both highlight preferences: the full-word toggle
  and the toolbar layout (Wrap / Slide).

## Verification

- `npm run gate`
- Drive the real app: select text in Lexi (single-line, bold-run and multi-line),
  check computed mark colour, reload to confirm persistence, toggle
  auto-highlight, open the shortcuts popup, expand a collapsed card.
