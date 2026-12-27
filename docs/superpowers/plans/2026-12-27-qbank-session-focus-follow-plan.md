# Qbank session focus fixes — MingMing skin

Date: 2026-12-27. Scope: `public/assets/qbank.js` → `MingmingSessionScreen`
(the `mingming` appearance used by non-NBME/non-AMBOSS qbank skins).
Non-goals: changing the NBME/UWorld screen or the AMBOSS screen; changing
scoring, persistence, or session navigation semantics.

## Problems

1. **Question navigator does not follow prev/next.** The compact serial-number
   sidebar (`mingmingNavSidebar`) keeps its existing scroll position when the
   focused question changes. A session on question 14 can leave the sidebar
   showing serials around 50–65. The NBME screen's `QuestionNavigatorGrid`
   already follows the current question (`qbank-navigator-autoscroll.test.cjs`);
   the MingMing screen's inline sidebar has no ref or effect.
2. **Answered question hides its result stats.** In split view the left pane is
   the question stem + choices scroller. While the answer is being chosen, the
   pane focuses the choices. After submitting, `ReviewCorrectnessBadge`
   (Correct/Incorrect, answered-correctly %, time spent, version) renders below
   the choices. Dragging the split divider narrows the left pane, wrapping the
   choices taller and pushing that badge below the fold. The pane stays at the
   choices, so the user must scroll to learn whether they were right. The NBME
   screen already has a post-answer report-scroll effect
   (`qbank-answer-report-scroll.test.cjs`); the MingMing screen has neither the
   pane ref nor the effect.

## Behaviour contract

### 1. Navigator follow on prev/next

- When the user moves to the previous or next question (toolbar prev/next,
  `ArrowLeft`/`ArrowRight`, review-mode prev/next, and exam-mode auto-next
  since all route through `goToPrevQuestion` / `goToNextQuestion`), the
  sidebar scrolls so the current question's serial is fully in view.
- Scroll the sidebar's own scroll container only, using
  `nearestBlockScrollDelta` (minimal movement; no movement when already
  visible). Never scroll the window/page. Never steal focus. Assign
  `scrollTop` directly (instant; no smooth animation that WebKitGTK can cancel
  mid-jump, and reduced-motion safe by construction). No-op when the container
  has zero layout size (hidden/collapsed sidebar).
- Use a navigation nonce/ref rather than keying on `currentQuestionIndex`
  alone, so marking a question, answering, layout resize, explanation tab
  changes, and other re-renders leave the sidebar exactly where the user
  scrolled it. Clicking a serial is already in view and must not move the
  sidebar; `G`-number jumps also leave it alone unless the product owner wants
  them included later.
- Works for both `left` and `right` navigator placement and the mobile overlay
  (the element is the same; only positioning differs).

### 2. Question pane follows the answer stats

- After a question is answered in the MingMing screen, scroll only the left
  question pane so `ReviewCorrectnessBadge` below the choices is brought into
  view (nearest-block; if taller than the pane, align its top). Applies to
  both split and single-column layouts because both use the same left scroller.
- Do not scroll the right explanation pane, the window, or move focus.
  Assign the left pane's `scrollTop` directly (instant; avoids the submit
  relayout cancelling a smooth scroll); no-op if refs/geometry are missing.
- Fire only on an answer transition for the current question. Do not re-scroll
  when:
  - navigating in review mode;
  - switching back to an already-answered question (the per-question handled
    key already covers it; the normal question-change reset to top still
    applies);
  - resuming a session or restoring a transient appearance-switch snapshot
    (suppression marker consumed on restore).
- Use the same helper math and handled/suppress refs already used by the NBME
  screen; if extracting a helper is cheap, share the helper without altering
  NBME behaviour or its existing test anchors.

## Implementation plan

### Phase 0 — capture current source anchors (read-only)

- `MingmingSessionScreen` sidebar: `const mingmingNavSidebar = s.jsx("div", {`
  (around `qbank.js:22578`) — inner `div.flex-1.overflow-y-auto` maps
  `questions`, rows `h-10`; current row determined by
  `t === currentQuestionIndex`.
- `MingmingSessionScreen` left pane: `<div className={(splitScreenExplanations ? "flex-1 min-w-0" : "") + " overflow-y-auto overflow-x-hidden"}>`
  (around `qbank.js:22825`) — attach a ref here.
- `ReviewCorrectnessBadge` (`qbank.js:21071`) — currently accepts no ref; add
  an optional `containerRef` prop (or wrap it in a ref'd div at its sole call
  site around `qbank.js:22924`).
- Reuse `nearestBlockScrollDelta` (`qbank.js:15108`). Apply the result with a
  direct `scrollTop` write. Do not use `scrollIntoView`, `window.scroll*`, or
  cancellable smooth `scrollBy` animations.

### Phase 1 — navigator follow (commit 1)

