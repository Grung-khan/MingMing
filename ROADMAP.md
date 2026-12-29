# Roadmap — MingMing

Single place for **what is next**, **what is broken**, and **what must not be "fixed"**.
Updated 2026-10-17. Companion docs: `CHANGELOG.md` (history), `docs/ARCHITECTURE.md`
(shape), `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` (adapters/sessions),
`docs/DEAD_CODE_REMOVAL_PLAN.md` (dead code — all DONE).

## Status Legend

| Mark | Meaning |
|---|---|
| **DONE** | shipped + verified |
| **TODO** | not started |
| **DECIDE** | blocked on a product decision — do not start without one |
| **WAIT** | deliberately deferred, condition recorded |
| **SKIP** | intentionally not doing it, reason given |

## Working Rules (from `AGENTS.md` — non-negotiable)

- New features / rewrites / CPU-IO work go in **Rust (`src-tauri`)**. Renderer JS is UI glue.
- One concern per commit. Commit as `GulRungKhan <gulrungkhan@mingming.app>`.
- `npm run gate` must pass before any commit lands. `graphify update .` after code changes.
- **Never invent behaviour.** If a legacy mechanism is unclear, reproduce it, don't redesign it.
- Every adapter call receives **`config` first**, never a dbId. This exact mistake caused
  the 0.13.1 regressions.
- Canonical strings live in `public/assets/platform-keys.js` (`PLATFORM`, `DB_TYPE`,
  `ADAPTER_KEY`, `APPEARANCE`). Import them; don't re-type literals.

---

## P0 — Release state

**Publisher-neutral library reader refactor (phases 1–9) — DONE on `master` (2026-11-16).** Commits `bdfc2d3` (plan), `a701183` (adapter/platform split), `39e2773` (`db_toc_index`/`toc-classify`), `bf1c837` (TOC consumers), `54e8d18`/`40f105d`/`2f88aea` (TOC/reader fixes), `7f1815c` (reader manifest/profile), `b8e4614` (capability-driven gating), `805a688` (CSS role rules), `036bf6d` (session-services generic), `36387c2` (qbank answered-hints de-publishered), `b8ada5a` (docs). Post-phase fixes: `94822d4` (TDZ), `8669c6b` (TOC subheadings scoped to loaded doc), `49df23a`/`6367289`/`48f39eb` (gallery thumbnails/interceptor timing, stale blob recovery). `npm run gate` green each commit. Manifest-driven/capability-driven; no built-in publisher markup profiles in code. **Follow-ups:** live-verify in `tauri:dev` across installed libraries (TOC/focus/sections/images; study-qbank needs `manifest.reader`/assets declared to restore markup/media-dir specifics), remaining publisher-targeted behavior branches in `qbank.js` (article/library lookup, local-path handling), and phase-10 verification items as feasible.

**v0.14.8 prepared (2026-11-14)** — patch bump. Includes clinical-workflow fixes/separation, article reader sidebar redesign (TOC/Bookmarks/Search views, icon-only narrow toggle), scrollbar autohide, and Tauri-Android system back/gesture handling. **Not yet built or published.** Full entries: `CHANGELOG.md` §[0.14.8] (and [Unreleased] context now released).

- **Drug-reference adapter/browser:** dynamic chapter/view/search resolution for drug-reference-formatted products; split-field + assembled `getDrugDetail`; DB `media` blob handling; `SafeHtml` allows `blob:` for drug-reference images. Browser defaults to **first listed chapter** (with articles), shows **all** by default, **All/letter/#** filter, header **“Drug Reference Browser”**.
- **Done in 0.14.4 prep:** retired the temporary legacy-IndexedDB deletion cleanup (clients have loaded the current resources database v4).
- **Still scheduled in the 0.14.4 series (ROADMAP):** launch perf follow-ups still open — bundle module graph (25 requests), `Flashcards.svg` (286 KB).

- [x] Bump `package.json` → `Cargo.toml` → `tauri.conf.json` → `Cargo.lock`/`package-lock.json` to 0.14.4.
- [x] Update `CHANGELOG.md` / `ROADMAP.md` for 0.14.4.
- [x] `npm run gate` green.
- [ ] Build artifacts (`tauri:build:win` / `tauri:build:linux` / Android as needed).
- [ ] Publish: `npm run release:public` (primary: code repo `Grung-khan/MingMing`, best-effort mirror: `Grung-khan/MingMing-releases`) + tag/push as per `RELEASE.md`.

**v0.14.0–0.14.3** — shipped (see `CHANGELOG.md` §[0.14.3]/[0.14.2]/[0.14.1]/[0.14.0]).

**v0.13.x** — shipped/prepared history retained in `CHANGELOG.md` (§0.13.8 back to 0.13.0) and git history. (Older detailed P0 checklist condensed 2026-11-08; see changelog/commits for specifics.)
- [x] Manual check of the **article-parts table of contents** — **verified working by the
      user**, 2026-10-20. All 28 categories, the paged article tail, and the FTS-ranked
      search.
- [ ] Build the distributables and cut the GitHub release (see `RELEASE.md`).
- [x] **Decided (2026-10-20): back-tag v0.13.1.** It shipped to users (the Rust
      content-DB migration) without a tag of its own, so the tag history skipped it.
      `v0.13.1` now points at `81a3bc5` — the commit that bumped the version to
      0.13.1, which contains the whole migration (Phase 1-3 + sql.js retired). No
      existing tag was moved and no history was rewritten; the semver order is
      unchanged (0.13.4, 0.13.3, 0.13.2, 0.13.1, 0.13.0). A CHANGELOG entry for
      0.13.1 was written at the same time — it had never been documented.
- [x] Manual check of **library** articles — **verified working by the user**, 2026-10-18.
      The library route needs the Tauri engine and could not be exercised by the
      `node:sqlite` harness, so its protection was static until then:
      `ArticleDatabaseAdapter` reads `toc`/`docs`/`images`/`search`, those columns are
      byte-identical to before, and the new config *adds* `images`/`search` that the old
      branch omitted.

---

## Release Series Plan (added 2026-10-30)

Rough multi-version direction. Each minor series gets its own pass; details are
filled into the numbered sections (P3, and new P5/P6 when they open).

### v0.14.x — UI glitches & rough-edge resolution

**Landing-page unification pass — DONE 2026-10-30** (all gate-verified, screenshots clean,
0 console errors): `TabPageHeader` / `TabSearchBar` / `TabCountLine` / `TabEmptyState`
live in `shared-components.js` with their CSS blocks in `mm-ui-legacy.css`
(`mm-tab-header`, `mm-tab-search`, `mm-tab-count`, `mm-tab-empty`). Commits:
`46d4a34` (header), `7454ff9` (search+count), `4469d31` (card grammar — qbank cards
dropped the Card/CardHeader/CardFooter override fight, deck cards dropped the dead
hover-arrow group code), `616b042` (empty state), `aa97aa0` (dead bits: duplicate
`.scrollbar-hide` injector on the landing page, orphaned Library type-filter state).
Flashcards deck chooser intentionally has no search/count row — its deck list is a
static 3-item menu, not a searchable resource list. The deeper-page duplicate
`.scrollbar-hide` injector (qbank.js deep screens) is untouched.

**Offline download purge — DONE 2026-10-31** (committed and pushed): the app is fully
offline far ahead of v0.15. Removed the entire resource-download machinery —
Electron/Capacitor download pipelines, encryption-identity handling, the IndexedDB→disk
migration service, dead emitters, and download-only copy — while keeping the
zip-import → registration → adapter → open flow intact. Recognition paths
(`isResourceInstalled` / `isResourceAvailable` / `getResourceManifest`) and the legacy
additive flags (`isDownloaded`, `downloadStatus`, `"Downloaded"` tags) stay: qbank /
ArticleMode / Flashcards filters still consume them. `DownloadedResourceLoader` renamed
→ `LocalResourceLoader`. Keep untouched: `saveToDownloads` / PDF export in
`runtime-tauri.js` and `ui-components.js` `dataExportService` (that is data-export, not
resource downloading), and the `local-storage-service.js` IndexedDB schema (schema
stability beats dead-store cleanup). Commits `828a78b` … `45ab6f1`.

**Article reader sidebar + mobile UX fixes — DONE 2026-11-14** (`39ad78f`, `19b49f9`, `d85770b`): reader top-bar toggle now a sidebar (PanelLeft) icon; `LibraryNavigationSidebar` reorganized into view toggle `TOC | Bookmarks | Search` + responsive list (search view shows input/results), with icon-only toggle on narrow sidebars (container query). Global scrollbars autohide/reveal-on-hover (fixes persistent styled scrollbars on Android). Tauri-Android system back/gesture handled via history/popstate guard in app and reader hooks (closes modal/menu/sidebar or navigates back in-app).

The rest of this section is the remaining v0.14 scope (to be inventoried by
driving the real app):

