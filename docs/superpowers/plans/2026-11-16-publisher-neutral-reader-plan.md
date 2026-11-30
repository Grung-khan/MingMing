# Publisher-neutral library reader — implementation plan

**Status:** DRAFT 2026-11-16 — plan only, no code changed.
**Constraint (user, 2026-11-16):** repo goes public. No publisher-targeting code.
App ships code, never libraries. Any library matching the schema must open.
Publisher *names* as data = fine. Code shaped around one publisher's structure = not fine.

---

## 0. What is actually broken

Two separate bugs, one root cause.

1. `platform` is no longer a publisher. Manifest-driven discovery (v0.14.5+)
   writes the **adapter** value into the `platform` field
   (`src-tauri/src/commands.rs::list_local_databases`), so every installed
   library resolves to `platform: "article"`.
   Every `"amboss" === platform` / `"uptodate" === platform` gate is therefore
   dead: `isAmboss` (DRA L6999), `isUpToDate` (L6999, L5199), the whole
   AMBOSS markup pipeline (L4547–L5031), the qbank `answered-hints` status
   (qbank.js L14199), `otherMedias` counting (session-services L821),
   `mediaDirFor` (L321), `mapTOCRows`' amboss branch (L1403),
   `getAmbossDocumentFromFile` (L1454), `processHtmlContent`'s
   elsevier/ovid/amboss rewrite sets (L1653–1680).
   `PLATFORM` and `ADAPTER_KEY` — two vocabularies — were conflated into one field.
2. Even with a working `platform`, keying presentation on the publisher is the
   thing we are removing. The fix must not restore name-sniffing.

**Consequence:** the reader also has no publisher-free way to know that a
library's HTML carries high-yield/suppressed/exam-tagged spans, or that its
TOC inverts `leaf`. That knowledge has to come from somewhere that is data.

---

## 1. Measured evidence (installed libraries, 2026-11-16)

TOC shapes are **not** publisher-identifiable — three vendors share an identical
column set (`id,name,docId,section,parentId,leaf`), and `leaf` means the
opposite thing in one of them. Schema alone cannot answer "which markup?".

| library | TOC cols | rows | `leaf` meaning | articles resolve by `docId` | by `title` |
|---|---|---|---|---|---|
| amboss-library | id,name,docId,section,parentId,leaf | 7 386 | **1 = category, 0 = article** | 1 390 | 6 402 |
| uworldstep1library | same | 17 952 | 1 = article (with anchor children) | 17 913 | — |
| etg-therapeutic-guidelines | same | 1 675 | 1 = article | 1 480 | — |
| amirsys | id,name,docId,parentId,leaf,section | 438 | 1 = article | 428 | — |
| uptodate | (no `section` col) | 197 192 | 1 = article | — | — |

Markup presence is a **content** property, invisible from the schema:

| markup | amboss | uworld lib | etg | amirsys |
|---|---|---|---|---|
| `*imppact*`, `condensed-hidden*`, `merkspruch` | 291/300, 300/300, 182/300 docs | 0 | 0 | 0 |
| `<section>` + `<h2>` | yes | yes | **yes** | — |

So: markup vocabulary **cannot** be inferred. Structure **can**.

### The generic TOC classifier (proved on all four shapes)

A row is:

- **anchor** — `section` column exists and is non-empty, non-`"1"`
- **group** — has ≥1 child row that is not an anchor
- **article** — `docKey` resolves (see below)
- **unavailable** — no children, no `docKey` (TOC entry points at a doc this
  library does not ship)

`docKey` = `TOC.docId` if it names a `Docs.id`; else a **globally unambiguous**
`Docs.title === TOC.name` match; else null.

Measured output (this is the whole fix — `leaf` is never read):

