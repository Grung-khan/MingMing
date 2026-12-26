# CCS StartTest parity — review + implementation plan

Date: 2026-12-26. Scope: MingMing-native CCS (`ccs-engine.js`, `ccs-case-view.js`,
`ccs-screen.js`, `ccs-adapter.js`). Goal: workspace screen and engine behaviour
match the reference StartTest/ITD simulation as closely as current legal/ethical
bounds allow. Non-goal: extracting, copying, or packaging any reference case
content, order catalogue, or scoring data. All verification uses synthetic
fixtures only.

## Evidence and limits

- Live demo probe 2026-12-26: the supplied `ITDStart.aspx?...&Json=1` link
  returned "Test launch interrupted" on first fetch (single-launch session
  token already consumed). No reference case data was accessed. A fresh demo
  link is required for the pixel/behaviour verification pass in Phase 2.
- Current-app screenshot (2026-12-26): empty session top-bar strip, a second
  workspace header, duplicate back buttons (top strip / header / footer),
  "Case list" strip wasting vertical space above the action bar.
- Code audit of `ui-components.js` AppRoot, `ccs-screen.js` session shell,
  `ccs-case-view.js` workspace header/footer/nav/chart, `ccs.css`.
- Prior local capture structure (UI shell only): four action buttons
  (Interval Hx or PE / Write Orders or Review Chart / Obtain Results or See
  Patient Later / Change Location), seven chart tabs (Order Sheet, Progress
  Notes, Vital Signs, Lab Reports, Imaging, Other Tests, Treatment Record),
  header utilities (reverse-color, text-size A−/A/A+), patient banner with
  simulated clock + location, untimed/timed real-time indicator.
- Original plan §6/§11 already encodes the reference rule set (scoring,
  events, qualifiers, final phase). This plan closes presentation/layout gaps
  and re-verifies behaviour; it does not re-derive clinical content.

## Reference model (functional shape)

Single-window EMR simulation, no page navigation inside a case:

1. Intake sequence: case introduction → initial vital signs → initial
   history, each dismissed explicitly; real-time countdown starts after.
2. Patient banner: demographics, simulated date/time clock, location —
   rendered in a monospace/typewriter style in the reference.
3. Four-action bar: examine (interval Hx/PE), orders/chart, advance clock,
   change location. Actions are modal/stepped, not page switches.
4. Chart with seven tabs; Order Sheet columns are Order / Route /
   Frequency / Order Time / Report Time. Results appear in their category
   tab and as interrupt banners/modals when the clock passes them.
5. Free-text order entry → candidate verification list → route/frequency
   qualifiers → placed order. Pending orders cancellable; continuous
   therapies discontinuable from the treatment record.
6. Clock advance modes: to a calendar date/time, by duration, to next
   result, or "as needed". Patient-update events interrupt.
7. Location changes cost simulated minutes and gate order availability
   (e.g. IV only in hospital settings).
8. End phase: simulated clock stops; final orders may be added/cancelled,
   then a diagnosis is entered and submitted. Timed cases reserve the last
   two real minutes for this final-orders window.
9. Debrief: score breakdown by domain, penalties, diagnosis match,
   teaching points, response pathway, full timeline.

## Gaps found in ours

| # | Gap | Evidence |
|---|---|---|
| G1 | Transparent strip above workspace: `<main>` keeps `pt-[calc(4rem+safe-area)]` topbar reservation even when `chromeHidden` unmounts the topbar in CCS sessions | `ui-components.js` AppRoot main className keyed on sidebar state only |
| G2 | Three back affordances + two stacked bars (session topbar strip with one button, workspace header, footer) waste vertical space | `ccs-screen.js` session shell, `ccs-case-view.js` `ccs-ws-head`/`ccs-ws-foot` |
| G3 | Patient details (name/age/sex, case/system, clock, location, vitals) set in proportional sans; reference uses monospace | Patient sidebar box, header clock line, intake meta |
| G4 | Case cards lead with bold patient name and a "New" pill; neither helps choosing a case. Rank-derived yield badge (Must-know/High-yield) is likewise arbitrary | `ccs-screen.js` card JSX, `normalizeCaseSummary` drops age/sex |
| G5 | First two action buttons share an identical check icon; icons carry no meaning; disabled/active states only partially mirror reference gating | `ccs-case-view.js` nav (`CheckIcon` ×2) |
| G6 | Reference header utilities absent: reverse-color toggle and A−/A/A+ text-size controls | Prior capture structure; ours has none |
| G7 | Interrupt presentation differs by path (banner vs result modal only after reevaluate/move); reference blocks on update until acknowledged in all paths | `applyReevaluate` result modal vs `interruptBanner` |
| G8 | Report Time semantics, PE two-step confirm, calendar grid extent (ours: 67 day buttons), and broaden-search behaviour were modelled from the plan, not re-verified against a live reference session | §6 of 2026-12-24 plan; live probe blocked (above) |

