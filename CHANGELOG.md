# Changelog

All notable changes to MingMing will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/).

## [Unreleased]

---

## [0.16.5] - 2026-12-29
>
> ⚠️ **Before updating, export a backup of your progress** (Settings → Data export) and keep the exported file somewhere safe. This release renames internal routing/skin identifiers and migrates legacy values on read, but backing up first is the safe move before any update.
>
> **Release/distribution notice (DMCA):** the separate releases repository received a DMCA takedown notice from AMBOSS; until that is resolved, releases for this version are published from this code repository. The app does not ship any databases and does not promote or encourage using copyrighted material with this app — users supply their own schema-conforming resources and are responsible for them. As a precaution after the takedown, code identifiers that should not have been a problem were also renamed to generic schema names; the releases repository may be reinstated once the copyrighted content is removed.

### Fixed

- Session list no longer hides legacy sessions after platform-key rename. Session filtering now compares normalized platform values (`uworld`/`qbank`, etc.), so existing session history shows up again.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.16.5.apk` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.5/MingMing-0.16.5.apk) |
| Windows | `MingMing_0.16.5_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.5/MingMing_0.16.5_x64-setup.exe) |
| Linux (deb) | `MingMing_0.16.5_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.5/MingMing_0.16.5_amd64.deb) |
| Linux (rpm) | `MingMing-0.16.5-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.5/MingMing-0.16.5-1.x86_64.rpm) |
| Linux arm64 (deb) | `MingMing_0.16.5_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.5/MingMing_0.16.5_arm64.deb) |

## [0.16.4] - 2026-12-29
>
> ⚠️ **Before updating, export a backup of your progress** (Settings → Data export) and keep the exported file somewhere safe. This release renames internal routing/skin identifiers and migrates legacy values on read, but backing up first is the safe move before any update.
>
> **Release/distribution notice (DMCA):** the separate releases repository received a DMCA takedown notice from AMBOSS; until that is resolved, releases for this version are published from this code repository. The app does not ship any databases and does not promote or encourage using copyrighted material with this app — users supply their own schema-conforming resources and are responsible for them. As a precaution after the takedown, code identifiers that should not have been a problem were also renamed to generic schema names; the releases repository may be reinstated once the copyrighted content is removed.

### Fixed

- Restored qbank progress visibility for legacy no-manifest banks after the 0.16.3 platform-key rename. Progress alias lookup now resolves both canonical and legacy platform-prefixed keys (e.g. `uworld_*` / `qbank_*`), so existing progress rows are found again. No progress data was deleted.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.16.4.apk` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.4/MingMing-0.16.4.apk) |
| Windows | `MingMing_0.16.4_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.4/MingMing_0.16.4_x64-setup.exe) |
| Linux (deb) | `MingMing_0.16.4_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.4/MingMing_0.16.4_amd64.deb) |
| Linux (rpm) | `MingMing-0.16.4-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.4/MingMing-0.16.4-1.x86_64.rpm) |
| Linux arm64 (deb) | `MingMing_0.16.4_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.4/MingMing_0.16.4_arm64.deb) |

## [0.16.3] - 2026-12-29

> ⚠️ **Before updating, export a backup of your progress** (Settings → Data export) and keep the exported file somewhere safe. This release renames internal routing/skin identifiers and migrates legacy values on read, but backing up first is the safe move before any update.
>
> **Release/distribution notice (DMCA):** the separate releases repository received a DMCA takedown notice from AMBOSS; until that is resolved, releases for this version are published from this code repository. The app does not ship any databases and does not promote or encourage using copyrighted material with this app — users supply their own schema-conforming resources and are responsible for them. As a precaution after the takedown, code identifiers that should not have been a problem were also renamed to generic schema names; the releases repository may be reinstated once the copyrighted content is removed.

### Changed

- Resource routing vocabulary generalized to canonical schema names: manifest `adapter` values are now `qbank` / `exam-qbank` / `study-qbank` (type `qbank`), and `article` / `article-parts` / `drug-reference` / `clinical-workflow` / `textbook` (type `library`); `flashcard` and `ccs` unchanged. Legacy adapter/appearance values are still accepted on read for existing packages.
- Appearance values generalized to `exam` / `study` / `mingming` (legacy `nbme` / `amboss` accepted on read). Skin selection remains manifest preference or per-bank user choice (default Mingming).
- Code, CSS class names, docs, and schema docs updated to the canonical names; DB-stored legacy content classes are rewritten at ingest so existing libraries render unchanged.
- Update checker uses the primary code-repo release endpoint only.

### Docs

- Added README disclaimer (schema-only tool; no databases/content distributed; user responsible for supplied resources; no publisher affiliation).
- Schema docs updated with canonical adapter values and legacy-accepted notes.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.16.3.apk` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.3/MingMing-0.16.3.apk) |
| Windows | `MingMing_0.16.3_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.3/MingMing_0.16.3_x64-setup.exe) |
| Linux (deb) | `MingMing_0.16.3_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.3/MingMing_0.16.3_amd64.deb) |
| Linux (rpm) | `MingMing-0.16.3-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.3/MingMing-0.16.3-1.x86_64.rpm) |
| Linux arm64 (deb) | `MingMing_0.16.3_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing/releases/download/v0.16.3/MingMing_0.16.3_arm64.deb) |

## [0.16.2] - 2026-12-28

> ⚠️ **Before updating, export a backup of your progress** (Settings → Data export), and keep the exported file somewhere safe until you've used this release for a while. This release changes how session progress is stored internally (elapsed time and exam state now live in their own scoped records, migrated automatically from the old format) and tightens how unrecognized resources are handled (a resource without a manifest or a recognizable legacy shape now refuses to open instead of being guessed). Your existing progress migrates in place and nothing is deleted by the update itself — but if anything looks missing after updating, restore from your backup and let us know what happened.

### Security

- Renderer filesystem access is confined: media/database reads can only reach files inside the app's content roots (path traversal and symlink escapes rejected), raw arbitrary read/list/write/delete commands were removed, chunked imports have a total-size cap with startup cleanup, and the external-link opener only accepts http/https URLs.
- Content databases: only `local:` resource ids resolve, registration rejects absolute paths and root escapes, the arbitrary-SQL `db_exec` command was removed, `db_query` now enforces read-only statements (writes and ATTACH rejected in Rust) with row/byte result caps.
- Added a Content Security Policy for the desktop webview (previously none): scripts limited to app assets plus the hashed inline theme bootstrap, connections limited to the Gemini, release-check and opt-in online-source endpoints plus the local content scheme.
- The Gemini API key is now sent in the `x-goog-api-key` request header instead of the URL query string.
- Untrusted study content is parsed inertly (DOMParser) so reading a question or article can no longer trigger subresource/network fetches during parsing.
- Independent-review mode now strips answer keys inside the AI context builder itself, so no caller can accidentally leak correct answers to the model.

### Added

- Web/PWA parity: the WASM worker now implements the AI library commands (`db_ai_*`), full TOC index echo, and Rust-accurate system listing — AI library grounding works on the web build too. Storage fallback reasons (OPFS/lock contention) are now surfaced in diagnostics instead of failing silently.
- Accessibility: stack-aware focus trap with focus restoration for nested dialogs, dialog `aria-labelledby` labelling, visible `:focus-visible` rings, `aria-current` navigation state, polite live regions for status text, and a ref-counted scroll lock so stacked overlays no longer unlock scroll under each other.
- Release pipeline safety: the release workflow now runs the full gate before building or publishing anything, and CI additionally builds the PWA, asserts Tauri staging completeness (including a vendor-facade corruption tripwire), smoke-boots the app headlessly, and builds the WASM core.

### Changed

- Unknown resources fail closed: a folder that is neither a declared resource nor a recognizable legacy layout no longer gets guessed as a question bank; it logs a warning, refuses to open, and appears under an "Unknown / Other" group in the resource manager.
- Reader/list screens: large-library root tables of contents now page completely by keyset cursor (categories in full, articles incrementally) instead of showing only the first page or eagerly scanning the whole tree; the legacy library adapter gained the same paging/search contract (its hard 50-row truncation is gone).
- Theming: the app theme now wins over OS light/dark mismatches (the `prefers-color-scheme` blocks that leaked dark styling and hammer icons into the wrong theme are retired), reader highlight/callout colors derive from theme tokens (worst-case highlight contrast was ~1:1 under mismatch, now 5.5:1+), and homescreen cards have a single styling source with correctly scoped header rules.
- Session storage: elapsed time and exam state have one owning row each (no divergent blob copies), unchanged writes are skipped, in-progress exam state now survives backup/restore, and a stuck reset flag that could wedge Reset Progress is fixed.
- Memory hygiene: the resource-event replay queue is bounded and pruned when resources reappear, the image cache has a byte budget with revoke-on-replace and a real `dispose()`, and the keyboard caret has a proper destroy/disable lifecycle (its observer keeps running no longer).
- AI settings observation in question sessions consolidated from three interval pollers into one shared ref-counted poller (same behaviour, less wake-up churn).
- Removed dead surface: two unused Tauri commands, six unused exports, dead npm scripts, and the misspelled gate `--skip taurlint` key (now `--skip tauri-lint`).
- Page colours in session/article side settings are now filtered by app-theme category: light app themes offer only whitish page colours, dark app themes only dark page colours (plus the follow-app option in both). A stored colour from the other category falls back to follow-app until you pick again — switching themes back restores it.

### Fixed

- Session completion now actually runs EPC recalculation (it previously threw on a destructuring mistake and was silently swallowed — and would have stored impact under the wrong key).
- Deleting all sessions for a bank removes every per-session artifact (answers, order, time, exam state, pending answers, active references) instead of orphaning them; single-session delete/abandon now cleans satellites too.
- Linked question sets are never split by client-side status filtering in any bank type (the Amboss-style branch used raw slicing).
- Question-load races: forced reloads bump a load token so a stale in-flight response can no longer overwrite newer session state or clear its loading flags; a failed Amboss session start now resets its started flag so retry works.
- CCS: restoring an expired final phase no longer mints a fresh final window; opening a different case while a run is active now asks for confirmation instead of silently overwriting the resume snapshot (exam starts protect single-case and completed-summary state too); exam advance surfaces and skips missing cases instead of silently completing the whole run; case search matches numeric ids on old and new banks; open-ended advance is a true no-op; double-finish is idempotent at the engine level.
- Quick Resume from Home now lands drug-reference and topic-screen libraries on their own home screens (it previously always opened the generic reader).
- Rate-limit handling: selecting an API key no longer clears all cooldowns when every key is limited; existing retry/cooldown machinery governs waiting.
- Online sources: result budgets charge the serialized payload actually sent (previously title-text only, so caps were undercounted), NCBI metadata is delimited as untrusted data, and abort signals now abandon in-flight online results instead of applying them.
- AI cache: clearing is scoped to one bank across memory and disk consistently (previously disk/memory could diverge or clear different banks), dead legacy walkthrough bulk APIs were pruned, and sidecar compaction no longer double-counts dropped rows (well-formed legacy rows were verified preserved).
- AI pane toolbar: the grounding and prefetch buttons no longer render as solid white blocks (icon and fill shared one accent token — white-on-white in modern-dark, blue-on-blue in classic dark); both now share the standard ghost/tinted icon-button treatment at a consistent size. The chat entry field border and disabled send button are visible again, and toolbar/composer controls gained proper focus rings.
- Homescreen cards: equal heights within a row, Quick Resume promoted above the card grid as a centered hero row that expands horizontally when both an article and a bank resume exist, and themed corner radii/shadows restored on cards after the stylesheet reconciliation.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.16.2.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.2/MingMing-0.16.2.apk) |
| Windows | `MingMing_0.16.2_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.2/MingMing_0.16.2_x64-setup.exe) |
| Linux (deb) | `MingMing_0.16.2_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.2/MingMing_0.16.2_amd64.deb) |
| Linux (rpm) | `MingMing-0.16.2-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.2/MingMing-0.16.2-1.x86_64.rpm) |
| Linux arm64 (deb) | `MingMing_0.16.2_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.2/MingMing_0.16.2_arm64.deb) |

---

## [0.16.1] - 2026-12-27

### Changed

- Sidebar spacing and button sizing scale with viewport height (`clamp()`), so the full menu fits on laptop/landscape screens; the nav only scrolls as a fallback on very short windows, with the footer pinned.
- CCS tab landing pages follow the shared tab layout: standard content padding, count-line spacing, shared `.mm-tab-grid` / `.mm-tab-card` styling for case cards, and shared resource-card footer, fallback-icon and badge conventions.

### Fixed

- MingMing question navigator scrolls the full distance to the current serial on prev/next, including far-away serials, and leaves the sidebar alone on unrelated renders.
- MingMing split-pane left view scrolls to the post-answer stats badge after submitting an answer; restore/review paths stay put.
- Both scrolls now write `scrollTop` directly so WebKitGTK re-render relayout cannot cancel them mid-animation.
- Short landscape/laptop screens can reach the bottom of the app sidebar instead of clipping it off-screen.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.16.1.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.1/MingMing-0.16.1.apk) |
| Windows | `MingMing_0.16.1_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.1/MingMing_0.16.1_x64-setup.exe) |
| Linux (deb) | `MingMing_0.16.1_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.1/MingMing_0.16.1_amd64.deb) |
| Linux (rpm) | `MingMing-0.16.1-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.1/MingMing-0.16.1-1.x86_64.rpm) |
| Linux arm64 (deb) | `MingMing_0.16.1_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.1/MingMing-0.16.1_arm64.deb) |

## [0.16.0] - 2026-12-26

### Added

- **CCS case banks (Step 3-style).** New `ccs` content type/adapter: import a single-file CCS SQLite bank (`manifest.json` + `ccs.db`) through normal Resources ZIP import, browse imported CCS resources/cases in the Clinical Case Simulations tab, run timed/untimed cases with order entry, chart/results, vitals, PE, location flow, and a debrief/summary view. Exam-run flow is supported from case metadata (`exam_case_ids`/`exam_minutes`) with persisted exam progress.

### Changed

- Home/sidebar CCS entry renamed to Clinical Case Simulations / Clinical Cases and uses the stethoscope icon.
- CCS resource cards show manifest icon, tags, description, publisher, and systems/cases counts.
- CCS workspace: single top bar (no duplicate session/footer bars), simulated patient clock in Obtain Results and bottom-left status, real elapsed/remaining time bottom-right, location shown in Change Location button, Lucide action icons (stethoscope/clipboard-list/flask-conical/map-pin), and single-viewport layout (panels scroll internally).
- CCS case cards redesigned: vignette-first, small monospace patient line below, score pill only after an attempt (assisted labelled); removed "New"/yield badges and bold name heading.
- Patient/case content (intake, vitals, notes, results, order/tx tables, timeline) renders in monospace.

### Fixed

- CCS catalog persistence/registration on restart (async catalog load + manifest-backed registration).
- CCS backup restore now rescopes CCS progress/active/exam keys correctly.
- CCS case search includes patient name and alias-equivalent result rows are visible.
- Timed manual End Case now sets a final-orders deadline and auto-expires correctly; final-phase restore preserves remaining final window.
- "See patient later / as needed" advances when no modeled case end exists.
- CCS case-list open no longer flashes "No cases found"/wrong icon; case loading uses a single fetch with in-flight schema dedupe.
- FTS search fallback no longer mutates cached adapter schema state; case-list filters pushed into SQL.
- Stranded exam runs are sanitized against loaded cases; exam stored results trimmed (no dxk leak, id-only review lists, capped log).
- Session chrome padding strip removed when top bar is hidden (`chromeHidden` main padding + legacy 1rem cancel on CCS root).

### Docs

- Added CCS case-bank schema reference: `docs/CCS_CASE_DATABASE.md`.
- Published CCS schema in the releases repo docs.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.16.0.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.0/MingMing-0.16.0.apk) |
| Windows | `MingMing_0.16.0_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.0/MingMing_0.16.0_x64-setup.exe) |
| Linux (deb) | `MingMing_0.16.0_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.0/MingMing_0.16.0_amd64.deb) |
| Linux (rpm) | `MingMing-0.16.0-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.0/MingMing-0.16.0-1.x86_64.rpm) |
| Linux arm64 (deb) | `MingMing_0.16.0_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.16.0/MingMing_0.16.0_arm64.deb) |

## [0.15.4] - 2026-12-24

### Added

- **USMLE simulation rework.** 20-question blocks with the remainder last and linked sets never split, 90 seconds per question of each block's actual size, a 60-minute break pool charged only while on break with overtime deducted, no Submit (choices stay editable until the block ends), a block-end lock, per-block read-only review navigable between blocks, a summary built from the real consumed subjects/systems, and full exam-shape persistence (also fixes a resumed Step 2 session falling back to Step 1).
- **AI flashcards from missed questions.** Up to 20 cards generated one request at a time into the `AI - Missed questions` deck, tagged AI, Missed, system and session date; the run is verbose, single-progress, survives leaving the screen, and skips a failed card gracefully.
- **Digest notes.** The wrong-answer digest card can be saved to the notebook, and Settings → AI can auto-save every finished digest once.
- **Study recommendations from the per-bank library** with guarded doc-id matching and an opt-in AI picks ranking.
- **Related-article suggestions** in the in-session library window.
- **Reader AI quote marks** and consulted-reference lines.
- **Desktop back shortcut** (`Alt + ←`), handled by the deepest surface first.
- Per-block average time display in the score report (`Xs avg` when time spent is available).
- Blueprint comparison empty state when no categories are mapped.
- `ExamCountChip` component for color-coded correct/incorrect/omitted counts.
- `examBlockSummary` and `formatExamClock` helpers for block time tracking.
- `ConfirmationModal` optional `className`, `confirmTextColor` and `cancelTextColor` props.

### Changed

- Keyboard shortcuts are listed inline in Settings instead of behind a dialog.
- The update dialog renders changelogs as safe markdown and adapts to the viewport height.
- The document id moved from the article title row into the reader top bar.
- The AI settings are split into separate cards; explanation rows are back to the original style.
- Contrast of the AI surfaces was rebuilt across all themes.
- The question navigator follows the current question; the post-answer report scrolls into view.
- Score report header uses `var(--bg-secondary)` directly and has a solid background.
- End Block modal confirm/cancel buttons enforce readable contrast across all 8 themes.
- `AnalyticsSectionCard` supports `mode="distribution"` and shows the "No questions in this session" empty state.
- Block review rows now show the average time per question column.

### Fixed

- **Android crash when the AI used NCBI tools.** The client now verifies against bundled Mozilla roots instead of the uninitialized Android platform verifier.
- The in-session library modal was rendered behind the session after the layering change.
- Near-white AI message bubbles in dark themes.
- The library suggestion search always came back empty (multi-term AND query, and it ignored the per-bank AI library).
- The missed-card batch aborted when leaving the results screen.
- End Block dialog no longer stays mounted across Resume, preventing double-finalization of the next block.
- Report page block table now includes the average time per question column.
- Blueprint comparison shows an informative message when no items are mapped.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.15.4.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.4/MingMing-0.15.4.apk) |
| Windows | `MingMing_0.15.4_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.4/MingMing_0.15.4_x64-setup.exe) |
| Linux (deb) | `MingMing_0.15.4_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.4/MingMing_0.15.4_amd64.deb) |
| Linux (rpm) | `MingMing-0.15.4-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.4/MingMing-0.15.4-1.x86_64.rpm) |
| Linux arm64 (deb) | `MingMing_0.15.4_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.4/MingMing_0.15.4_arm64.deb) |
| Linux arm64 (rpm) | `MingMing-0.15.4-1.aarch64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.4/MingMing-0.15.4-1.aarch64.rpm) |