| library | group | article | anchor | unavailable |
|---|---|---|---|---|
| amboss | 456 | 6 496 | 0 | 434 |
| uworld lib | 26 | 1 898 | 16 027 | 1 |
| etg | 195 | 1 480 | 0 | 0 |
| amirsys | 10 | 428 | 0 | 0 |
| uptodate | 1 564 | 195 521 | 0 | 107 |

(The 1 `unavailable` row in the UWorld library is a document row whose `docId`
is 0 and whose title is not unique, so no document can be named for it. The 434
in the AMBOSS library are TOC entries pointing at documents that library does
not ship. Guessing either would open the wrong page.)

The rule reproduces the truth in every library, including the inverted one.

---

## 2. Design — four independent answers

| question | answer lives in | publisher-free? |
|---|---|---|
| Which reader UI mode (parts / audience / Graphics db)? | `adapterKey` (already a capability contract) | yes |
| Which HTML spans get emphasised/suppressed? | `manifest.reader.markup` — declared by the library author | yes |
| Can sections collapse? | content probe (`≥2 <section>` each holding an `h2/h3`), opt-out in manifest | yes |
| Is a TOC row a group / article / anchor? | TOC + Docs schema | yes |

Resolution order for every capability: **manifest → schema/probe → feature absent.**
Never "publisher name → branch".

### 2.1 `platform` vs `adapterKey`

Split the conflated field, don't re-sniff it:

- discovery writes `adapter` (what it already writes) **and stops writing
  `platform`**. `platform` stays optional metadata, never a routing key.
- `settings-config.js` config keeps both: `adapterKey` (registry lookup) and
  `platform` (optional, display only).
- every presentation gate becomes `adapterKey === ADAPTER_KEY.X` — which is
  correct by construction, since the adapter *is* the capability contract.
- `PLATFORM.*` stays for data-layer strings (db paths, resource ids) and skins
  (`APPEARANCE`). Nothing chooses behaviour by publisher.

Touch points: `src-tauri/src/commands.rs::list_local_databases`,
`src-tauri/gen/android/.../FileSystemBridge.kt`, `vite.config.js`
(`discoverResources`), `scripts/generate-db-index.cjs`,
`settings-config.js::registerLocalDatabase` / `adapterKeyFor`,
`unified-resource-manager.js::buildImportedResource`.
All four discovery paths must agree — they drifted once already.

### 2.2 `manifest.reader` — the library declares its own markup

`src-tauri/src/resource_manifest.rs` already lets unknown keys ride through
verbatim, so this needs **no schema-version bump**. Add optional shape
validation only.

```json
"reader": {
  "markup": {
    "toggles": [
      {
        "id": "condense",
        "label": "High-yield",
        "type": "boolean",
        "default": false,
        "on": {
          "label": "High-yield",
          "rules": [
            { "role": "emphasis", "selectors": ["[class*='hl-']"] },
            { "role": "suppress", "selectors": ["[class*='detail-only']"] }
          ]
        }
      },
      {
        "id": "examFocus",
        "label": "Exam focus",
        "type": "enum",
        "default": "off",
        "options": [
          { "value": "off",  "label": "Off",   "rules": [] },
          { "value": "a",    "label": "Set A", "rules": [{ "role": "emphasis", "selectors": ["[class*='focus-a']"] }] },
          { "value": "b",    "label": "Set B", "rules": [{ "role": "emphasis", "selectors": ["[class*='focus-b']"] }] }
        ]
      }
    ],
    "decorations": {
      "callout":     { "selectors": ["span.note"], "promoteParent": "p" },
      "inlineGroup": { "selectors": ["span[data-type='image']"], "container": "p" }
    },
    "sections": { "collapsible": "auto" }
  }
}
```

Semantics:

- **No mode names reach CSS.** `rules[]` map to exactly two roles —
  `emphasis` / `suppress` — applied as neutral classes
  `mm-mark-emphasis` / `mm-mark-suppress` **only while the mode is active**,
  and removed when it is not. Removing a class restores natural display, which
  deletes the entire `display:block !important` un-suppress hack.
