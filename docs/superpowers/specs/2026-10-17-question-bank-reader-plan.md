# Question-bank reader — merge the three adapters into one

> **Status:** COMPLETE 2026-10-17 - all six phases shipped.
> `931c683` introspection, `1905168` difficulty, `3d4c670` getQuestions,
> `215e8d0` adapt/choices/labels/percent, `45eb1c6` schema contract,
> `2e48364` class deletion.
> **Decision:** merged single reader, no duplication. `UworldAdapter`, `AmbossAdapter`
> and `NbmeAdapter` are **deleted outright** — no aliases kept.
> **Supersedes:** the "keep the three classes, share the base" shape recorded in
> `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` §2.4.

---

## Why

All four installed question banks share **one** schema. Measured with
`PRAGMA table_info` — the column names are identical, not merely similar:

```
amboss-internal-medicine : id,question,explanation,corrAns,subId,sysId,pplTaken,corrTaken,
                           lastUpdated,title,questionType,questionFormatType,mediaName,otherMedias,parentQId
uworld-step2-2025        : (identical)
NBME_basic_science_34    : (identical)
nbme-medicine-form10     : (identical)
```

`Subjects`, `Systems`, `Answers` and `Refs` are likewise present in all four.
So the three adapters are not three schemas — they are **one schema written three
times**, and each copy quietly dropped columns it did not need at the time:

| | UWorld | AMBOSS | NBME |
|---|---|---|---|
| `pplTaken` / `corrTaken` selected | yes | yes | **no** |
| `parentQId` selected | yes | **no** | **no** |
| difficulty WHERE block | yes | yes | **no** |
| SQL aliases | `subjectName` | `subjectName` | `subject_name` |

Measured duplication:

| method | lines | owners | similarity |
|---|---|---|---|
| `getQuestions` | 102 | all three | **96%** |
| `getAnswerChoices` | 23 | all three | 70% |
| `calculateDifficulty` | 5 | UWorld + AMBOSS | **byte-identical** |
| `adapt*Question` ×3 | 29+23+25 | — | same shape |

A superset reader that selects what exists and ignores what doesn't is both the
smaller code and the honest description of reality.

---

## The one obstacle, and why it's small

SQLite fails at **prepare** time on a missing column, so a superset `SELECT` cannot
simply name every column:

```
Error: in prepare, no such column: parentQId
```

`PRAGMA table_info('Questions')` returns the column list cheaply. Three facts make
this safe:

1. There is **already** a per-database cache — `BaseSessionAdapter.cacheKey` /
   `getCached` / `setCached` with a 1-hour TTL, used today for disciplines, systems
   and topics. Introspection slots in beside them.
2. The table name is a **code constant**, never user input, so the PRAGMA literal is
   not an injection surface. (Checked: `pragma_table_info` does accept a bound
   parameter, but the literal is simpler here.)
3. It rides the existing `db_query` command. `db_pool.rs:80` opens with
   `SQLITE_OPEN_READ_WRITE | SQLITE_OPEN_CREATE`, so PRAGMA passes without any new
   Rust command.

There is currently **no** column introspection anywhere in the codebase — no
`pragma_table_info`, no `column_exists` helper. This phase adds it.

---

## Settled decisions

**Difficulty is computed, never special-cased.** NBME's statistics are placeholders
(`pplTaken` uniformly `100.0`, `corrTaken` `1.0`, exactly 1 distinct pair across 50
questions in `nbme-medicine-form10` and 200 in `NBME_basic_science_34`;
`correctPercentage` all zero on both). Every NBME question therefore computes to
difficulty **5** instead of today's constant **3**.

That is correct and accepted. The app has a real level 5 — `qbank.js:13525-13541`
defines 1 "Least difficult" through 5 "Most difficult" with hammer icons, and
`qbank.js:11836` / `:16507` already bucket down to 5. Since every NBME question has
the same value, 3-vs-5 discriminates nothing. The difficulty filter is only applied
when the user explicitly selects a level (`session-services.js:261`, guarded by
`difficulty.length < 5`), so an unfiltered session still shows all questions.

Consequence, measured on `nbme-medicine-form10`: selecting level 1 on an NBME bank
returns 0 questions after this change (it returned all 50 before, because the filter
was silently ignored). That is the correct answer for a bank where nothing is
level 1.

**The three classes are deleted outright.** `platform` survives purely as data — a
label on the returned question and an appearance/UI concern — not as a class identity.
It is not read off the question object by any consumer.

---

## Phases

Each phase is one commit, and each ends with `npm run gate` plus a live probe against
every installed database.

### Phase 1 — Column introspection

Add `getColumns(dbId, table)` to `QuestionBankAdapter`, backed by `PRAGMA table_info`
through the existing cache. **No behaviour change.**

*Gate:* all four banks report their 15 columns; second call served from cache.

### Phase 2 — One difficulty calculator

Move `calculateDifficulty` (currently duplicated byte-identically in AMBOSS and
UWorld) onto the base. NBME stops hardcoding `difficulty: 3` and calls it like the
others. **No degenerate-data special case.**

*Gate:* UWorld and AMBOSS difficulty values **byte-identical** before/after across
every installed bank. NBME is the only bank that changes (3 → 5).

### Phase 3 — Merge `getQuestions`

One implementation. The SELECT is built from the intersection of requested and
available columns. **Results are mapped by column name, not by position** — this
retires the positional `r[11]` indexing that caused the 0.13.1 `serde_json`
`preserve_order` regression class entirely.

