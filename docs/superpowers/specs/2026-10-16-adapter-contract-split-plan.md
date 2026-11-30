# Plan — Split the session adapter interface into Library + QuestionBank contracts

Status: **planned 2026-10-16.** Not yet implemented.
Depends on: `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` (the audit that motivates this).

---

## 1. Problem

`session-services.js` exposes one flat 15-method dispatch surface across 5 adapter
classes. The audit showed that surface is really **two disjoint contracts**, which made
real adapters look broken:

- `ArticleDatabaseAdapter` scored 8/15, `UworldAdapter` 8/15, `AmbossAdapter`/`NbmeAdapter`
  6/15, `AccessMedicineAdapter` 5/15, `LexiDrugsDatabaseAdapter` 2/15.
- In reality **no adapter is 15/15, and none is meant to be.** A library adapter is not
  defective for lacking `getQuestionIds`.

On top of that, the three question-bank adapters **copy-paste ~4 KB of identical code**.

## 2. Investigation findings

### 2.1 Duplication is real, but only in the question-bank family

Byte-identical method bodies across `UworldAdapter` / `AmbossAdapter` / `NbmeAdapter`:

| method | uworld | amboss | nbme | identical? |
|---|---|---|---|---|
| `buildCsvFieldCondition` | 294 | 294 | 294 | **all three** |
| `csvFirstIdJoin` | 191 | 191 | 191 | **all three** |
| `getDisciplines` | 375 | 375 | 375 | **all three** |
| `getSystems` | 1725 | 1725 | 1725 | **all three** |
| `getTopics` | 1446 | 1446 | 1446 | **all three** |
| `getAnswerLabel` | 106 | 141 | 106 | uworld ≡ nbme; **amboss differs** |
| `getMetadata` | 716 | 769 | 716 | uworld ≡ nbme; **amboss differs** |
| `processHtmlContent` | 256 | 515 | 256 | uworld ≡ nbme; **amboss differs** |

The three AMBOSS divergences are **intentional domain differences**, not accidents:

| method | UWorld / NBME | AMBOSS |
|---|---|---|
| `getAnswerLabel` | labels `A`–`H` | labels `A`–`O` (15 choices) |
| `getMetadata` | image probe on `mediaName` only | `mediaName` **OR** `otherMedias` |
| `processHtmlContent` | 2 params | 3rd param `isAmboss` switches the `media/` → `media-e/` rewrite |

Genuinely per-vendor, must stay per-adapter: `getQuestions` (u~a 0.96, u~n 0.67),
`getAnswerChoices` (u~a 0.53, u~n 0.57).

### 2.2 The library family shares *nothing*

`ArticleDatabaseAdapter` vs `AccessMedicineAdapter`, shared methods:

| method | similarity | identical? |
|---|---|---|
| `getDocument` | 0.19 | no |
| `getMetadata` | 0.53 | no |
| `getTOC` | 0.42 | no |
| `getTOCChildren` | 0.11 | no |
| `search` | 0.40 | no |

**Consequence:** `LibraryAdapter` is a *contract only*. There is no shared
implementation to extract — do not invent a base that pretends otherwise. This is the
main correction to the audit's §5 estimate, which assumed both families had duplication.

### 2.3 Runtime contract, from a 70-call-site map

| | calls | methods used |
|---|---|---|
| Question-bank flow | 56 | `getMetadata`, `getQuestions`, `getQuestionIds`, `getAnswerChoices`, `getDisciplines`, `getSystems`, `getTopics`, `getReferences`, `getQuestionCountsByCategory`, `getQuestionCategoryMap` |
| Library flow | 14 | `getMetadata`, `getDocument`, `getTOC`, `getTOCChildren`, `searchTOC`, `search`, `getUpToDateGraphic`, `findTocEntryByDocPath` |

**Zero leakage.** No library caller touches a question method; no question-bank caller
touches a document/TOC method, with two apparent exceptions that both check out:

- `qbank.js` `ArticleReaderModal` (:7865) issues 10 library calls — it reads
  `uworld-library` / `amboss-library` (registered `type:"library"`), so it is a library
  consumer that merely lives in `qbank.js`. Not a contract violation.
- `qbank.js:4404` `AmbossSessionScreen` → `findTocEntryByDocPath`: the config passed is
  the **amboss-library** `_databaseConfig`, not the qbank's own. Verified
  `amboss-library/amboss-2025.db` does have `TOC` + `Docs`. Works as intended.

### 2.4 Two methods bypass adapters entirely

`getQuestionCountsByCategory` (settings-config.js:415) and `getQuestionCategoryMap`
(:464) run raw `SELECT … FROM Questions/Subjects/Systems` **inside the registry**. Both
are question-bank-only by call site, yet no adapter owns them — so a non-question-bank
config silently yields empty buckets instead of failing. They should move into
`QuestionBankAdapter`.

### 2.5 `getQuestionIds` is asymmetric

Only `UworldAdapter` implements it. `AmbossAdapter`/`NbmeAdapter` rely on the registry
fallback `getQuestions().map(q => q.id)` (settings-config.js:380). Making it mandatory
removes the asymmetry.

---

## 3. Target structure