- App CSS therefore needs **two role rules** instead of 72 selector rules.
- `selectors` are CSS selectors, always scoped to `.article-content-area`.
- `sections.collapsible`: `"auto"` (probe) | `true` | `false`. Default `auto`.
- `decorations.inlineGroup` with `span[data-type='image']` is the only
  structural default (a DOM attribute contract, not a publisher name).
  No built-in profile ships for `emphasis`/`suppress`/`callout`.
- A library with **no** `reader` block still opens and reads correctly; it just
  has no toggles. That is the agreed failure mode ("feature absent").

Validation (Rust, at import — shape only, CSS cannot be parsed there):
`toggles` ≤ 4, `options` ≤ 6, `selectors` ≤ 8 per rule, each ≤ 120 chars,
entire block ≤ 4 KB, `id` matches `^[a-z0-9-]{1,24}$`, roles ∈
{`emphasis`,`suppress`}. Violation = `ZIP_MANIFEST_INVALID` (consistent with
manifest policy: never silently ignore).
Selector **compilation** is checked in JS once per open (`querySelector` in a
try/catch): a bad selector disables that profile and logs at debug level —
never throws into the reader.

### 2.3 TOC normalization

New Rust command `db_toc_index` (built once per open db, cached by the reader's
existing per-database cache with its 1 h TTL, dropped with the adapter cache):

```
{ "parents": […], "branchParents": […], "docIds": […], "titles": [["title", docId], …],
  "tocColumns": […], "docsColumns": […] }
```

- `branchParents` = `parentId`s with at least one **non-anchor** child — a row
  with any child is `parents`; only a non-anchor child makes it a branch
  (otherwise a document row with in-document anchors would look like a group).
- both are computed by one `SELECT DISTINCT parentId` each, never with a
  per-row `EXISTS` (a per-row `EXISTS` on a 197 k-row TOC is the one way to
  make this unusable).
- `titles` = only titles that map to exactly one `Docs` row. Ambiguous titles
  are dropped (never guessed).
- `tocColumns` / `docsColumns` are the real column lists, which is what removes
  the last reason for the reader to consult the publisher-sniffed `config.schema`.
- One scan per library open; measured at 197 192 TOC rows for `uptodate` in
  ~1 s, once.

JS side: a **pure function** in a new `public/assets/toc-classify.js`:

```js
classifyTocRows({ rows, tocColumns, docIds, parents, titles })
// → [{ ...row, docKey, kind, hasChildren }]
```

No DOM, no db, no adapter — unit-testable from fixtures. Consumed by
`session-services.js::mapTOCRows` (after the amboss hack is deleted) and by
`ArticleMode.js`'s drill-down.

Reader changes that fall out of it:

- `renderNavRow` (DRA L6816): icon/expandability from `kind`, not
  `leaf`/`docId`; `unavailable` renders disabled with a muted style.
- focused row: `currentArticleId` already **is** the Docs id (`article.id`),
  so match `row.docKey === String(currentArticleId)` — this is why the accent
  never appears today (`TOC.docId` ≠ `Docs.id` in 6 402 AMBOSS rows).
  Because one doc can sit under several categories (AMBOSS: "Tuberculosis" ×9),
  a `selectedTocId` (the row the user clicked) takes precedence; docKey match is
  the deep-link fallback and highlights the **first** match only.
- `toggleTocEntry`, the `initialTocId` resolver loop, the `historyDocs` builder,
  and `onArticleSelect` all stop branching on `1 !== leaf`.
- `ArticleMode.js` L985–L1090 drill-down: `kind === "group"` vs `"article"`.

### 2.4 Reader gating rewrite (`DatabaseReaderAdapter.js`)