## [0.15.3] - 2026-12-22

### Added

- **Online sources (NCBI), opt-in.** The AI can search PubMed and read abstracts, then search PubMed Central and traverse full text by outline, passage search and passage reads. Off by default, Tauri-only, confined to one NCBI host through a fixed Rust command; derived search terms only; results cached and rate-limited. Online citations open the article externally.
- **Reader AI chat.** Right-hand split above 680px, bottom sheet below, full-screen on mobile. Selected article text can be sent with the Ask AI action. Per-article RAM history, grounded in the open library, with source chips.
- **Library figures for the AI.** Articles are indexed with captioned figures; the AI can search captions and read a figure. Figures it actually read appear under its answer - local images inline, remote ones as links only.
- **Model choice.** A preferred model in Settings → AI, plus Refresh to list the models the API key can use. Auto keeps the fallback chain.
- **Independent review.** Hide the marked answer, your answer and the provided explanation from the AI so it reasons from the question and selected sources.
- **Short AI explanations.** An optional 120-180 word mode with the same structure and teaching method.
- **Send question images** setting, now honoured by both AI paths.
- **Stop control** for a running AI request, in the composer.
- **Verified library quotes.** The AI must quote exact source text; verified quotes are highlighted with the walkthrough colour, unverified or non-inline quotes are listed at the end.

### Changed

- AI status is one shared line naming the tool and source; diagnostics live in the header with honest counters (question references vs library sources, tool calls, retrieved docs, rounds, chars, quote matches, last model, online rows).
- AI library controls sit in the header and disappear when grounding is off.
- The reader AI pane follows the article typography.
- "Official explanation" is now "Provided explanation"; "Official answer" is "Marked answer".
- Larger tool budgets: library 10 calls / 40 000 chars (explanation 8 / 30 000), online 12 network calls / 10 calls / 40 000 chars.

### Fixed

- Model fallback advances per model before benching a key; 403 is authorization; retries back off with Retry-After/RetryInfo; the real API error is shown.
- AI explanations are reused across revisits and relaunches (stable identity, provenance fallback, persistence lifecycle, sidecar compaction and dedupe).
- Tool-turn ordering (400), forced final answer at the round cap, history windowing.
- One search hit can no longer consume the whole library budget.
- Shared markdown renderer: sup/sub, entities, protected math, table pipes; no model HTML execution.
- Cache-key bank collisions, stale chat responses, per-bank chat scope.
- Modern Dark/Light contrast, AI tab spacing and scrollbars, flashcard sheet anchored right.
- Backup import refuses the AI key store; Reset keeps AI settings, prompts and per-bank preferences.

### Under the hood

- New modules: shared chat core, tool router, online tools, article index, quote verification, diagnostics builder, reader chat UI.
- Rust: confined NCBI transport, read-only AI library handle, per-bank explanation sidecar.
- Gate: eight steps, about 1 500 tests.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.15.3.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.3/MingMing-0.15.3.apk) |
| Windows | `MingMing_0.15.3_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.3/MingMing_0.15.3_x64-setup.exe) |
| Linux (deb) | `MingMing_0.15.3_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.3/MingMing_0.15.3_amd64.deb) |
| Linux (rpm) | `MingMing-0.15.3-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.3/MingMing-0.15.3-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.15.2] - 2026-12-21

### Added

- **AI lives in the explanation pane.** The floating AI chat and its draggable modal are gone. The explanation pane has `Explanation | AI` tabs; the AI tab holds the AI explanation card, the chat, suggested prompts, tool activity and source chips. AI Overview stays under the question stem.
- **Per-bank Auto AI explanation.** A bank can prefetch its AI explanation as soon as a question loads, reveal it only after submit, and cache it. Persisting explanations is optional and, when on, writes a separate `ai-explanations.jsonl` beside the bank database - never IndexedDB. Chat is never persisted.
- **Grounded AI with confined library access.** The AI can search and read only the library selected for that question bank, through a dedicated read-only SQLite handle with fixed commands. It ranks candidates from several queries, reads long articles by outline and passage instead of truncating them, and cites the documents it actually retrieved.
- **Reader AI chat.** The article reader splits into article + AI chat on the right (bottom sheet at narrow desktop widths, full screen on mobile), resizable and remembered. Selected text can be sent with one action, and the chat is grounded in the open library, with per-article history in RAM.
- **Editable AI prompts.** Chat and explanation prompts can be edited in Settings → AI, with variable hints, validation and reset. Safety guardrails stay fixed and are appended in code.
- **AI settings.** Model preference with `Refresh` from the Gemini model list, independent review (hide the official answer and explanation from the AI), short explanations, send-images, explanation persistence and library grounding.
- **AI diagnostics** in the qbank AI tab and the reader pane: references, library registration, tools declared, tool calls, retrieved documents, quote matches and last error - counts and state only.
- **Study extras.** An AI digest of missed questions on results, attempt-aware tutor context, AI answers that become flashcards or notes, and verified library quotes highlighted in AI answers.

### Changed

- Question references load before the AI explanation, not only after answering.
- The reader's AI library id is normalized from its real path; sending is gated while it registers, with a retry.
- Prompt editors stay collapsed until clicked; the AI policy and disclaimer moved into the AI policy and data card.
- The reader AI pane follows the article's typography and font size.

### Fixed

- Gemini rejected requests with an empty contents array; tool turns are now ordered correctly, and a capped tool loop forces a final text answer.
- Exact AI service errors (rate limits, server demand) reach the UI instead of a generic message.
- Long chats are windowed, and context-length errors are not retried.
- Question images are fetched only from app origins, with a size cap and abort signal.
- Backup import refuses the AI key store; Reset Progress keeps AI settings, prompts and per-bank preferences.
- Cache keys no longer collide between banks; newer cached explanations are not overwritten by older disk rows; TOC tool output counts against the character budget.
- Stale chat responses cannot write into the next question; chat history is scoped per bank.
- Modern Dark and Modern Light accent controls are readable in every theme; the AI tab no longer leaves wasted margins or nested scrollbars.
- The reader can search a library by doc id, and the doc id is shown in the article header.
- The in-session flashcard sheet is pinned to the right edge instead of relying on utility class order.

### Under the hood

- New AI modules for prompt registration, bounded context, explanation caching, article indexing, library tools and grounding, quote verification, block digest, a shared chat core/UI and the reader chat.
- Rust: confined read-only AI library commands, a per-bank AI explanation sidecar, and a document column resolver.
- The gate now has eight steps and about 1,200 tests.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.15.2.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.2/MingMing-0.15.2.apk) |
| Windows | `MingMing_0.15.2_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.2/MingMing_0.15.2_x64-setup.exe) |
| Linux (deb) | `MingMing_0.15.2_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.2/MingMing_0.15.2_amd64.deb) |
| Linux (rpm) | `MingMing-0.15.2-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.2/MingMing-0.15.2-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.15.1] - 2026-12-20

### Added
- **Two theme families in Settings → Appearance.** Modern and Modern Dark (flat cool neutrals with an indigo accent) plus Khyber Light and Khyber (warm porcelain and oxblood maroon with a rose accent). The picker now previews each theme with a four-colour swatch, grouped by family.
- **One theme registry** (`app-themes.js`) drives the Settings picker, the local menu, the boot script default and the light/dark metadata, so a theme is described in a single place.
- **Depth profiles for the new themes.** Modern, Modern Dark, Khyber and Khyber Light now tune card radius, theme-tinted elevation shadows, hover lift, press depth and pointer tilt from one token set. The effect covers Home cards, tab cards, shared cards, the sidebar, settings cards and chips, theme previews and the rounded-control scale in Modern, Khyber, Light and Dark; Modern stays flat, Khyber tilts up to 6°, and it runs only on fine pointers and respects reduced motion.

### Fixed
- **Light/dark chrome follows the palette, not the theme name.** The status bar, toaster and native controls no longer treat every theme except "Light" as dark, which used to give a light custom theme dark chrome.
- **The boot script no longer keeps a second colour map.** It only sets `data-theme`; the palette paints the boot background.
- **Accent controls in Modern Dark.** Selected buttons, chips and switch thumbs use the theme's accent foreground instead of hardcoded white, so a light accent no longer renders white-on-white. Quick Resume and the tab search fields also follow the theme radius.

### Changed
- **Slimmer tab headers.** The shared header band lost its oversized padding, icon chip and title scale. On phones the header action labels (Refresh, Import) and the per-category storage chip names collapse to their icons instead of wrapping the row.
- **Search moved into the tab header.** Libraries, Qbanks, Flashcards and Notebook now put their search field in the page header band, matching Settings, instead of a row below it. On narrow screens the header row wraps and the field takes the full width.

### Under the hood

