# Adapter & Session-Mode Audit

Status: **investigated 2026-10-16.** Source of truth for "what adapters exist",
"what quiz session UI modes exist", and "why is it named like that".

Companion doc: `docs/ARCHITECTURE.md`.

Canonical identifier strings now live in **`public/assets/platform-keys.js`**
(`PLATFORM`, `DB_TYPE`, `ADAPTER_KEY`, `APPEARANCE`, `isAppearance()`).
This document explains the taxonomy; that module enforces it. Default session
screen per publisher is a user preference in `public/assets/qbank-appearance-map.js`
(`MM_qbank_appearance_map`, Settings → Preferences).

---

## 1. The four key namespaces (do not conflate them)

This is the single most important thing in this document. Four different kinds of
identifier all get called "platform" in various places, which caused most of the
naming mess.

| Namespace | Meaning | Example values | Changes when… |
|---|---|---|---|
| `PLATFORM` | The **content vendor / data source**. Appears in DB file names and resource ids. | `uworld`, `amboss`, `nbme`, `uptodate`, `lexi-drugs`, `access-medicine`, `visualdx`, `other` | Never — these strings are on disk. **Do not tidy them.** |
| `DB_TYPE` | What **kind of content** a config describes. | `library`, `book`, `question-bank`, `flashcard`, `article` | Config semantics change |
| `ADAPTER_KEY` | **Code-level** lookup into the session-services adapter registry. | `article`, `access-medicine`, `uworld`, `amboss`, `nbme`, `lexi-drugs` | Adapters are added/renamed |
| `APPEARANCE` | The **quiz UI skin**. Named for what the user sees, *not* for which bank supplied the questions. | `amboss`, `nbme`, `mingming` | Design changes / user preference |

**Split (2026-11, publisher-neutral reader):** discovery emits `adapter` and `platform`
separately (declared → manifest/platform → `"other"`). Readers and services gate on
`adapterKey`/capabilities, never publisher/platform strings. `PLATFORM` values remain
valid as **data** (disk/manifest/display/nomenclature) but must not drive code branches.

### `APPEARANCE` skins and defaults

There is deliberately no `"uworld"` skin — `APPEARANCE.NBME` is named for what the
UI resembles (NBME exam chrome), not for the bank vendor. Adding an
`APPEARANCE.UWORLD` would be wrong.

The default session screen is **user-configurable per publisher** (Settings →
Preferences, `qbank-appearance-map.js`): the user chooses MingMing, NBME or AMBOSS
for each discovered qbank publisher. **Unchosen defaults to MingMing for every
publisher.** The old hardcoded mapping (AMBOSS publisher → amboss skin, UWorld/NBME
publisher → nbme skin) is removed.

Resolution in `qbank.js` `appearanceForBank`:

1. `manifest.appearance` declared by the resource → that skin (authoritative, resource-level)
2. user preference for the bank's publisher/identity → that skin
3. otherwise → `APPEARANCE.MINGMING`

`appearanceForPlatform` / `appearanceForPublisher` in `platform-keys.js` return the
baseline MingMing default; `appearanceForManifest` returns only a manifest-declared
skin or `null`.

### What the "mingming" UI actually reads from

**`mingming` is a skin, not an adapter.** A bank shown with the MingMing skin still
reads its questions through the **UWorld-schema adapter**, because
`registerLocalDatabase()` (settings-config.js) defaults every unrecognised bank name
to `platform: "uworld"`.

That default is intentional, not a bug: UWorld's question schema (`Questions` /
`Answers` / `Subjects` / `Systems`, with CSV-valued `subId`/`sysId`) is the de-facto
standard across the banks we ship — PassMedicine, BoardVitals, USMLE-Rx, AMBOSS,
radprimer etc. all follow it. So `UworldAdapter` doubles as *the generic question-bank
reader*. Changing that would require introducing a distinct generic platform value
**and** a new `getAdapter` row, otherwise such banks would fall through to the
`article` adapter and lose `getQuestionIds`.

---

## 2. Adapters

### 2.1 Registered (current)

Registered in the `adapters` Map, `settings-config.js` `initialize()`:

| `ADAPTER_KEY`(s) | Class | Family | Notes |
|---|---|---|---|
| `article`, `uptodate` | `ArticleDatabaseAdapter` (`session-services.js`) | Library | Article/generic library reader; `uptodate` is a separate instance/key using the same class. |
| `access-medicine` | `AccessMedicineAdapter` (`session-services.js`) | Library (specialised) | Bespoke schema; kept on purpose (see notes below). |
| `lexi-drugs` | `LexiDrugsDatabaseAdapter` (`LexiDrugsDatabaseAdapter.js`) | Library (bespoke API) | `getChapters` / `getDrugDetail` style API. |
| `uworld`, `amboss`, `nbme`, `qbank` | `QuestionBankAdapter` (`session-services.js`) | Question bank | **One reader for all question-bank keys.** `UworldAdapter` / `AmbossAdapter` / `NbmeAdapter` were deleted (2026-10-17); keys register **separate instances** so cached column maps never leak across banks. |
| `ccs` | `CCSAdapter` (`ccs-adapter.js`) | CCS | Step 3-style case warehouse (`Meta`, `Cases`, `Orders`); listed only in the CCS tab, excluded from Qbanks. |

`BaseSessionAdapter` provides cache management only. Library/question-bank contracts are split (`LibraryAdapter`, `QuestionBankAdapter`).

### 2.2 Not registered

- **`FlashcardDatabaseAdapter`** (FlashcardViewer.js:198) — instantiated directly at
  :477, bypassing the registry. Flashcards are a genuinely separate capability, not
  a content-DB kind, so *not* wiring it into `getAdapter` is correct. Note that
  `DB_TYPE.FLASHCARD` exists in configs (settings-config.js) but matches no
  `getAdapter` row — deliberate; flashcards never go through this registry.
- **`visualdx`** has no adapter **by design**. VisualDX does not use the generic
  library schema (TOC/Docs/Search); it is served by the dedicated workflow in
  `public/assets/VisualDxWorkflow.js` (DB service, cache, config/asset loading,
  UI). It *is* SQLite — `VisualDX.db` (Diagnoses / Modules / Findings / Documents /
  Images, etc.) and optional `fcontentsearch.db` (`Search` FTS) — opened through
  the Rust content-DB pool, while folder configs/icons/`Medium/` images are read
  off disk via the `local:` fetch bridge (not the retired IndexedDB resource
  store). The workflow is rendered from `ArticleMode.js` but the VisualDX logic
  lives in `VisualDxWorkflow.js`. `getAdapter` intentionally has no `visualdx` row.
  **Schema/DB requirements:** see [`docs/SUPPORTED_FORMATS.md`](SUPPORTED_FORMATS.md).

### 2.3 Adapter selection (`adapterKeyFor` / `getAdapter`, settings-config.js)

`adapterKeyFor(config)` resolves the key; `getAdapter` returns the registered instance. Order is load-bearing:

```
0. manifest.adapter         -> qbank | article | uptodate | lexi-drugs | access-medicine | ccs
                               (manifest "flashcard" -> qbank key mapping; manifest "visualdx" -> article key)
1. PLATFORM.LEXI_DRUGS      -> lexi-drugs        (before the type test: bespoke schema)
2. PLATFORM.ACCESS_MEDICINE -> access-medicine   (before the type test: bespoke schema)
3. DB_TYPE.BOOK|LIBRARY     -> article           (before vendor platforms)
4. PLATFORM.UWORLD          -> uworld
5. PLATFORM.NBME            -> nbme
6. PLATFORM.AMBOSS          -> amboss
7. default                  -> article
```

Lexi/AccessMedicine must match before the generic library-type → `article` rule (bespoke schemas; Lexi bug `6b06184`). Vendor-branded libraries must resolve to `article`, so the library-type test wins over vendor platforms. **Do not reorder.** VisualDX is handled by `VisualDxWorkflow.js`, not by a registry adapter row.

**Every registry method passes the `config` object to the adapter, never the `dbId`
string** — adapters read `config.path`/`config.schema`/`config.id`/`config.name`.

### 2.4 Contract split (current)

Two families with explicit contracts, registered per key (separate instances where caching is per-bank):

```
BaseSessionAdapter                 cache only
├── LibraryAdapter                 contract
│   ├── ArticleDatabaseAdapter     (article, uptodate)
│   ├── AccessMedicineAdapter      (kept deliberately — §2.7)
│   └── LexiDrugsDatabaseAdapter   bespoke API
└── QuestionBankAdapter            single reader (uworld, amboss, nbme, qbank)
```

- **`QuestionBankAdapter`** serves all question-bank keys; `UworldAdapter` / `AmbossAdapter` / `NbmeAdapter` were deleted (2026-10-17). Vendor differences that remain (e.g. image/media handling) are data/behavior inside the reader, not separate classes. It resolves columns via `PRAGMA table_info` (cached) and implements the question-bank contract (`getMetadata`, `getQuestions`, `getQuestionIds`, `getQuestionSets`, `getQuestionMeta`, `getAnswerChoices`/batch, disciplines/systems/topics, references, counts/maps, search, etc. as applicable).
- **`LibraryAdapter`** family provides TOC/document/search-style capabilities per adapter (`ArticleDatabaseAdapter` also covers UpToDate/generic libraries); `LexiDrugsDatabaseAdapter` exposes a bespoke chapters/drug-detail API.
- **Registry dispatch** is family-aware (`resolveAdapter`); cross-family misuse fails with a capability/family message. `getQuestionIds` is mandatory for the question-bank path (no `getQuestions().map(id)` fallback).

