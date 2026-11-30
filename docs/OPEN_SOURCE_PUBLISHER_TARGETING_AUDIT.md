# Open-source readiness: publisher-targeting & non-generalized code audit

**Status:** investigated 2026-11-16 (readonly); **remediated in v0.14.10** (2026-11-18 — see *Remediation outcome*).
**Goal:** make the repo safe to open-source without DMCA/copyright issues from publisher/company-targeting code, while keeping the app able to open any library that matches the defined `.db` schema (libraries/databases are user-supplied, never distributed by the app).

## Scope & ground rules

- **In scope:** runtime/behavioral code, routing heuristics, bundled catalogs, dev/build tooling in-repo, and repo-visible surfaces that explicitly target or privilege specific publishers/products/formats instead of schema/manifest/capability data.
- **Acceptable per product direction (not treated as “targeting code” by itself):**
  - **Adapter names and session-screen/skin names** that denote a style/interface (e.g. `ADAPTER_KEY.*`, `APPEARANCE` `nbme`/`amboss`/`mingming`, `.nbme-*`/`.uworld-*`/`.amboss-*` style classes) — *provided they do not carry publisher-specific behavioral logic beyond presentation/skin selection*.
  - **Publisher names as data** (e.g. manifest `publisher`/attribution supplied by a library, or data in a user DB). Code that *recognizes specific publisher/product names to branch behavior* is in scope.
- **Not a license opinion:** this documents engineering facts/risk areas; legal determination is separate.

## Summary (highest-risk areas)

1. **UpToDate-specific implementation:** dedicated module + pervasive reader branches, domain handling, and repo dev/prep scripts/endpoints.
2. **VisualDx-specific implementation:** bespoke workflow/module and special routing/registration assumptions.
3. **Publisher/product-specific adapters & hardcoded catalogs:** product-named adapters and static `ARTICLE_DATABASES` / `QUESTION_BANK_DATABASES` entries with branded products/authors/IDs/aliases.
4. **Name-sniffing heuristics:** folder/resource-name substring matching and fallback routing that classify/privilege known publishers/products instead of schema/manifest alone.
5. **Format/platform-conditional data handling:** publisher-gated behavior in shared reader and Rust qbank/data paths (e.g. AMBOSS media/`otherMedias`, AccessMedicine image rewrite).
6. **Brand-listed UI/copy and publisher-tied analytics:** explicit brand lists in UI and analytics normalized to known companies/exams.

## Detailed findings

### A. Dedicated publisher/format-specific modules (not schema-generic)

| Area | Evidence (file / symbol / location) | Why not generalized |
|---|---|---|
| UpToDate reader module | `public/assets/uptodate-reader.js` — `isUpToDateConfig`, `prepareUpToDateHtml` (rewrites `javascript:appAction`, strips `headingEndMark`, normalizes bullet glyphs, tags `data-utd-graphic-*`), `collectUtdGraphics`, `isUtdGraphicMediaIdx`, `scrollToUtdGraphicTarget`, `UtdGraphicThumb` (Graphics row/base64). | Encodes UpToDate content format (Graphics table, `appAction` links, heading/bullet conventions). |
| UpToDate integration in generic reader | `public/assets/DatabaseReaderAdapter.js:42` (imports uptodate-reader) and branches around `4738, 5003-5095, 5228, 5789, 6665-6728, 6846-6869, 6974, 7253-7305` — catalog drill/TOC search behavior, sidebar/menu/layout, CSS class `uptodate-article`, graphic loading/gallery via `isUpToDateConfig`/`isUpToDate`. | Reader control flow/layout is special-cased for one product format. |
| UpToDate external-link handling | `public/assets/DatabaseReaderAdapter.js:4838` — `hostname.includes("uptodate.com") && pathname.includes("external-redirect")`. | Publisher-domain-specific URL handling. |
| VisualDx bespoke workflow | `public/assets/VisualDxWorkflow.js` — `VISUALDX_CORE_ID = "visualdx-core"`, custom two-DB registration, local asset loading, focus/body/lesion/differential/detail/search screens (extracted from `ArticleMode.js`). `public/assets/settings-config.js` treats `visualdx` as a special pre-registry data path (no `visualdx` row in `getAdapter` by design). | Entire feature is product-specific, not a general library adapter. |
| Product-named adapters | `LexiDrugsDatabaseAdapter` (library-family; routing in `settings-config.js`/`platform-keys.js`), `AccessMedicineAdapter` (intentionally retained as primitive per `AGENTS.md`, `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md`; currently unreachable by catalog/platform routing). | Multiple product-named adapter boundaries instead of a single generic schema adapter (names fine; the split/specialization is the generalization gap). |