- **Codebase-wide audit and hardening.** Six parallel readonly audits drove fixes across the session engine, reader, flashcards/notes, storage and the Rust bridge: no silent lost writes or catalog wipes, atomic backup restore, idempotent note restore, one progress scope, correct session paging and order, per-library article caching, bounded reader caches, sanitized content HTML, confined local file serving, read-only content DB support, deterministic search order, one IndexedDB connection, wasm request timeouts, and one shared button/back/control vocabulary.
- **A gate that can fail.** AST import checking, mapDeps errors, a barrel-import guard and behavioural tests replaced grep-only checks: eight gate steps, ~550 tests.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.15.1.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.1/MingMing-0.15.1.apk) |
| Windows | `MingMing_0.15.1_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.1/MingMing_0.15.1_x64-setup.exe) |
| Linux (deb) | `MingMing_0.15.1_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.1/MingMing_0.15.1_amd64.deb) |
| Linux (rpm) | `MingMing-0.15.1-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.1/MingMing-0.15.1-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.15.0] - 2026-12-17

### Added
- **Resources section.** A new sidebar screen imports and refreshes databases, groups installed resources into Notebook / Libraries / Question Banks / Flashcards, shows each resource's id and on-disk size, and opens a details sheet. Deleting a resource is permanent and also purges its saved progress, highlights, answers and session data after a warning; the notebook can never be deleted. Import/refresh moved out of Settings.
- **Quick Resume on Home.** One compact Continue card, tinted with the active theme's accent, offers the most recent resumable qbank session and the last article read (article/UpToDate libraries only) as two side-by-side actions with a caption each. It only appears when the activity is under five hours old, never shows ended sessions, survives an app restart, and hands the target to the Qbanks or Libraries screen. The dismiss sits on the card's top-right corner without squeezing the content.

### Changed
- **Notes editor images:** the image button now takes image files from disk (or multiple files), and pasted images are inserted too. Images are stored inline as data URLs, so a note and its backup stay self-contained; URL insertion remains for links.
- **Lab values are monospace**, including the lab values modal and its tables.
- **Page colours re-point the whole UI token set** on the document while a session is open: the settings menu and every portaled modal (AI, library, flashcards) follow the page colour live, with matched background/foreground pairs, and the session surface uses the page colour as its background.
- **The highlighter toolbar shows five user-chosen colours.** The choice UI is a modal in Settings → Preferences → Highlights: one row per colour with a tick, swatch, name and hex (max five), plus a custom colour wheel/hex field. The palette adds teal, brown, cyan, lime and gray, and the session settings list only the chosen colours. Multicolor and auto-highlight still switch each other off, but neither toggle is disabled.
- **Settings is now sectioned.** Profile, Appearance, Study, Reading & input, AI, Data & updates, and Keyboard shortcuts replace the General/Preferences tabs, with a two-pane rail on wide screens, search in the shared page header, grouped cards, and sub-pages for the per-bank mappings and content fonts. App-wide shortcuts now have their own section at the end.
- **About App is now About:** a centred MingMing wordmark with the version and platform on one line, a short description, and a grouped action set (website, copy link, What's new, features, releases, source code, report an issue, open-source notices, AGPL-3.0 license, Telegram, Donate). It adds an update check, copyable diagnostics, a "What's new" dot until seen, a privacy details view, cached documents (offline after first load), a markdown changelog with a version selector, structured license notices with an AGPL summary, and a focus-trapped dialog that closes on Esc, the close button or the backdrop.

### Fixed
- **Resources screen:** a successful deletion is reported (and its saved-data purge can no longer turn it into an error), the Refresh button shows its own running state instead of a stray message, the native catalog manager is refreshed correctly, groups are ordered Libraries → Question Banks → Flashcards → Notebook, the Libraries group reuses the Home library icon, and the Import button uses the import (down) arrow.
- **Primary buttons keep their accent background on hover**, so white labels stay legible in light themes.
- **Highlight colour picker:** centred on the viewport, compact, without the blurred backdrop; the max-five warning sits above the custom colour field; chosen-colour chips scale down on narrow screens.
- **Home card widths on tablets.** The 360px cap is gone, so cards use the same 620px cap as laptops from 641px up instead of leaving wide side margins.
- **Weekly backup reminder.** It now re-checks every hour and whenever the app regains focus, so it still appears once a week has passed even if the app was left running. Previously it was checked once, three seconds after launch.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.15.0.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.0/MingMing-0.15.0.apk) |
| Windows | `MingMing_0.15.0_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.0/MingMing_0.15.0_x64-setup.exe) |
| Linux (deb) | `MingMing_0.15.0_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.0/MingMing_0.15.0_amd64.deb) |
| Linux (rpm) | `MingMing-0.15.0-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.15.0/MingMing-0.15.0-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.14.18] - 2026-12-12

### Fixed
- **The caret returns to the explanation after submitting an answer.** The editor guard no longer blocks placement when a button or tab has focus, and the placement retries long enough for async explanation content.
- **Links and images are caret units.** When the caret reaches a hyperlink or an image it is outlined, arrows keep moving through it, and Enter opens it (link or image viewer) without leaving a selection behind.
- **Keyboard caret in tables and across blocks.** Word moves now treat block boundaries (table cells, paragraphs, list items) as word separators, so a move no longer merges the end of one cell with the start of the next or skips a row.
- **Shift-selection no longer drops on direction change.** While extending a selection, arrow keys stay owned by the caret even when it cannot move (start of content, covered position), so the question-navigation shortcut cannot fire mid-selection.
- **The caret no longer floats above the app chrome.** Its overlay clears the full-screen content portals, and it is hidden whenever a top/bottom bar or a modal (image, note editor) covers its point, so it reads as part of the text.
- **Qbank highlights no longer drift after leaving a question.** Anchor offsets and the wrapping walk now count text inside existing highlight marks (marks keep their text in the DOM), so restoring several highlights in a row no longer shifts each one by the length of the previous ones. The anchor is also computed after *Highlight full words* expands the range.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.14.18.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.18/MingMing-0.14.18.apk) |
| Windows | `MingMing_0.14.18_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.18/MingMing_0.14.18_x64-setup.exe) |
| Linux (deb) | `MingMing_0.14.18_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.18/MingMing_0.14.18_amd64.deb) |
| Linux (rpm) | `MingMing-0.14.18-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.18/MingMing-0.14.18-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.14.17] - 2026-12-11

### Added
- **Notebook is a real feature.** Notes are stored in `local-databases/notebook/notes.db`, a normal library database the article reader can open. A **Notebook** card on Home (and a drawer item) lists every note by topic/subtopic, searches them, and opens one in the reader.
- **Topics, subtopics and tags for notes**, editable in the editor and shown as a tree in the reader.
- **Compact notes editor:** toolbar above the title, grouped icon buttons with an overflow menu, themed dropdowns, per-note drafts, and Save / Cancel / Discard / Keep-draft that warns before losing edits.

### Changed
- **The notes editor is just the editor.** The notes list/sidebar is gone from it; browsing stays in the Notebook tab.
- **"My Notebook" is now "Take note"** on the question-bank note button, and the highlighter toolbar action is **Add note**.
- **One notebook icon.** Every notebook action (Home card, Notebook tab, qbank, reader header) now uses the same Lucide notebook icon.
- Sending a selection to the notes editor now keeps its formatting (bold, headings, lists) instead of flattening it to plain text.
- Existing notes in `mingming_notebook` are imported into `notes.db` once (verified count) and the legacy key is cleared afterwards.
- The JSON backup exports notes from `notes.db` and restores into it; backups made before this change still import.
- The reader's notebook panel now uses the new editor.

### Removed
- The old in-reader notebook editor and the unused qbank note auto-save service.

### Fixed
- **The notebook no longer appears in the Libraries tab.** It keeps its manifest (the reader needs the schema mapping) but is filtered out of the library list.
- **Bold text renders in the note viewer.** Whole-bold paragraphs were being collapsed into headings; that rewrite is skipped for notes, so they keep the app-wide bold weight and accent colour.
- **Note edits take effect immediately.** The reader's 30-minute document cache is invalidated when the editor closes and the note view is remounted.
- **The editor toolbar shows the active style** (bold, italic, H1/H2/H3, lists, quote, code) in the accent colour.
- **Dark-mode dropdowns in the notebook are legible.** Native selects (white text on a white popup on WebKitGTK) are replaced with a themed dropdown list.
- **The note viewer keeps only useful chrome.** The library sidebar, Notebook and Bookmark header buttons are hidden while reading a note. The header's library button becomes a **Notebook** button that returns to the Notebook tab, and the header shows the note's title instead of "My Notebook".
- **Keyboard cursor no longer blocks typing in editors.** With the keyboard cursor on, the caret could take the insertion focus from the AI chat box, notebook editor or flashcard creation tool after a re-render, so keystrokes arrived but nothing was typed. A focused text editor now owns the selection and the caret stays out of the way.
- **No duplicate blinking caret in the notebook editor.** The overlay caret (multicolor when enabled) is no longer painted on top of an editor's own caret while that editor is focused.
- **Qbank highlights no longer jump to another copy of the same phrase.** Highlights now store a global text offset plus surrounding context, and restore resolves that anchor instead of taking the first `indexOf` match. Existing highlights without the new anchor still fall back to context matching.
- **Article highlights now land on the occurrence you selected.** Repeated words/phrases in long articles are disambiguated by the full section prefix instead of the local text node. Keyboard highlights also use the live selection, so a multi-word Shift+arrow selection is no longer reduced to one word (which showed up with multicolor highlighting).

### Changed
- **Keyboard selection no longer highlights the word it stops before.** *Highlight full words* now expands only boundaries that sit inside a word, so a caret resting at a word start leaves that word out of the highlight.
- **Keyboard cursor follows the explanation.** Submitting an answer now places the caret at the start of the first visible paragraph of the explanation. Word-by-word movement always lands at the **start** of the next/previous word, instead of sometimes stopping at a word's end.
- **Shorter update-prompt snooze.** Choosing "Ask later" now suppresses the startup update prompt for 8 hours instead of the rest of the calendar day (up to 24 hours). A manual "Check now" still always runs.
- **Header toggle on the settings screen.** The top-right button now switches between Settings (on Home) and Home (on Settings), so it always takes you back instead of leaving you on the same screen. Both icons come from the Lucide library, and the redundant Home button in the Settings heading has been removed.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.14.17.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.17/MingMing-0.14.17.apk) |
| Windows | `MingMing_0.14.17_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.17/MingMing_0.14.17_x64-setup.exe) |
| Linux (deb) | `MingMing_0.14.17_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.17/MingMing_0.14.17_amd64.deb) |
| Linux (rpm) | `MingMing-0.14.17-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.17/MingMing-0.14.17-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.14.16] - 2026-12-09

### Added
- **More highlight colours.** Pink (`#f8bbd0`) and Red (`#ef9a9a`) added to the shared highlighter palette. The row is ordered by most-recent use (last five kept), and the slide layout shows five at a time.
- **Highlight toolbar layout preference.** Settings → Preferences → Highlights chooses between a slidably scrolling colour row (default) and a wrapped multi-row. Stored as `highlightToolbarLayout` in `MM_qbank_quiz_settings`.

### Changed
- **Bank header on phones.** Manifest tags/version badges are hidden below 640px and a long bank name is clamped to two lines, so the header no longer crowds the question count on narrow screens. Wide screens are unchanged.
- **Topic filter is optional.** Settings → Preferences → Topic filter hides the Topic source in the session builder. When off, topic filtering is fully disabled: the Topic selector is not rendered, saved topic selections are ignored, and questions under the selected subject/system are not filtered by topic.
- **Grouped system filters.** Systems named `Main (Subsystem)` now show as one expandable entry in the Source filter (and as `<optgroup>`s in the Filter Questions system select). Selecting the main selects every subsystem, individual subsystems can still be selected, and plain system names stay flat.
- **Question bank tabs.** "Create Quiz" is now "Create Session", and the order is Create Session, Sessions, Filter Questions, Progress, Analysis.
- **Session setup page.** Removed the redundant "Build Session" heading and the "Automatic Title" switch. The title is editable and auto-named `Session N - <date>` from a per-bank counter. Source and Filters now share one card.
- **Highlight toolbar scales to the screen.** At ≤768px swatches shrink to 22–28px (overriding the global 44px mobile touch target only inside the toolbar), the toolbar sizes to its content instead of half the viewport, and `wrap` puts the colours on a full-width row above the actions. The close button is gone: the toolbar dismisses on an outside click or `Escape`.

### Fixed
- **Imported font weights.** User fonts are normalised to 400/700 per style instead of being used at whatever weight the file implied; a single-face family is declared as the 400–700 range so text is neither faux-bold nor inconsistent across screens.
- **Font import on Android.** Imported fonts are written to the app's writable files directory instead of a read-only path. `get_fonts_dir()` now derives from `get_app_files_dir()` (external files dir on Android, the `MingMing` app-data dir on desktop) rather than assuming `dirs::data_dir()` is writable.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.14.16.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.16/MingMing-0.14.16.apk) |
| Windows | `MingMing_0.14.16_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.16/MingMing_0.14.16_x64-setup.exe) |
| Linux (deb, x86_64) | `MingMing_0.14.16_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.16/MingMing_0.14.16_amd64.deb) |
| Linux (rpm, x86_64) | `MingMing-0.14.16-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.16/MingMing-0.14.16-1.x86_64.rpm) |
| Linux (deb, arm64) | `MingMing_0.14.16_arm64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.16/MingMing_0.14.16_arm64.deb) |
| Linux (rpm, arm64) | `MingMing-0.14.16-1.aarch64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.16/MingMing-0.14.16-1.aarch64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.14.15] - 2026-12-06

### Added
- **Reader text-size controls.** AMBOSS library body text now follows the reader Text size setting; Lexi drug reader has a Reading settings side menu; Text size scale extended to 28px with px labels; AMBOSS font size fixed; Lexi reader gets full side menu with highlighting.
- **User-imported content fonts.** Settings → Preferences → Content font accepts `.woff2/.woff/.ttf/.otf` files (regular/bold/italic detected from names). Applied only to article and quiz content; app chrome untouched. Native files live in app-data `MingMing/fonts/` via Rust commands; web/PWA stores them in IndexedDB. No fonts bundled.
- **Web/PWA content DB support (Rust WASM).** `dbInvoke` now falls back to a browser WASM DB worker when `window.__TAURI__` is absent, so `npm run dev` and static PWA builds can open content databases. Uses official `sqlite-wasm` with `opfs-sahpool` (no COOP/COEP headers; Safari 16.4+) plus an in-memory + IndexedDB fallback for WebKit. Rust pure logic is shared via `wasm/mm-core` + `wasm/mm-web-core`; build artifacts via `npm run build:wasm`.
- **PWA update + storage controls.** Web builds check a deployed `version.json` and offer a voluntary "Update now" reload (clears SW caches); Settings → Browser storage shows usage/quota and lets you delete imported databases; native release modal no longer suggests .exe/.apk downloads on the web.
- **Web/PWA BYO database import.** Web import now accepts `.db/.sqlite/.sqlite3/.zip` files into browser storage (OPFS/IndexedDB) instead of the old folder-picker flow. ZIP manifests/media are preserved; imported DBs are discoverable after reload.
- **Lexi page colours.** The Lexi drug reader now exposes the shared Page color picker and applies the selected theme through `page-themes.js`, like the article reader and MingMing/NBME quiz skins.
- **Font preview in Preferences.** Content fonts shows an immutable sample in the active font only; preview faces are separate from the applied font.
- **Unified keyboard shortcuts.** Quiz sessions support `A`–`L` (or `1`–`9`) answer selection, `Enter` submit, `S` settings, `P` pause/resume timer, `G` + number + `Enter` jump to a question, arrows for previous/next, `M` to mark and `Q` to leave to Home without ending the session. `S` also opens/closes settings in the article reader and Lexi viewer. A Preferences → Keyboard shortcuts card lists quiz, reader and keyboard-cursor bindings in one modal. Registry: `public/assets/app-shortcuts.js`; contract: `docs/KEYBOARD_SHORTCUTS.md`.

### Changed
- **Reader text size now applies to the TOC sidebar** in every library, not just the article body. AMBOSS inline `font-size` wrappers inherit the setting (DOMPurify strips `name`).
- **Content fonts are multi-font.** All imported fonts stay available; selecting one swaps the active family. Disabling or deleting the active font returns content to the default font instead of falling back to another imported font. The reader TOC follows the custom family too.
- **Preferences redesigned.** Cards are compact; the bank mapping cards and AI features start collapsed with a count badge. Keyboard-cursor shortcuts moved into a `?` popup. The footer note now says preferences apply to quiz sessions **and** library readers.
- **Highlight text is black everywhere**, including Lexi, for consistent contrast with the highlighter palette.

### Fixed
- **Lexi highlighting.** Fixed the whole chain: stale React state, a highlight toolbar anchored off-screen, `autoHighlight` being ignored, a colourless toolbar when multicolor was off, and `!important` content CSS painting injected marks transparent. Multi-line/bold-run selections now wrap per text node; marks survive reload.
- **`SelectionToolbar` viewport clamp.** The toolbar is centred with `translateX(-50%)`; its anchor is now clamped to its measured half-width so the default Yellow swatch stays clickable near a narrow article column.
- **Lexi highlight key.** Removed a vendor icon alias that could be used as the document-id fallback in the highlight key.
- **Shortcuts modal fits the screen.** Capped to the viewport with scrolling instead of clipping its top; `S` now toggles settings closed as well as open.
- **Go-to-question hint.** Restyled as an accent pill (label, number chip, key hint) instead of plain text.
- **App header under full-screen screens.** The header is no longer rendered at all beneath the qbank bank-detail/session/review portals or full-screen library readers (VisualDx, Lexi, article reader); it was previously mounted hidden under their `z-9999` overlays. It still renders wherever it is visible on top.

Contract notes: `docs/READER_TYPOGRAPHY_AND_HIGHLIGHTS.md`.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.14.15.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.15/MingMing-0.14.15.apk) |
| Windows | `MingMing_0.14.15_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.15/MingMing_0.14.15_x64-setup.exe) |
| Linux (deb) | `MingMing_0.14.15_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.15/MingMing_0.14.15_amd64.deb) |
| Linux (rpm) | `MingMing-0.14.15-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.15/MingMing-0.14.15-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |


## [0.14.14] - 2026-11-30

### Added
- **Keyboard cursor: "Select to highlight".** New option in Settings → Preferences → Keyboard cursor (`selectToHighlight` in `MM_qbank_quiz_settings`). When on, a selection made with the keyboard caret is highlighted as soon as Shift is released — no `Enter` and no timer. Mouse selections and the existing per-surface `autoHighlight` setting are unchanged.
- **Keyboard cursor: "Multicolor cursor".** New option in Settings → Preferences → Keyboard cursor (`multicolorCaret` in `MM_qbank_quiz_settings`). The caret cycles through a palette of distinct readable colours on each blink; the default colour remains `--content-bold`.

### Changed
- **Keyboard cursor moves by word with "Highlight full words".** With that option on, plain `←`/`→` (and `Shift+←`/`→`) move/select word by word; `Ctrl` is no longer required. `Ctrl+←/→` still forces word movement when the option is off.
- **Keyboard caret refined.** Slim 2 px bar with no glow, blinking by `display` flip (WebKitGTK-safe) and waking visibly on every arrow key; reduced-motion users keep a solid caret. The caret stays solid while Shift is held (select/highlight gesture).
- **Keyboard caret no longer jumps after highlighting.** The caret position is restored by character offset in the reading root rather than by a hit-test of the selection's bounding box (wrong for backward/multi-line selections), with short retries across the highlight rebuild and cancellation on user input.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.14.14.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.14/MingMing-0.14.14.apk) |
| Windows | `MingMing_0.14.14_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.14/MingMing_0.14.14_x64-setup.exe) |
| Linux (deb) | `MingMing_0.14.14_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.14/MingMing_0.14.14_amd64.deb) |
| Linux (rpm) | `MingMing-0.14.14-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.14/MingMing-0.14.14-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.14.13] - 2026-11-27

### Fixed
- **Android/article highlight crash.** Fixed `SelectionToolbar` in `DatabaseReaderAdapter` shadowing the module React alias with the `onHighlight` prop, which caused `TypeError: r.useEffect is not a function` when highlighting on Android/debug builds.


### Added
- **Keyboard cursor (read-only caret) for mouse-free reading.** New global *Settings → Preferences → Keyboard cursor* toggle (`keyboardCaret` in `MM_qbank_quiz_settings`). It puts a solid caret on article text and quiz stems, choices and explanations the moment the app is focused — no click needed. Arrows move by character/line, `Ctrl+Arrow` by word/paragraph, `Home`/`End` reach the line edges, `Shift+Arrow` selects, `Enter` highlights the selection with the default colour, `Backspace`/`Delete` removes the highlight under the caret, and `Esc` clears it. `Alt+←/→` is untouched, so question-bank previous/next navigation still works. The caret drives the native selection, so copy, highlight storage and the selection toolbar behave exactly as with the mouse. Contract: `docs/KEYBOARD_CURSOR.md`.
- **Highlight full words setting.** New global "Highlight full words" option in Settings → Preferences (stored in `MM_qbank_quiz_settings`, read through `highlight-word.js`): when on, a highlight applied to a partial selection expands to the surrounding words instead of just the selected letters. Applies to the article reader and quiz screens. The article reader reads the preference at highlight time, so toggling it takes effect on the next highlight without reopening the article.
- **Page color themes in library reader.** Article/library reader settings now include page color options (shared global `MM_page_theme` preference), applying the selected theme across the reader, TOC sidebar, and media panel.
- **Library reader resumes last opened article.** Opening a library reopens the last successfully viewed article for that library (`LS_KEYS.LAST_OPENED_ARTICLE` per library); falls back to the first readable TOC article when no valid last article exists.

### Changed

### Fixed
- **Article highlights: cross-block selection, overlap merge, and no forced bold.** Highlight search is whitespace-normalized so selections spanning bullets/headings map to source offsets (no "Highlight text not found"); overlapping highlights merge into a union range; cross-block ranges render via per-text-node slices instead of invalid mark nesting; mark style no longer forces bold.
- **Settings drawer opens faster.** Quiz/article settings sheet defers heavy body render one frame and uses 150ms sheet/overlay animation for snappier open.
- **Quiz settings page-color placement.** Page color option appears immediately after Appearance in quiz settings (and still shows in article reader settings).
- **Qbank media button label/glow.** Mingming/NBME session top bar media button now labels media (not images) and applies unseen red glow to the icon outline only.
- **Qbank scroll position preserved on answer/question navigation.** Submitting an answer no longer resets question/nav scroll; changing questions scrolls only the question content pane to top and keeps the side question-nav pane position.
- **Qbank answer stats wrap and manifest version.** Mingming `ReviewCorrectnessBadge` and NBME `QuestionStemAndChoices` now show bank version from the loaded manifest/config (fallback to question version); stat items wrap as whole rows on narrow panes (`flex-wrap`, `shrink-0`), and answer choice text/containers use `min-w-0`/`overflow-wrap:anywhere` to prevent horizontal overflow.
- **Library image loading generalized.** `imageInterceptor` recovers local media paths from `data-source` on the image or an ancestor when `img src` is empty (Amboss `span.api[data-type=image]` pattern), and falls back across other installed local libraries (`window.DB_FILE_MAP`) when a media file is missing in the current library. True misses are cached per `resourceId::filename` to bound repeated probes.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.14.12.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.12/MingMing-0.14.12.apk) |
| Windows | `MingMing_0.14.12_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.12/MingMing_0.14.12_x64-setup.exe) |
| Linux (deb) | `MingMing_0.14.12_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.12/MingMing_0.14.12_amd64.deb) |
| Linux (rpm) | `MingMing-0.14.12-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.12/MingMing-0.14.12-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.14.11] - 2026-11-21

### Changed
- **Homescreen/tab icons refreshed.** Home tab cards and their tab-page headers now use matching Lucide icons: Qbanks uses the brain icon, Libraries uses the library book icon, and Flashcards uses the Layers icon. Libraries/Qbanks resource cards fall back to the same icons when a resource has no custom icon.
- **Internal storage/data migration (non-destructive).** Legacy internal storage keys and data vocabulary are migrated to canonical names on read/import/write, with backward-compatible read fallback kept for a few releases. Backup import/export remains compatible with older data.
- **Docs/cleanup.** Removed stale reconstruction/de-minification references and retired internal docs/plans.

### Downloads

