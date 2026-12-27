# CCS tab page styling alignment plan

Status: plan only. No implementation in this step.
Scope: CCS tab landing pages (`ccs-screen.js` resource list, case list, exam
summary) and the tab-specific rules in `ccs.css`. Do not touch the CCS case
workspace/session shell (`ccs-case-view.js`).

## Problem

The Clinical Case Simulations tab uses the shared header, search, count line,
empty state and resource-card classes, but its content wrappers and case cards
still use separate spacing and CSS. The most visible symptom is that
"Showing N resources" sits directly above the first card row because the CCS
resource list has no bottom margin on its count line, while the Libraries and
Qbanks tabs give it `mb-6`.

## Reference conventions (Libraries / Qbanks / Flashcards / Resources / Notebook)

- Outer shell: `h-full flex flex-col overflow-hidden mm-tab-root
  bg-[var(--bg-primary)]`.
- Scroll region: `flex-1 overflow-y-auto`, usually with
  `WebkitOverflowScrolling: "touch"` and `overscrollBehavior: "contain"`.
- Content wrapper: `max-w-6xl mx-auto` with the standard padding rhythm
  `py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8` (Resources and Notebook use this
  exact string; Libraries/Qbanks use the same padding split across wrapper and
  inner container; Flashcards uses `px-4 py-8`).
- Count line: shared `TabCountLine` with a clear block below it — `mb-6` on
  Libraries/Qbanks, or a `mb-4` toolbar row on Resources/Notebook.
- Cards: shared `.mm-tab-grid` (`repeat(auto-fill,minmax(400px,1fr))`,
  `gap:10px`, single column <=640px) and `.mm-tab-card` (radius 20, padding 10,
  secondary background, border, soft shadow, hover lift/accent shadow, active
  press). Body uses `mm-tab-card-top/icon/title/badges/desc/footer/info`.
- Card badges: `mm-tab-badge` inside a type variant (`mm-badge-lib`,
  `mm-badge-qbank`, `mm-badge-flash`).
- Empty state: shared `TabEmptyState` without an extra padded wrapper.

## Findings — where CCS diverges

1. **Content container** — resource list, case list and exam summary all use
   `max-w-6xl mx-auto px-4 py-6 md:px-6` (`ccs-screen.js:268,920,1049`).
   Vertical/horizontal padding is tighter than the other tabs and there is no
   `pb-8` or `lg:px-8` step. This changes where the page edges sit and makes
   the first row feel compressed.
2. **Count-line spacing (reported bug)** — on the resource list
   (`ccs-screen.js:1049-1050`) `TabCountLine` is immediately followed by
   `.mm-tab-grid` with no margin. On the case list (`ccs-screen.js:920-922`)
   `TabCountLine` is followed by `.ccs-filters-row`, whose top margin is only
   `8px`. Other tabs use `mb-6` (24px) or a `mb-4` toolbar row.
3. **Case-list card grid** — case cards use `.ccs-grid`
   (`minmax(280px,1fr)`, `gap:12px`) and `.ccs-case-card` (radius 16, padding
   14, own border/hover background, no lift/shadow, no active press) instead
   of `.mm-tab-grid` + `.mm-tab-card`. The grid is denser and the interaction
   differs from Libraries/Qbanks/Flashcards.
4. **Resource-card footer** — `ResourceCard` overrides the shared
   `.mm-tab-card-footer` with inline styles (`display:flex`,
   `justifyContent:space-between`, `alignItems:baseline`, `gap:12px`) and
   `marginLeft:auto` on the count info. Other tabs use the shared footer's
   left-aligned info row and class styling; inline overrides prevent theme
   consistency.
5. **Resource-card fallback icon and badges** — fallback uses an undefined
   `mm-tab-card-icon--fallback` class on the icon chip and a bare
   `DatabaseIcon`; other tabs wrap fallbacks in `.mm-fallback-icon`. Badges
   have no `mm-badge-*` type wrapper, so they render without the colored
   variant used by the other three resource tabs.
6. **Minor spacing/a11y consistency** — the case-list empty state is wrapped
   in an extra `py-8`; CCS filter/exam/resume blocks use ad-hoc
   `margin: 8px 0 14px` values while other tabs use a single toolbar rhythm;
   CCS scroll regions omit the touch/overscroll inline style used by the
   other tabs; the header subtitle ends with a trailing period unlike the
   other tabs.

## Implementation plan

### Commit 1 — Align CCS tab containers and spacing

Files: `public/assets/ccs-screen.js`, `public/assets/ccs.css` (only if a
CCS-specific spacing rule is still needed).

