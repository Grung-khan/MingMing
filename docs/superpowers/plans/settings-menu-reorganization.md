# Settings Drawer Reorganization — Design Plan

Status: planned (labels + accent toggle applied; full restructure pending).

## Goal
Compact, elegant, industry-standard settings drawer for every surface that
uses `ReaderSettingsModal`: NBME / MingMing / AMBOSS qbank sessions and the
article reader. Group appearance-related controls together and the rest
together; rename labels for clarity; accent-coloured toggles.

## Current state
`ReaderSettingsModal` (DatabaseReaderAdapter.js) renders a single scrollable
column with sections: Appearance (skin switch + Page color), Reading (text
size), Tools (highlighter, toggles), Session (timer, split view, stats).
Labels have been normalized (NBME / AMBOSS / Page color / Text size /
Highlighter / Multicolor highlights / Auto-highlight selection / Save to
flashcards / Save to notebook / AI chatbot / Media sidebar / Timer / Split
view / Question stats). Toggles use `--accent-primary` via CSS.

## Target layout (compact, two groups)

### Group 1 — Appearance (top, always visible)
- **Theme** — segmented control: NBME | MingMing | AMBOSS (rename from "Appearance").
  Only shown when `appearanceOption`.
- **Page color** — 2×2 swatch grid: App theme / Paper / Soft gray / Dark.
  Only shown when `pageThemeOption` (MingMing skin).
- **Text size** — `A-` / `Aa` / `A+` stepper with current size label.

These three are the "look & feel" controls; keep them in one card with a
single header "Appearance".

### Group 2 — Preferences (collapsible, default open)
Sub-sections, each a compact list of rows (label left, control right):

- **Highlighting**
  - Highlighter color (swatch row)
  - Multicolor highlights (toggle)
  - Auto-highlight selection (toggle)
- **Saving**
  - Save to flashcards (toggle)
  - Save to notebook (toggle)
- **Media**
  - Media sidebar (toggle)
- **AI**
  - AI chatbot (toggle)
- **Session** (qbank only: timer, split view, question stats)

## Interaction rules
- Toggles use `--accent-primary` when on (not blue) — done via mm-ui-legacy.css.
- Segmented controls use `--accent-primary` for the active segment.
- Swatches keep their current look.
- Compact row height ~36px; section headers uppercase 11px muted.
- Dividers only between groups, not between every row.
- Close button top-right (already present).

## Implementation notes
- Reuse the existing `wt` Switch and `Separator`.
- The minified JSX makes reordering error-prone; do it in one focused edit
  with a syntax check + gate afterward. Prefer editing the children array
  order rather than rewriting the component.
- qbank session settings and the article reader share this component, so one
  change covers all surfaces. The `accentBoldOption` toggle is retired and
  should be removed from the prop list + call sites.

## Open items
- Decide whether "Appearance" segmented control should also include the app
  theme (light/dark/surgical/champion) or stay skin-only.
- Consider persisting the collapsed state of Group 2 per user.
EOF
echo written