1. Add `mingmingNavScrollRef` (sidebar scroller) and `currentNavItemRef`
   (current row) to `MingmingSessionScreen`.
2. Attach `mingmingNavScrollRef` to the sidebar's `div.flex-1.overflow-y-auto`
   and `currentNavItemRef` to the current row (keep existing row markup and
   `isCurrentQuestion` coloring untouched; existing
   `mingming-sidebar-navigator.test.cjs` anchors must keep passing).
3. Add `mingmingNavFollowNonceRef` (or state) incremented in
   `goToPrevQuestion` / `goToNextQuestion` (both normal and review paths).
   Add a `useEffect` keyed on that nonce that measures the scroller and current
   row and applies the scroll delta only when the row is out of view; guard
   zero client size; apply the delta with a direct `scrollTop` write.
4. Do not key the effect on `currentQuestionIndex` alone and do not scroll on
   sidebar item clicks or unrelated state updates.
5. Add `tests/electron/mingming-sidebar-follow.test.cjs` (or extend
   `mingming-sidebar-navigator.test.cjs`): extract the effect/helpers with fake
   DOM to prove off-screen prev/next scrolls minimally, already-visible is a
   no-op, hidden zero-size is a no-op, a far-away serial jumps the full
   delta with no `scrollBy` animation, only the sidebar scroller receives the
   scroll, no focus/window scroll, and nonces are bumped only by prev/next
   callbacks.

### Phase 2 — answer stats focus (commit 2)

1. Add `questionPaneScrollRef`, `answerReportRef`,
   `answerScrollHandledRef`, and `answerScrollSuppressRef` to
   `MingmingSessionScreen`.
2. Attach `questionPaneScrollRef` to the left question pane scroller. Pass a
   ref to `ReviewCorrectnessBadge` (root element) so the effect measures the
   badge, not the choices card.
3. Add the post-answer effect keyed on
   `isAnswered, currentQuestionIndex, currentQuestion?.id, isReviewMode`:
   skip when not answered or in review mode; use the
   `${currentQuestionIndex}:${currentQuestion?.id ?? ""}` handled key; consume
   the restore suppression flag; compute `nearestBlockScrollDelta`; apply it
   with `scrollTop += delta` (direct, no smooth animation); no focus/window
   scroll. It must run after the existing question-change scroll
   reset (same commit order) so the answer scroll wins on the answered render.
4. Set the suppression flag when restoring answered state in the resume
   handler and the transient appearance-switch restore path, matching the NBME
   screen, so opening/resuming never jumps to the stats.
5. Add `tests/electron/qbank-mingming-answer-report-scroll.test.cjs`:
   source/test extraction proving the pane + badge refs are wired, the effect
   skips `isReviewMode`, fires once per answered question, consumes restore
   suppression, and scrolls only the left pane directly with `scrollTop`.
   Keep `qbank-answer-report-scroll.test.cjs` (NBME) untouched/green.

### Phase 3 — verification

- Run targeted tests:
  `node --test tests/electron/mingming-sidebar-follow.test.cjs tests/electron/qbank-mingming-answer-report-scroll.test.cjs`
  plus existing navigator/report tests.
- Run `npm run gate` before each commit.
- In `npm run tauri:dev` (real DB bridge; Playwright cannot open a qbank
  session):
  1. Open a 100+ question MingMing-skin session; scroll the sidebar to
     serials 50–65; press next/prev (buttons and arrow keys) from question 14;
     confirm the current serial scrolls into view. Toggle mark, answer, resize
     the window, and switch explanation tabs; confirm the sidebar stays put.
  2. Split view, drag the divider narrow so choices wrap tall; answer a
     question; confirm the left pane scrolls to show Correct/Incorrect, time,
     and version, while the right explanation pane scroll position and focus
     are untouched. Walk next/prev across answered/unanswered questions and
     resume a session to confirm no unwanted jumps.
  3. Repeat with `prefers-reduced-motion` and with left/right navigator side;
     mobile overlay (small viewport) target scroll works when opened.

## Files

- `public/assets/qbank.js` (MingmingSessionScreen, ReviewCorrectnessBadge,
  reuse existing scroll helpers)
- `tests/electron/mingming-sidebar-follow.test.cjs` (new or extend
  `mingming-sidebar-navigator.test.cjs`)
- `tests/electron/qbank-mingming-answer-report-scroll.test.cjs` (new)
- this plan doc

## Risks / notes

- Do not confuse `MingmingSessionScreen` (the affected skin) with
  `UWorldSessionScreen` (NBME/UWorld skin, already fixed) or
  `AmbossSessionScreen` (separate UI; not in scope).
- Existing source-anchor tests in `mingming-sidebar-navigator.test.cjs`
  depend on exact markup strings; preserve them and add refs/props additively.
- No new localStorage keys or storage format changes.
- One concern per commit; both commits authored by
  `GulRungKhan <gulrungkhan@mingming.app>`.