| Platform | File | Download |
|---|---|---|
| Android | `MingMing-0.14.11.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.11/MingMing-0.14.11.apk) |
| Windows | `MingMing_0.14.11_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.11/MingMing_0.14.11_x64-setup.exe) |
| Linux (deb) | `MingMing_0.14.11_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.11/MingMing_0.14.11_amd64.deb) |
| Linux (rpm) | `MingMing-0.14.11-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/v0.14.11/MingMing-0.14.11-1.x86_64.rpm) |
| PWA (iOS / macOS / any browser) | `MingMing PWA` | [Open PWA](https://grung-khan.github.io/MingMing-pwa/) |

## [0.14.10] - 2026-11-19

### Added
- **Preferences tab in Settings.** Settings is now two tabs — *General* and *Preferences*. General holds profile, appearance (theme), databases, backup, updates and reset. Preferences holds: the question-bank → reference-library map (each installed publisher → an imported article-reader library, with an auto-detected suggestion, stored `MM_qbank_library_map`), the **default session screen per publisher** (MingMing / NBME / AMBOSS, stored `MM_qbank_appearance_map`), the **max questions per session** (default 100, stored `MM_qbank_session_max_questions`), AI features, and the universal-defaults note. Preferences are per-device and included in backup export/import. Deep link: `window.dispatchEvent(new CustomEvent("mm-open-settings", { detail: { tab: "preferences" } }))`.

### Fixed
- **Settings: one card style, clear tabs, readable dropdowns.** Every panel (display name, theme, library map, AI, local databases, backup, updates, reset) now uses one card shell with a matching header and description. Tabs are *General* (profile, appearance, data) and *Preferences* (question-bank defaults). Native `<select>` dropdowns were white-on-white in dark themes; `.mm-themed-select` pins the control and the option list to theme tokens and the matching `color-scheme`.
- **The quiz-session Library button opens the linked library, for every bank.** It used to take whichever library the registry returned first, and it only existed for banks whose platform resolved to `uworld` — so with several libraries installed it opened an arbitrary one, and Mehlman/PassMedicine/MCC banks had no button at all. The button now shows for any bank, the reader resolves that bank's publisher to the library the user linked (explicit mapping → publisher suggestion → sole installed library), and an unlinked publisher gets an empty state with an *Open Preferences* action instead of a random library. Topic focus falls back from the first reference title to `question.topic` then `question.system`, and prefers an exact title match. The results-screen study recommendations resolve the same way. New pure module `public/assets/qbank-library-map.js`; contract in `docs/QBANK_LIBRARY_LINKS.md`.

### Changed
- **Review mode (NBME/MingMing):** removed the separate "Review Mode" bar. The session header now shows a "Review mode" label and "Back to Results"; bottom Back/Pause controls that are redundant or irrelevant in review are hidden.
- **Publisher targeting removed from the reader and question-bank code (open-source readiness, v0.14.10 R2–R10).** Behaviour now comes from capabilities, schema and manifest data; any library or bank that matches the schema opens without a publisher-specific branch.
  - **Capability model** (`public/assets/reader-capabilities.js`): `manifest.reader.capabilities` (declared) → schema probe (`config.schema.tables`) → one legacy alias table keyed by adapter identity / pre-manifest platform. A manifest that declares the list is authoritative (an empty list opts out of the legacy tier). The Rust manifest validator enforces the same vocabulary, and a test pins JS/Rust parity.
  - **Reader:** `uptodate-reader.js` is replaced by `article-format-support.js` (format mechanics: `javascript:appAction` link handling, heading/bullet normalization, `Graphics`-table gallery, redirector unwrap, graphic thumbnails). Every `isUpToDateConfig` fork is now a capability check; the redirector is unwrapped by its `target_url` parameter instead of a publisher hostname; `getUpToDateGraphic` → `getExternalGraphic`, `data-utd-graphic-*` → `data-graphic-ref-*`. Structural collapsible-section classes are `mm-*`; `uptodate-article` → `mm-reader-embedded`.
  - **QBank:** recommended-topic and learning-card panels gate on `QBANK_CAPABILITY`; inline rich blocks (`span[data-type=video|image|link|bonus]`) are recognized by their presence in the content, not by platform. Rust `qbank.rs` image detection reads both media columns and takes the media directory from the renderer (no per-publisher branch); unknown qbanks no longer default to a vendor platform in discovery.
  - **Catalog/UI:** `ARTICLE_DATABASES`/`QUESTION_BANK_DATABASES` are neutral legacy path+schema descriptors, rendered only when the folder is actually installed; library filter options are derived from installed resources; About/Home copy no longer claims bundled or endorsed publisher content. Name sniffers are renamed `legacyPlatformFromName`/`legacyDbTypeFromName` (deprecated aliases kept) and only run for folders without a manifest.
- **`manifest.appearance`** (optional, `mingming` | `nbme` | `amboss`): a resource can declare the session skin it wants instead of having one inferred from its publisher. Validated at import.

### Removed
- **Publisher-specific dev tooling:** `scripts/uptodate-article-reader.cjs`, `scripts/build-compact-uptodate.cjs`, the `build-compact-uptodate` npm script, and the `/api/uptodate/article/:id` Vite dev route. `generate-db-index` no longer chains the compact build; the Tauri lint's dev-only route list is empty.

## [0.14.9] - 2026-11-17

### Added
- **In-article heading navigation rail (library/article reader).** A right-side rail of bar indicators, derived from the article's `navigationTree`, lets the reader jump between headings: click to scroll, hover to show the heading label, and the in-view section is highlighted by scroll tracking. The rail autohides and shows on pointer/scroll/touch activity and briefly on article or navigation changes, with magnification/spread on hover. Clicks target the nearest (most magnified) bar across the rail area, and the targeted bar uses a distinct colour from the active accent. The rail sits inside the scroll area, medial to the scrollbar.
- **Article media gallery collapsed by default** with a thin, fixed-width expand handle.

### Changed
- **Publisher-neutral, capability-driven library reader (phases 1–9).** Any schema-matching library opens without publisher-targeting branches; per-library facts come from the library manifest (`reader.markup` / `reader.assets`), schema/content probes, or are absent.
  - **Adapter/platform split:** discovery (Rust, Vite, generate-db-index, Android bridge) and resource registration emit `adapter` (routing/capability contract) and `platform` (optional display metadata) separately; readers gate on `adapterKey`/capabilities, never publisher/platform strings.
  - **TOC roles from the DB:** `db_toc_index` + `toc-classify.js` classify entries as `anchor` / `group` / `article` / `unavailable` via `docKey` resolution (the `leaf` column is never consulted). Sidebar/browse use `kind`/`docKey` (expand/collapse for groups and articles with children, synthetic anchor children).
  - **Reader manifest/profile:** optional `manifest.reader` (markup toggles/selectors, `sections.collapsible`) validated at import; `reader-profile.js` applies selector-guarded markup roles. Section collapsing is a structural/probed capability (content-qualified), not publisher-gated. Markup roles render only from a declared profile — no built-in publisher emphasis/suppress/callout profile ships in code; neutral role classes (`mm-mark-emphasis`, `mm-mark-suppress`, `mm-callout`, `mm-inline-group`). Publisher markup CSS/classes (`imppact`/`condensed-hidden`/`merkspruch`, `amboss-hy-*`/`amboss-ke-*`, inline-image class names) removed from `public/assets`.
  - **Session services generic:** question-bank image/media handling and article HTML asset rewrites are pattern/column/manifest driven (`manifest.reader.assets.mediaDir`/`localMediaDir`, `otherMedias` by column presence); compressed/missing DB articles fall back to a generic HTML-file loader. Publisher/platform branches removed from `session-services.js`.
  - **qbank answered-hints:** the "Correct with hint" status filter/count is no longer gated on a publisher platform string (available as a generic progress/used-hint status). Some remaining publisher-targeted behavior branches in `qbank.js` (article/library lookup, local-path handling) are follow-up.

### Fixed
- **Article "table N" links resolve strictly, and never open the wrong thing.** A table reference (`#id` anchor or bare numeric CMS id) resolves only when the id names a real table target — a `<table>`, an image wrapper (bitmap table), or a wrapper holding exactly one of those. A stale id, a keyword-span collision, or an ambiguous container now reports *"Table unavailable"* instead of silently doing nothing. Ordinal mapping (`table N` → Nth `<table>`) is deliberately not used: in a shipped library the counts disagree in 114 of 176 docs that have both. New pure module `public/assets/article-table-links.js`; finding + measurements in `docs/ARTICLE_TABLE_LINKS.md`.
- **Reader TDZ crash:** `sectionProbeAvailable` declared before `sectionCollapseAvailable` in `MedicalLibraryViewer` (`94822d4`).
- **TOC in-document headings:** expanding a TOC article no longer borrows another open document’s heading tree; synthetic in-document anchor children are replaced with the loaded document’s own headings, so sidebar subheadings match the article body (`8669c6b`).
- **UpToDate article heading extraction for the nav rail.** Heading discovery uses DOM parsing to handle nested markup and recognizes semantic heading anchors (`role="heading"` / `aria-level` / `h1`–`h6` markers, including `headingAnchor` sections/subheadings), while filtering metadata entries (retrieval/version, “Topic … Version …”, literature-review/update notices, disclaimer/contributor blocks) so the rail lists real section headings.
- **Media gallery thumbnails:** thumbnails resolve like body images and tolerate interceptor timing; stale/revoked cached blob URLs are detected and re-resolved once, keeping gallery images visible on revisit (no console errors) (`49df23a`, `6367289`, `48f39eb`).
- **Qbank home list regression fixed:** `manifest.platform || manifest.adapter` folded the adapter (`"qbank"`) into platform, so manifest banks resolved to `"qbank"` (neither a known platform nor `"other"`) and fell out of the list — only cached banks showed. `manifest.platform` is now used when present; otherwise the legacy name sniff drives platform (`0429972`).

### Docs
- `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md`, `docs/DATABASE_LIFECYCLE.md`, `ROADMAP.md` updated for the capability-driven model and post-phase reader fixes.
- `docs/OPEN_SOURCE_PUBLISHER_TARGETING_AUDIT.md` added (readonly investigation of publisher-targeting / non-generalized code for open-source readiness) and scheduled for remediation in `ROADMAP.md` v0.14.10 (R1–R10).

## [0.14.8] - 2026-11-14

### Changed
- **VisualDX separated from `ArticleMode.js`.** Data service, cache, config/asset loading, and all VisualDX screens/workflow now live in `public/assets/VisualDxWorkflow.js`; `ArticleMode.js` imports and renders `VisualDxWorkflowScreen` only.
- **Article reader sidebar redesigned.** Top-bar toggle uses a sidebar (PanelLeft) icon instead of the three-bar menu. `LibraryNavigationSidebar` now has two sections: a view toggle (`TOC | Bookmarks | Search`, with bookmark count badge and search input shown in Search view) and a list responsive to the selected view (TOC, bookmarks, or search results). Narrow sidebars switch the toggle to icons-only via container query.

### Fixed
- **VisualDX library opens.** The workflow registered its two SQLite files with a `local-databases/` prefix, which `db_register` joins onto the local-databases root a second time, so initialisation failed with "database file not found"; the register calls were also missing the required `schema` argument. Paths are now folder-relative (`visualdx-core/VisualDX.db`, `visualdx-core/fcontentsearch.db`).
- **VisualDX assets read from disk.** The module/body-location/search JSON configs, the finding icons and the `Medium/` condition images were read through `unifiedResourceManager.getResourceFile()`, which only reads the retired IndexedDB resource store (1-byte placeholders for local resources). They now go through the `local:` fetch bridge, the same one the media interceptor uses for every other library.
- **`db_register` no longer redirects an explicitly named db to the folder manifest's `primaryDb`.** A folder can ship more than one DB (`visualdx-core` has `VisualDX.db` and `fcontentsearch.db`); the manifest override now only applies when the caller does not name a db, so the search registration opens the search file instead of the main one.
- **VisualDX teardown** closes its pooled connections (`db_close`) instead of calling `.close()` on the id strings.
- **Resource cards show the folder's manifest icon.** The VisualDX catalog branch pushed a hardcoded empty `icon`, so a manifest-declared `icon.png` never reached the card (the card then drew its text fallback); the URL-building rule (custom scheme on Linux/macOS, `http://mingming-local.localhost/` on WebView2/Android) is now one `manifestIconUrl()` helper shared by all three catalog branches instead of being copy-pasted per branch.
- **VisualDX module configs load as `.json`.** The questionnaire loader now requests `modules/<id>.json` (publisher shipped `*.JS`); installed `visualdx-core/modules/*.JS` files must be renamed to `*.json`. The data service mapped straight onto its own query promise (`this.query(...).map(...)` — a `TypeError`), so the finding picker showed no categories and the differential screen reported "No matching diagnoses found for the selected findings" even though the SQL returned rows. Six queries now await the rows before mapping, and the finding-category filter awaits its category lookup (`undefined > 0` was always false).
- **Scrollbars autohide.** Global scrollbar styling is now transparent by default and reveals on hover instead of forcing a persistent styled track/thumb (fixes scrollbars that stayed visible on Android).
- **Android system back/gesture on Tauri.** App and article-reader back-button handling now runs on Tauri Android (not just Capacitor) using a history/popstate guard, so system back closes modals/menus/sidebar or navigates back in-app instead of doing nothing.

## [0.14.7] - 2026-11-13

### Added
- **Mingming session: question navigator side.** The question-number sidebar can be placed on the left or right via a Mingming-only setting in the reader side menu (persisted in UI preferences; default right).
- **Mingming session: icon labels toggle.** A Mingming-only "Show icon labels" setting shows text labels below icons in the session header and bottom bar (same button/label sizing in both bars); labels are hidden by default.
- **Page colors expanded and available in NBME mode.** Added Sepia, Sage, Warm cream, Solarized light, OLED black, Dark sepia, and Dark sage. The Page color picker is a single horizontal scrollable row (with left/right scroll arrows) with the selected theme shown first. Page colors can be applied in Mingming and NBME modes (shared theme data and CSS variable mapping).
- **Linked question sets (`parentQId` / `questionType`) are handled as one unit.** UWorld-family banks and MCC export a shared vignette as several rows: the first item carries the vignette, the rest are only "Item N of M" + stem. If any member of a set is picked for a session, **every** member now comes along — even one a status / marked / difficulty filter excluded — in **item-marker order**. Chaos shuffles the sets, never the inside of one. Session count stays exact by dropping a standalone instead of a set member; a USMLE/exam block runs over by the set's remaining members instead of splitting it; QID sessions expand to the whole set (single-question preview stays literal).
- `qbank_question_sets` (Rust) / `QuestionBankAdapter.getQuestionSets` — a tiny whole-bank index (`id`, `parentQId`, `questionType`, parsed `itemIndex`) that never ships question HTML for non-set rows. Registered as a question-bank-only capability in `platform-keys.js`.
- `public/assets/question-sets.js` — pure helpers (`parseQuestionItemIndex`, `buildLinkedSetIndex`, `expandQuestionIdUnits`, `expandSessionPool`, `orderLinkedQuestionSets`, `extendSlicePastSet`, `partitionBlocksBySets`).

### Changed
- **Session split divider (Mingming/NBME split view):** refined to a thin, theme-colored line that follows the UI/page border color.
- The session loaders no longer shuffle. They used to call `groupByThenFlatten`, which also randomised the groups — every resumed session and every QID-ordered session was silently re-ordered on load. Randomisation now happens at build time only.
- The setup screen reports both numbers when a filter drops a set member: `N matched, M with linked items`; the question-count ceiling uses the expanded pool.
- `questionType` is carried through the adapter (column-guarded) and onto every session question object as `question_type`; the locked-sequential enforcement (`questionType = 6`) is still TODO (`ROADMAP.md`).

### Fixed
- **Hyperlinked video playback (qbank):** clicking a video link in question/explanation content now opens it in the media viewer as `<video>` (passes the media filename). Previously the blob URL was rendered as `<img>`, which on WebKitGTK could balloon web-process memory and crash the app; the gallery path was unaffected.
- **Session setup (question count):** the count control now shows `chosen / total available (per applied filters)` instead of `chosen / session cap`; the per-session limit (cap) is unchanged.
- **Session setup (Subject/System/Topic modals):** long category names flow once when the row becomes visible (2s delay, reveal then return to start) so the full name is readable without widening the modal.
- **Mingming session content:** restored list bullets/numbering for `ul/ol/li` in UWorld/Mingming question and explanation content.
- **Exam mode:** submitting an answer auto-advances to the next question (study mode and review unchanged; end-of-list/block boundary not forced).
- **Question navigation:** resets question/explanation scroll to the top when changing questions.

### Docs
- `docs/QBANK_SESSION_FILTERING_AND_ORDER.md` §8 documents `parentQId` and `questionType` in full (why the id order is not the item order, which banks carry sets, and each rule); stale "no shuffling was found" §5 text corrected.

## [0.14.6] - 2026-11-11

### Changed
- **Content typography (universal):** bold text in rendered content is now the MingMing content orange `#A6530D` on every surface (article readers, qbank explanations, the cross-referenced table modal); links are a blue with a real solid underline. The retired "Accent Bold in Explanations" toggle (`mm-accent-bold`, `accentBoldOption`) is removed — bold is now a fixed content colour. Tokens live in `mm-ui-legacy.css` (`--content-bold`, `--content-link`, `--content-link-hover`).
- **MingMing page colour themes:** the session screen now supports Paper (default), Soft gray, Dark (not pure black) and App theme, MingMing-only. UWorld/NBME and AMBOSS skins keep mirroring the publisher interface.
- **Links:** replaced the transparent border-bottom underline hack with `text-decoration: underline` everywhere content links appear.
- **Settings drawer:** labels normalized, toggles use the accent colour, compact spacing, and a design plan added.

### Fixed
- NBME content bold/link colour now wins over the `*:not(mark[data-highlight])` wildcard via the `mm-content` class on the session root.
- NBME Explanation heading underline now spans the content width (matching References and MingMing modes).
- Bottom bar (nav-bg) now follows the MingMing page colour.
- Universal orange (`#A6530D`) now applies to article headings too; page colour renders on the text layer (contentBg) instead of an overlay card.
- Settings save (local menu + username) applies without an app restart.
- Default username fallback is "Dr. MingMing".
- Importing a cancelled/aborted file pick no longer shows "Import complete"; the import progress modal is now closable (close button + backdrop click).
- eTG articles no longer treated as Amboss (no collapse chevrons / double underline); relative `.html` cross-references now open the target article.

## [0.14.5] - 2026-11-10

### Changed
- **Article reader header:** unified controls (consistent size/icons/borders), grouped actions (nav | Amboss tools/highlights | bookmark/settings), icon-only below `lg`, accent state for active toggles; Collapse/Expand use `ChevronsUpDown`/`ChevronsDownUp`, Key exam uses `GraduationCap`. Library name shown in header.
- **Article layout:** pane shows title only (no library/category badge), full-width body with equal padding, tighter title/content/heading/list spacing, improved typography.
- **Sidebars:** left TOC and right media/gallery sidebars resizable by drag (220–600px / 200–600px).
- **Headings/lists:** consistent heading underlines (tighter `.15rem`), fixed Amboss double underline, distinct nested list markers (`ul` disc/circle/square, `ol` decimal/lower-alpha/lower-roman).

### Fixed
- **Section collapse:** Amboss toggle works reliably; global collapse/expand state respects user toggles per article/mode.
- **Bookmarks:** implemented per-database storage (`LS_KEYS.ARTICLE_BOOKMARKS`), header toggle persists/removes correctly, sidebar lists valid bookmarks and opens them via current history doc id; ignores invalid/stale bookmark ids.

## [0.14.4] - 2026-11-09

### Added
- **Lexi-formatted library support (adapter/browser).** Lexi-Drugs adapter made versatile across Lexi-formatted products (e.g. Pediatric & Neonatal Lexi-Drugs / `43_pdh_f`, Nursing Lexi-Drugs, Lexi-Drugs Multinational, Dental Lexi-Drugs, Lexicomp Medical Calculators, Lexi-Tox): resolves primary drug chapter, viewfield `view_id`, and searchable chapters dynamically instead of hardcoding Lexi-Drugs chapter IDs (`2/3/5`) and `view_id=22731`.

### Fixed
- **Lexi monograph rendering:** `getDrugDetail` renders split-field monographs (one section per `field` row) as well as the assembled `fieldtype_id=14` layout (PDH-style).
- **Lexi images:** `SafeHtml`/sanitizer now allows `blob:` URIs (Lexi media resolved from the DB `media` table); Lexi reader normalizes Buffer/array media blobs.
- **Qbank detail header (narrow widths):** top-aligns header content so wrapped name/tags no longer vertically center the row and push Back/count down with empty space above.
- **Qbank "Build Session" heading:** matches the tab section heading style used by "Browse Questions" / "Session History".

### Changed
- **Lexi Browser:** defaults to the **first listed chapter** (with articles) and shows **all articles** by default; filter by **`All` / letter / `#`** via the strip. Header label is **“Lexi Browser”** (bold, accent, centered).
- Retired the temporary legacy-IndexedDB deletion cleanup (clients have loaded the current resources database v4).

## [0.14.3] - 2026-11-08

### Added
- QBank session builder (Study, new session): question ordering by priority over Subject/System/Topic/Difficulty (↑/↓/random per key) in Advanced Filters. Subject/System/Topic sort by Question Source selection order (up/down in modal, ordering mode only); Difficulty sorts easiest→hardest (1→5). Chaos mode (default) / Exam / USMLE / QID build with explicit random order. Session fetch reorders results to match the built ID sequence. Ordering not remembered between sessions.

### Fixed
- **Update check runs on every launch.** The 24-hour fetch cooldown is gone:
  every app start checks GitHub Releases. Choosing **Ask later** (or dismissing
  the prompt) skips further checks for the rest of that calendar day only.
- **Solid update window.** The update modal now paints an opaque surface in
  every theme. Its previous inline `--bg-primary` background was reset to
  transparent by the global theme safety net, so the page showed through the
  card. The prompt also sits above app dialogs, so a startup check cannot be
  hidden behind an open window.
- **The cache-bust gate can fire again.** The launch code compared the stored
  version against a hardcoded `"0.12.3"` literal (and against a Capacitor
  `getInfo()` probe that always threw), so an app upgrade never cleared stale
  caches. It now reads the injected `window.__APP_VERSION__`.
- **Home no longer flashes an empty panel.** The home `Suspense` boundary
  rendered `null` between the boot loader and the first home paint; it now shows
  the standard loading screen.

### Changed
- **QBank session builder: "Discipline" filter renamed to "Subject"** to match
  the resource schema's Subjects field. UI label only; internal identifiers,
  filter values, localStorage keys and progress storage are untouched.
- **QBank session builder: removed the redundant "Exam" chip** that displayed
  the selected bank's name. The bank is already identified by the selection and
  its name in the header, so the chip added no filtering value.
- **QBank session builder "Question Filters" rework:**
  - Difficulty leading icon is now a single hammer (was a blue checkbox); the
    "We assign…" message rephrased to "Difficulty rated 1–5 hammers (1 = least,
    5 = most)." and the modal made more compact.
  - "Status" renamed to "Answer Status".
  - Filter borders turn accent-coloured once a filter differs from its default.
  - Marked-only, media-only and the QID filter are collapsed under an
    "Advanced Filters" toggle (chevron) and shown only when expanded.