### B. Non-generalized behavior in shared runtime paths

| Area | Evidence | Notes |
|---|---|---|
| AccessMedicine image rewrite | `public/assets/DatabaseReaderAdapter.js:7616` — `"access-medicine" === t.platform &&` rewrites `<img ... data-original=...>`. | Publisher/platform-conditional markup fix. |
| “AMBOSS-style” collapsible section machinery | `public/assets/DatabaseReaderAdapter.js` ~`4574-4591, 4931-4933, 5014, 5042-5057, 5055-5057, 5228` — `amboss-collapsible-section`, `amboss-section-*`, `amboss-sections-collapsed/expanded` classes/toggles. | Collapsible mechanism is structural but class/API names are AMBOSS-branded in code (legacy naming vs targeting to decide during remediation). |
| External domain allowlist | `public/assets/DatabaseReaderAdapter.js:4096` — large allowlist `tr` includes specific domains (e.g. `amboss.com`, `elsevier.com`, `sciencedirect.com`, etc.). | Domain list embeds company domains (policy/data question). |
| QBank Amboss session implementation | `public/assets/qbank.js` — `AmbossSessionScreen` (~3546+): injected AMBOSS-specific CSS/UX (incl. Google Fonts Lato import in styles), Key Info `.selected` behavior, `.amboss-*` selectors/animations, amboss/nbme/uworld class hooks; selectors include `.amboss-*` (e.g. ~736). `CHANGELOG.md` notes remaining publisher-targeted branches in `qbank.js` (article/library lookup, local-path handling) as follow-up. | Skin/screen name acceptable; behavioral/format semantics tied to a specific style’s conventions need review for generalization. |
| QBank resource classification by name | `public/assets/qbank.js:164,180,197,248,8067,8082,8107` — infers type/platform from id/path substrings (`uworld, amboss, emedici, nbme, canadaqbank, amc, plab, boardsandbeyond, usmlerx, aceqbank, passmedicine, boardvitals, prometric, radprimer, bmj, mehlman`, and library hints incl. `lexi-drugs/article/uptodate/...`). | Explicit publisher/product name-sniffing in runtime. |
| Cross-bank analytics tied to known banks/exams | `public/assets/crossBankAnalysisService.js` — `COMPANY_LABELS` (AMBOSS/UWorld/NBME), regexes for STEP/CBSSA/CCSSA/NBME forms, company normalization. | Feature assumes specific known publishers/exams. |
| Rust qbank: platform-conditional media/otherMedias | `src-tauri/src/qbank.rs` (e.g. ~81-82, 198, 987, 1085-1088, 1410, 1490-1495) — `platform == "amboss"` affects `otherMedias` image detection and media path/rewrites (`media-e` for AMBOSS vs `media`); marker parsing notes for UWorld/AMBOSS/NBME. | Format-conditional behavior in data/normalization layer. |
| Rust search/index notes/examples | `src-tauri/src/db_commands.rs` (e.g. ~306-309, 535-539, 621, 662, 880-884, 1002-1018) — comments/examples and some compatibility handling reference `uptodate`, `amboss-library`, `uworld-library`, `lexi`, `visualdx-core`, `PulsePrep`, etc. | Mix of illustrative comments and product-aware compatibility paths (review for necessity). |

### C. Name-sniffing & hardcoded catalogs (product/publisher identification)