```
BaseSessionAdapter                       (cache only — unchanged)
├── LibraryAdapter                       CONTRACT ONLY, no shared impl  [new]
│   ├── ArticleDatabaseAdapter           (unchanged body)
│   └── AccessMedicineAdapter           (unchanged body — kept per user decision)
└── QuestionBankAdapter                  CONTRACT + shared impl           [new]
    ├── UworldAdapter                    getQuestionIds, getReferences overrides
    ├── AmbossAdapter                    getAnswerLabel/getMetadata/processHtmlContent overrides
    └── NbmeAdapter

LexiDrugsDatabaseAdapter                (bespoke API, stays outside the hierarchy)
FlashcardDatabaseAdapter                 (bypasses registry, untouched)
```

### Contract definitions

**`LibraryAdapter`** (all optional-but-present; registry keeps its guards for these):
```
getMetadata(config)
getDocument(config, docId)
getTOC(config)
getTOCChildren(config, parentId)
searchTOC(config, query, offset)
search(config, query, limit)
getUpToDateGraphic(config, graphicId)   // ArticleDatabaseAdapter only
findTocEntryByDocPath(config, docPath)  // ArticleDatabaseAdapter only
```

**`QuestionBankAdapter`**:
```
getMetadata(config)
getQuestions(config, params)
getQuestionIds(config, params)          // MANDATORY after phase D
getAnswerChoices(config, questionId)
getDisciplines(config)
getSystems(config, disciplineId)
getTopics(config, topicId, level)
getReferences(config, docId)            // UworldAdapter only
// + moved from the registry in phase F
getQuestionCountsByCategory(config)
getQuestionCategoryMap(config)
```

### Decision needed: `lexi-drugs`

`LexiDrugsDatabaseAdapter` implements `getMetadata` + `search` from the shared contract
and a bespoke API (`getChapters`, `getDrugsByLetter`, `getDrugDetail`,
`getViewFieldMap`, `checkAudioExists`, `getMediaBlob`, `getAllDrugs`) that ArticleMode
calls directly. It is a legitimate `LibraryAdapter` member.

**Recommendation: extend `LibraryAdapter`.** It already satisfies the two shared methods
and it *is* library content. Making it a formal member means the registry can type-check
it instead of the map lookup silently succeeding. It does **not** implement
`getTOC`/`getDocument` (Lexi has `getChapters`/`getDrugDetail` instead), so those stay
guarded — the contract must not pretend otherwise.

---

## 4. Implementation phases

Each phase is independently committable and behaviour-preserving.

| Phase | Change | Risk |
|---|---|---|
| **A** | Add `LibraryAdapter` (abstract) + `QuestionBankAdapter` (abstract) classes; re-parent the 5 adapters. No method bodies move. | none — pure structure |
| **B** | Hoist the 5 byte-identical methods (`buildCsvFieldCondition`, `csvFirstIdJoin`, `getDisciplines`, `getSystems`, `getTopics`) into `QuestionBankAdapter`; delete the copies. | low — byte-preserving |
| **C** | Hoist `getAnswerLabel`, `getMetadata`, `processHtmlContent` into `QuestionBankAdapter`; keep AMBOSS overrides that reproduce today's exact SQL / label set / 3-arg signature. | **medium** — must reproduce AMBOSS semantics exactly |
| **D** | Make `getQuestionIds` mandatory on `QuestionBankAdapter`; give `AmbossAdapter`/`NbmeAdapter` real implementations; delete the registry's `getQuestions().map()` fallback. | low |
| **E** | Registry records each `ADAPTER_KEY`'s family; dispatch helpers assert family before calling, so an impossible call fails at the boundary with a precise message instead of `!adapter.getX`. | low |
| **F** | Move `getQuestionCountsByCategory` / `getQuestionCategoryMap` from the registry body into `QuestionBankAdapter`. Registry delegates. | medium — these have no adapter coverage today, so the SQL must be reproduced exactly |
| **G** | Update `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` §2.4/§5 to the new shape; add a method-set test. | none |

**Phases B–D are the win** (~9 KB removed from a 76 KB file, and the Amboss/NBME clone
collapses). **Phase E is the payoff**: coverage stops being a misleading number.

### Suggested sequencing
Ship **A+B** first (mechanical, near-zero risk), verify, then **D**, then **C**, then
**E**, then **F**. C and F both touch SQL and deserve their own review.

---

## 5. Guard rails

1. **Byte-preservation test.** Before touching anything, snapshot each adapter's method
   bodies; after hoisting, assert the resolved behaviour is identical for
   Uworld/Nbme and that AMBOSS retains its three documented differences.
2. **New unit test** pinning each adapter's implemented method set, so future drift in
   either direction is caught.
3. `npm run gate` green at every phase (syntax + check-exports + check-imports +
   check-mapdeps + tauri-lint + 24 tests).
4. `cargo test` unaffected (no Rust change in this work).
5. Manual smoke: one UWorld bank session, one AMBOSS bank session, one library article,
   one Lexi drug page, one UpToDate graphic.

## 6. Explicitly out of scope

- Renaming `UWorldSessionScreen` (it serves 3 unrelated modes).
- The `mode:"usmle"` → `mode:"exam"` coercion at qbank.js:19186.
- Porting the Anki `.apkg` export off sql.js.
- Implementing `AccessMedicineAdapter`'s 4 orphan methods.

## 7. Net effect

```
before: 6 classes, 1 flat 15-method contract, ~9 KB copy-pasted, "5/15 primitive"
after:  2 explicit contracts, ~9 KB deleted, per-family methods testable,
        impossible calls rejected at the registry boundary
```