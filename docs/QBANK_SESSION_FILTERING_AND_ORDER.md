# QBank Session Filtering & Question Order

Status: **updated 2026-11** (investigated 2026-11; ordering feature added; linked-set integrity added). Describes how the session builder computes the matched question set and how a session’s question list/order is produced when filters are applied (Subject/System/Topic/Difficulty, etc.), including the Study-mode ordering controls, explicit randomization on build, and how **linked question sets** (`parentQId` / `questionType`) are kept whole.

Primary code: `public/assets/qbank.js` (`SessionSetupScreen`, session screens), `public/assets/question-sets.js` (pure linked-set helpers), `public/assets/settings-config.js` (`unifiedDatabaseService`), `public/assets/session-services.js` (`QuestionBankAdapter`), `src-tauri/src/qbank.rs` (`qbank_questions`, `qbank_question_sets`), `public/assets/qbankSessionService.js`.

## Key namespaces (do not conflate)
- **UI “Subject”** = filter value stored as `selectedDisciplines` and sent as `filters.disciplines` (mapped to DB `Subjects`/`q.subId`). Internal identifiers/values remain `discipline(s)` in code/payloads.
- **Taxonomy filters** are `disciplines` (Subject), `systems`, `topics`.
- **Progress filters** `markedOnly` and answer `statuses` are applied from local progress (`questionBankProgressService` / `ut.getProgress`), not pushed to the content DB as SQL filters.

## 1. Session builder: filter state (`qbank.js`, `SessionSetupScreen`)
Collects: `selectedDisciplines`, `selectedSystems`, `selectedTopics`, `selectedDifficulties` (`[1..5]`; all 5 = no difficulty filter), `selectedStatuses` (platform default = all; amboss includes `answered-hints`), `markedOnly`, `imagesOnly`, and QID text → `parsedQids` (`qidFilterActive = parsedQids.length > 0`).

Cascading options: systems are loaded for selected disciplines; topics for selected systems+disciplines (`loadSystems`/`loadTopics`). A debounced filter preset is saved/restored per bank (`LS_KEYS`/preset storage; UI state only).

The Topic source is optional: `topicFilterEnabled` (`MM_qbank_quiz_settings`, Settings → Preferences → Topic filter, default on, helpers in `qbank-session-prefs.js`). When off, the Topic button/modal are not rendered, `loadTopics` clears the options and selection, restored preset topics are dropped, the Topic ordering key is hidden, and no `topics` parameter reaches the database query.

## 2. Computing the matched set (`recomputeFilteredQuestions`)
Runs when filters / `dbPath` / QID state change. Resolves `dbId` from `dbPath` via `unifiedDatabaseService` (`ft`).

### QID mode (`qidFilterActive`)
Bypasses taxonomy/difficulty/media/status/marked filters.
1. `ft.getQuestionIds(dbId, {})` → all bank IDs.
2. Keeps only `parsedQids` that exist in the bank.
3. Sets `matchedQuestionCount`/`filteredQuestionIds` to that kept set and forces `questionCount = kept.length`. (The kept set is derived by filtering `parsedQids` against the bank set, so it follows the entered QIDs that are valid.)
4. A QID that belongs to a linked set is expanded to the whole set on build (see §8) — the literal single-QID preview stays literal.

### Normal mode (no QID)
1. Build DB filter params (omitted when “all”): `disciplines`, `systems`, `topics`, `difficulty` (only if length > 0 and < 5), `imagesOnly: true` when set.
2. `let a = await ft.getQuestionIds(dbId, s)` — **DB-level** filtering only (no marked/status).
3. **Client-side post-filter: marked** (`markedOnly`): keep IDs where progress `questions[id].marked` is true.
4. **Client-side post-filter: status** (only when selected is a non-all subset; amboss total 4 else 3): keep an ID if any selected status matches the progress entry for that ID:
   - `not-answered`: no progress entry or `attempts === 0`
   - `answered-correct`: `correct === true`
   - `answered-incorrect`: `correct === false`
   - `answered-hints` (amboss): `correct === true && usedHint === true`