Retires the NBME `getQuestionIds` shim and the snake_case aliases.

*Gate:* identical id sets across `{}`, difficulty, imagesOnly, discipline, system and
topic filters for all four banks. Explicit test that UWorld's 11-choice questions
still resolve.

### Phase 4 — Merge `adapt*` and `getAnswerChoices`

One `adaptQuestion(question, config, platform, discipline, system)` with `platform` as
data.

Two fixes ride along here, both **bug fixes** rather than new features:

- **`getAnswerLabel` becomes a generator.** The shared 8-label array (`A`–`H`)
  overflows on real UWorld data — question 4471 has **11 choices**, which fall through
  to ``|| `${e}` `` and render as bare numbers. AMBOSS's 15-label override masks this
  by existing at all. `String.fromCharCode(65 + n)` fixes every bank.
- **`answerPercent` is always computed** from `pplTaken` / `corrTaken` instead of read
  from the stored `correctPercentage` column, which is zero on 10381 of 10381 AMBOSS
  rows (and on both NBME banks). Nothing in the repo ever populates that column, so
  AMBOSS currently shows **no** answer percentages at all even though the underlying
  data is there (`corrTaken/pplTaken` = 80%). UWorld already computes a distribution
  from `pplTaken`/`corrTaken` when the stored column is unusable; keep that formula.
  Consequence: AMBOSS gains percentage badges on answers for the first time.

`getReferences` becomes conditional on `Refs` existing (present in all four banks;
8033 rows in UWorld, 0 elsewhere).

`processHtmlContent`'s AMBOSS override is **dropped**. It rewrites to `media-e/`, but
AMBOSS ships `media/` on disk while both NBME banks ship `media-E/` and use the
*shared* handler — the override is attached to the wrong bank, and it is inert for
local databases anyway, since `local:` paths bypass the rewrite (`session-services.js:1392-1394`).
`imageInterceptor.js:23` already tolerates every variant at render time.

*Gate:* UWorld/AMBOSS question text and difficulty byte-identical; AMBOSS
`answerPercent` newly non-zero (shown before committing); 11-choice labels render
`A`–`K`.

### Phase 5 — Make the schema contract real

Delete the three decorative `schema.columns` blocks for question banks. They are
identical boilerplate (`id, question, explanation, corrAns, subId, sysId, title,
mediaName`) that matches no real database and is read by **no** question-bank adapter
(0 references, versus 46 in `ArticleDatabaseAdapter`). The NBME config's
`subjectsSystems: "SubjectsSystems"` entry is likewise declared and never queried.

Replace them with one documented contract:

- `Questions` — required: `id`, `question`, `explanation`, `corrAns`, `subId`,
  `sysId`, `title`, `mediaName`. Optional: `pplTaken`, `corrTaken`, `parentQId`,
  `otherMedias`.
- `Subjects` / `Systems` — `id`, `name`.
- `Answers` — `id`, `qId`, `answerId`, `answerText`.
- Optional: `Refs` (`refTitle`, `refLink`, `refType`), `Search`.

*Gate:* no qbank config declares columns; a bank violating the required set fails with
a clear error rather than rendering blanks.

### Phase 6 — Delete the three classes

Remove `UworldAdapter`, `AmbossAdapter`, `NbmeAdapter` outright. Point all three
`ADAPTER_KEY`s at the merged reader. `adapterKeyFor` keeps platform detection, so
existing configs, `appearanceForPlatform` and every screen are untouched — the
registry contract does not change.

Update `settings-config.js:218` (dynamic import block) and
`tests/electron/adapter-contract.test.cjs` (which currently asserts the three classes
exist and that NBME keeps its shim).

*Gate:* registry errors still name family + bank; full smoke across all six databases;
`npm run gate`; `tauri build` + boot.

---

## Verification discipline

- md5-compare every hoisted body before/after.
- **UWorld and AMBOSS must be byte-identical** on `difficulty`, `questionText` and
  `explanation` across every phase.
- NBME's only permitted change is `difficulty` 3 → 5.
- Probe real installed databases, never synthetic ones.

### Harness notes (both cost a false alarm previously)

- A hand-rolled sqlite stub that **ignores `params`** makes every `WHERE name IN (?)`
  return nothing — indistinguishable from a broken discipline filter. Bind parameters
  or use `node:sqlite`.
- `http_proxy` / `https_proxy` are set in this environment and break localhost. Use
  `curl --noproxy '*'`.

---

## Regression hunt (answerPercent)

`answerPercent` was investigated across the full history of `session-services.js`
(22 revisions, `0604997` back to the `9ed2629` debundle).

| revision | AMBOSS `getAnswerChoices` |
|---|---|
| `0604997` (content-db Rust migration) | `SELECT corrAns FROM` + reads `correctPercentage` |
| `939b987`, `55ae74c`, `b995a99`, `31c56e4` | identical |
| `9ed2629` (oldest) | `SELECT corrAns FROM` + reads `correctPercentage` |

AMBOSS has **never** computed the percentage in this file's history — it has always
read the stored column, which has always been zero in the shipped AMBOSS database.
No script in `scripts/` or `src-tauri/` ever writes `correctPercentage`, so nothing in
this repo populates it.

So the defect is the **reader trusting an unpopulated column**, not a regression
introduced by a recent commit in this file. If the intent was that a database-import
or conversion step populate `correctPercentage`, that step does not exist in this
repo and may live in the bank-packaging pipeline. Either way the fix is the same and
lives in the reader: compute from `pplTaken` / `corrTaken`, which are populated and
correct in all four banks.
