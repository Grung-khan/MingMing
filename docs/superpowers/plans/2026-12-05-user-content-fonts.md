# User-imported content fonts (2026-12-05)

## Goal
Let users import their own font files. Apply them **only** to article content and quiz-session content (question stems, answer choices, explanations, table modal). Do not style app chrome (sidebar, toolbar, buttons, settings, dashboards). Ship **no** font files — user supplies them, avoiding copyright/license bundling.

## Decisions
- Formats: `.woff2`, `.woff`, `.ttf`, `.otf`.
- One active custom family at a time; up to four faces: regular / bold / italic / bold-italic. Variable font may occupy regular face with `font-weight: 100 900` (manual role edit not in v1).
- Family name user-supplied (default from first filename).
- Metadata in `LS_KEYS.CONTENT_FONT`: `{ id, family, enabled, files: [{role, name, weight, style, format}] }`.
- Native (Tauri): files in `<app-data>/MingMing/fonts/<id>/`; Rust commands for write/read/list/delete. Renderer turns bytes into blob URLs for `@font-face`.
- Web/PWA: files in IndexedDB `MingMingPWADB/databaseFiles` under `font:<id>` and `fontmeta:<id>` via `__PWA_DB_STORE__`; renderer creates blob URLs.
- CSS: `html.mm-content-font` gate + scoped `!important` font-family rules for content containers only. Set `--mm-content-font-family`.

## Files
- New `public/assets/content-fonts.js`
- New `public/assets/content-fonts.css` (loaded always via `index.html`)
- `public/assets/constants.js` — `CONTENT_FONT` key
- `public/assets/index.js` — boot import/export
- `public/assets/UserSettings.js` — Preferences card
- `src-tauri/src/commands.rs`, `src-tauri/src/lib.rs` — font commands
- `AGENTS.md`, `CHANGELOG.md`, `README.md` — docs

## Phases
1. Storage/backend: native Rust commands + web IDB helper.
2. Runtime: `applyContentFont()` injects `@font-face` + root class; boot rehydrate.
3. CSS scope: article/quiz content only.
4. Settings UI: import, family name, enable/disable, delete.
5. Docs + gates + Playwright checks.

## Verification
- `npm run gate`
- `cargo test`
- Chromium + WebKit: import font → computed `font-family` on article body and qbank question/explanation uses imported family; sidebar/buttons unchanged; reload persists; delete reverts.
- No font binaries committed.

## Post-implementation notes (2026-12-06)

- The store is now **multi-font**: `{ fonts, activeId }` under
  `LS_KEYS.CONTENT_FONT`. An imported font stays available after another font is
  selected; `selectContentFont` swaps the active family at runtime.
- The article reader TOC/sidebar (`.mm-reader-nav-sidebar`) is included in the
  content-font scope, alongside article/quiz content.
- Preferences shows an **immutable** preview for the **active font only**
  ("The quick brown fox jumps over the lazy dog 123"). Preview faces use
  separate `MMPreview_*` families so previewing never alters the reader font.
- Disabling or deleting the active font clears `activeId`, returning content to
  the app's default font; it no longer falls back to another imported font.
- See `docs/READER_TYPOGRAPHY_AND_HIGHLIGHTS.md` for the reader-wide contract.