| today | replacement |
|---|---|
| `isAmboss` prop / `"amboss" === databaseConfig?.platform` | `markupAxes` from `config.manifest.reader.markup` |
| `ambossSectionsCollapsed` | `sectionsCollapsed` + `sectionsAvailable` (probe) |
| `ambossHighYield`, `ambossKeyExam` | the declared toggle axes, state keyed by `axis.id` |
| `isUpToDate = "uptodate" === platform` | `adapterKey === ADAPTER_KEY.UPTODATE` |
| `ReaderTopBar` hardcoded 3 controls (L5962) | one control per declared axis; nothing declared → nothing rendered |
| `prepareSectionHtml` 3-phase publisher chain | `groupSections()` (probe, generic) → `applyDecorations()` (profile) → `applyModes()` (roles) |
| `sr` regex `step-[12]-imppact\d+` (L4234) | deleted; emphasis comes from profile rules, not class-name parsing |
| `collectHighlightClasses` / `findAncestorHighlightClass` (L4236–L4253) | deleted with it |

Note `prepareSectionHtml`'s section-grouping half is already publisher-free
(`section` + `h2/h3` scan) — it just happened to be gated behind `isAmboss`.

### 2.5 CSS relocation (`DatabaseReaderAdapter.css`, 72 rules)

Delete every selector containing `amboss-*`, `*imppact*`, `condensed-hidden*`,
`merkspruch`. Add:

```css
.article-content-area .mm-mark-emphasis { /* one rule + one .theme-dark variant */ }
.article-content-area .mm-mark-suppress { display: none !important; }
.article-content-area .mm-callout { … }
.article-content-area .mm-inline-group { … }
```

Structural rules stay (`.article-content-area span[...]` inline resets,
`table-wrapper`, `image-figure`) — they are element-type facts, not publisher
facts. The nine interactive class names (`mm-collapsible-section`,
`mm-section-heading`, `mm-section-heading-block`, `mm-section-body`,
`mm-section-expanded`, `mm-section-user-collapsed`) replace their `amboss-`
twins everywhere including DRA L4534–L4542, L4892–L4901, L5026–L5031.

### 2.6 Publisher branches to delete elsewhere

| file | site | replacement |
|---|---|---|
| session-services | `mapTOCRows` amboss `docId` hack (L1403) | classifier `docKey` |
| session-services | `mapTOCRows` `audience` via `"uptodate" === platform` (L1402) | `TOC` column presence |
| session-services | `getAmbossDocumentFromFile` (L1454) | generic `getDocument` (docs are inline in `Docs.doc`; measured) |
| session-services | `processHtmlContent` elsevier/ovid/amboss src sets (L1653–1680) | resolve `src` against a one-time asset index of the library folder's real image basenames; rewrite only refs that exist |
| session-services | `mediaDirFor` (L321) | same asset index; no hardcoded `media`/`media-e` |
| session-services | `adaptQuestion` otherMedias gate (L339) | column presence |
| session-services | `countsOther` (L821) | `cols.includes("otherMedias")` |
| DRA | `buildCatalogItems` platform/publisher check (L474) | manifest `publisher` for display only |
| qbank | `answered-hints` enabled by `platform` (L14199) | statuses derived from the bank's real columns (`usedHint`-bearing column present) |
| image-observers / imageInterceptor / ImageViewer / local-resource-resolver | publisher-named CSS selectors in injected style strings | publisher-neutral wrapper classes (`mm-question-content` …) or drop |

### 2.7 Explicit non-goals

- Do **not** restore name-sniffing `platform` resolution.
- Do **not** delete `AccessMedicineAdapter` (kept on purpose, audit §2.7).
- Do **not** touch `APPEARANCE.AMBOSS` / `APPEARANCE_BY_PUBLISHER` — a skin is
  named for what the UI looks like, not a target.
- Do **not** ship a built-in selector profile.

---

## 3. Phases (one concern per commit, `npm run gate` green each)