- Removed unused publisher/vendor icon files from `public/icons` (kept app/PWA
  `icon-*.svg`); pruned stale names from image UI-icon allowlists.

### Performance
- **Boot no longer downloads `vendor.js` twice.** The `modulepreload` href
  carried a `?v=` query the app's import did not, so the 1.7 MB chunk was
  fetched and compiled as two different modules.
- **The home chunk is preloaded** instead of being requested after React mounts.
- **`public/icon.png` is down from 1.24 MB to 131 KB** (1191² → 416², matching
  the size already declared in `manifest.json`); it is the boot-card image and
  the favicon.
- **The boot loader animates.** The progress bar is an indeterminate sweep
  instead of a static 64 % fill, with a static fallback under reduced motion.
- **Release builds no longer format console logs.** Console output is keyed to
  the vite dev server's `window.__MM_DEV__` flag.

- **`vendor.js` is split.** The jsPDF + recharts stacks (~1 MB) moved to
  `vendor-heavy.js`, which is fetched only when `qbank.js` loads. `react` is
  hoisted into a shared chunk. Boot bundle 1.7 MB → 353 KB.
- **Merriweather is lazy.** Its `@font-face` declarations moved to
  `fonts-serif.css`, injected by `ArticleMode.js`/`DatabaseReaderAdapter.js`
  on first use instead of being render-blocking at boot (−97 KB / −1 RTT).
- **`MM_sync_enabled` dead write removed** from the version-change branch.

See `docs/APP_LAUNCH_PERFORMANCE.md` for the measurements and the remaining
module-graph bundling / SVG icon follow-ups.

## [0.14.2] - 2026-11-06

### Added
- **App update checker.** On startup (and via Settings → "Check now"), MingMing
  queries the GitHub Releases page for a newer version and shows a modal with
  the release changelog and Download now / Ask later. Download opens the asset
  in the external browser. "Ask later" suppresses the prompt for the rest of
  the day. The Settings button shows a spinner while the check runs.
- **Version badge in the sidebar.** The drawer header now shows the running
  version inline with the app name.
- **Movable session windows.** The calculator, lab values, image/media viewer
  and AI chat panel can be dragged by their title bar (desktop layout), so the
  question text behind them stays readable. Windows open in their usual place
  and move with `left`/`top`, the same technique as the Medical Library window.

### Fixed
- **Android manifest reading.** The Kotlin discovery scanner now reads
  `manifest.json` (publisher, description, icon, primaryDb, tags, version) and
  attaches it to the resource, so cards no longer fall back to the bare
  resource-id. `manifest.json` is now reachable through the Android file bridge.
- **Android icon rendering.** Resource icons use the
  `http://mingming-local.localhost/` form on Android/Windows so the WebView can
  load them as normal subresources.
- **MingMing session header arrows.** Previous/Next now sit absolutely in the
  centre of the header and no longer shift as the question index or difficulty
  markers change width.
- **Session builder message.** When filters match questions but the requested
  count is 0, the builder now asks to raise the count instead of claiming that
  no questions match.
- **Session popup backdrops.** The calculator, lab values and the filter
  dialogs no longer blur the page behind them and dim it far less, so the
  question stays readable while a popup is open. The calculator also closes
  when you press outside it, like the other popups. Popups now close on
  backdrop press rather than click, so dragging a window and releasing it over
  the backdrop no longer dismisses it.
- **Media viewer sizing.** The image viewer no longer darkens the page behind
  it and opens at the image's own aspect ratio (including when rotated), so a
  portrait figure no longer floats inside a mostly empty black stage. Its
  toolbar drops the text labels on desktop so it stays as narrow as the image.
- **Floating media controls and fullscreen.** Zoom in, zoom out, the zoom
  readout, reset and a real fullscreen button now float over the image's
  bottom-right corner as a vertical stack. They fade out after a couple of
  seconds without pointer movement and come back on hover, so they no longer
  eat toolbar space. Fullscreen hides the title bar, caption and toolbar and
  scales the image to the whole screen; Escape or the same floating button
  leaves it.
- **Image colour adjustments.** A second floating pill at the image's
  bottom-left holds an invert-colours toggle and a 50–200% contrast slider,
  for reading radiographs and specimen photos. Reset now clears them too, and
  its icon is an undo arrow instead of the rotate glyph that read as rotation.
- **Lab values modal polish.** Compacted layout (narrower, thinner header,
  chip-style category filters, accent-bold column headers, zebra rows without
  rounded corners) plus a header search box that searches across all categories
  (not just the active tab).
- **Modal backdrops no longer dim or block scroll.** The image viewer,
  calculator and lab-values windows now sit over a transparent,
  click-through backdrop, so the page behind stays fully visible and
  scrollable (matching the AI chat panel).
- **Polish pass on the media viewer.** Floating controls now hide after
  1 second of inactivity (was 2.5 s). The bottom toolbar (prev/next/rotate/
  copy) is restored as a (slimmer) bar instead of a full-width fat one, and
  the zoom stack and adjustment pill keep their ground-glass treatment
  (translucent surface + 16 px blur/saturation).

## [Unreleased]

### Added
- **Reader text-size controls.** AMBOSS library body text now follows the reader Text size setting; Lexi drug reader has a Reading settings side menu; Text size scale extended to 28px with px labels; AMBOSS font size fixed; Lexi reader gets full side menu with highlighting.
- **User-imported content fonts.** Settings → Preferences → Content font accepts `.woff2/.woff/.ttf/.otf` files (regular/bold/italic detected from names). Applied only to article and quiz content; app chrome untouched. Native files live in app-data `MingMing/fonts/` via Rust commands; web/PWA stores them in IndexedDB. No fonts bundled.
- **Linux arm64 deb/rpm build.** `npm run tauri:build:linux:arm64` cross-builds arm64 bundles from an amd64 host (`ARM64_SYSROOT` supported for an extracted sysroot).
- **Accent-coloured bold text in explanations.** Bold / strong words in the
  question explanations now render in the theme accent colour, matching the
  article reader. On by default via a new "Accent Bold in Explanations" switch
  in the session settings (Quiz Options). Stored in the shared
  switch off restores the regular body text colour. Applies to the NBME and
  Mingming skins; question stems, answer choices and highlighted / table-header
  text keep their existing treatment.
- **Resizable question/explanation split panes.** The NBME and Mingming
  session screens now render a draggable divider between the question and
  explanation panes in split view. Drag it (or focus it and use
  `←`/`→`, `Shift` for bigger steps, `Home`/`End` for the bounds) to change
  the explanation pane's width; double-click it to reset to 50/50. The width
  both skins, clamped to 25–75%, and restored on the next question, the next
  session, skin switches and app restarts.

### Fixed
- **Mingming session navigator: flagged questions, current-question colour and
  the bottom bar.** The right-hand question sidebar now shows a flag icon for
  every marked question, keeps the current question blue even after it has
  been answered (so blue always means "you are here", red/green only marks
  answered rows), and lives inside the content row between the top bar and
  the bottom timer bar. The timer is part of the layout instead of a fixed
  overlay, so the last question number is no longer hidden behind it (the
  fixed-bar padding/spacer compensation is gone).
- **NBME session content now matches Mingming typography.** Paragraphs get
  spacing, unordered/ordered lists are styled with proper margins and
  bullets/numbers, and answer choices always pass through the HTML
  sanitizer/parser, so `&amp;`, `&ndash;`, `&nbsp;` and similar entities no
  longer appear literally.
- **Mingming local media links are visually distinct.** `media/`,
  `Images/` and MEDIA file extensions are underlined, dotted and italic,
  matching the NBME experience.
- **AMBOSS Style explanations render for every bank, not just AMBOSS-packaged
  ones.** Per-option sections are now split from shared rationale using
  `[A] [40%]` (AMBOSS), `(Choice B)` (UWorld), `Choice B:` (NBME),
  `Correct Answer (E):` / `Incorrect Answer A:` (FCPS) and labelled list
  items. Sections are sliced at their enclosing block boundaries, not
  inside opening tags, so prose no longer wraps mid-sentence and species
  names and emphasis stay inline. Banks with no option-level markers show
  the full explanation under the choices instead of nothing.

### Changed
- **Question and explanation tables now use the article reader's table
  treatment in both session skins.** Tables get one rounded frame with
  horizontal scrolling instead of a bordered grid, a header row tinted with
  the app accent and underlined with an accent rule, striped body rows, and
  an accent hover tint; layout wrapper tables (the outer tables banks use to
  position content) no longer draw a frame. The Mingming skin's per-session
  injected grid-border CSS is gone, so both skins resolve their tables from
  `qbank.css`.
- **All three qbank session skins are available to every bank**, including
  AMBOSS Style. The AMBOSS option is no longer gated on the bank's platform
  or on `amboss` appearing in its name: the session picker and both
  in-session settings modals always offer NBME Style, MingMing Style and
  Amboss Style.
- **QBank detail header is manifest-driven.** It renders the manifest's
  icon, display name and real tags (version included when known); the
  hardcoded `USMLE` chip and boxed question counter are gone. Tags sit under
  the name; the question count is a compact secondary stat on the right.
- **QBank progress tab** shows the manifest icon and publisher line
  (hidden when the manifest has no publisher) instead of hardcoded
  platform badges.

## [0.14.1] - 2026-11-05

### Added
- **GitHub Actions release workflow.** Tag-triggered release pipeline
  (`.github/workflows/release.yml`) builds Windows NSIS, Linux deb/rpm and the
  Android APK (signed from repo secrets) and publishes to the
  `Grung-khan/MingMing-releases` GitHub Release via `npm run release:public`.
- **Resizable question/explanation split panes.** The NBME and Mingming
  session screens now render a draggable divider between the question and
  explanation panes in split view. Drag it (or focus it and use
  `←`/`→`, `Shift` for bigger steps, `Home`/`End` for the bounds) to change
  the explanation pane's width; double-click it to reset to 50/50. The width
  both skins, clamped to 25–75%, and restored on the next question, the next
  session, skin switches and app restarts.
- **Article-style tables in both session skins.** Explanation panes render
  reference tables as article-style frames with shaded headers, zebra
  stripes and no inner grid, shared by NBME and Mingming.
- **Accent-coloured bold text in explanations.** Bold / strong words in the
  question explanations now render in the theme accent colour, matching the
  article reader. On by default via a new "Accent Bold in Explanations" switch
  in the session settings (Quiz Options). Stored in the shared
  switch off restores the regular body text colour. Applies to the NBME and
  Mingming skins; question stems, answer choices and highlighted / table-header
  text keep their existing treatment.

### Fixed
- **Consistent Explanation / References heading styles in both skins.** The
  explanation and references headings now share one style (same font, bold,
  bottom border line) across NBME and Mingming.

## [0.14.0] - 2026-11-04

### Added
- **Manifest-first resources.** `manifest.json` is now the source of truth for a
  resource's identity (display name, description, publisher, version, tags,
  icon) end to end. The vendored ZIP import contract validates the manifest
  on import, the catalog carries it verbatim (dev discovery ships it, the
  packaged `local-databases/index.json` spreads it, and the Tauri backend
  attaches it per downloaded resource), and the landing pages render the
  manifest's values instead of static or derived copy. A resource missing a
  manifest falls back through the local-resource loader before any card copy
  is shown.