## Phase 0 — layout fixes (implemented with this plan)

- `ui-components.js`: drop the 4rem top padding (and forced auto height)
  whenever `chromeHidden` is set, matching the existing overflow-hidden
  branch. Fixes G1 for CCS and qbank sessions alike.
- `ccs-screen.js`: remove the lone-button session topbar strip entirely.
- `ccs-case-view.js`: single workspace top bar — back button left, title +
  timer/clock/location centre-right, "End Case Now" moved into the header;
  footer (duplicate back button) removed. Frees a full bar of vertical space
  for the chart.
- Monospace patient details: new `.ccs-mono` stack applied to the Patient
  summary box, header clock/location line, intake meta, and all vitals
  tables (intake/current/trend). Prose (vignette, history, result text)
  stays proportional.
- Case cards redesigned: vignette is the primary text; patient line
  (name · age · sex, small non-bold muted monospace) sits below the
  vignette; system/location pills and duration retained; best-score pill
  only after an attempt (assisted labelled); "New" pill and yield badge
  removed; bold name heading removed.

## Phase 1 — visual parity (after Phase 0 screenshot review)

- Action-bar icons: distinct glyphs per action (stethoscope/exam, order
  sheet, clock, location pin already partly there); verify disabled states
  in final phase match reference gating (no PE/clock/location in final).
- Header utilities: reverse-color toggle (inverts workspace surfaces only)
  and text-size A−/A/A+ scaling the workspace root font-size; persist per
  user in existing settings storage (no new keys outside `LS_KEYS`).
- Density pass: chart table row height, tab bar, and modal widths against
  reference screenshots at 1184×666; keep theme tokens (no hard-coded
  reference colours beyond existing danger/warn accents).

## Phase 2 — behaviour verification (needs fresh demo link)

Drive the reference demo and ours through identical synthetic scenarios and
record only functional outcomes (state transitions, visibility, timing):

- Intake order and timer start; vitals/Hx dismissibility.
- PE dialog: selection → confirm totals → findings; interval Hx cost.
- Order flow: no-match, broaden levels, candidate verification, qualifiers
  (route/frequency, IV-fluid continuous rule), duplicate-pending rejection.
- Results: pending → revealed timing per tab; unread badges and
  seen-marking only on viewing the correct tab; interrupt blocking.
- Clock: calendar "On", duration "In", next-result, as-needed; event
  interrupts; location move costs and IV gating.
- Final phase: auto-entry at last 2:00 (timed), manual end, expiry
  auto-submit with empty diagnosis, snapshot restore mid-final.
- Scoring/debrief field parity on synthetic cases (domains present in
  `scoreFor`/`reviewFor`).

Any reference behaviour that cannot be observed without extracting case
content stays as modelled in the 2026-12-24 plan §6 and is listed as
unverified, not guessed.

## Phase 3 — acceptance

- `npm run gate` green; CCS test suites green (engine/adapter/schema/
  progress-screen/case-view/layout).
- Playwright/Vite screenshots: case list, intake, workspace (desktop +
  narrow), debrief — no empty chrome strips, single top bar, monospace
  patient details visible.
- Fresh-link reference side-by-side for Phase 1/2 items; Tauri manual
  check for the 4rem-strip fix (custom titlebar area).
- Debrief/exam-summary parity items from Phase 2 recorded in
  `docs/CCS_CASE_DATABASE.md` known-differences table.