| # | commit | done when |
|---|---|---|
| 1 | docs: this plan + ROADMAP entry | doc lands |
| 2 | split `platform` / `adapterKey` in all 4 discovery paths + `registerLocalDatabase` | `grep 'platform: "article"'` gone; adapter-selection tests green |
| 3 | `db_toc_index` (Rust, cached) + `toc-classify.js` + `mapTOCRows` rewrite | fixture counts match §1 table exactly |
| 4 | reader TOC consumers use `kind`/`docKey`; `selectedTocId`; `ArticleMode` drill-down | amboss sidebar: 456 groups, 6 496 articles, 434 disabled; focused row accent shows |
| 5 | `manifest.reader` validation (Rust) + profile resolver (`reader-profile.js`) + selector compile guard | bad block → `ZIP_MANIFEST_INVALID`; bad selector → profile disabled, app alive |
| 6 | reader gating rewrite (toggles, sections, `prepareSectionHtml` split) | library with a `reader` block shows its own toggles; library without one shows none |
| 7 | CSS relocation (delete 72 rules, add 5) + class renames | `grep -rn 'imppact\|condensed-hidden\|merkspruch' public/assets` → 0 |
| 8 | session-services publisher branch removal + asset index | eTG/UWorld/Amirsys/UpToDate images still resolve |
| 9 | qbank status/count from columns | `answered-hints` appears only when the column exists |
| 10 | docs (`ADAPTER_AND_SESSION_MODE_AUDIT`, `DATABASE_LIFECYCLE`, `USER_DATA_STORAGE` if touched, `ROADMAP`, `CHANGELOG`) | README/docs agree with code |

Each commit: `npm run gate`, `graphify update .`, author
`GulRungKhan <gulrungkhan@mingming.app>`.

---

## 4. Verification

**Pure-function tests** (`tests/electron/`, no DB needed):

- `toc-classification.test.cjs` — four fixtures transcribed from §1; assert
  group/article/anchor/unavailable counts per library.
- `reader-profile.test.cjs` — profile shape validation + role application
  (emphasis only when active, suppress cleared on toggle-off).
- `publisher-strings.test.cjs` — guard: no `amboss|uworld|elsevier|ovid`
  comparison in reader/qbank data paths; allowlist `platform-keys.js`,
  skin CSS, docs.

**Rust**: `#[cfg(test)]` in `resource_manifest.rs` for the `reader` block
(reject: unknown role, >8 selectors, bad id, oversized). `cargo test` runs
outside `npm run gate` — run it explicitly in phase 5.

**Live** (the only real proof): `npm run tauri:dev`, open each of the five
installed libraries — TOC counts, accent on focused row, sections collapse,
images resolve, and (for a library whose manifest declares a profile) the
toggles and highlighting return.

---

## 5. Decisions (settled 2026-11-16)

1. **Collapsible sections: content probe, default expanded.** Any library with
   ≥2 qualifying `<section>`+`h2/h3` groups gets the toggle; the manifest may opt
   out with `"sections": { "collapsible": false }`. eTG therefore gains it, and
   nothing is hidden until the user clicks. (Phase 6.)
2. **Markup-less manifests get structural defaults only.** Inline-image
   grouping on `span[data-type="image"]` (a DOM attribute contract, not a
   publisher name). No built-in emphasis/suppress/callout profile — publishers'
   class names never enter the repo. (Phases 5–6.)
3. **`answered-hints` derives from `Questions` columns.** The status list is
   built from columns the bank actually has, not from a publisher string and not
   from a manifest flag. (Phase 9.)
4. **Block name: `reader`.** It can later carry non-markup presentation hints
   without a second top-level key.
5. **`PLATFORM.AMBOSS` stays** — skins are UI nomenclature, and
   `APPEARANCE_BY_PUBLISHER` already treats the name as data, not routing.

Consequence for phase ordering: no phase needs a manifest edit to work. A
library with a manifest and no `reader` block renders plain HTML plus collapsible
sections; a library that wants modes adds the block. Both are correct outcomes.
