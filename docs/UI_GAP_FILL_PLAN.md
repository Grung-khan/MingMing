# UI gap-fill & modernization plan

Status: proposed. Nothing in this document is implemented yet.
Scope: app chrome and controls (not reader content typography, not vendor code).

## What "feedback" means

Feedback is the UI's response to an action or a state change:

- **Toasts** for global events (export finished, AI key saved).
- **Inline messages** next to a form or a button (import failed, invalid file).
- **Status lines** inside a panel or menu ("Refreshing…", "Saved.").
- **Loading indicators** (spinners for actions, skeletons for lists).
- **Empty and error states** (nothing here yet / could not load, retry).
- **Confirmations** before a destructive action.

Today the app has three parallel channels for this (inline message divs,
`toastApi`, local-menu status text) and inconsistent loading, empty and error
treatments between pages.

## Audit snapshot

| Area | Today | Gap |
|---|---|---|
| Headers | `.mm-tab-header`, Settings wrapper, reader/session chrome, custom Flashcard browse band | Four header shapes; back buttons differ in size, radius, label rules |
| Back buttons | `.mm-tab-header-back`, session chrome buttons, modal closes | No shared component, no focus ring on most |
| Buttons | `.mm-notes-btn`, `.mm-primary-button`, `.mm-secondary-button`, ad-hoc `bg-[var(--accent-primary)] text-white` | Five vocabularies, different heights and paddings |
| Icon buttons | 19px dismiss, 24px arrows, 32px header, 36px local menu | No size scale, inconsistent labels and tooltips |
| Modals | `.mm-settings-modal`, Radix dialogs, About overlay, image viewer, notes editor, AI panel | Different backdrops, radii, padding, close buttons |
| Empty states | `TabEmptyState` plus bespoke "No Sessions Yet", Flashcard empties | Duplicated markup |
| Loading | Spinners, "Loading…" text, a few skeletons | No consistent pattern |
| Feedback | Inline message divs, `toastApi`, menu status text | Three channels |
| Focus | Native buttons fine; `.mm-*` controls mostly no `:focus-visible` | Keyboard position lost |
| Motion | Some reduced-motion guards | Hover utilities and keyframes not all guarded |
| Theme tokens | 136 hex in `mm-ui-legacy`, 149 in `qbank`, 66 in reader CSS | Page/theme colours still bypassed in places |

## Phase 1 — quick wins (~1 day)

1. **Resources search into its header** — the last tab page still puts it
   below the band.
2. **Flashcard browse header → `TabPageHeader`** so the Browse/Study screens
   share the app band.
3. **One back button**: `.mm-back-btn` used by tab headers, settings
   sub-pages and session chrome; 32px tall, label hidden ≤640px,
   focus-visible ring.
4. **Focus-visible pass** on `.mm-tab-header-back`, `.mm-nav-item`,
   `.mm-notes-icon-btn`, `.mm-rm-sort-btn`, `.mm-theme-card`.
5. **Shared empty state**: replace the bespoke session/flashcard empties with
   `TabEmptyState`.
6. **Generalize label collapse**: `.mm-label-collapse` helper (the Resources
   fix) applied to header actions and metadata chips everywhere.

## Phase 2 — control system (~1.5 days)

- `.mm-btn` + variants `primary / secondary / ghost / danger`, sizes
  `sm / md`; migrate the existing button classes.
- `.mm-icon-btn` with a 24/28/32/36 size scale and a required accessible
  label.
- One input/select look: 36/40px heights, token radius, focus ring.
- `.mm-chip` with a selected state that always uses `--mm-accent-ink`.
- Keep the native select wrapper and the current switches.

## Phase 3 — overlays & feedback (~1 day)

- One modal shell (head, close, body, foot) for settings modals,
  confirmations, image viewer and the highlight picker; Radix only where
  focus trapping is needed.
- One status channel: inline message component for forms, toast for global
  events; remove ad-hoc status divs.
- Skeleton component for list loading; spinners stay for actions.
- Shared error state with retry.

## Phase 4 — theme & motion polish (~1.5 days)

- Migrate remaining hardcoded surface hex to tokens (`qbank.css`, reader CSS,
  `mm-ui-legacy`), with a script that reports leftovers.
- Give Surgical Scrub and Champion Gold the HSL bridge (or retire the old HSL
  layer entirely).
- Motion tokens for every transition, with reduced-motion guards.
- Unified scrollbar styling.

## Non-goals

- No global Tailwind utility remap.
- No edits to `vendor.js` or the generated `index.css`.
- No reader content typography rewrite.

## Sequencing

| Phase | Impact | Risk | Effort |
|---|---|---|---|
| 1 Quick wins | High | Low | ~1 d |
| 2 Controls | High | Medium | ~1.5 d |
| 3 Overlays & feedback | Medium | Medium | ~1 d |
| 4 Theme & motion | Medium | Low | ~1.5 d |

## Verification

- `npm run gate` after each phase.
- Playwright sweep across Home, each tab page, a settings sub-page, a
  session/reader and every modal, at 1280px and 390px, for each app theme.
- Check keyboard focus order and visible focus rings on the migrated
  controls.
- Check `prefers-reduced-motion` for every new animation.