- **Publisher icons from the resource folder.** The three landing tabs
  (Libraries / Qbanks / Flashcards) render the resource's own icon file
  (`icon.png`, referenced via the manifest's `icon` field) served from the
  OS data dir through the `mingming-local://` scheme (Tauri) or
  `/local-databases/<id>/<file>` (dev). Every installed resource in
  `~/.local/share/MingMing/local-databases/` ships an icon and carries the
  manifest `icon` entry; resources without one render the lucide fallback.
- **Landing-card badges.** Grid cards show the resource's version and the
  manifest's tags as tinted chips — lighter purple (Libraries), lighter
  green (Qbanks), lighter red (Flashcards) — right-aligned in the title row,
  wrapping to two lines when many. Placeholder versions (`local`,
  `offline`, `unknown`) are suppressed.
- **Publisher-derived filter chips** on the Qbanks tab are computed from the
  publishers present in the installed manifests instead of a hardcoded
  company list; banks are one flat grid (the hardcoded exam-section grouping
  was removed) with no publisher or exam names hardcoded in the tab.
- **Flashcards tab** lists one card per installed flashcard resource (built
  from the downloaded list, enriched from the catalog), plus the static
  `My Decks` tab. The previously hardcoded UWorld Ready Deck entries are
  gone; only installed resources appear.
- `SW` (public/sw.js) now falls back to the network when a
  `/local-databases/` image is not in IndexedDB (offline-only 204).
- Image renderers opt out via `data-no-intercept` so the DOM image
  interceptor does not swallow manifest icons.
- `./icons/*` is used only as an input to the installed resources; the app
  no longer falls back to packaged static publisher icons.

### Changed
- **Unified card grammar** across all three landing pages (shared
  `TabPageHeader`, `TabPageHeader` subtitles, `TabSearchBar`, `TabCountLine`,
  `TabEmptyState`) with a single `mm-tab-card` component shared by the three
  renderers.
- **Flashcard select/study screens** accept the installed resource id as the
  deck type and resolve it through the flashcard service unchanged; the
  browse screen matches decks by `<rid>_` prefix and the study-all flow is
  generic.
- **Offline purge**: the download pipeline (resource download stubs, event
  emitters, migration service, IndexedDB download helpers) was removed from
  the renderer; the app no longer references the retired download flow.
- **Qbank manifest handling**: downloaded resources whose IndexedDB entry is
  a partial subset resolve the full manifest from the catalog, then from
  the manifest file on disk; the loader only returns manifests that carry
  attribution and falls through the same chain when cached copies lack
  `description`/`publisher`/`icon`.

### Fixed
- Bank cards no longer print "Imported resource (version)", the platform or
  display-name placeholders when a manifest is present — they render the
  manifest's `description` and `publisher` verbatim, or nothing.
- `image-observers` swallowed manifest icons (empty blob, naturalWidth 0);
  `data-no-intercept` opts them out of the question-image pipeline.
- Flashcards tab crashed with React error #130: the dynamic tab entries
  shadowed X's icon aliases with the signed-in user object. Vendor icons are
  now captured at module scope (`DECK_TAB_ICONS`).
- Aliased catalog entries (`step2-flashcards` → `step2-flashcards-demo`)
  produced a duplicate deck card; cards are now built from the downloaded
  list and deduped by physical folder.
- A resource whose cached manifest lacks attribution re-fetches the manifest
  file instead of showing the placeholder.
- `SW` returned 204 for images not in IndexedDB, breaking network-served
  icons.
- `./icons/*` no longer used at runtime for resource/publisher icons.

### Verified
- `npm run gate` 7/7 PASS (syntax, exports, imports, mapDeps, Tauri tripwires,
  React-shape guard, unit tests).
- `node --check` clean across edited modules.
- Playwright checks across Libraries / Qbanks / Flashcards: icons,
  description, publisher, chips, filter row all render from manifest data.

## [0.13.7]

### Changed
- Reading a large library article no longer re-processes the whole document on
  every render. The article body was rewritten through the DOM
  (`innerHTML` → read back) inline during render, so any state change on the
  reader screen — font size, theme, creating a highlight, collapsing sections —
  re-parsed the article, and the fresh string object also defeated the
  sanitiser's memo, so DOMPurify re-ran over the full document as well. On the
  860 KB UpToDate article that was two full parse + serialise passes per render.
  The transform now runs once per section body per article.
- Opening a library article no longer scans it for images that are not there.
  The image rewrites (relative `Images/` and `base/` paths, medium-size
  swapping, empty `src` removal, `loading="lazy"`) are ~15 full-document
  regex passes and they ran on every article. UpToDate's library contains no
  image in any of its 22 214 documents, while uworld-library carries images
  in 1 041 of its 1 176, so the passes are now skipped per document when it
  has no `<img>` — never per platform. ~12 ms saved on an 860 KB article.
- The article scrub no longer does the same work twice: `max-width`,
  `width: Npx` and `min-width` were stripped from the whole document and then
  again from every `style` attribute, and the adapter's `src`/`<img>` rewrites
  are skipped for a document that has neither. Measured on the 860 KB UpToDate
  article, the whole renderer transform went from ~132 ms to ~72 ms; output is
  byte-identical.
- The first page of a library's table of contents opens in a fraction of the
  time. The navigation categories — the entries without a document — were
  found by scanning the whole root level (20 676 rows in UpToDate) and sorting
  it: 37 ms, before the article page could be shown. A small partial index over
  just those rows (1 671 in the entire library) turns it into an index seek:
  0.2 ms. It is created once, on the next open of each database, in ~0.1 s.

### Fixed
- Large question banks took seconds to open. The §P2c Rust port replaced the
  old JS category reader (three flat `SELECT`s + hash maps) with a single
  statement whose join predicate was an expression over the question row —
  `CAST(sys.id AS TEXT) = (CASE WHEN INSTR(q.sysId, ',') … END)` — which SQLite
  cannot index, so it rescanned the whole `Systems` table once per question.
  Cost scaled as questions × systems: emedici (4 899 × 3 685) spent **11.6 s**
  in `qbank_category_map` and the same in `qbank_question_meta`, both of which
  the bank screen awaits before it stops loading; uworld-step2 paid 0.73 s.
  Name resolution is back to the JS algorithm — two flat reads per call plus
  hash lookups (`name_maps` in `qbank.rs`) — and `qbank_questions` drops its
  joins too (they ran before the `LIMIT`, so a 500-question page cost 1.14 s).
  Measured on the real emedici bank: category map 11 580 → **212 ms**, question
  meta 11 630 → **121 ms**, first 500-question page 1 141 → **42 ms**. Names are
  byte-identical to the join version on all 12 installed banks (checked by
  comparing both result sets row by row), and the reader's
  `fallback_to_filter` semantics are untouched.
- A restored backup lost every question-bank session's history. The import
  rescope (`rescopeUserKey` / `rescope_user_key`) replaced the first UUID in a
  key with the importing user id — and the per-session keys embed a **session**
  UUID after the user id (`qbank_answers_cache_<uid>_<sessionUuid>__<qid>`,
  `qbank_session_qorder_<uid>_<sessionUuid>`,
  `qbank_session_time_<uid>_<sessionUuid>`). Every session collapsed onto
  `<uid>_<uid>`, so the rows landed under keys no per-session read scans: a
  resumed session showed **0 attempted** and no correct/incorrect history. The
  known prefixes now run before the UUID rule (renderer and Rust, one rule); the
  UUID rule still owns every other family. Answer rows a pre-fix import already
  collapsed are **repaired on import**: the value still carries `session_id`, so
  the row is put back under its real key — and only when that key is absent, so
  an import can never overwrite history that survived.
- The AI walkthrough PDF export wrote nothing on desktop. "Export PDF" ended in
  jsPDF's `save()` — a blob `<a download>` click, the same silent no-op as the
  backup and Anki exports (no webview download handler on WebKitGTK) — while
  its Android branch still called the removed Capacitor
  `MingMingExport` plugin. The PDF is now rendered to base64 and saved through
  the platform writer: Android `saveToDownloads`, desktop native save dialog +
  Rust `write_base64_file`, blob anchor only for web/PWA. A cancelled dialog
  returns `false`, so "PDF exported successfully" no longer appears with no
  file behind it.

### Removed
- The "Sync sessions" button on a question bank's Sessions tab. It was the
  Supabase-era pull — `getAllSessions(…, true)` used to fetch remote session
  rows and their answers before listing them. The cloud sync code was deleted
  long ago and the flag had been ignored since, so the button only re-read
  localStorage behind a spinner. The list still loads on open and still
  refreshes when a new test is created; deleting all sessions is unchanged.

## [0.13.6]

Ten pieces of work that move the hot paths to Rust (ROADMAP §P2c) — reading,
parsing, merging and encoding now happen on the native side, and the JSON
that used to shrink and grow inside the renderer several times per question
stays in one row each.

### Changed

### Performance

- **Question reads are computed in Rust.** `qbank_questions` fetches the
  rows with the `src=` media rewrite applied (regex crate); `qbank_question_meta`
  returns the id/difficulty/discipline/system map the analytics live on,
  with no 5000-row LIMIT (AMBOSS has 10 381 questions; the old cap hid part
  of the pool).
- **Category aggregates are SQL one-liners in Rust** (`qbank_systems`,
  `qbank_category_counts`, `qbank_category_map`) instead of shipping every
  row's subId/sysId into the renderer to loop over.
- **The ZIP import picks the file with a native dialog** (tauri-plugin-dialog)
  and hands the PATH to `import_database_zip_from_path` — the chunked
  HTML-input path with its 10 MB → base64 → decode pipeline remains only as
  a fallback, and it never deletes the user's picked file.
- **Progress rows are parsed in Rust at boot** (`ud_get_all parse` flag).
  A fully-answered bank was ~4 089 `JSON.parse` calls on every cache miss;
  the plain (text) read is unchanged for the migration divergence check.
- **The analytics get the parsed progress store** (`exportProgressParsed`)
  instead of a full-store `JSON.stringify` immediately followed by
  `JSON.parse` twice per analytics mount.
- **Media reads travel as raw bytes** (`read_local_db_file`, `read_file`,
  `read_bundled_file` via `tauri::ipc::Response`): the base64 copy of the
  whole file and the per-character `atob` loop are gone; the old JSON shape
  stays as a detectable fallback. Two latent decode bugs died with this
  (`new Uint8Array(base64String)` in the resolver, and the base64 string
  treated as a typed-array buffer source in settings-config).
- **The backup import merges and writes in Rust** (`ud_backup_import`): one
  transaction, one upsert per key, merge semantics locked byte-for-byte
  against fixtures generated from the canonical JS
  (`scripts/generate-backup-merge-fixtures.mjs`). Keys outside the migrated
  SQLite groups keep the per-key JS merge; export drops the pretty print.
- **Flashcard progress is one row per card.** A card review used to parse
  and re-stringify the entire progress map; now it writes its own row. The
  legacy blob is lifted into rows on first read and removed — backup export
  prefers the rows, backup import still writes the blob and the next read
  migrates it.
- **Keyword classification is memoized per distinct value.** ~450 substring
  scans per question over a 4 089-question pool (~1.8 M scans per session
  setup) collapse to one scan per DISTINCT system/discipline/subject string
  — 138 distinct in uworld-step2-2025.
- **Pasted and inserted images are processed in Rust** (`save_pasted_image`,
  image crate): decoded, downscaled when the long edge exceeds 1600 (only
  when that makes the file smaller; PNG alpha and animated GIF keep their
  original bytes), stored under `local-databases/attachments/` and
  referenced by a `mingming-local` URL — the data-URL path remains for the
  web/PWA build.

### Performance (cheap wins)

- The export pretty prints (`null, 2`) on `exportHighlights` /
  `exportNotes` / `exportProgress` are gone; `getStorageStats` measures with
  string length instead of a whole extra Blob encode; the dead
  one-transaction-per-file `saveFileToIndexedDB` variant is removed.

### Fixed

- Settings → Data Backup was the only card on the page with a different
  fill: the other three use `bg-[var(--bg-tertiary)]`, it used
  `bg-[var(--bg-secondary)]`, so it read as a separate, dimmer panel. It now
  shares the exact card class as its siblings (same fill, border, padding,
  radius, `shadow-soft`).
- Settings → Data Backup had its two arrows the wrong way round: Export wore
  the `download` glyph (arrow pointing down into the tray) and Import wore
  `upload` (arrow pointing up). Import pulls a file into the app and Export
  pushes one out, so Import is now lucide `file-down` and Export `file-up` —
  a document glyph with the direction arrow reads unambiguously at 16 px, and
  Import also matches the "Import Database ZIP" button right above it, whose
  inline SVG has always been the download glyph. The two new icons are added
  to `scripts/vendor-icons.json` (`fileDown` / `fileUp`), so the generated
  vendor facade carries them.
- The ZIP import progress modal centered on the middle of the long Settings
  page instead of the viewport, forcing a scroll to see it. `index.css`
  defines `@keyframes fadeIn` twice; the later one animates
  `translateY(…10px)` with `fill-mode: forwards`, and the Settings root uses
  `.animate-fadeIn`, so the page root was the containing block for
  `position: fixed` and the modal stuck to the page, not the screen.
  `ImportProgressModal` now portals to `document.body` (the same pattern the
  article reader and the DB reader use), so it is viewport-fixed and always
  visible regardless of ancestor transforms.
- Android ZIP import always failed with `ZIP_FILE_NOT_FOUND`: since the
  §P2c item 6 picker swap the renderer went through the native dialog,
  and on Android that returns a `content://` URI, not a filesystem path —
  Rust answered `PathBuf::exists()` with false. Desktop is unaffected
  (its dialog returns a path), and 0.13.5 never hit it because the dialog
  plugin was not installed there. Fix: the Kotlin `FileSystemBridge` now
  streams the picked URI once into an app-cache file
  (`copyUriToTemp`) and the real path continues through the unchanged
  Rust command (`deleteTempFile` cleans it up) — still no base64 round
  trip for a 652 MB archive.
- The review screen's weak-topic library search crashed with
  `Cannot access 'e' before initialization` on every attempt: a
  de-minification rename had made the library adapter's `search(e, …)`
  declare `const e` that referenced itself in its own initializer. The
  `db_search` row is bound to a distinct local again.
- **A release could publish a binary that did not contain the fix it was
  supposed to carry.** The published v0.13.5 Android APK was built 33
  minutes *before* the import fix it was meant to include; a second, correct
  build was made afterwards but the staging step kept the older file because
  the destination already existed, and the release uploaded that one. On
  Android the bank importer kept underscores and runs of dashes while the app
  collapsed them, so every bank whose name was not already canonical
  (`KMU___final__year`, `KMU---final---year`) was written to a folder the app
  then asked for under a different name — the bank would not open. Linux was
  unaffected because its packages happened to be rebuilt after the fix.

  Staging now always refreshes the copy from the current build, the release
  refuses to publish an artifact older than the app source, and re-running
  the release for an existing version replaces its assets instead of failing.

## [0.13.5] - 2026-10-20

You can now search inside a question bank, and the parts of the app that
decide "what kind of resource is this?" finally agree on the answer.

### Added

- **Search within a question bank.** Every bank ships a full-text index over
  its questions, its topics and their explanations — and nothing used it.
  The "Filter Questions" screen of a bank now searches the **whole bank**:
  type a term, see the matching questions, open them.
  Before, the search field filtered the 500 questions the screen had loaded,
  in the browser, over the question text alone — so 3 589 of
  uworld-step2-2025's 4 089 questions could never be found, and a topic or
  an explanation never matched.
  The lookup answers in 3–6 ms where the equivalent scan took 327 ms.

### Fixed

- **A newly imported bank could not be opened.** The importer and the app
  sanitized a resource name differently — the importer kept underscores, the
  app turned them into dashes — so a bank imported from
  `KMU_2nd_Year_PulsePrep.zip` was written to the folder
  `kmu_2nd_year_pulseprep` and then looked for as `kmu-2nd-year-pulseprep`.
  The database was not found and the bank would not open. There is one rule
  now, and the resolver also finds a folder whose name differs only in its
  separators — so a bank that was already imported opens without having to
  be imported again.
- **The in-bank search returned nothing on a bank that keeps the question in
  the `type` column.** PulsePrep ships its FTS table with the question text
  in `type` and the explanation in `content`, not the 0/1/2 convention the
  other banks use. The search filtered on it and matched no rows, and it
  only matched the `content` column, so a word that appears only in the
  question was never found. Both banks now search the whole table, and the
  type filter is applied only where it means something.
- **Two components disagreed about what a resource is.** The registry, the
  resource manager, the dev-server catalog scanner and the library list each
  had their own substring matcher. An imported UpToDate folder was recorded
  as platform "other" by one and "uptodate" by another; an imported USMLE-Rx
  folder was tagged "uworld" by one and "usmlerx" by the other — a platform
  string that was not even a real one. One canonical resolver now decides,
  and the default depends on the kind of content: an unrecognised library
  stays "other" (there is no default library reader), an unrecognised
  question bank is "uworld" (UWorld's question schema is what the banks we
  ship use).

### Changed

- Two content-database commands that nothing called are gone. One of them
  counted every row of every table — a full scan of the whole database — so
  it was a landmine if it were ever wired up by accident.

## [0.13.4] - 2026-10-20

The UpToDate library is now fully browsable, the app got noticeably lighter,
and a few things that were quietly broken are fixed.

### Fixed

- **The UpToDate library showed almost nothing.** Its table of contents holds
  197 192 entries, and the list was cut at 200 rows taken in id order — so you
  saw 2 of the 28 categories and 198 articles out of 20 648, and a further
  46 223 entries were hidden behind the same cut on sub-levels. All of them
  are reachable now: the categories are always complete, the long tail of
  articles loads as you scroll, and search covers the whole library.
- **Search inside a library found almost nothing.** It was cut at 200 matches
  taken in id order, so most of the library could not be reached by name. It
  now searches everything and puts the best match first.
- **Search did not work at all in two of the three libraries** — the query
  asked for a full-text match on a table that was not a full-text table, and
  the result was silently empty.
- **Your question-attempt history was deleted every time you restarted the
  app.** The "incorrect questions" filter started from scratch on every
  launch.
- **Imported question banks had no indexes at all**, so every subject and
  system filter scanned the whole bank.
- **Article images could fail to load on Windows**, because the local file
  URL was built in a form that Windows could not resolve.
- **The thumbnails in an article's side panel never appeared**, even though
  the images themselves showed in the article.

### Faster

- **Answering a question writes far less.** Study progress is now stored one
  entry per question instead of one large file per user, so an answer writes
  about 1 KB instead of 393 KB. Less disk churn, less stutter while you
  study.
- **Images load in one request instead of several.** A local image used to be
  copied through the app in pieces before it was displayed.
- **Opening a large bank no longer blocks the app** while it reads.

### Smaller

- **The app no longer ships a WebAssembly engine.** The Anki export now runs
  natively, which removes about 690 KB from the download.


## [0.13.3] - 2026-10-18

### Removed
- An AI quiz generator that was never reachable from the app. It had no working entry
  point in any release, so nobody could generate or sit an AI quiz — removing it changes
  nothing for you. AI chat, AI walkthroughs, and AI flashcards generated from library
  articles all work exactly as before.

### Fixed
- Question-bank sessions could fail to open, depending on what the page had already
  rendered.

### Notes
- **Backups:** older backup files that happen to contain AI quiz sessions still import
  normally — that section is simply ignored now. Everything else in your backup is
  untouched.

## [0.13.1] - 2026-10-16

This is the release that was never announced. It shipped to users, but it was
never tagged and never written up, so the tag history skipped it. It is the
base 0.13.2 builds on.

### Faster

- Question banks and libraries now load through a fast native engine rather
  than through the browser. They open sooner, and a large bank no longer
  eats up memory while you study.

### Fixed

- A bank or library could refuse to open, or open with the wrong content,
  depending on what the page had already rendered.

## [0.13.2] - 2026-10-18

The last public release was **v0.13.1**. This release puts content loading on a much
faster native engine, and makes every question bank behave the same way.

> **Before you upgrade: take a backup.** Progress, notes and flashcards are not changed
> by this release and nothing needs migrating, but a fresh backup costs you a minute and
> removes any doubt. Use **Export Backup** from the sidebar before you install, and keep
> the file somewhere safe.

### Faster

- Question banks and libraries now load through a fast native engine rather than through
  the browser. They open sooner, and large banks no longer eat up memory while you study.
- Around 750 KB of unused files were removed from the app.

### Changed

- **All question banks now pass through a single reader.** Questions, images and answer
  options behave identically no matter which bank you open.
- **Difficulty is now always calculated** from real student results, instead of being a
  fixed number for some banks.

### Fixed

- **Answer percentages never appeared.** Some question banks stored their percentages
  somewhere the reader never looked, so every option came up blank. Correct answers now
  show their real pass rate — typically around 80% — and the remaining options share
  what's left.
- **Questions with more than eight options were mislabelled.** Anything past `H` was
  shown as a bare number (`9`, `10`, `11`) instead of a letter. An 11-option question now
  correctly reads `A` through `K`.

## [0.13.0] - 2026-10-11

### Storage rewrite
- Study data (progress, answer history, sessions, highlights, flashcards, notes) now lives in a `.sqlite` database in MingMing's app data folder (`user-data/`), written in Rust via the Tauri backend.
- One-time automatic migration on first launch — your current progress carries over, nothing to do.
- Only tiny preferences (theme, AI API key, user id, flags) remain in browser storage.
- Fixes the intermittent lost-progress bug caused by the browser storage size limit.

### Backups
- Export/import keeps the same JSON format (now v2.0.0). Import merges into existing data instead of overwriting, and works across devices and accounts.
- Old backups still import; that path is supported but not yet well tested. Live progress migrates on its own regardless.
- Legacy backup compatibility lasts through 0.13.x; scheduled for removal in 0.14.0.

## [0.12.8] - 2026-10-10

### Fixed
- Storage quota failures are now loud (user-visible) instead of silent data loss; existing localStorage stores pruned to the minimal set (AI + notebook + non-Step2 banks deleted from oversized stores)
- AI chat responses and walkthroughs are session-only — no longer written to localStorage (was a quota driver); legacy AI keys purged at startup
- Drawer animation rework; removed page-transition flicker

## [0.12.0] - 2026-07-28

### Scheduled

### Removed
- Auth/login/logout/admin/subscription code remnants: admin status check in AppSidebar, auth token flow to components, dead `mingming://auth` deep link handlers, `AuthPage` component, CSS rules hiding login UI, dead localStorage auth keys (TOKEN, AUTH_TOKEN, SESSION_TOKEN, etc.), `Admin`/`Subscription` GameMode entries, tier helper stub, admin service stub, dead Supabase API progress reset calls, demo tier override in SessionSetup
- Token prop no longer passed to SessionSetup, Qbank, or Flashcard components
- AnalyticsPage removed entirely: deleted public/assets/AnalyticsPage.js, removed Analytics GameMode enum entry, AppContentRouter case, sidebar navigation entry, and all related props
- Dead stubs from `ui-components.js`: `useAuth`, `useSessionProtection`, haptic feedback, download context, foreground service, wake lock, notification sound, token decoder (`Za`), null-render components (`co`/`In`/`pt`), and associated dead code paths (download/wake lock IIFE, notification sound preload)
- QuickFire game mode: removed enum entry (`QuickFire: 1`), lazy import (`QuickFireMode.js`, `QuickFireImageViewer.js`, `QuickFireDatabaseAdapter.js`), and null stub export
- ClinicalCase game mode: removed enum entry (`ClinicalCase: 2`)
- Guess the Diagnosis AI game: removed `generateDiagnosisCase`, `checkDiagnosisAnswer`, `parseDiagnosisCaseResponse` from geminiService.js; removed full game UI, state hook, and routing from qbank.js; removed diagnosis stats utility and home card; removed `clinical-cases-dermatology` database from settings-config.js

## [0.11.0] - 2026-07-23

### Fixed
- Multicolor highlighting now works
- Cursor no longer jumps in Flashcard/Notes editor

### Removed
- Redundant inline scripts from index.html (module error recovery, audio/vibration silencing, runtime rebrand, backend API interception, tutorial skip) — functionality now handled by `public/assets/*.js` patches

### Changed
- Backup reminder no longer appears on first launch; now appears weekly from first install

## [0.10.2] - 2026-07-10

### Fixed
- Android pastest qbank images not loading — case-insensitive `media-e/` path matching in `imageInterceptor.js`; active resource ID capture in `fix_images.js` prevents stale cache fallback

## [0.10.1] - 2026-07-10

### Fixed
- Android/PWA image button not displaying images before answering — `fetchImageAsBlob` now receives full `/local-databases/` path via `DB_FILE_MAP` lookup, enabling PWA File System API and IndexedDB resolution paths

## [0.10.0] - 2026-07-09

### Added
- AI Overview PDF export saves to Downloads folder on Android (via MingMingExport plugin with base64 support)

### Fixed
- radref-pathology library appearing in qbanks section (resource type inference + catalog exclusion)
- Transparent header bleed-through on biohazard/petri-dish/surgical-scrub/champion-gold themes (force opaque bg on header + full-screen overlays)

### Changed
- App version shown in About modal via `window.__APP_VERSION__` injected by Vite middleware

## [0.9.7] - 2026-06-28

### Added
- PWA support with direct File System Access API reads — databases and images loaded directly from disk with no IndexedDB copy
- `npm run build:pwa` script (Terser minifies all JS, generates icons, Workbox service worker)
- GitHub Pages deploy workflow (`.github/workflows/deploy-pwa.yml`)
- DevTools detection with `?inspect` bypass

### Fixed
- WebKitDirectory fallback in PWA import grouping files by root folder name (`parts[0]`) instead of actual subdirectory (`parts[1]`), causing URL-doubling bug
- Stale imported resources persisting across re-imports — `writeImportedResources([])` now clears before import

## [0.9.6] - 2026-06-27

### Fixed
- Database loading failing on Infinix/Redmi custom WebViews where Capacitor Filesystem plugin lacks storage permissions — monkey-patched `CapacitorSqliteEngine.copyDatabaseFromAndroidFilesystem` to fall back to native Java file reads via `MingMingZipImporter.readLocalDbFile`
- Image loading delay and spurious 404 errors on Android — try Java plugin before HTTP `fetch()`; MutationObserver rewrites `<img src>` to transparent placeholder to prevent initial HTTP request entirely

## [0.9.5] - 2026-06-27

### Changed
- Build-time minification for all JS/CJS files via terser for both Electron and Android releases
- F11 toggles native fullscreen in Electron app

### Fixed
- Global and per-qbank Reset buttons failing for local-only (unauthenticated) users — Supabase calls made best-effort, local cleanup always runs
- Per-qbank reset showing stale progress after clearing — `getProgress` now reads from in-memory pending state before falling back to localStorage, avoiding a race with debounced writes
- "Reset All Progress" on Android losing discovered qbanks — `loadCatalogResources()` now retries `listLocalDatabases()` up to 3 times with 500ms delays

## [0.9.4] - 2026-06-26

### Fixed
- Third-party qbanks (passmedicine, CanadaQBank, etc.) showing wrong correct answer — used loose equality (`==`) for corrAns comparison in all three question adapters to handle varchar vs integer type mismatch

## [0.9.3] - 2026-06-25

### Fixed
- Stale file locks preventing NSIS upgrade install — removed `forceAllApplicationsShouldCloseForUpdate` to let the installer detect and close the running app gracefully

## [0.9.2] - 2026-06-24

### Changed
- Updated empty Qbanks tab message to guide users toward importing resources
- "Download Qbanks" button now links to Telegram group when no qbanks are imported

## [0.9.1] - 2026-06-23

### Changed
- Setup git repo management and versioning workflow
- Android version now syncs from package.json
- Added GitHub Releases workflow for binary distribution

## [0.9.0] - 2026-06-23

### Added
- Initial release of MingMing
- Qbank, Library, and Flashcard resource support
- ZIP import for local databases
- Electron desktop app (Windows)
- Android app via Capacitor
- AI integration (Gemini API)
- Offline-first architecture
- Local database management
- Theme customization (7 themes)
- UpToDate article reader

[Unreleased]: https://github.com/Grung-khan/MingMing/compare/v0.16.5...HEAD
[0.16.5]: https://github.com/Grung-khan/MingMing/compare/v0.16.4...v0.16.5
[0.16.4]: https://github.com/Grung-khan/MingMing/compare/v0.16.3...v0.16.4
[0.16.3]: https://github.com/Grung-khan/MingMing/compare/v0.16.2...v0.16.3
[0.16.2]: https://github.com/Grung-khan/MingMing/releases/tag/v0.16.2
[0.16.1]: https://github.com/Grung-khan/MingMing/releases/tag/v0.16.1
[0.16.0]: https://github.com/Grung-khan/MingMing/releases/tag/v0.16.0
[0.15.1]: https://github.com/Grung-khan/MingMing/releases/tag/v0.15.1
[0.15.0]: https://github.com/Grung-khan/MingMing/releases/tag/v0.15.0
[0.14.8]: https://github.com/Grung-khan/MingMing/compare/v0.14.7...v0.14.8
[0.14.7]: https://github.com/Grung-khan/MingMing/compare/v0.14.6...v0.14.7
[0.10.1]: https://github.com/Grung-khan/MingMing/compare/v0.10.0...v0.10.1
[0.9.5]: https://github.com/Grung-khan/MingMing/compare/v0.9.4...v0.9.5
[0.9.4]: https://github.com/Grung-khan/MingMing/compare/v0.9.3...v0.9.4
[0.9.3]: https://github.com/Grung-khan/MingMing/compare/v0.9.2...v0.9.3
[0.9.2]: https://github.com/Grung-khan/MingMing/compare/v0.9.1...v0.9.2
[0.9.1]: https://github.com/Grung-khan/MingMing/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/Grung-khan/MingMing/releases/tag/v0.9.0

## [0.13.8] - 2026-10-28

### Added
- Module-scope de-minification batch (31 bindings renamed across 4 batches): crossBank analysis helpers (18), image/gemini aliases (8), appearance/AI-highlight constants (5), USMLE/non-USMLE percentage maps (4). All module arrays (`USMLE_SYSTEM_PERCENTAGES`, `SERUM_LABS_DATA`, etc.) readable.
- Library search adapter graceful fallback (`scrollToSection`): missing HTML section anchors (e.g. stale TOC `section` IDs) no longer throw `Section not found` errors.

### Changed
- `docs/MINIFIED_NAMES.md` consolidated with all batch descriptions (DRA leftover notes, dead pairs, shadow refs).
- `ROADMAP.md` / `graphify` updated after code changes.

### Fixed
- Accidental two-patch version bump corrected (`0.13.9` / `0.13.10` → `0.13.8`) across `package.json`, `Cargo.toml`, `tauri.conf.json`, `package-lock.json`.

### Verified
- `npm run gate` 7/7 PASS; `node --check` OK; capture-logs 0 pageerror / 0 reqfailed; `tauri:dev` drive clean (no errors).