### 2.5 The question-bank schema contract

Until 2026-10-17 the expected schema was **fiction**. Every question-bank config in
`settings-config.js` declared an identical 8-column map that matched no real database,
**no question-bank adapter ever read `config.schema`** (0 references, against 46 in
`ArticleDatabaseAdapter`), and the truth was hand-written into three copies of SQL.

The reader now resolves columns with `PRAGMA table_info` (cached), so the contract is
what the code actually requires. Verified against all four installed banks, which carry
an identical 15-column `Questions` table.

**Required — a bank without these cannot be read:**

| table | columns |
|---|---|
| `Questions` | `id`, `question`, `explanation`, `corrAns`, `subId`, `sysId`, `title`, `mediaName` |
| `Answers` | `id`, `qId`, `answerId`, `answerText` |
| `Subjects` | `id`, `name` |
| `Systems` | `id`, `name` |

`subId` / `sysId` may hold a CSV list — `csvFirstIdJoin` and `buildCsvFieldCondition`
handle both a bare id and `1,5,9`.

**Optional — absent columns degrade instead of erroring:**

| column | effect when absent |
|---|---|
| `pplTaken`, `corrTaken` | difficulty filter not applied; difficulty reports 3 |
| `otherMedias` | imagesOnly filter not applied |
| `parentQId` | omitted from question metadata |
| `Refs` table | `getReferences` returns `[]` |
| `Search` table | no full-text search |

SQLite rejects a missing column at **prepare** time, so this table is what makes the
single reader possible: it selects the intersection rather than assuming.

**`Answers.correctPercentage` is ignored.** It is zero on 10381/10381 AMBOSS rows and on
both NBME banks, and nothing in the repo writes it. Percentages are computed from
`pplTaken`/`corrTaken` instead. A bank that populates it will not be read from it.

### 2.6 Question-bank data differences (not code branches)

`platform` is data, not a class identity — `AmbossAdapter`, `NbmeAdapter` and
`UworldAdapter` were deleted on 2026-10-17 and all three `ADAPTER_KEY`s resolve to the
one `QuestionBankAdapter` reader. Per-bank differences are handled generically:

- `hasImage` / image counting derives from row/column presence (`mediaName`,
  `otherMedias` when the column exists) rather than a publisher name.
- Media/asset directory is driven by manifest data (`reader.assets.mediaDir` /
  `localMediaDir`) with generic defaults; article HTML src rewrites are pattern-based
  (content shape), not publisher-branched. A library that needs a non-default media
  directory must declare it in the manifest.
- TOC roles are derived from DB structure via `db_toc_index` + `toc-classify.js`
  (`anchor`/`group`/`article`/`unavailable`, `docKey` resolved; `leaf` is never
  consulted). Reader markup/section behavior is capability/profile-driven
  (`manifest.reader`, probed sections, neutral role classes) — no built-in publisher
  markup profile ships in code.

### 2.7 AccessMedicineAdapter — KEPT DELIBERATELY (do not delete)

`AccessMedicineAdapter` is the most primitive (5/15: no question-bank capability at
all). **It is intentionally retained** — the user has decided to keep it for a future
implementation pass.

Current state, for whoever picks it up:

- Implements: `getMetadata`, `getDocument`, `getTOC`, `getTOCChildren`, `search`.
- Has 4 **AccessMedicine-only** methods that **nothing calls** (the registry
  dispatcher exposes none of them): `getHarrisonsParts` (:152),
  `getTOCPaginated` (:218), `getTotalChapterCount` (:237), `getChaptersForPart` (:258).
- `getTOC` special-cases `"harrisons-internal-medicine"` and delegates to
  `getHarrisonsParts`, i.e. it was built around one specific book.
- Only non-registry reference: `DatabaseReaderAdapter.js` :7581 tests
  `"access-medicine" === platform` to rewrite `data-original` image attributes.
- Outstanding gaps if implemented: no `searchTOC`, no FTS, no question methods, and
  no `AccessMedicine` platform entry in the three `platformFromId` detectors.

---

## 3. Quiz session UI modes

### 3.1 Screens (3 components, 5 effective modes)