| Area | Evidence | Notes |
|---|---|---|
| Platform/type inference from names | `public/assets/platform-keys.js` — `platformFromName` matches `uptodate, lexi, visualdx, amboss, nbme, uworld, usmlerx, passmedicine, boardvitals`; unknown library→`other`, unknown question-bank→`uworld` (UWorld-schema default). `dbTypeFromName` matches `flashcard/deck/anki/library/lexi/visualdx/uptodate/radref/textbook`. Session-screen selection is no longer publisher-hardcoded (user preference per publisher, default MingMing; `qbank-appearance-map.js`). | Heuristics privilege known product tokens; not purely schema/manifest-driven. |
| Routing fallbacks by name/platform | `public/assets/settings-config.js` — manifest adapter mapping includes `uptodate/lexi-drugs/access-medicine/visualdx`; special-cases `name.includes("visualdx"/"amboss"/"uptodate"/"uworld"/"nbme")`; `PLATFORM_BY_ADAPTER`/aliases; unknown QB defaults to `uworld`. | Multiple recognition points for specific publishers. |
| Static bundled catalogs & attributions | `public/assets/settings-config.js` (`ARTICLE_DATABASES`, `QUESTION_BANK_DATABASES`, ~1500s-1750s): e.g. `lexi-drugs-2024` (Lexicomp/Wolters Kluwer), `uworld-library`, `uptodate` (UpToDate/Wolters Kluwer), `uworld-step1/2/3/ukmla`, `amboss-step1`, `nbme-cbssa-form31`; aliases like `uptodate-medical-library` (~2004-2006). | Hardcoded branded product metadata/IDs/attribution in source. |
| UI filters, ordering, marketing copy | `public/assets/DatabaseReaderAdapter.js:107,123-160` — platform filter options and sort order list many brands (UWorld, Amboss, NBME, USMLERx, Mehlman, CanadaQBank, Amedex, BMJ, EMedici, AceQBank, PassMedicine, BoardVitals, Prometric, RadPrimer, etc.). `public/assets/ui-components.js:2047,2053` — marketing copy naming specific Qbank companies/products. | Explicit brand mentions (UX/copy); review for open-source posture. |
| Resource ID/path aliases | `public/assets/DatabaseReaderAdapter.js` (~460-461,470-477,...) — maps/recognizes `lexi-drugs`↔`lexi-drugs-2024`, `uptodate-medical-library`↔`uptodate`, etc. | Product-specific identifiers baked in. |
| Discovery/manifest defaults (Rust) | `src-tauri/src/commands.rs` (e.g. ~324 default `platform: "uworld"` in a path), `src-tauri/src/resource_manifest.rs` recognizes `uptodate/lexi-drugs/visualdx/access-medicine` adapter/type strings. | Product strings in discovery contract/compat paths. |

### D. Repo tools, dev-only endpoints, and docs (present in repo)

| Item | Evidence | Notes |
|---|---|---|
| UpToDate article reader helper (Node) | `scripts/uptodate-article-reader.cjs` — `readUpToDateArticle(dbPath,id)` queries `Docs` (better-sqlite3 / `node:sqlite`). | Offline/dev helper for a specific library format/DB. |
| Compact UpToDate build script | `scripts/build-compact-uptodate.cjs`; `package.json` scripts `build-compact-uptodate`, `generate-db-index` chains it. | Content-prep for a specific publisher library. |
| Dev-only Vite route | `vite.config.js` — serves `/api/uptodate/article/:id` from `local-databases/uptodate/uptodate-medical-library.db` via `readUpToDateArticle`. `scripts/tauri-lint.cjs` treats it as dev-only (absent from staged `frontendDist`). Documented in `AGENTS.md`. | Publisher-named endpoint + hardcoded local path (dev-only, but in repo). |
| Tests & docs | `tests/electron/*` (many publisher-named/targeted cases), `docs/*`, `CHANGELOG.md`, `ROADMAP.md`, plans, `graphify-out/` artifacts. | Large publisher-name surface in repo (history/regression context). |

## v0.14.10 remediation schedule (planned)

**Principle:** prefer schema/manifest/capability-driven behavior; keep names/skins as style/data only where needed; remove or isolate publisher/product-specific runtime branches and branded catalogs. Maintain backward compatibility for legacy (no-manifest) resources via well-contained fallbacks until manifests exist (align with v0.15.x manifest plan).