5. Sets `matchedQuestionCount = a.length`, `filteredQuestionIds = a.map(String)`, and clamps/adjusts `questionCount`. The clamp is against the **expanded** pool (`matched + forced-in linked-set members`, see §8), capped at `MAX_QUESTIONS_PER_SESSION`.

`filteredQuestionIds` is the filter match — it does **not** include set members a filter dropped. The setup screen shows both numbers (`N matched, M with linked items`) and the build path (§7) is what expands the pool to `M`.

## 3. DB/adapter filtering (`QuestionBankAdapter` + Rust)
`settings-config.js` delegates `getQuestionIds`/`getQuestions` to the resolved adapter (question-bank family). `QuestionBankAdapter` serves `uworld`/`amboss`/`nbme`.

### `getQuestionIds(config, params)` — JS, no Rust ID command
`session-services.js` (`engineLoad`/`engineQuery`): `SELECT q.id FROM Questions q WHERE 1=1` plus:
- **Disciplines (Subject):** resolve names → `Subjects.id` (`name IN (...)`); empty result → `[]`. Match `q.subId` via CSV-field condition (exact id or id inside a comma-separated list; first-component logic used by the bank schema helpers).
- **Systems:** resolve `Systems.id`, match `q.sysId` (CSV condition).
- **Topics:** `q.title IN (...)`.
- **Difficulty** (only if present and < 5): OR of pass-rate buckets from `pplTaken/corrTaken`, plus `(OR q.pplTaken = 0)` fallback:
  - 1: ≥ 80% correct, 2: 60–<80, 3: 40–<60, 4: 25–<40, 5: <25%.
- **imagesOnly:** nonblank `mediaName`/`otherMedias` or `q.question LIKE '%<img %'` (column-guarded in the fallback reader).
- **No `ORDER BY`** on the question ID query as implemented → result order is SQLite’s return order (unspecified; often rowid/insertion, not guaranteed).

### `getQuestions(config, params)` — Rust first, JS fallback
Tries `dbInvoke("qbank_questions", { dbId, name, platform, isLocal, mediaDir, ...params })` (`src-tauri/src/qbank.rs`). On failure, `getQuestionsFallback` (JS) applies equivalent logic.

**Rust `qbank_questions` / `question_rows`:**
- **`question_ids` branch (non-empty):** `SELECT <cols> FROM Questions q WHERE q.id IN (...)` (numeric-bound). **No other filters, no LIMIT, no `ORDER BY`.** Adapts rows in query result order.
- **Filter branch:** `WHERE 1=1` + accumulators in order: disciplines (resolve `Subjects`, CSV `q.subId`; empty → `[]`), systems (`Systems`/`q.sysId`), topics (`q.title IN`), difficulty buckets (guarded by `pplTaken/corrTaken` columns; includes `pplTaken = 0` fallback), `imagesOnly` (media/img), `contentSearch` (`question/explanation LIKE`). Then **always `LIMIT {limit.unwrap_or(5000)} OFFSET {offset}` — no `ORDER BY`.**
- Names resolved from flat `Subjects`/`Systems` maps (not a join); rows adapted to `QbankQuestion` (difficulty calc, `has_image`, metadata, optional HTML/media rewrite).

**JS fallback `getQuestionsFallback`:** same filter semantics; filter branch uses **`LIMIT ${limit ?? 5000} OFFSET ${offset||0}` with no `ORDER BY`**. `questionIds` branch queries `WHERE q.id IN (...)` (no `ORDER BY`).

### Ordering implication (important)
None of the inspected question ID/list queries add `ORDER BY`. Therefore:
- the matched ID list and the fetched question rows come back in **SQLite’s undefined order** (often stable/rowid-like in practice, but **not specified/guaranteed**);
- a **limited** filter query (e.g. `limit = questionCount`, default 5000 on filter branch) selects that many rows in that undefined order — not a randomized sample and not a guaranteed deterministic “first N by question number” unless the engine happens to return rowid order;
- a `questionIds` fetch does not force result order to match the input ID sequence.

## 4. What `SessionSetupScreen` passes to `onStart`
### Normal (study/exam)
Passes: `title`, `mode`, `appearanceMode`, `questionCount` (= the length of the built list), and `filters` with the taxonomy/status fields cleared and **`questionIds: <built, ordered id list>`** — the final order is decided at build time (§7), never by the session loader.