- Broken / weird UI states: misalignment, overflow, z-index clashes, clipped
  text, dead-looking interactive elements, focus and keyboard-nav holes.
- Error surfaces: silent failures that should show *something* (toast / inline),
  missing loading states, skeleton regressions.
- Leftover chrome: dead buttons, duplicated controls, inconsistent headers
  (`ui-components.js` `AppSidebar` vs qbank `.mm-surface-header` bars).
- Cosmetic-naming cleanup that is UI-facing (§P4 `ExamSessionScreen` naming
  may ride along if trivial).
- **v0.14.3 — update checker fixes** (implemented 2026-11-08, pending the
  v0.14.3 version bump/release; reported 2026-11-07):
  - **Auto check not triggering** (symptom): update prompt not shown unless the
    user manually clicks “Check for updates”. Verify `autoStart` path (4s
    `DOMContentLoaded`/ready, `mm_update_auto_check !== "false"`, `__APP_VERSION__`
    not `dev`/empty) and guard interactions in `public/assets/update-checker.js`:
    `LAST_CHECK_KEY` 24h cooldown (written on *every* check, incl. manual — can
    suppress auto after a manual check) and `LAST_PROMPT_DATE_KEY` once-per-day
    prompt guard. Fix so startup auto-check reliably surfaces a new release.
  - **Modal styling unreadable** (symptom): modal displayed on a transparent/hard-
    to-read background (content shows through). Restyle for solid/opaque backdrop
    + themed card with reliable contrast (light/dark, CSS vars) — injected plain
    DOM today; align with app modal/surface tokens.
- **v0.14.4 — retire legacy IndexedDB deletion cleanup** (done, 2026-11-09):
  removed the temporary legacy-database deletion path; the current resources
  database key (`MingMingResources` v4) remains stable.
- **v0.14.4 — launch performance follow-ups** (see `docs/APP_LAUNCH_PERFORMANCE.md`):
  - ~~**Split `vendor.js`.**~~ Done 2026-11-08: boot bundle 1.7 MB → 353 KB,
    heavy chunk loads only on the Qbanks screen (measured −0.9 s on 10 Mbps).
  - ~~**Merriweather lazy-load.**~~ Done 2026-11-08.
  - ~~**Logger buffer cap.**~~ Done 2026-11-08.
  - **Bundle the module graph** (25 requests) — still open, low priority.
  - **`Flashcards.svg`** (286 KB) — still open, needs a design pass.
- **v0.14.6 (done):** universal content typography:
  - **Content bold colour** = `#A6530D` on every content surface (article readers, qbank explanations, the cross-referenced table modal). Stems and answer choices keep their own colour; highlighted text and table headers keep theirs. The retired "Accent Bold in Explanations" preference (`mm-accent-bold`, `accentBoldOption`) is gone — bold is now a fixed content colour.
  - **Content link colour** = a blue (`#1a56db` light / `#79b8ff` on dark themes) with a real solid underline (`text-decoration: underline`, not the transparent border-bottom hack).
  - Tokens live in `mm-ui-legacy.css` (`--content-bold`, `--content-link`, `--content-link-hover`); shared rules in `qbank.css` "Content bold + content links" + per-reader CSS.