| ID | Work item | Target | Status | Notes / acceptance |
|---|---|---|---|---|
| R1 | **Inventory & classify** all hits (this doc) and tag each as: remove, generalize-to-capability, isolate-as-optional-compat, or keep-as-style/data. | 0.14.10 | **DONE (doc)** | This audit is the baseline; update as items land. |
| R2 | **UpToDate de-targeting (runtime):** move `uptodate-reader.js` behavior behind manifest/capability declarations (graphics/appAction/markup normalization/text insets) or a generic handler; eliminate `isUpToDateConfig` control-flow forks and `uptodate.com` redirect special-case in `DatabaseReaderAdapter.js` where possible. | 0.14.10 | **DONE** | Any library needing same capabilities works via manifest, not publisher key. `uptodate-reader.js` replaced by `article-format-support.js` (format mechanics) + `reader-capabilities.js` (resolution). No `isUpToDateConfig`, no `uptodate.com` host special-case (redirector unwrapped by query param). |
| R3 | **VisualDx boundary:** confirm as an explicitly separate, capability-declared workflow or generalize its loading contract; remove hard assumptions (`visualdx-core` naming) where feasible. | 0.14.10 | **DONE** | No hidden product-name requirement beyond manifest/resource identity. VisualDX name check is now manifest-first (`manifest.adapter === "visualdx"`); the substring check only covers pre-manifest folders. Its workflow stays a separate, explicitly-registered service. |
| R4 | **Shared reader cleanup:** replace platform-conditional fixes (`access-medicine` `data-original`, amboss-branded collapsible class naming if treated as targeting) with generic, data-driven rules. | 0.14.10 | **DONE** | Reader behavior driven by content/manifest, not platform string. AccessMedicine `data-original` handled by `dataOriginalDir()` (declared `manifest.reader.assets.originalSrcDir`, legacy adapter alias). Structural section-collapse classes are `mm-*`; publisher skin classes remain presentation only. |
| R5 | **QBank de-targeting:** isolate or remove remaining publisher-targeted branches in `qbank.js` and Rust `qbank.rs` (e.g. AMBOSS `media-e`/`otherMedias` handling) behind format/capability detection or manifest flags. | 0.14.10 | **DONE** | Keep skin names; remove behavioral dependence on publisher identity. Recommended-topics/learning-card panels gate on `QBANK_CAPABILITY` (manifest-declared; legacy alias for pre-manifest banks). Rust `qbank.rs` image detection reads both media columns (no platform branch) and defaults the media dir generically. |
| R6 | **Name-sniffing & routing:** reduce `platformFromName`/`dbTypeFromName` and name-`includes` fallbacks to legacy-only, last-resort paths; prefer schema/manifest; stop defaulting unknown content to a specific vendor schema where avoidable. | 0.14.10 | **DONE** | New/manifested resources never need publisher tokens in folder names. Name sniffers renamed `legacyPlatformFromName` / `legacyDbTypeFromName` (deprecated aliases kept) and used only where no manifest exists. Discovery emits `platform: "other"` for manifestless folders. New `manifest.appearance` lets a resource declare its own skin. |
| R7 | **Static catalogs & UI copy:** remove or externalize hardcoded branded `ARTICLE_DATABASES`/`QUESTION_BANK_DATABASES` entries, product aliases, and brand-list filters/marketing copy that imply bundled/endorsed publisher products. | 0.14.10 | **DONE** | App ships code, not publisher catalogs/endorsements. `ARTICLE_DATABASES` / `QUESTION_BANK_DATABASES` are neutral legacy path+schema descriptors (`LEGACY_LIBRARY_DESCRIPTORS`, …) that render **only when the folder is present**; filter options are derived from installed resources; branded About/Home copy replaced. |
| R8 | **Repo tooling & dev endpoints:** move or clearly segregate publisher-specific prep scripts/endpoints (`uptodate-article-reader.cjs`, `build-compact-uptodate.cjs`, `/api/uptodate/article/:id`, package scripts) so open-source runtime repo has no publisher-targeting dev tooling in core paths (or replace with generic tools). | 0.14.10 | **DONE** | No publisher-named DB path/endpoint required for core dev/build. `scripts/uptodate-article-reader.cjs`, `scripts/build-compact-uptodate.cjs`, the `/api/uptodate/article/:id` dev route and its npm scripts are deleted; the Tauri lint dev-route list is empty. |
| R9 | **Analytics/cross-bank naming:** decouple `crossBankAnalysisService` labels/normalization from hardcoded publisher identities where possible (data/manifest-driven). | 0.14.10 | **DONE** | No hardcoded company assumptions for generic banks. Cross-bank exam detection prefers declared `manifest.tags`; bank-name matching is the pre-manifest fallback. Platform display names stay as data. |
| R10 | **Verify:** `npm run gate` green; drive real app (Playwright MCP `localhost:5123`, `tauri:dev` for Tauri-only paths) against schema-matching generic libraries to confirm no regression; update this doc with outcomes. | 0.14.10 | **DONE** | Evidence of generalized open path recorded. `npm run gate` green (incl. a new `reader-capabilities` contract test that also pins the Rust/JS capability vocabulary), `cargo test --lib` 41 passed, dev app boots with zero console errors, Libraries catalog shows only installed resources, `tauri:dev` compiles and launches. |