| Component | qbank.js | Default appearance |
|---|---|---|
| `AmbossSessionScreen` | :3636 | `amboss` |
| `UWorldSessionScreen` | :10728 | `nbme` |
| `MingmingSessionScreen` | :15596 | `mingming` |

Routing (qbank.js root router):

| Mode | Route | Screen |
|---|---|---|
| Normal quiz, AMBOSS platform | :19199 | `AmbossSessionScreen` |
| Normal quiz, UWorld/NBME platform | :19199 | `UWorldSessionScreen` |
| Normal quiz, any other platform | :19199 | `MingmingSessionScreen` |
| **USMLE simulation** (`mode === "usmle"`) | :19172 | `UWorldSessionScreen` (forced) |
| **AI quiz** (`type === "aiQuiz"`) | :19228 | `UWorldSessionScreen` (forced) |

`UWorldSessionScreen` therefore serves **three unrelated modes** via extra props
(`aiQuestions`, `aiAnswers`, `aiSavedAnswers`, `onAIAnswerChange`, `questionsPerBlock`,
`usmlePattern`). USMLE sim and AI quiz bypass the appearance switcher, so the user
cannot pick another chrome there.

### 3.2 The appearance switcher

Three buttons, offered from inside a session (screens call `onSwitchAppearance`):

- `APPEARANCE.NBME` — "NBME Style"
- `APPEARANCE.MINGMING` — "MingMing Style"
- `APPEARANCE.AMBOSS` — "Amboss Style"

The selected value is passed down as the `currentAppearance` / `appearanceMode` prop.
`SessionSetupScreen` keeps it in local state, seeded by `appearanceForBank(platform, dbPath)`
(the per-publisher preference / manifest declaration, default MingMing) and re-seeded
whenever the platform/dbPath changes.

### 3.3 Appearance resolution (current)

`appearanceForBank(platform, dbPath)` in `qbank.js` is the single per-bank resolver
used by session setup, question-detail preview and the root router. It applies:
manifest-declared `appearance` (authoritative) → user publisher preference
(`MM_qbank_appearance_map`, `qbank-appearance-map.js`) → MingMing default. The
publisher/platform hardcoding and the old `viewer-pref-<platform>` preview override
are removed.

The local state variable is `appearanceMode`/`setAppearanceMode` (renamed from the
ambiguous `snMode`/`anMode`); the prop it feeds is `appearanceMode`.

### 3.4 Other mode axes (not adapters, not appearances)

| Axis | Values | Where |
|---|---|---|
| Session `mode` prop | `study` \| `exam` \| `usmle` | :13795; emitted :14435/:14453 |
| ~~mode coercion~~ | router sends `"usmle"`, screen receives `"exam"` | :19186 — naming mismatch, still open |
| Exam pattern | `post-may-2026` (step 1) \| `step2-ck` (step 2) | `USMLE_EXAM_CONFIGS` :6806; gate `MIN_USMLE_QUESTIONS` :6828 |
| Review mode | per-screen local: `Je` :3645 / `we` :10759 / `le` :15617 | same meaning, three names |
| Review scope | `all` \| `incorrect` \| `single` | :4357 / :11577 / :16373 |
| Block timer | `block` \| `break` (UWorld only) | :10764; `BlockTimerDisplay` :12003 |
| Question status | `not-answered` \| `answered-hints` \| `answered-incorrect` \| `answered-correct` (status values are generic progress/used-hint states; not publisher-gated) | qbank.js session builder/filters |
| Explicit QID list | overrides all filters | :13798, :14440 |

### 3.5 Dead / unreachable

- qbank.js:17710 preview branch — `X` is never set true (only `K(!1)` at :17570).
- `USMLE_EXAM_CONFIGS.tutorialMinutes` (:6815, :6825) — declared, never read.
- `Hr.onReviewTest` / `Hr.onPreviousTests` (:3160) — no caller passes either.

---

## 4. Remaining naming inconsistencies (open)

1. `mode: "usmle"` → `mode: "exam"` at :19186. Router and screen disagree on the name
   for the same mode.
2. Three locals for review mode: `Je` / `we` / `le`.
3. `UWorldSessionScreen` is a misleading name — it serves UWorld, NBME, USMLE sim and
   AI quiz.
4. Type spelling: `DB_TYPE.QUESTION_BANK === "question-bank"` vs
   `unified-resource-manager.js` :209 returning `"qbank"`, vs category
   `"question-banks"`.
5. **Three independent `platformFromId` detectors with disjoint outputs:**
   settings-config.js :197-203, DatabaseReaderAdapter.js :502,
   unified-resource-manager.js :213-222.