- **v0.14.6 (done, expanded):** Page colour themes — **Paper** (default), **Soft gray**, **Dark** (not pure black), plus **App theme** (follow the app theme) and extended palettes. Canonical pref `LS_KEYS.PAGE_THEME` (`MM_page_theme`) with compat read/write to `MM_qbank_quiz_settings.mingmingPageTheme` and `MM_reader_settings.pageTheme`. Shared registry in `public/assets/page-themes.js`. Exposed globally in the article reader settings drawer and in qbank exam-qbank/Mingming skins; **study-qbank remains presentation-only** (no page-theme override).
- **v0.14.6 (done):** guideline compendium article reader — fixed double underline/chevrons (guideline compendium no longer treated as study-qbank) and relative `.html` cross-references now open the target article.
- **v0.14.6 (partial):** settings drawer reorganization — labels normalized, toggles accent-coloured, compact spacing. Full two-group JSX restructure pending.
- **v0.14.7 (done) — linked question sets are one unit.** `parentQId` groups a shared-context set; `questionType` 6 marks the locked/sequential variant. A set is now one indivisible session unit: if any member is picked, every member joins (even ones a status/marked/difficulty filter excluded), members keep their **in-text marker order** ("Item N of M" / "Question N of M" — the id order is wrong for 3 sets in `qbank-step2-2025`), chaos shuffles units and never the inside of a set, batch slices and exam block boundaries grow past a straddling set instead of splitting it, and the session count stays exact by dropping a standalone rather than a set member. Index read: `qbank_question_sets` (Rust) / `getQuestionSets` (adapter), whole-bank and unfiltered; helpers in `public/assets/question-sets.js`; contract in `docs/QBANK_SESSION_FILTERING_AND_ORDER.md` §8. **The `questionType = 6` lock itself is NOT enforced yet** — see the TODO below.
- **v0.14.7 (TODO) — enforce the locked sequential set (`questionType = 6`).** Grouping/order shipped; the lock did not. Needs: no backward navigation inside a locked set, answers frozen after *Proceed to Next Item*, and the qbank banner semantics reproduced exactly (never invent the arm's-length rules — read them off the real bank HTML). `question_type` is already on every session question object.

Method: drive the real app (Playwright MCP over `localhost:5123`, plus
`tauri:dev` for Tauri-only paths), screenshot every glitch, file the full list
here first, then fix incrementally — one concern per commit, gate green.

### v0.14.10 — Open-source readiness: publisher-targeting removed (DONE 2026-11-18)

**Goal:** eliminate or isolate code that explicitly targets specific publishers/products/formats (beyond adapter/skin names and publisher names supplied as data), so the repo can be opened safely while any schema-matching, user-supplied library still opens. Full findings + task IDs (R1–R10): `docs/OPEN_SOURCE_PUBLISHER_TARGETING_AUDIT.md` (R2–R10 now marked DONE with evidence; the doc also records the capability vocabulary).

**What landed:**
- **Capability model** (`public/assets/reader-capabilities.js`): `manifest.reader.capabilities` → schema probe → one legacy alias table keyed by adapter identity / pre-manifest platform. Rust validates the same vocabulary (`resource_manifest.rs`), and a test pins JS/Rust parity.
- **Reader de-targeting:** `article-format-support.js` holds the format mechanics only (appAction links, heading/bullet normalization, Graphics gallery, redirector unwrap, graphic thumb) and every publisher-specific config fork became a capability check. Structural collapsible classes were renamed to `mm-*`; embedded reader shell and TOC drilldown are capabilities.
- **QBank de-targeting:** recommendation/learning-card panels gate on `QBANK_CAPABILITY`; Rust `qbank.rs` reads both media columns (no platform branch) and takes the media dir from the renderer; inline rich blocks (video/image/link/bonus spans) are recognized by presence, not by publisher.
- **Routing/catalog:** static `ARTICLE_DATABASES`/`QUESTION_BANK_DATABASES` are neutral legacy path+schema descriptors rendered only when the folder exists; browser filter options derive from installed resources; discovery emits `platform: "other"` for manifestless folders; name sniffers are `legacy*`-named and last-resort; new optional `manifest.appearance` declares a skin.
- **Copy + tooling:** About/Home copy no longer claims bundled publisher content; the publisher-specific reader scripts and article endpoint, and their npm scripts, are deleted (Tauri lint dev-route list now empty).
- **Verified:** `npm run gate` green, `cargo test --lib` 41 passed, dev app boots with zero console errors, Libraries catalog lists only installed resources, `tauri:dev` builds and launches.
- **Post-merge regression fix (0429972):** qbank home list showed only cached banks — `manifest.platform || manifest.adapter` folded the adapter (`"qbank"`) into platform, so manifest banks resolved to `"qbank"` (neither a known platform nor `"other"`) and fell out of the list. `manifest.platform` is now used when present; otherwise the legacy name sniff drives platform for skins/progress keys.
- **In-article table links (post-merge fix):** `table N` links resolve strictly through `public/assets/article-table-links.js` — exact id **and** a real table target, else "Table unavailable". No ordinal mapping, no `getElementById` guessing, no doc-id navigation. Findings (`Alzheimer disease` in qbank Step 1 2026: the four tables were never packaged; 773 of 1 014 bare ids match nothing) recorded in `docs/ARTICLE_TABLE_LINKS.md`.

**Remaining (deliberate):** the legacy alias table in `reader-capabilities.js` (pre-manifest compat; delete when no manifested-prior resources remain), publisher-supplied `manifest.publisher` attribution, and skin/platform key names as data.

**Rules:** one concern per commit, `npm run gate` before commit, `graphify update .` after code changes (per `AGENTS.md`). Do not invent behavior.

### v0.15.x — manifest-based resource type recognition

Kill the hardcoded adapter mapping. Today `settings-config.js` `adapterKeyFor()`
name-sniffs platforms (and the check ORDER is load-bearing — see Known
Non-Issues). Instead, every shipped / imported resource declares **what it is**:

- A `manifest` per resource (library / qbank / flashcard) declaring type,
  platform key, appearance, and the capabilities it supports (search document
  vs question, TOC, etc.).
- Resolution becomes manifest-first: read the manifest → pick the adapter.
  Name-sniffing stays only as the **fallback for legacy DBs that shipped no
  manifest** — never delete it while old resources import.
- Import/discovery side (Rust): read the manifest at `import_database_zip` /
  discovery time, persist it in the resource index; `generate-db-index.cjs`
  learns the manifest field.
- The `adapterKeyFor*` order-sensitive logic then becomes a legacy-fallback
  only; the rest of the registry consumes manifest data. Platform stays data
  (one `QuestionBankAdapter` per bank key — do not reintroduce per-platform
  classes).

**Gaps documented 2026-10-31 (full lifecycle audit, zip → session):** the app
writes NO manifest at import time; it derives one three times from three
independent name-sniffers (`infer_resource_type` in Rust commands.rs,
`resourceType`/`platformFromName` in unified-resource-manager, `dbTypeFromName`/
`adapterKeyFor` in settings-config) and persists only the flattened result.
Consequences worth fixing at the source in this series:

- `FlashcardViewer.isConfigAvailable` consults **only the legacy-manifest
  loader** (`localResourceLoader.isResourceAvailable`), but Tauri imports never
  write that manifest — a user-imported flashcard ZIP is invisible to the deck
  chooser unless its folder name collides with the hardcoded
  `step1-flashcards*` config ids (`FlashcardViewer.js` :322+).
- `db_register` (Rust `register_database`) derives db_id from the **file
  stem**, not the resource id: `qbank-step2-2025/qbankSTEP2-2025.db`
  registers as `local:qbankSTEP2-2025` while JS configs live at
  `local:qbank-step2-2025`. The bridge is the heuristic `resolve_path`
  branch 3 (scan the folder for any sqlite file) — a manifest-declared
  `primaryDb` removes the ambiguity class.
- The name-based detector's default for an unrecognised question bank is the
  canonical `qbank` platform (`PLATFORM.QBANK` in `platform-keys.js`; `qbank`
  is a `PLATFORM` value). Platform alone does not distinguish the bank kinds
  that share the qbank schema (`qbank` / `study-qbank` / `exam-qbank`), so the
  guess cannot by itself decide routing. Manifest-first makes the name guess
  irrelevant.

DECISION needed before starting: manifest file name / shape, and whether the
manifest is authored per-DB (inside the zip) or derived + generated at import
for resources that pre-date manifests.

**Landed 2026-11-01 (v0.15 implementation series, in plan §6 order):**
- **1. Rust contract** — `src-tauri/src/resource_manifest.rs` (schema v1
  vocabulary + validation, 15 unit tests); both import commands share
  `finalize_import` (read + validate + promote; manifest decides type /
  primaryDb; returns manifest verbatim); absent manifest = exact legacy sniff
  path, failing manifest = `ZIP_MANIFEST_*` stop.
- **2. JS normalise + catalog** — `buildImportedResource` copies the manifest
  through; discovery (`list_local_databases`) attaches on-disk manifests
  leniently; catalog items carry the manifest.
- **3. Adapter routing** — `adapterKeyFor` is now manifest-first; new registry
  keys `qbank` / `article-parts` (`flashcard` deliberately unmapped → QBANK); qbank
  skin via `appearanceForManifest` (publisher → appearance table).
- **4. Stem mismatch fix** — `db_register` / `resolve_path` consult the folder's
  manifest `primaryDb` before the legacy heuristics; renderer sends the
  manifest `primaryDb` as the register path.
- **5. UI surfaces** — landing cards (qbank/library/flashcard) render the
  manifest displayName / tags / version verbatim; library browser sub-label /
  description from the manifest; flashcard deck chooser uses the resolved bank
  manifest displayName.

**Fallback mandate kept:** with no manifest the exact pre-v0.15 paths run
(name-sniff). Nothing is deleted until every shipped resource carries one.

### v0.16.x — AI agent tool access (MCP-style)

The Gemini AI agent stays the one live AI feature. This series gives it
**tools**: a registry of app capabilities the agent can call instead of being
a pure text chat — e.g. search across banks/libraries, read progress stats,
inspect stored documents, drive flashcard review.

- Design mirrors MCP tool declarations (name, schema, description) but runs
  **fully local** — no external MCP server, consistent with the offline app
  (`geminiService.js` + `secure-key-manager.js` remain the transport).
- Rust owns anything heavy (query execution, file work); the agent calls
  renderer-registered tools which bridge to `invoke` commands.
- Permission story is trivial today (every user is owner), but the tool
  call surface must fail closed: unknown tool → error, never a guessed
  answer.

Scope/knowledge gaps to fill when this series opens: exact function-calling
shape of the Gemini generation config in `geminiService.js`, and whether tool
results stream mid-generation or resolve before each turn.

---

## P1 — Needs a decision first

### DECIDE — exam-qbank difficulty filtering → **RESOLVED 2026-10-17**

Decision: **compute it.** exam-qbank ships placeholder statistics (`pplTaken` uniformly 100.0,
`corrTaken` 1.0, one distinct pair, `correctPercentage` all-zero — verified on two
independent exam-qbank banks), so every exam-qbank question computes to difficulty 5 instead of the
constant 3. The app has a real level 5 (`qbank.js:13525-13541`), and since every exam-qbank
question shares one value the distinction discriminates nothing. The difficulty filter
only applies when the user explicitly picks a level.

Implemented as part of the merge above (its Phase 2). Removed from this list.

### DECIDED (2026-10-20) — `TextbookAdapter` stays unreachable, and stays

Decision: **(a) keep as-is and stop re-litigating.** The adapter is
registered and unreachable; it is not deleted, and no name-detection branch
is added for it.

Kept deliberately (2026-09, "most primitive adapter, retained for a future pass"), but the
current state is stronger than that note implies: **no code path can route to it.**

- Registered at `settings-config.js:222` under `ADAPTER_KEY.TEXTBOOK`.
- `adapterKeyFor` (`:148`) selects it only for `config.platform === "textbook"`.
- **Zero** catalog configs declare that platform.
- `registerLocalDatabase` (`:231`) has no branch that ever emits it — its name chain
  (`:245-264`) covers article-parts/drug-reference/qbank/study-qbank/exam-qbank then defaults to qbank.

So its 4 orphan methods (`getTextbookParts`, `getTOCPaginated`, `getTotalChapterCount`,
`getChaptersForPart`) are dead code *inside* dead code. Options: (a) keep as-is and stop
re-litigating, (b) add a name-detection branch so imported textbook banks work,
(c) delete the whole adapter and keep the primitive reader in `ArticleDatabaseAdapter`.

---

## P1b — DONE, shipped in v0.13.2 (2026-10-17): merge the question-bank adapters

**Shipped 2026-10-17** (`931c683`, `1905168`, `3d4c670`, `215e8d0`, `45eb1c6`, `2e48364`).

All four installed banks share **one identical schema** (measured with `PRAGMA table_info`),
so the three per-platform adapters were one reader written three times. They
are **deleted**; `ADAPTER_KEY.QBANK`, `.STUDY_QBANK` and `.EXAM_QBANK` all resolve to
`QuestionBankAdapter`. Platform is data, not a class identity.

Ships three fixes en route:

- **Answer labels**: the 8-entry `A`–`H` array overflowed on real qbank 11-choice
  questions (q4471), which fell through to bare `9`/`10`/`11`. Labels are generated, so
  11 choices now render `A`–`K`.
- **study-qbank answer percentages**: the reader trusted a `correctPercentage` column that is
  zero on 10381/10381 study-qbank rows and is never written by anything in the repo. Percentages
  are computed from `pplTaken`/`corrTaken` instead; study-qbank correct answers now report their
  true 80% pass rate rather than five zeros. Long-standing defect, not a regression —
  confirmed across all 22 revisions of `session-services.js`.
- **Positional mapping retired**: `r[9]`/`r[11]`/`r[13]` indexing against a hand-written
  SELECT is what caused the 0.13.1 `serde_json` `preserve_order` regressions. Rows are now
  mapped by column name, making that bug class unrepresentable.

Also: exam-qbank no longer hardcodes difficulty 3, the decorative `schema.columns` config that no
question-bank adapter ever read is gone, and `getReferences` is shared instead of
qbank-only. qbank is byte-identical across the whole behavioural snapshot; study-qbank and
exam-qbank differ only in `answerPercent` and added metadata keys.

Superseded the "keep three classes, share a base" shape recorded in
`docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` §2.4 — see §2.5 (schema contract) and §2.6
(platform-as-data) for the shape that shipped.

---

## P2 — Real defects, no decision needed

### DONE — the platform detectors agree (one canonical resolver)

The drug-reference half of this is **fixed** (`6b06184`). The rest is not. Substring matchers that
each decide "what platform is this resource" independently:

| name contains | `registerLocalDatabase` `settings-config.js:245` | `platformFromId` `unified-resource-manager.js:213` | filter chips `qbank.js:407` | icon `DatabaseReaderAdapter.js:502` |
|---|---|---|---|---|
| `article-parts` | `article-parts` | **`other`** — no branch | **`other`** — no branch | `article-parts` |
| `drug-reference` | `drug-reference` ✅ fixed | `drug-reference` | — | `drug-reference` |
| `usmlerx` | **`qbank`** — no branch | `usmlerx` | `usmlerx` | — |
| `exam-qbank` | `exam-qbank` | `exam-qbank` | `exam-qbank` | — |
| unrecognised | `qbank` (intentional) | `other` | `other` | `other` |

Two live consequences:
- An imported **article-parts** folder is recorded as `platform: "other"` by the resource
  manager while the registry calls it `article-parts` — two components disagreeing about the
  same folder. This is the same metadata/selection mismatch shape that caused 0.13.1.
- An imported folder whose name contains `usmlerx` is tagged `qbank` by the registry and
  `usmlerx` by the resource manager.

**Fixed (2026-10-20).** `platform-keys.js` now owns `platformFromName(name, type)`
and `dbTypeFromName(name)`, and every detector delegates to it: the registry
(`settings-config.js`), the resource manager (`unified-resource-manager.js`), the
dev-server catalog scanner (`vite.config.js`) and the library-entry builder
(`DatabaseReaderAdapter.js`). The default depends on the **type**, which is what
makes the two defaults compatible: an unrecognised **library** stays "other" (the
"qbank" default is simply not valid for libraries — that is what bit drug-reference), an
unrecognised **question bank** is "qbank" (passmedicine/boardvitals are
qbank-schema). An imported article-parts folder is now "article-parts" everywhere, and an
imported folder whose name contains `usmlerx` is now "qbank" everywhere.

The legacy `usmlerx` platform string was not a `PLATFORM` value and had no adapter
row; that bank ships a qbank-schema database, so it now resolves to "qbank" — the
adapter it always read through.

### DONE — progress is stored one row per question

The second half of the progress storage split. Per bank was not enough: the
real data is very skewed - `qbank-step2-2025` holds 1148 questions and
369 KB of the 393 KB blob, the other eight banks 1 KB to 18 KB. So an
answer in the main bank still rewrote 369 KB and re-serialized it (10 ms of
main-thread JSON.stringify).

The layout is now:

```
<scoped key>_<bankId>          -> the bank meta (aggregates, subjects, systems)
<scoped key>_<bankId>__<qid>  -> one question
```

An answer in the main bank writes **1169 bytes** instead of 393 KB - 336x
less - and the biggest row is 673 bytes instead of 369 KB. The total on
disk is unchanged (the same bytes, split across more rows).

The legacy single-blob row is still read and migrated into the row layout.
It wins for the bank it covers (it is a full snapshot - that is what an
import writes) but the rows keep whatever the blob does not have, so
nothing is lost.



### DONE — the article-parts table of contents is complete, paged and searchable

The article-parts library holds **197 192** table-of-contents rows. The root query
was `WHERE parentId = 0 ORDER BY id LIMIT 200` — it returned the 200 roots
with the *smallest ids*, and the root ids are spread over 1..193 385, so the
app showed **2 of the 28 categories** ("What's New", "Patient Education") and
198 articles out of 20 648. **20 476 top-level entries were invisible.**

A second, independent truncation: `getTOCChildren` had the same limit and
**304 nodes hold more than 200 children** (the widest is 473). Across all of
them **46 223 entries were hidden**.

The children limit was pointless — a level is at most a few hundred rows. The
root is the only fat level, and it is now split:

- **the categories** (a row without a document: `docId` is null or 0) are
  always returned in full — they are the navigation. The `leaf` column
  cannot be used for this: the libraries derived from study-qbank and qbank
  banks mark their categories as `leaf=1`.
- **the articles** are paged with a **keyset cursor** over the id
  (`id > ?`, an index seek — 0 ms measured; the OFFSET form is 2-3 ms and
  grows). The TOC screen gets a "Load more articles" button.

**The search is now real.** It was `WHERE name LIKE ? ORDER BY id LIMIT 200`
— cut at 200 matches in id order, so it could not reach most of the library,
and the client-side filter could only see the 200 loaded rows. The name is
now searched through the FTS index in Rust (`toc_fts` over `TOC(name)` — the
definition already existed in `ensure_fts` and was never built) and ranked
by bm25:

| | before | after |
|---|---|---|
| build the index | — | **391 ms** (once) |
| search | 3 ms, cut at 200 by id | **0-3 ms, every entry, bm25 ranked** |

The TOC browser already called `searchTOC` for its debounced search box, so
it picks the new search up without a UI change.

**Three bugs found in the field right after this landed** (all in the screen,
not the adapter):

0. **The vendor's `jsx` is React 18.3's AUTOMATIC runtime.** Two traps, and
   the classic React API does not exist here:
   - `jsx(type, null, child)` **throws** - the automatic `jsx` reads
     `config.key` without a null guard.
   - `jsx(type, props, X)` puts **X in the key**, never in the children.
     Children passed as the third argument are **silently lost**.

   A fragment rendered as `jsx(Fragment, {}, items)` therefore renders an
   EMPTY fragment: the whole list disappeared and only its sibling - the
   "Load more" button - stayed visible. The house style is: children always
   in `props.children`, the third argument is the key.



1. The adapter returns `{ nodes, nextCursor }`; the screen read
   `t.entries` / `t.cursor`, so every level came back `undefined` and the
   screen showed "No topics found" for every library. The shape is now
   uniform — `{ nodes, nextCursor }` — and pinned by a test.
2. The vendor's `jsx` is React's **classic** `createElement`, which reads
   `config.key` without a null guard, so `jsx(type, null, child)` throws
   *"null is not an object (evaluating 't.key')"*. The bug was masked by
   bug 1 (the list never rendered); it surfaced as soon as a search made
   the list non-empty. A test now pins that no module passes null props.

**46 223 hidden entries recovered, and the long tail is now reachable** —
by paging and by search instead of by a truncated first page.

### DONE — the Anki `.apkg` export no longer needs sql.js (the last wasm payload)

The export built the Anki collection with the sql.js WASM SQLite build and
zipped it with JSZip: 643 KB of wasm plus ~127 KB of JS for one feature. The
collection is now built in Rust — `src-tauri/src/anki.rs` writes the Anki
schema with rusqlite and packages it with the `zip` crate — and the renderer
only calls the new `export_anki` command.

`sql.js` and `jszip` are out of `package.json`, `public/sql-wasm/` is
deleted, and the vendor facade is 127 KB smaller. **Native builds ship no
wasm**; the web/PWA build now ships a separate Rust + `sqlite-wasm` payload
under `public/wasm/` (see the 2026-12-03 PWA plan).

The Anki specifics had to be reproduced exactly, so they are pinned by
tests: the note checksum (a Java-style 31 bit hash over the field with the
HTML removed) matches the renderer's old implementation value for value, and
the fields are still separated by U+001F.

**Trade-off:** the export still needs the Tauri SQLite backend. The web/PWA
build can now open content databases through the WASM worker (`dbInvoke`
fallback, `opfs-sahpool` + IndexedDB fallback), but `export_anki` has no web
route yet (plan Phase 4).

**Save path fixed 2026-10-26.** The deck reached the renderer as a blob and
the save was an `<a download>` click — a silent no-op on WebKitGTK (see the
backup-export note in §P2c item 7), so "Exported to Anki (.apkg)" could appear
with no file on disk. `export_anki` already returns the deck base64, so the
save now goes native save dialog → `write_base64_file` (Rust) through
`runtime.saveBase64File`; a cancelled dialog returns `false`, the caller skips
the success toast, and the blob anchor stays as the web/PWA fallback. Pinned by
`tests/electron/anki-export.test.cjs` (capability branch, the three returning
call sites, cancel toast) and `src-tauri/tests/commands.rs` (byte-exact decode
+ write, a corrupt payload writes nothing).

**The AI walkthrough PDF had the same dead path (fixed 2026-10-26).** The
"Export PDF" button on the AI overview ended in `a.save()` — jsPDF → FileSaver
→ blob `<a download>` — so on desktop it reported "PDF exported successfully"
and wrote nothing; the Android branch above it called
`window.Capacitor.Plugins.MingMingExport`, dead since Capacitor was removed.
It now renders the PDF to base64 and routes exactly like the Anki deck:
Android `saveToDownloads`, desktop save dialog + `write_base64_file` (PDF
filter), blob anchor only for web/PWA. A cancelled dialog returns `false`,
which skips the success toast. Pinned by
`tests/electron/qbank-pdf-export.test.cjs`.

### DONE — library search works on every library kind

The renderer hardcoded `WHERE <content> MATCH ?` against the table named by
the schema. `MATCH` is only valid on an FTS virtual table, so:

| library | `Search` table | before |
|---|---|---|
| `qbank-library` | FTS4 virtual table | worked |
| `article-parts` | plain table | **`unable to use function MATCH in the requested context`** |
| study-qbank-derived library | none | **`no such table: Search`** |

Both failures were swallowed by the adapter and surfaced as an empty result
list, so library search silently returned nothing for two of the three
installed libraries.

The strategy now lives in Rust (`db_search`): a shipped FTS `Search` table
is matched, a plain `Search` table is searched with `LIKE` (no index build
in a 3 GB database), and a library with no `Search` table at all is searched
through the FTS index over `Docs` that `ensure_fts` builds. The query is
quoted, so a stray quote or dash in the search box cannot fail the query.

Verified by `src-tauri/tests/search.rs` against the installed libraries: all
three kinds return rows, a question bank returns its questions, and a
search term with FTS syntax characters does not fail the search.

### RECONSIDERED — the Rust image disk cache is not worth it

The original plan was "content image cache -> Rust disk LRU: the renderer
drops the blob juggling". That premise is gone: the renderer no longer does
blob juggling over IPC - it fetches the file through the `mingming-local://`
scheme and the bytes never become a base64 string.

What a Rust disk cache would still add:

- **Cross-session reuse.** The custom scheme is not in the browser's HTTP
  cache, so the file is re-read from the media folder on every launch. The
  OS page cache absorbs most of that.
- **Bounded renderer memory.** `ImageCacheService` keeps up to 1000 blob
  URLs in the renderer (72 min TTL). A disk cache does not help this: the
  bytes still have to reach the renderer to be decoded.

The cost is real: ~1 GB of media duplicated on disk (the media folders hold
294 MB + 80 MB + 31 MB + 586 MB here) plus cache invalidation.

**The cheaper version of the same win is renderer-side**: point `img.src`
straight at the scheme URL and skip the Blob + object URL entirely. The
renderer then holds no image bytes at all, and the browser does the
decoding. The trade-off is a re-read per render, because the custom scheme
is not HTTP-cached. That is a perf trade-off, not a port - it needs a
measurement on a real device before anything is written.



### DONE — a local image resolves in one request, and the media panel reuses it

Found 2026-10-20 (the study-qbank-derived library showed three 404s per image and the
right-hand media panel stayed empty).

The interceptor ignored the media folder the `src` already names
("Images/big_x.jpg") and re-derived it by walking a list of folder variants
("media", "media-E", "media-e", "Images", ...). Every variant before the
right one was a request for a file that does not exist - that is where the
404s came from - and the walk cost a round trip per thumbnail. The path the
src names is now tried first; the variant walk stays as the fallback for a
path without a folder.

The media panel re-resolved every image of the article from scratch, on top
of the ones the article body had already made. It now uses the same image
cache the interceptor fills, so the panel is instant for the images the
body has loaded.



Found 2026-10-20 while auditing the image path. On Tauri the renderer read
every candidate media path with `read_local_db_file`: Rust read the file,
base64-encoded it, shipped it over IPC, and JS rebuilt the bytes with a
per-character loop. A single image could cost up to 22 such round trips
(11 media folder variants x 2 file name variants) before it found the right
one, and every hit paid a base64 copy of the whole file.

The `mingming-local://` custom scheme serves the same files natively and the
article reader already used it, so the media loader now goes through the
same path. The base64 read stays only as the fallback for a runtime where
the scheme is not available at all.

The same audit found a **Windows-only bug**: the fetch interceptor rewrote
`mingming-local://` to `http://mingming-local.localhost/` only for a URL the
caller passed in — the candidates it built itself went into `fetch()`
unrewritten, and WebView2 cannot fetch a custom scheme. The rewrite is now
applied to those candidates too.

### DONE (2026-10-20) — search stays inside one bank, and the bank can now search itself

Decision: **no cross-bank search.** The ask was a *fast search within a
bank*. Cross-bank search is not planned and not on the list.

The index was already there and completely unused. Every shipped question
bank carries an FTS4 table
`Search USING fts4(text, content, type, typeText, contentId, tokenize=porter)`
with `type` 0=Title, 1=Question, 2=Explanation, 3=Answer and `contentId` =
`Questions.id` (qbank-step2-2025: 34 247 rows over 4 089 questions). The
join `Search.contentId = Questions.id` works, so the search needs no index
build at all.

**Shipped:**

- **`search` is a capability of both families** (`platform-keys.js`
  FAMILY_BY_METHOD). A library searches its documents; a question bank
  searches its questions.
- **`QuestionBankAdapter.search`** (`session-services.js`) calls the new
  `db_search_questions` command and returns `{ id, title, snippet,
  type: "question" }` rows, plus the total match count and the id of every
  match.
- **The "Filter Questions" screen of a bank now searches the whole bank**
  (`qbank.js`). The screen already had a "Search questions..." field, but it
  filtered the 500 questions the screen had loaded, in the browser, over the
  question text alone - so 3 589 of qbank-step2-2025's 4 089 questions could
  never be found, and a topic or an explanation never matched. The field now
  goes through the index: it searches the question, the topic AND the
  explanation, across every question in the bank.

**One Rust command was needed after all.** The library search
(`db_search`) returns the Search rows as they are, and a bank stores FOUR
rows per question (title, question, explanation, one per answer choice) -
so the same question came back up to four times and the 200-row page
covered a fraction of the matches. `db_search_questions` groups the rows by
question, reports the real match count, and returns the id of every match.
The strategy (FTS `MATCH`, or `LIKE` on a plain Search table) stays in Rust
for the same reason it does in `db_search`: `MATCH` is invalid on a plain
table.

Measured on qbank-step2-2025: the FTS filter answers in **3-6 ms** where
the `LIKE` scan it could replace takes **327 ms**.

What is still open: the `contentSearch` pool filter (`session-services.js`)
still does `LIKE` on `q.question`/`q.explanation`. Nothing reaches it - the
search field goes through the index instead - so it is unreachable, but it
is the one remaining full scan of the question text. It is the same filter
the "Filter Questions" screen would use if it were wired to the pool rather
than to the index.

### DONE — the two uncalled content-DB commands are gone

`db_metadata` and `db_rebuild_fts` were registered but nothing in the
renderer called them. `db_metadata` ran `COUNT(*)` over every table - a full
scan of the whole database - so it was a landmine if it were ever wired up by
accident. `db_rebuild_fts` was redundant with the search path (`ensure_fts`
runs when a library is searched).

**Removed (2026-10-20).** `ensure_fts` / `ensure_fts_table` stay - the search
path uses them.

---

## P2b — Scheduled for v0.13.3

### DONE, in v0.13.3 — remove the AI quiz generator

Decided 2026-10-18. **AI chat, AI walkthroughs and AI flashcards (library articles) are
untouched** — only the quiz generator goes.

It was removed because it was **unreachable**. Investigation found the entire chain intact
— `generateQuestions()`, the full generator UI, the `aiQuiz` play mode, the session store,
backup export/import — with exactly one missing link: the home screen accepted an
`onOpenAIQuestions` handler and never called it, and the card that would have rendered it
had zero references. Nothing in any release ever opened it.

Removed: `generateQuestions` / `callModelForQuestions` / `parseQuestionsResponse`, the exam
subject + topic tables with them, the generator UI, both router branches, the AI session
store (`QbankMetadataCache`), its `MM_ai_questions_sessions` storage key and backup field,
and the orphaned card. Net **-82 KB** across four modules.

### ⚠ Lesson recorded because it nearly shipped broken

The full gate — syntax, export contracts, import contracts, mapDeps, Tauri tripwires, unit
tests — passed **green** while the app crashed on the question-bank screen with
`ReferenceError: Fs is not defined`. The removal had taken the bank-icon map with it,
because `Fs` was a third declarator inside the same `const` statement as the deleted
session store, and my span-detection missed it. Static checks cannot see this class of bug.

Two rules follow, both worth enforcing on any future bulk deletion:

1. **Never delete a whole `const a = ..., b = ...` statement without listing every
   declarator.** Check each name still has a definition, or the module throws at first use.
2. **Drive the real app after removing shared-scope code.** `node --check` only proves the
   file parses; it cannot prove a name still resolves. The Playwright sweep across
   Libraries / Qbanks / Flashcards / Settings caught it in seconds.

Corollary: a second over-removal (`Fs` extracted without its `const` keyword) also slipped
past `node --check` — ES modules are strict, so the bare assignment threw instead of
creating a global. Two separate failures from one careless span edit.

### ⚠ Second failure, shipped to master and caught by the user

The first fix passed gate and a Playwright sweep, but **launching a question-bank session
still crashed**: `TypeError: Y.map is not a function`.

Cause: when the four AI props came off `ExamSessionScreen`, I searched for the prop
*names* and never for the *locals* they destructured into. Four call sites kept using
`y`, `v`, `j` and `N` after the bindings were gone. Those became free identifiers, and
JavaScript resolves free identifiers against `window` — where any element with a matching
`id`/`name` becomes a global. So `if (y && v)` was truthy and `J(<a DOM node>)` set the
question list to a non-array.

Two rules from this one:

3. **Removing a binding means removing every use of it — search the local, not the key.**
   Minified destructuring means `aiQuestions: y` tells you nothing about the four hundred
   places `y` is read. Count uses of the *identifier*, not the property.
4. **An unbound identifier is not always a loud `ReferenceError`.** In a browser it can
   silently resolve to a DOM node or a library global and produce a wrong-value bug far
   from the edit that caused it. Treat "this name should no longer exist here" as an
   invariant worth asserting.

The Playwright sweep passed here because it never opens a session — screens needing the
Tauri DB bridge are outside its reach. Sweep coverage is not the same as behavioural
coverage, and the user opening a real session is what caught this.

Guarded now by `tests/electron/ai-quiz-generator-removed.test.cjs`, which pins both
directions: the generator stays gone, and AI chat / walkthroughs / flashcards survive.
Its setter guard was verified to genuinely fail when the four call sites are put back.

Verified fixed by the user across multiple banks, 2026-10-18.

## P2c — Shipped in v0.13.6: more work to move to Rust

A code-wide scan of the renderer (2026-10-20) for the work that is still
done in JavaScript but does not belong there. The scale numbers are measured
against the databases in `~/.local/share/MingMing/local-databases/`.

**Shipped 2026-10-22**: all of Tier 1, both items of Tier 2, and the three
cheap wins below — each item its own commit (1: `qbank_questions` +
`qbank_question_meta`, 2: the three aggregate commands, 6: native dialog +
from-path import, 3/4: `ud_get_all parse` + `exportProgressParsed`, 5: raw
bytes over `tauri::ipc::Response`, 7: `ud_backup_import` with fixture-locked
merge semantics, 8: one flashcard progress row per card, 9: memoized
classifiers, 10: `save_pasted_image`, cheap wins: compact exports + length
probe + dead IndexedDB variant). Everything below is a description of the
work AS IT WAS SCHEDULED, not of how the shipped code reads.

**Follow-ups shipped 2026-10-26** (one commit each): **session answers are one
row per answer** — `qbankSessionService.js` keys them
`qbank_answers_cache_{uid}_{sid}__{qid}`, the legacy `{sessionId: [answer…]}`
blob is lifted into rows on first read and dropped, per-session reads go
through the Rust-parsed snapshot (`c55557f`); **backup export reads the parsed
boot snapshots** — repository `snapshotAllParsed` +
`dataExportService.snapshotParsedRows` serve the five export getters, the old
per-row parse stays only as the web/PWA fallback, export/import shapes
untouched (`5d8b8b5`); **item 3 closed for good** — the `exportProgress()`
JSON-text wrapper had no consumer left and is deleted, the test moved to
`exportProgressParsed()` (`1be6ac4`); **item 5's JS leftover** — the four
inline `atob` + `charCodeAt` loops in `imageInterceptor.js` (Capacitor /
Tauri-Android fallbacks) collapsed into `base64StringToBytes` (`a6db428`).

### Tier 1 — big, and the Rust side is mostly there

1. **The question fetch ships every row's HTML, then rewrites it in JS.**
   `session-services.js:470` — `getQuestions` has `LIMIT 5000`; each row's
   `question` **and** `explanation` HTML crosses the IPC boundary, and
   `rewriteMediaSrc` (`:297`) then runs a regex over both strings per row.
   For qbank-step2-2025 (4 089 questions) that is tens of MB of JSON plus
   tens of MB of regex scanning, and it runs unfiltered from
   `crossBankAnalysisService.js:545`, `qbank.js:3730/5663/10730/15695`.
   → Do the `src=` rewrite in Rust at query time (`regex` crate), or add a
   `qbank_question_meta` command returning only `id / difficulty /
   discipline / system`, which is all the analytics consume.

   **DONE 2026-10-26 — answer choices are batched too.** The preview and
   session-record builds fired `getAnswerChoices` once per question — two
   IPC round trips each, so a 100-question export paid ~200. The new
   `qbank_answer_choices` command answers the whole id list in two queries
   (question stats + answers), groups by question in Rust, and keeps the JS
   `getAnswerChoices` parity rules: local text is entity-decoded only,
   non-local is rewritten into `mediaDirFor(config,false) || "media"`
   (`media-e` for study-qbank), and the percentage math is the same
   percentage-sum / remaining-share fallback. The renderer entry is
   `unifiedDatabaseService.getAnswerChoicesBatch` (settings-config.js) →
   `QuestionBankAdapter.getAnswerChoicesBatch`, which falls back to the
   per-question read when a runtime's adapter predates it.
   `tests/electron/registry-facade.test.cjs` imports the real registry and
   fails if a method `qbank.js` calls on the facade is missing — the
   2026-10-26 session-create crash was exactly that (`ft.getAnswerChoicesBatch
   is not a function`: the method had been added to the adapter only).
2. **Aggregates computed in the renderer because SQL was skipped.**
   `getSystems` (`:489`) ships `SELECT sysId FROM Questions` (4 089 rows) to
   compute distinct values; `getQuestionCountsByCategory` (`:646`) ships
   `SELECT subId, sysId FROM Questions` and loops. → `SELECT DISTINCT
   sysId`, `GROUP BY subId`, `COUNT(*)` — one-liners returning ~140 rows.

   Follow-up shipped in v0.13.7 (2026-10-23): the per-question names in these
   three commands were resolved with a CSV first-id **JOIN** whose ON clause is
   an expression over the question row (`CAST(sys.id AS TEXT) = CASE … INSTR …`).
   SQLite cannot index that, so it rescanned `Systems` once per question — cost
   questions × systems: emedici 4 899 × 3 685 = **11.6 s** per call in
   `qbank_category_map` and `qbank_question_meta`, both awaited by the bank
   screen before it stops loading. Restored the JS algorithm (two flat reads +
   hash maps, `name_maps`) and dropped the joins from `qbank_questions` too,
   where they ran before the `LIMIT`. Measured on emedici: category map
   11 580 → 212 ms, question meta 11 630 → 121 ms, 500-question page
   1 141 → 42 ms. **Never join on a computed expression in these reads** — the
   CSV columns are per-row values, so resolve them in Rust.
3. **The progress store does a stringify → parse round trip for nothing.**
   `exportProgress()` (`settings-config.js:951`) stringifies the **entire**
   progress store (every bank, every question, every `answerHistory`), and
   both consumers immediately `JSON.parse` it — `qbank.js:5607` and
   `crossBankAnalysisService.js:487`, each called twice per analytics mount
   and twice per session end. → a Rust command that returns the parsed
   value, or a summary with only the fields the analytics read.
4. **Per-question progress rows are re-parsed in the renderer on every
   load.** `loadStorage` (`settings-config.js:651-664`) does `JSON.parse` on
   **every** row — one row per answered question, so ~4 089 parses for a
   fully-answered bank, on every cache miss. → make `ud_get_all` return
   `serde_json::Value` instead of text.
5. **Media bytes travel as base64 text, then are decoded byte-by-byte in
   JS.** `commands.rs:163` `read_local_db_file` and `:365` `read_file`
   base64 the whole file; `read_bundled_file` (`:220`) puts a `Vec<u8>`
   straight into `json!` — serde renders that as a **JSON array of
   integers, ~4x the file size as text**. The renderer then does `atob` +
   a per-character `charCodeAt` loop (`imageInterceptor.js:55-58`). The
   media folder is 586 MB in one bank; `50134.mp4` alone is 20 MB. →
   return raw bytes via `tauri::ipc::Response::new(Vec<u8>)`, or hand back
   a `mingming-local://` URL (the scheme already streams files natively).
6. **ZIP import base64s the whole archive in the renderer.**
   `unified-resource-manager.js:1410-1417` — 10 MB chunks →
   `String.fromCharCode.apply` → `btoa` → `invoke('write_zip_chunk')` →
   Rust base64-decodes it again (`commands.rs:184-199`). A 652 MB bank
   becomes ~870 MB of base64 text generated in JS and decoded in Rust.
   `import_database_zip_from_path` (`commands.rs:514`) already takes a
   **path** — the only missing piece is a native file picker.

   Android follow-up (2026-10-23): the native dialog returns a `content://`
   URI there, not a path — the Kotlin `FileSystemBridge` now resolves it
   once (`copyUriToTemp` → app-cache file → real path into the Rust
   command, `deleteTempFile` on the way out). The 0.13.5 Android flow
   never hit this: without the dialog plugin it went through the
   `<input type="file">` chunked path.
7. **Backup export/import is a whole-store JSON build in the renderer.**
   `ui-components.js:419-508` builds one giant object from every group and
   `JSON.stringify(e, null, 2)`s it; the import (`:509-616`) does
   `text()` → `JSON.parse` → a per-key deep merge that re-serializes every
   array member. With one row per answered question that is thousands of
   `setItem` calls. → `serde_json` in Rust, batched through the existing
   `ud_put_many`.

   **DONE 2026-10-26.** Both halves are in `src-tauri/src/backup.rs`.
   `ud_backup_export` reads the six migrated groups once, fills every
   store-backed category with the same rules the getters used, and returns the
   whole document as **text** — the renderer no longer materializes or
   stringifies a multi-MB object tree. `ud_backup_import_json` parses the
   document, ports `rescopeUserKey` + the `planImport` routing, and merges
   every migrated-group key in ONE transaction. The renderer keeps only what
   SQLite cannot hold: raw-localStorage keys travel out as `extras` and come
   back as `local` / `rawLocal` writes. The document shape is unchanged and
   the JS path survives as the web/PWA fallback. Round trip proven in
   `src-tauri/tests/backup.rs` (export → import into an empty store → export
   reproduces the same document); `tests/electron/backup-parity.test.cjs`
   fails the gate if the Rust group / rescope / category lists drift from the
   renderer's. Details in `docs/USER_DATA_STORAGE.md` §4.

   **Follow-up DONE 2026-10-26 — the export actually reaches the disk now.**
   Exporting on desktop logged `saveToDownloads not available` and wrote
   nothing: `downloadExport` tested `rt.saveToDownloads`, which exists on every
   platform (it throws when the Android bridge is absent), and then fell
   through to a blob `<a download>` — a silent no-op on WebKitGTK, because
   vendored wry registers a download handler only when a
   `download_started_handler` is set and the app sets none. The runtime now
   exposes capabilities (`hasDownloadsBridge`, `hasSaveDialog`) instead of
   method presence; desktop saves through the native `dialog.save` + the new
   `write_text_file` Rust command, and a cancelled dialog writes nothing and
   stays put. The blob anchor survives only as the web/PWA fallback.
   `tests/electron/export-save-path.test.cjs` drives the runtime with
   `__TAURI__` stubs and pins the branch order; `src-tauri/tests/commands.rs`
   covers exact UTF-8 bytes, parent-dir creation and the unwritable-path error.

   **Follow-up DONE 2026-10-26 — a restored backup keeps its session history.**
   `rescopeUserKey` ran the UUID rule *before* the known prefixes, but the
   per-session keys embed a session UUID after the user id
   (`qbank_answers_cache_<uid>_<sessionUuid>__<questionId>`,
   `qbank_session_qorder_<uid>_<sessionUuid>`,
   `qbank_session_time_<uid>_<sessionUuid>`). Every session collapsed onto
   `<uid>_<uid>` on import, so the rows landed under keys no per-session prefix
   scan reads — a resumed session showed 0 attempted and no right/wrong
   history. The prefixes now run first, in the renderer and in Rust (one rule,
   `tests/electron/backup-parity.test.cjs` compiles the real `rescopeUserKey`
   and pins the session-id cases; `src-tauri/tests/backup.rs` mirrors them).
   The import also **repairs** rows an earlier build had already collapsed: an
   answer row still carries `session_id`, so `recover_collapsed_answer_key`
   puts it back under its real key — written *only if that key is absent*
   (`backup_import_rows_missing`), so an import can fill a hole but never
   overwrite live history. Proven end to end on a user-supplied backup:
   218 session-keyed answer rows restored, zero collapsed duplicates written.
8. **The flashcard progress blob is re-parsed and re-stringified per card
   review.** `flashcardProgressService.js:179-194` — read the whole map,
   parse, set one key, stringify the whole map back. The demo bank has
   2 685 questions / 5 370 answers, so a 100-card session is tens of MB of
   JSON churn. → one row per card in the user-data SQLite, the same
   pattern the question progress now uses.

### Tier 2 — real but narrower

9. **Keyword classification: ~450 substring scans per question, in JS.**
   `crossBankAnalysisService.js:128` — `SYSTEM_KEYWORDS_STEP2` is 23
   categories / ~301 keywords, plus ~144 discipline keywords.
   `distributeQuestionsBySystem` runs it over the whole pool (4 089
   questions) → **~1.8 M substring scans per session setup**. The tables
   are static, so in Rust this collapses to one `HashMap` lookup per
   *distinct* system value (138 distinct in qbank-step2-2025 vs 4 089
   questions).
   **Parked 2026-10-26:** the analysis feature is unreachable from the UI —
   scheduled with the `TextbookAdapter` pass in §P4, see
   `docs/CROSSBANK_ANALYSIS_RUST.md`.
10. **Pasted images are inlined as data URLs into stored HTML.**
    `DatabaseReaderAdapter.js:1454/1466/3199` — `FileReader.readAsDataURL`
    → ~1.37x the file size as a base64 string inside the note/flashcard
    HTML → persisted as a TEXT row. A 4 MB photo → a >5 MB row, against
    the 5 MiB WebKit quota that `helpers.js:60-89` already has a
    "Progress is not being saved" banner for. → decode/downscale/re-encode
    in Rust (`image` crate), store the path.

    **DONE 2026-10-24 (`8b13f55`).** `resolveImageInsertSrc()` now calls
    `save_pasted_image`: Rust decodes, downscales the long edge to 1600 px
    only when the re-encode is smaller, writes
    `local-databases/attachments/pasted-*.{jpg,png}`, and the HTML stores a
    `mingming-local://attachments/...` URL. The FileReader data-URL path
    stays only for the web/PWA build. See `docs/PASTED_IMAGES_DEFERRED.md`.

### Cheap wins — no Rust needed (also scheduled for v0.13.6)

- `qbank.js:811` — `getStorageStats` does `JSON.stringify` then
  `new Blob([r]).size` just to measure bytes; `r.length` is free.
- `qbank.js:791` / `settings-config.js:951` — `JSON.stringify(x, null, 2)`
  on export adds ~40% bytes for nothing.
- `unified-resource-manager.js:740-755`, `settings-config.js:1760-1786` —
  per-file IndexedDB `put`/`delete` loops: N requests in one transaction,
  where a single bulk write would do.

---

## P2d — Post-0.13.6 (added 2026-10-23): retire legacy Supabase naming

Pulled forward from the P3 v0.14 item — the naming is misleading today and
the module name points at a backend (Supabase) the app deleted outright.
Two separate commits, one concern each. Each CHANGELOG entry lands with
its own commit.

### DONE — retire legacy Supabase service module (name and dead code)

Shipped as `qbankSessionService.js` (`QbankSessionService` / singleton
`qbankSessionService`). Deltas found at implementation time, all verified
observable-identical:

- The **Supabase-era no-ops** died with the module instead of relocating:
  `saveEpcSnapshot`, `getEpcHistory`, `getThirtyDayEpcChange` (and the
  frozen legacy namespace shim, zero consumers).
  `qbank.js`'s `Promise.all([getEpcHistory, getThirtyDayEpcChange, …])`
  collapsed to the constants they always returned.
- **`ut.mergeSupabaseProgress` did not exist** on
  `questionBankProgressService` — all three call sites were forever
  `TypeError`-and-swallow. The entire remote-merge branches died: the
  `MM_sync_enabled` branch (first call `It.getProgressFresh` was equally
  absent → outer catch re-applied local progress ≡ block never ran), the
  empty-local fallback branch (`getProgressFallbackForEmptyLocal` absent →
  inner `catch {}`), and the `syncToSupabase` / `forceFetchFromSupabase`
  callbacks (destructured aliases `Be`/`Re` shadowed by vendor imports;
  never referenced in component scope — top-level `Be`/`Re` uses are
  `c5`/`c6`).
- **`supabaseSessionId`** (appearance-switch transient cache, 30 s TTL by
  `savedAt`) renamed to `sessionId`; the old-binary fallback read would be
  unreachable across an upgrade (TTL kills stale blobs) so no dual-read
  shim was kept.
- `grep -ri supabase public/assets` is now zero. mapDeps catalogs, header
  comment chains, log strings and `docs/MINIFIED_NAMES.md` updated; test
  anchor moved to the new module.
- Verification ran: `npm run gate` green (checks + `node --check` — the
  method inventories of old and new module compared equal apart from the
  deleted no-op functions). Real-app drive still needed by the user:
  session save/resume, Reset Progress, analytics EPC numbers, backup
  export/import round trip.

The 727-line module is **not** a Supabase service any more — the sync
modules were deleted in the dead-code removal pass and what survived is
local-only. What is actually in there, and where it goes:

- **Local session management** (the bulk of the module): exam state,
  session question order, pending answers, session caches, scoped-key
  migration, `clearAllLocalData` (the Reset Progress flow) — persisted
  through `localStorage`/`userDataRepository` under qbank storage keys.
  Consumed by `qbank.js` as the singleton (`qbank.js:50`) and lazily by
  the reset flow (`ui-components.js:1520`). → move to a correctly named
  module (closest fit: a new `qbankSessionService.js`; final name decided
  at implementation time by what the moved surface ends up being).
- **EPC + exam-scope helpers**: `parseExamScope`, `getEpcHistory`,
  `getThirtyDayEpcChange` — imported by `qbank.js` and
  `crossBankAnalysisService.js` (`crossBankAnalysisService.js:18` even
  documents the dependency). → move to their real consumers
  (`crossBankAnalysisService.js` / `qbank.js`), not a new service.
- **Supabase-era no-ops**: `saveEpcSnapshot`, `getLatestEpc`,
  `getThirtyDayEpcChange`'s computation half ("No-op — … was
  Supabase-only" at `:59`, `:63`, `:88`) — verify zero real behaviour
  behind each stub, then delete rather than relocate.
- Then: delete the module, and `grep -ri supabase public/assets` must
  return nothing; update the `__vite__mapDeps` catalogs, the header
  comment chains, `docs/ARCHITECTURE.md`-adjacent notes, and
  `docs/MINIFIED_NAMES.md`.

Verify per the usual battery: gate + `check-exports`, then drive the app —
banks load, a session saves and resumes (the risky part: session question
order and pending answers), analytics numbers identical, backup
export/import round trip.

## P3 — DONE (v0.14.12, shipped 2026-11-27)

### DONE — retired legacy qbank key compat + migration mechanism

Legacy `qbank`/progress key migration gate, dual-scan/normalize, legacy backup
field acceptance, and legacy rescope/prefix branches removed. Canonical `qbank_*`
keys and current backup fields are the only supported forms.

## P4 — Low value, cosmetic

### TODO — `ExamSessionScreen` naming + dead `mode` prop

The name is defensible, not a bug: routing picks the session screen by the bank's
resolved appearance (study → `StudySessionScreen`, exam → `ExamSessionScreen`,
else `MingmingSessionScreen`), and banks that open in the exam skin land in
`ExamSessionScreen`.
Its internal hook is `componentName: "ExamQuizInterface"` — screen and hook already
share the exam token.

The real smell is the `mode` prop: **every call site passes a hardcoded literal**
(`mode: "exam"` at `qbank.js:19188`, `mode: "study"` at `:19245`), yet **10 sites** in the
component gate behaviour on it (`"exam" !== o` → results, inline explanation, AI panel).
Dead generality.

### TODO — revive cross-bank analysis — scheduled TOGETHER WITH the `TextbookAdapter` pass

Added 2026-10-26: **cross-bank analysis is not reachable from the UI as of
now** — no route or screen renders it; `qbank.js:62` only imports its helper
functions (EPC math, classifiers, pool builders) and
`qbankSessionService.js:291` lazily pulls `triggerEPCRecalculation`.

Both this and the `TextbookAdapter` pass (DECIDE item above) are
"make the feature reachable first, optimize second" work, so they are
scheduled as one future pass:

1. decide how (or whether) cross-bank analysis re-enters the UI,
2. wire a textbook name-detection branch (option c/b in the DECIDE
   item), then
3. only after that do the Rust port of the classifier
   (`docs/CROSSBANK_ANALYSIS_RUST.md`, §P2c item 9: ~1.8 M substring scans
   per session setup → one HashMap lookup per distinct system value) —
   porting keyword tables for a screen nobody can open would be premature.

### TODO — `TextbookAdapter` orphan methods
Covered by the DECIDE item above; the implementation pass itself is
scheduled with cross-bank analysis (above).

---

## Known Non-Issues — do NOT "fix" these

Judgement calls already made. Re-litigating them costs a session.

| Thing | Why it looks wrong | Why it is correct |
|---|---|---|
| `TextbookAdapter` existing at all | ~9 methods, 4 never called, adapter unreachable | retained deliberately for a future implementation pass |
| `platform` defaulting to `qbank` | looks like a wrong guess | intentional for question banks (other qbank-schema banks use it too). Only invalid for libraries — see P2. |
| clinical-workflow having no registry adapter | looks like an oversight | it is not a generic library schema (no TOC/Docs); its two SQLite DBs and folder assets are served by the dedicated workflow in `ClinicalWorkflow.js` (see `docs/SUPPORTED_FORMATS.md`) |
| Flashcards bypassing the registry | looks like an inconsistency | a separate capability with its own adapter, not a content-DB kind |
| `adapterKeyFor` checking drug-reference/textbook **before** library type | looks reorderable | deliberate — otherwise a drug-reference/textbook library resolves to the generic article reader (exactly the bug fixed in `6b06184`) |
| Backup exports `aiWalkthroughs` / `aiChatHistory` but the import never restores them | looks like a lost category | `geminiService.js` deletes `MM_ai_walkthroughs` and `MM_ai_chat_history` at module load — the AI output is session-volatile by design, so restoring those keys would just write data the next boot purges. The keys stay in the document only because the export shape is byte-stable (§P2c item 7 round-trip test). |
| The AI walkthrough PDF can only be exported while the walkthrough is on screen | looks like missing persistence | the walkthrough itself is session-only for the same reason as above; the PDF is the one way to keep it. |
| The session Library button is hidden when the bank's publisher is not linked | looks like the button is broken again | the button is there; the reader opens an empty state with *Open Preferences* instead of guessing a library. The link is a user preference (`MM_qbank_library_map`) because a user may own several libraries or none — see `docs/QBANK_LIBRARY_LINKS.md`. |
| Some library `table N` links open nothing ("Table unavailable") | looks like a broken click handler | the target was never packaged. Bare numeric CMS ids resolve to nothing, and 237 of the ids that *do* match name a keyword span. Strict resolution refuses to guess; ordinal mapping would open a wrong table in 114 docs. See `docs/ARTICLE_TABLE_LINKS.md`. |
| AI API key secure storage (desktop keychain / Android Keystore) | the Gemini key sits in plaintext in `MM_ai_settings` | not planned currently. The key stays local in `MM_ai_settings`; Settings masks it and offers Clear key. Revisit if a keyring/Keystore dependency is adopted. |

---

## Recently Completed

| Commit | What |
|---|---|
| `a914b13` | `qbank-library-map.js` — publisher → reference-library preference (bank identity, stored map, resolution order) |
| `6b06184` | imported drug-reference libraries route to `DrugReferenceAdapter` (was article reader) |
| `87ed340` | deleted 754 KB unreferenced sql.js payload; docs name the *required* wasm file |
| `0216565` | adapter contract split — docs + tests (Phases A–G) |
| `24419ac` … `5ffbfcb` | split: analytics off the registry, family-aware dispatch, shared base methods, 8 methods de-duplicated |
| `c887d65` | canonical `platform-keys.js`, adapter/session audit |
| `dcba7be`, `8907dc4` | fixed the 0.13.1 regressions (adapter order, computed type, runtime init, metadata config) |
| `81a3bc5`, `fbc4482` | removed legacy Rust `native_db_*`; version → 0.13.1 |

---

## How to Verify a Change Here

The repo's source-grep tests are weak by design (`AGENTS.md`). Real evidence means
running code:

1. **Adapter behaviour** — drive the adapters against the installed banks in
   `~/.local/share/MingMing/local-databases/` and assert real numbers (qbank 4089,
  study-qbank 2076, exam-qbank 200). Adapters are importable in Node if you stub `window`,
   `__TAURI__.core.invoke` (route `db_query` to a `node:sqlite` `DatabaseSync`),
   `navigator` and `document`.
   **Gotcha that cost a false alarm twice:** a hand-rolled sqlite stub that ignores
   `params` makes every `WHERE name IN (?)` return nothing — it looks exactly like a
   broken discipline filter. Bind params or use `node:sqlite`.
2. **Registry selection** — needs the real DOM. Run `npx vite --port 5123` and drive it
   with the bundled Playwright, importing `/assets/settings-config.js` in-page; the
   registry is exported as **`unifiedDatabaseService`** (not `databaseRegistry`).
   **Gotcha:** `http_proxy`/`https_proxy` env vars are set and will break localhost —
   use `curl --noproxy '*'`.
3. **Whole app** — `npm run gate`, then `npx tauri build` + boot, then
   `npm run capture-logs` for console/pageerror/network evidence.