### USMLE simulation
Validates `expandedQuestionCount >= MIN_USMLE_QUESTIONS`. Passes exam-config-derived `questionCount` (`min(config.totalQuestions, expandedQuestionCount)`), `usmlePattern`, and the built ordered `questionIds`.

Block layout (owner decisions, implemented in `examBlockRanges` / `buildExamBlockSizes` / `examBlockSeconds` in `question-sets.js`):
- 20 questions per block, the remainder always in the LAST block; the real block count is the range count, never the nominal config count.
- Ranges come from `partitionBlocksBySets`, so a linked question set is never split across blocks (a block runs over by the set's remaining members; the last block absorbs leftovers).
- Each block gets 90 seconds per question of its actual size (1.5 min x block questions; the total is 1.5 min x total questions). The break pool is 60 minutes, charged only while on break; unused break stays. Time past a block's end is charged against the break pool (floored at 0).
- No Submit in USMLE: a choice is recorded immediately, replaceable or clearable, with no auto-advance. Answers lock only when the block ends.
- The break screen shows only the completed/remaining block count, the break clock, Resume and Home.
- At the end, each block can be reviewed read-only from the results screen (Prev/Next block and a block picker).
- The summary aggregates the real consumed systems/disciplines (zero rows dropped, missing labelled "Unspecified"); the blueprint comparison is an extra card.
- Exam shape (pattern, block sizes/ranges, selections, block, timers, phase) is persisted; a resumed session restores it and legacy sessions fall back to the old equal-split formula.

## 5. How a session builds the final question sequence
Session screens (e.g. MingMing-style around `qbank.js:10860+`, NBME-style variants) load via `unifiedDatabaseService.getQuestions` (`ft.getQuestions`) and persist order via `qbankSessionService`:

- **Resume:** if `resumeSessionId` and a saved order exists (`It.loadSessionQuestionOrderAsync`), fetch `questionIds: <saved order>` and preserve it.
- **Explicit QIDs (`filters.questionIds`):** fetch `questionIds: filters.questionIds`, then sort the rows back into that exact order (the `IN` query does not guarantee input order).
- **Filter-driven (no saved order, no explicit QIDs):** fetch with `disciplines/systems/topics/difficulty/imagesOnly` (+ HTML/media options as needed). `limit/offset` depend on mode/branch:
  - it detects when client-side post-filtering is required (e.g. a non-all `statuses` subset, or `markedOnly`) and may broaden the DB fetch (e.g. omit limit / fetch more, using offset 0 on that branch) so client-side progress filtering has candidates;
  - **USMLE fresh block-0 load** requests a larger pool (`max(3 * totalQuestions, totalQuestions + 200)`).
- **Client-side post-filters in session:** when active, it filters fetched rows by `markedOnly` (progress set) and/or `statuses` (progress) before finalizing the list.
- **Final list/order:** the loader only **groups** linked sets and orders each set’s members (§8) — it never shuffles. Randomization belongs to the builder (§7): the loaders used to call `groupByThenFlatten`, which also shuffled the groups, so every resumed session was silently re-randomised on load. `questionOrderRef` / the saved session order keep resume consistent.
- **Batch slices never cut a set:** where the loader pages the pool itself (`v.slice(offset, offset+limit)` for the client-side-filter path), the end index is grown past a straddling set (`extendSlicePastSet`).

## 6. Summary (example: Subject + System + Topic + Difficulty selected)
1. Builder resolves DB id, calls `getQuestionIds({disciplines,systems,topics,difficulty[,imagesOnly]})` → SQL CSV/IN/bucket filters, **no ORDER BY**.
2. Builder post-filters IDs by `markedOnly`/`statuses` from local progress → shows the matched count (and the expanded count when linked sets force members in) and clamps question count.
3. User starts: setup expands the pool to whole sets, orders/shuffles **units**, fills to the exact requested count, and passes the built `questionIds` (§7).
4. Session fetches those ids (`qbank_questions` ids branch), restores the requested order, groups sets, and persists the session (`qbankSessionService`).

## System names: `Main (Subsystem)` grouping (2026-12)

`Systems` is a flat table `(id, name, count)`; the hierarchy is a string convention,
not a column. `SessionSetupScreen` groups the names returned by `getSystems` with
`groupSystemNames` (`qbank.js`):

- Split only at a top-level `" ("` (depth-aware), so
  `Cardiovascular System (Vasculitis conditions (Vasculitides))` belongs to
  `Cardiovascular System`.
- A name that is itself a prefix of other names is a main
  (`Reproductive (Female)`, `Biochemistry (General Principles)`).
- Otherwise the longest prefix that is a known system or shared by two or more names
  wins; names without parentheses are single-entry groups.

The Source modal's parent checkbox expands to every child name - `selectedSystems`
stays a flat list of leaf names - so the existing `Systems` / `q.sysId` CSV filter
needs no change. Children render with the main prefix stripped (a bare main row shows
as "General"), and the Filter Questions system `<select>` uses the same groups as
`<optgroup>`.

Caveat: `qbank_systems` lists only the first component of `Questions.sysId`, while the
question filter matches the id anywhere in the CSV.

## Notes / caveats
- **Status/marked are progress-based:** because they’re applied client-side, the session’s fetch strategy sometimes over-fetches (or fetches all) to avoid losing matches that would be filtered out after the fact.
- **Determinism:** without `ORDER BY`, “which N” and their sequence are not contractually deterministic across engines/datasets/vacuum states, even if they appear stable.
- **Source anchors (may shift):** `qbank.js` ~13736, 13853, 14379, 14400, 10860; `session-services.js` ~440, 509, 710; `qbank.rs` ~654, 910.

## 7. Session build order / randomization (2026-11)

The session builder now resolves the final question sequence **at build time** and passes ordered `filters.questionIds` (sliced to `questionCount`). Session screens that receive `questionIds` fetch by ID and **reorder results to match the requested ID sequence** (the `IN`/Rust ids path does not guarantee input order).

- **Exam mode, USMLE Simulation, QID mode:** always **true-random** on build (shuffled per build). USMLE no longer relies on undefined DB order.
- **Study mode, default (chaos on):** full chaos → shuffled on build. Not remembered between sessions.
- **Study mode, ordering enabled (chaos off), new session only:** user defines priority over `subject/system/topic/difficulty` (↑/↓/random per key). Active keys sort the eligible pool; ties use a random tie-break (reshuffled per build). Difficulty sorts `1 (easiest) → 5 (hardest)`. Subject/System/Topic sort by **Question Source selection order** (up/down in modal, shown only in ordering mode). In ordering mode, Subject/System/Topic require explicit selections (none selected ⇒ 0 / “select first”), so sorting is over an explicit ordered subset. `marked`/`status` are still applied client-side from progress when computing the eligible pool.
- **Resume:** unchanged — uses the saved session order.

Ordering config is **not** persisted across sessions/presets. Implementation touchpoints: `qbank.js` (`SessionSetupScreen` build handler, `FilterListModal` ordering UX, session result reordering), `session-services.js`/`src-tauri/src/qbank.rs` (`qbank_question_meta`/`questionPoolEntry` include `topic` for sorting metadata).

## 8. Linked question sets — `parentQId` and `questionType` (2026-11)

Some questions are **not independent**. UWorld-family banks and MCC export a shared-context group as several rows that carry the same `parentQId`:

- the **first item repeats the vignette** (and, for `questionType = 6`, the banner *“items must be answered in sequential order; once you click Proceed to Next Item you cannot add or change an answer”*),
- **every following item is only “Item N of M” + its stem, with NO vignette.**

So an item shown on its own is a stem with no clinical context. **The set is one unit.** These two fields are therefore load-bearing data, not decoration:

| Field | Meaning | If it is ignored |
|---|---|---|
| `parentQId` | Shared-context group id. `0`/absent = standalone. | A filter that drops item 1 produces an orphan stem; a session shuffles items of one vignette apart. |
| `questionType` | `6` = locked/sequential set; `2`/`3`/`5` = other multi-item variants; `0`/`1`/`4` = standalone. | The locked variant cannot be told apart from a normal shared-vignette set (the in-set lock still needs it). |

**Grouping is by `parentQId` alone.** A group is a set only when it has **two or more members** — MCC exports single-question cases whose `parentQId` equals the row’s own id, and treating those as sets would change nothing but would pollute the index.

**The item position is the in-text marker, not the id order.** UWorld writes `<strong>Item N of M</strong>`, MCC writes `<h4>Question N of M</h4>`. Measured on the installed bank `uworld-step2-2025` (46 sets / 92 items): **3 sets are numbered in reverse of their id order**, and one of the 28 step-1 sets references a parent id with **no row in `Questions` at all** (so “item 1 is the row whose id equals `parentQId`” is false). One set (a journal abstract pair, `7711/7712`) carries no marker at all — id order is the fallback there. Measured spread: `uworldstep1-2026-sept` 28 sets / 56 items (26 locked), `uworld-step2-2025` 46 / 92 (60 locked rows), `mcc-cdm-2024` 12 multi-item cases (9×2, 3×3); `amboss`, `passmedicine`, `mehlman`, `nbme` have **none**.

### The index read
- **`qbank_question_sets` (Rust) / `QuestionBankAdapter.getQuestionSets(config)`** → one small row per question: `{ id, parentQId, questionType, itemIndex }`. Whole-bank and unfiltered **on purpose**: the builder must see members the filters excluded. The question HTML is parsed in Rust for **set members only** (`qbank.rs` `parse_question_item_index`, mirrored by `question-sets.js`), so the payload stays a few bytes per question instead of a whole bank of HTML.
- Cached for the adapter TTL (1 h) per bank, like `getQuestionIds`.
- Registered in `platform-keys.js` `FAMILY_BY_METHOD` as a **question-bank-only** capability, so a library fails fast instead of silently returning `[]`.

### Rules (implemented in `public/assets/question-sets.js`)
1. **Set integrity beats filtering.** `expandQuestionIdUnits(pool, index)` turns the pool into units; a set that has *any* member in the pool contributes **all** its members, whether or not the filters/status/marked/difficulty let them through. Standalone questions stay single units.
2. **Members keep their marker order**, and the set lands at the position of its **first member**. There is no member-level shuffle.
3. **Chaos shuffles units, not members.** Study mode (chaos on), exam mode, USMLE simulation and QID mode shuffle the *unit* list; the inside of a set is never touched.
4. **The count is exact.** `fillUnits` walks the ordered units and accepts a unit only when it fits, so a forced-in member never pushes the session past the requested count: **a standalone is dropped instead** (the user-visible decision). The single exception is a set larger than the request (e.g. QID `2091` alone, a 2-item set) — it goes in whole, because a half set is unusable.
5. **A batch/block boundary never splits a set.** `extendSlicePastSet` grows a client-side batch end; `partitionBlocksBySets` lets a USMLE/exam block **run over by the set’s remaining members** rather than start a block with a vignette-less item. Block stats and resume use the *same* ranges, so the reported per-block numbers cannot drift.
6. **QID sessions expand, preview does not.** Entering one id of a set starts a session containing the whole set in item order; the single-question preview stays literal (it is a reading view, not a session).
7. **The locked variant’s enforcement is NOT implemented yet.** `questionType = 6` is carried into the session question objects (`question_type`) and the set index, and the set is grouped/ordered like any other. Blocking backwards navigation / freezing answers after *Proceed to Next Item* is a separate UI job (`ROADMAP.md`).

### Columns
`parentQId` and `questionType` are in `QuestionBankAdapter.QB_COLUMNS`/`QB_OPTIONAL_COLUMNS` (column-guarded: a bank without them still reads), `qbankNormalise`, `adaptQuestion` metadata (`parentQId`, `questionType`) and Rust `QB_COLUMNS` (13 entries). `question_type` is on every session question object.

### Tests
`tests/electron/linked-question-sets.test.cjs` (pure helpers + the real JS fallback reader against `uworld-step2-2025`) and `src-tauri/tests/qbank.rs` (`the_item_marker_parser_handles_both_bank_flavours`, `the_linked_set_index_groups_by_parent_and_orders_by_the_item_marker`, `the_set_index_stays_small_and_never_ships_the_whole_bank_html`).
