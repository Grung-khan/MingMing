# Third-party notices

MingMing bundles the following third-party assets and libraries. Their
licenses apply to those components.

## Fonts
- Inter (latin, latin-ext) — SIL Open Font License 1.1 (OFL). Copyright (c)
  The Inter Project Authors.
- Merriweather (latin, latin-ext, italic) — SIL Open Font License 1.1 (OFL).
  Copyright (c) Sorkin Type.

Full OFL text: https://openfontlicense.org/open-font-license-official-text/

## Icons

### Lucide

Many UI icons in MingMing come from [Lucide](https://lucide.dev) via the
[`lucide-react`](https://www.npmjs.com/package/lucide-react) package
(bundled into `public/assets/vendor.js`).

- Website: https://lucide.dev
- Source: https://github.com/lucide-icons/lucide
- License: ISC License
  - Copyright (c) for portions of Lucide are held by Cole Bemis 2013–2023
    as part of Feather (MIT).
  - All other copyright (c) for Lucide are held by Lucide Contributors.

The full Lucide license text (ISC + the Feather MIT notice) is included in
`node_modules/lucide-react/LICENSE` in a development checkout and at
https://github.com/lucide-icons/lucide/blob/main/LICENSE.

### Non-Lucide icons and images

Not every icon in the app is from Lucide. In particular:

- `LibraryBookIcon` (`public/assets/shared-components.js`) — a custom inline
  SVG (medical library/book mark) used for the Libraries home card, the
  Libraries page header, the reader top bar, and as the fallback for libraries
  without a manifest icon. Not from Lucide.
- Qbank session/exam UI chrome in `public/assets/qbank.js` includes many
  custom inline SVG icons styled to match the exam interface (e.g. navigator,
  previous/next, mark flag/checkbox, lab values, calculator, images, settings,
  notebook, flashcards, pause/resume, end block, home/back, and status
  markers). These are not from Lucide.
- App brand assets: `public/icon.png`, `public/icon.ico`,
  `src-tauri/icons/*` — MingMing project assets (all rights reserved to the
  project).

Some other small inline SVG glyphs elsewhere in the UI (for example in
settings, error boundaries, and reader controls) are not imported from
`lucide-react`; their geometry may follow common icon conventions.

## Vendored crate
- `src-tauri/vendor/wry` — patched fork of the `wry` crate,
  MIT OR Apache-2.0. See `src-tauri/vendor/wry/LICENSE-MIT` and
  `LICENSE-APACHE`.

## JavaScript dependencies
See `package-lock.json` for the full dependency tree and their licenses
(React, Vite, Tauri JS, etc.). All are OSI-approved open-source licenses.

## Notes
- The app ships no third-party content (question banks, libraries, or
  flashcard decks). Users supply their own resources.
- Style/skin names and adapter keys are presentation/format identifiers, not endorsements.
- Lab reference ranges shown in the app are standard adult reference values.