6. VisualDX spelled three ways: `VisualDX` (logs), `Visualdx` (class), `VisualDx`
   (components) — ArticleMode.js.
7. `registerAdapter()` (settings-config.js:157) has zero callers — dead.
8. `databaseRegistry` is exported under two names (`unifiedDatabaseService` +
   `databaseService`) — one object.
9. `LexiDrugsDatabaseAdapter.js` aliases `BaseSessionAdapter` as `BaseAdapter`,
   and three classes carry the `DatabaseAdapter` suffix vs `Adapter`.

---

## 5. Adapter interface split — DONE (see §2.4 for the result)

Originally briefed as "proposed, not implemented". It shipped in seven commits
between 2026-10-16 and now, tracked in
`docs/superpowers/specs/2026-10-16-adapter-contract-split-plan.md`.

Two findings from the investigation changed the plan before any code was written:

1. **The library family shares nothing.** `ArticleDatabaseAdapter` vs
   `AccessMedicineAdapter` similarity is 0.11–0.53 on all five shared methods. So
   `LibraryAdapter` is a contract with **no** shared implementation — a base with
   shared bodies would have been fiction. The briefing's "drop ~9 KB" was wrong;
   the duplication was question-bank-only.
2. **The AMBOSS differences are domain requirements.** 15 answer choices (A–O) vs 8,
   `otherMedias` in the image probe, and a third `processHtmlContent` parameter that
   switches `media/` → `media-e/`. These were preserved verbatim rather than
   "unified" away.

Phases: A structure · B hoist 5 byte-identical · D share `getQuestionIds` · C hoist 3
with AMBOSS overrides · E family-aware dispatch · F adopt the 2 orphan analytics
methods · G docs + tests. Each was committed separately with byte-preservation proof
and live verification against the installed banks.

### Remaining known gaps (not regressions)

- `NbmeAdapter.getQuestions` has no difficulty filter — §2.4a.
- `AccessMedicineAdapter`'s 4 orphan methods are still called by nothing — §2.5.
- Three `platformFromId` detectors still disagree (§4.5) — not touched by the split.
- Anki `.apkg` export still uses sql.js (§7).

## 6. History of the bugs this audit's rules prevent

| Version | Bug | Root cause | Now prevented by |
|---|---|---|---|
| 0.13.1 | Libraries failed `Adapter does not support getTOC` | `getAdapter` reordered to platform-first | §2.3 documented order + test |
| 0.13.1 | Question bank header showed **0 questions** | `registerLocalDatabase` hardcoded `type: "library"` | §2.1/§2.3 + test |
| 0.13.1 | Question images silently missing | `initRuntime()` dropped in the registry rewrite | `runtime-init.test.cjs` |
| 0.13.1 | UWorld/AMBOSS libraries: `e.schema.tables` undefined | `getMetadata`/`getDocument` passed `dbId` instead of `config` | §2.3 + test |
| 0.13.1 | Wrong columns returned by `db_query` | serde_json needed `preserve_order` for SELECT order | `src-tauri/tests/content_db.rs` |

---

## 7. Related but separate: sql.js

`sql.js` is **not** gone, but it is now a single-purpose, single-file dependency.

The only live consumer is the **Anki `.apkg` export** (`FlashcardModeWrapper.js:300`),
which needs an in-browser SQLite *writer*. It imports `initSqlJs` from the generated
`vendor.js` facade, which emits `import __v_a from "sql.js"` and re-exports it as
`{ default }`. Reading content DBs does not touch it.

**Which wasm binary is required (measured, not assumed).** The `sql.js` package ships two
browser builds and the bundler picks the *browser* one via
`exports["."].browser -> ./dist/sql-wasm-browser.js`. That build calls
`locateFile("sql-wasm-browser.wasm")`, so the only file the app ever fetches is:

| file | status |
|---|---|
| `public/sql-wasm/sql-wasm-browser.wasm` (658 KB) | **REQUIRED** |
| `public/sql-wasm/sql-wasm.wasm` (658 KB, byte-identical twin) | deleted 2026-10-17 — never requested |
| `public/sql-wasm/sql-wasm.js` (94 KB) | deleted 2026-10-17 — standalone copy, never imported |

Verified by driving the real export path in a headless browser and capturing network
requests: exactly one `.wasm` fetch, `sql-wasm-browser.wasm`. Do **not** "clean up" the
`-browser` file — it looks redundant next to its twin and it is the load-bearing one.

Follow-up: port the export to Rust (`rusqlite` writes the Anki schema, `zip` writes the
container — both already compiled for ZIP import), then drop the `sql.js` dependency and
the last 658 KB. See `docs/USER_DATA_STORAGE.md` §9.