## Remediation outcome (v0.14.10)

The reader/qbank code now resolves behaviour from a **capability model** instead of
publisher identity. Three tiers, per capability, first hit wins:

1. **Declared** — `manifest.reader.capabilities` (string list). A manifest that
   declares the list is authoritative, even when it is empty (explicit opt-out).
2. **Probed** — `config.schema.tables` (e.g. a `Graphics` table implies
   `external-graphics` + `app-action-links`).
3. **Legacy alias** — `public/assets/reader-capabilities.js`, keyed by adapter
   key (readers) or the platform a pre-manifest bank was discovered with
   (qbanks). This tier is the only publisher-adjacent mapping left, it is data
   in one file, and it is deletable once no pre-manifest resource remains.

Capability vocabulary (`READER_CAPABILITY` / `QBANK_CAPABILITY`, mirrored by
`src-tauri/src/resource_manifest.rs` `READER_CAPABILITIES`):

| Capability | Meaning |
|---|---|
| `app-action-links` | Article HTML references assets through `javascript:appAction(...)` links |
| `external-graphics` | Figures/tables live in a separate `Graphics` table, fetched on demand |
| `html-normalization` | Heading end markers / glyph-span bullets need cleaning |
| `embedded-shell` | Reader renders full-bleed without app chrome |
| `toc-drilldown` | TOC is navigated by drilling into categories, not a flat tree |
| `external-redirect-unwrap` | Outbound links may be wrapped in a redirector (`target_url`) |
| `data-original-src` | `<img data-original>` is the real source, under a declared asset dir |
| `reference-recommendations` | Recommended topics from the `Refs` table |
| `learning-card-recommendations` | Related-topic links from explanation data cards |

Related manifest data: `reader.assets.{mediaDir,localMediaDir,originalSrcDir}`,
`reader.schema` (table/column overrides), `reader.markup` (selector toggles), and
`appearance` (`mingming` | `nbme` | `amboss`) so a resource declares its skin
instead of having it inferred from a publisher.

Deliberately kept as presentation/data, not "targeting": `PLATFORM` /
`ADAPTER_KEY` / `APPEARANCE` key names, publisher-supplied `manifest.publisher`,
and skin-only CSS class prefixes. The external-domain trust list in
`DatabaseReaderAdapter.js` is general medical-reference policy.

## References

- `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` (namespaces, manifest/adapter split)
- `docs/superpowers/plans/2026-11-16-publisher-neutral-reader-plan.md` (phases 1–9, partial)
- `CHANGELOG.md` (`[Unreleased]` publisher-neutral reader notes, follow-ups)
- `ROADMAP.md` (v0.14.10 schedule entry)
- `AGENTS.md` (adapter rules, manifest/capability direction)