- Use the standard content class string on the resource list, case list and
  exam summary:
  `max-w-6xl mx-auto py-4 md:py-8 pb-8 px-4 sm:px-6 lg:px-8`.
- Add the same scroll-region inline style used by Libraries/Qbanks/Flashcards:
  `WebkitOverflowScrolling: "touch"`, `overscrollBehavior: "contain"`.
- Wrap the resource-list and case-list `TabCountLine` in a `mb-6` block,
  matching Libraries/Qbanks.
- Replace ad-hoc filter/exam/resume margins with a consistent vertical rhythm
  under the count block (e.g. count `mb-6`, control rows `mb-4` / `mb-3`),
  keeping the exam-start row, resume banner and error block separated from the
  grid without duplicating the count block's margin.
- Remove the extra `py-8` wrapper around the case-list `TabEmptyState`.
- Drop the trailing period from the CCS header subtitle for copy parity.

### Commit 2 — Move case-list cards onto the shared card grid

Files: `public/assets/ccs-screen.js`, `public/assets/ccs.css`,
`tests/electron/ccs-layout.test.cjs`.

- Render case cards inside `mm-tab-grid` (with a `mm-tab-grid-ccs` modifier
  only if a case-specific grid nuance is needed; no separate `.ccs-grid`
  layout).
- Add `mm-tab-card` to each case card button and keep `.ccs-case-card` as a
  content modifier only. Remove duplicated visual properties from
  `.ccs-case-card` (border/background/radius/shadow/transition/hover) so
  `.mm-tab-card` owns card chrome, hover lift, accent border/shadow and active
  state. Keep case-specific content rules (`ccs-case-card-top`,
  `ccs-case-meta`, `ccs-case-vig`, `ccs-case-patient`, `ccs-case-rank`,
  `ccs-open-link`) and the 150px min-height.
- Reuse `mm-tab-card-top` where it matches the rank/score row, and
  `mm-tab-card-footer` alongside `ccs-case-footer` for the duration/action
  row (keep only case-specific alignment overrides such as
  `justify-content: space-between`).
- Update `tests/electron/ccs-layout.test.cjs` so the existing 150px
  min-height/patient-line assertions target the modifier rule and the shared
  card classes are asserted.

### Commit 3 — Unify resource-card card internals

Files: `public/assets/ccs-screen.js`, `public/assets/mm-ui-legacy.css`
(shared card CSS), `public/assets/ccs.css` (remove dead rules).

- Remove inline footer styles from `ResourceCard`; render publisher and
  counts through `.mm-tab-card-footer` / `.mm-tab-card-info` and add a small
  shared trailing-info modifier next to `.mm-tab-card-footer` in
  `mm-ui-legacy.css` if the right-aligned count is kept.
- Wrap the fallback icon in `.mm-fallback-icon` (or align it to the existing
  `.mm-tab-card-icon .mm-fallback-icon` rule) and remove the undefined
  `mm-tab-card-icon--fallback` class.
- Add `mm-badge-ccs` to the resource card badge container and define
  `.mm-badge-ccs .mm-tab-badge` with the same token-based treatment as the
  other three badge variants.
- Remove obsolete `.ccs-grid` / duplicate visual card rules from `ccs.css`;
  leave session/workspace rules untouched.

### Tests

- Add `tests/electron/ccs-tab-conventions.test.cjs` with source anchors for:
  - standard content wrapper on resource list, case list and exam summary;
  - `mb-6` count blocks on resource/case lists and no extra padding wrapper
    around `TabEmptyState`;
  - case list using `mm-tab-grid` and `mm-tab-card` with no `.ccs-grid`;
  - resource card using shared footer classes with no inline layout styles,
    `.mm-fallback-icon`, and `mm-badge-ccs`;
  - scroll-region touch/overscroll styles.
- Update `tests/electron/ccs-layout.test.cjs` only for the moved card CSS
  assertions; keep workspace/session assertions unchanged.
- Run targeted tests:
  `node --test tests/electron/ccs-tab-conventions.test.cjs tests/electron/ccs-layout.test.cjs tests/electron/ccs-manifest-adapter.test.cjs tests/electron/ccs-progress-screen.test.cjs`
  then `npm run gate`.

### Manual verification

- Launch `npm run dev` (or Tauri) and compare Libraries / Qbanks / CCS at
  desktop and narrow widths: content margins, count-to-first-card gap, card
  radius/padding/hover, badge colors, empty state spacing.
- Verify the CCS resource list with an imported synthetic CCS resource that
  "Showing 1 resource" has the same separation from the first card row as
  Libraries/Qbanks and that the case list grid matches the shared card grid.
- Recheck the header, search collapse at <=720px and the exam summary layout.
