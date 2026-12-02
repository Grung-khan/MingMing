# AGENTS

## Project Conventions
- **Caveman mode always active.** Respond terse, drop filler, fragments OK. User may switch with `/caveman lite|full|ultra` or say "stop caveman" / "normal mode".
- **Prefer Rust (`src-tauri`) for new features, rewrites, and CPU/IO-heavy operations** when feasible. Renderer JS stays for UI glue; heavy lifting, storage, file work, parsing, crypto → Rust commands via `invoke`.
- **Never invent behaviour.** If a legacy mechanism is unclear, reproduce it, don't redesign it.
- **One concern per commit.** Commit author is always `GulRungKhan <gulrungkhan@mingming.app>` — never your real name.
- `npm run gate` must pass before a commit lands. `graphify update .` after code changes.

## Start Here (read in this order)
- **`ROADMAP.md`** = what's next / what's broken / **what must NOT be "fixed"** (it has a *Known Non-Issues* table of settled judgement calls). Check it before any non-trivial task so decisions don't get re-litigated.
- **`docs/ADAPTER_AND_SESSION_MODE_AUDIT.md`** — adapters, platform strings, quiz UI modes, the four key namespaces. Canonical keys (`PLATFORM` / `DB_TYPE` / `ADAPTER_KEY` / `APPEARANCE`) live in `public/assets/platform-keys.js` — import them, never re-type string literals.
- `docs/QBANK_SESSION_FILTERING_AND_ORDER.md` — how the session builder’s filters produce the matched question set and session order (Rust/JS paths, client-side marked/status, no `ORDER BY`).
- `docs/DATABASE_LIFECYCLE.md` — import / discovery / type-detection / opening regressions.
- `docs/APP_LAUNCH_PERFORMANCE.md` — boot timings, what the boot loader actually waits for, measured boot budget, and the open `vendor.js` split plan.
- `README.md` is user-facing product guidance, **not** architecture truth.
- Design specs & plans: `docs/superpowers/specs/` and `docs/superpowers/plans/`.

## Platform & Build Reality (2026-10)
- **Tauri is the ONLY build target — all platforms** (Windows NSIS, Linux deb/rpm, Android APK/AAB). No exceptions.
- **AppImage is not built.** Linux ships deb + rpm only; `tauri:build:linux` pins `--bundles deb,rpm`.
- **Vite dev server (`localhost:5123`) is the primary testing method** — a thin static server over `public/`, not a bundler.
- **Electron and Capacitor are REMOVED.** Runtime guards for `window.electronAPI` / `window.Capacitor` remain in renderer code as falsy probes — dead but harmless. `dist-electron/` still sits on disk (gitignored).
- **`src-tauri/vendor/wry` is a PATCHED vendored crate** (`[patch.crates-io]` in `Cargo.toml`) — a local webkit2gtk CORS fix required for the custom scheme on Linux. Never delete it; cargo builds resolve `wry` from there.
- **Android release signing preserved:** `android/release-key.jks` + `android/release-signing.properties` stay on disk (gitignored, never committed) and sign Tauri AAB/APK builds via `src-tauri/gen/android/app/build.gradle.kts`. Upgrades install over older versions with the same key.
- PWA build (`build:pwa`, gh-pages deploy) remains available.
- **The app ships no wasm.** `sql.js` and `jszip` are gone (the Anki export is built in Rust now, `src-tauri/src/anki.rs`); `public/sql-wasm/` is deleted. A headless boot must report zero `.wasm` requests.

## Runtime Topology
- Single-package npm app at root; no monorepo boundaries.
- Source of truth: `public/assets/` modules. `src/` is gone (an empty `src/debug/` dir may remain).
- `public/assets/vendor.js` is a **generated facade**, rebuilt from `package.json` deps by `npm run build-vendor` — never edit by hand, it is gitignored. It re-exports the exact aliases app modules import (`{ alias as local } from "./vendor.js"`). Sources: `scripts/vendor-icons.json` (lucide tags) + `scripts/vendor-map.json` (npm export map) + `scripts/vendor-stubs.js` (dead platform stubs). `scripts/build-vendor.cjs` enforces zero unresolved aliases; `tests/electron/vendor-facade.test.cjs` guards parity; `scripts/smoke-vendor.cjs` boots the app headlessly. **Run `npm run build-vendor` after any `package.json` dependency change** (`predev`/`prestart`/`prebuild:pwa` and `prepare-tauri-build.cjs` do it for you).
- `public/assets/index.js` is the **barrel** — it lazy-imports every feature module via `__vite__mapDeps` + `lazyWithRetry`. Feature modules are separate files, not one blob.
- `public/local-databases/` is excluded from packaged builds — bundled content is not production source of truth.
- Tauri entrypoint: `src-tauri/src/lib.rs` (loads staged web assets via `frontendDist`). IPC commands live in `commands.rs` (ZIP import, DB listing, FS access), `db_commands.rs` (content-DB SQL), `user_data.rs` (user-data store), `db_pool.rs` (content-DB connection pool).
- Renderer filesystem access via `window.__TAURI__` (Tauri) with Web/PWA fallbacks. Bridge: `public/assets/runtime-bridge.js` → `runtime-tauri.js`. There is **no** `runtime-electron.js` any more.
- `public/assets/bootstrap.js` is a classic (non-module) script loaded first from `index.html` — runtime bridge fallback, PWA globals, service-worker bootstrap. It is **not** inline in `index.html` any more.
- Vite also serves `GET /local-databases/index.json` (dynamic directory scan) and a transparent GIF for missing images (both via the `serve-precompiled` plugin in `vite.config.js`). There are no publisher-specific dev endpoints.
- Custom protocol `mingming-local://` registered in `lib.rs`. WebView2 can't use custom schemes in `fetch()` — interceptors rewrite to `http://mingming-local.localhost/`.

## Rust ↔ JS Contract (easy to break)
- **All content-DB calls go through `public/assets/db-invoke.js` (`dbInvoke`).** Never hand-roll `invoke("db_query", …)`.
  - `db_query` / `db_exec` / `db_register` / `db_search` / `db_search_questions` / `db_toc_search` take a **struct** param → must be sent as `{ req: { …snake_case } }`.
  - `db_close` takes `db_id`; `db_list` takes none → sent **flat**.
  - Command names are **already** `snake_case` (`dbInvoke("db_query", …)`) — don't camelCase them. Arg *keys* are camelCase in JS (`dbId`) and `dbInvoke` snake_cases them to `db_id` for you.
- **`serde_json` is built with `preserve_order`** in `src-tauri/Cargo.toml`. That feature is what the 0.13.1 `serde_json` regressions turned on — don't drop it, and don't assume JSON key order is stable.
- `db_pool.rs` opens content DBs **READ_WRITE | CREATE** (it refuses to open a non-existent file, so it won't create one). It is *not* read-only — `ROADMAP.md` §P2's "read-only" note is the wrong one.
- Adapter calls always receive **`config` first, never a `dbId`** — `resolveAdapter()` in `settings-config.js` guarantees this. Passing a dbId caused the 0.13.1 regressions.
- **Search lives in Rust (`db_search`), not in the renderer.** The strategy is picked per database: a shipped FTS `Search` table is matched, a plain `Search` table is searched with `LIKE`, and a library with no `Search` table goes through the FTS index over `Docs`. The renderer must not build its own `MATCH` query — `MATCH` is invalid on a plain table, and that is why two of the three installed libraries were silently returning nothing.
- **The in-bank search is `db_search_questions`, not `db_search`.** A question bank stores FOUR `Search` rows per question (title, question, explanation, one per answer choice), so `db_search` returns the same question up to four times and its 200-row page covers a fraction of the matches. `db_search_questions` groups the rows by question, reports the true match count, and returns the id of every match. `search` is a capability of **both** adapter families (`platform-keys.js` FAMILY_BY_METHOD) — a library searches documents, a question bank searches questions.
- **The Anki export is Rust too** (`export_anki`, `src-tauri/src/anki.rs`): rusqlite writes the collection, the `zip` crate packages it.
- **Linked question sets are one unit** — `parentQId` + `questionType` on `Questions` are load-bearing. Several UWorld/MCC questions are one shared vignette split across rows: item 1 carries the vignette, items 2..N are only "Item N of M" + stem. If *any* member is picked for a session, **all** members come along (even ones a status/marked/difficulty filter excluded), in **item-marker order** — the id order is *not* the item order (3 sets in `uworld-step2-2025` are reversed, one set's parent id has no row in `Questions`). `questionType` 6 = the locked/sequential variant, 2/3/5 = other multi-item variants, 0/1/4 = standalone. Grouping keys on `parentQId` **alone**, and only for groups of ≥2 (MCC exports single-question cases whose `parentQId` equals their own id). Chaos shuffles **units**, never the inside of a set. Read the index through `qbank_question_sets` / `getQuestionSets` (whole bank, unfiltered — the filters must not hide members) and never re-shuffle in a session loader. Details: `docs/QBANK_SESSION_FILTERING_AND_ORDER.md` §8, helpers in `public/assets/question-sets.js`.

## Capability Model (reader/qbank behaviour)
- **Behaviour is a capability, never a publisher.** `public/assets/reader-capabilities.js` resolves `READER_CAPABILITY` / `QBANK_CAPABILITY` in three tiers: `manifest.reader.capabilities` (declared — authoritative, even when empty) → schema probe (`config.schema.tables`, e.g. a `Graphics` table) → one legacy alias table keyed by adapter identity / the platform a pre-manifest bank was discovered with. Delete a legacy alias only when no pre-manifest resource remains.
- **Vocabulary is pinned across the boundary:** the JS tokens and `resource_manifest.rs` `READER_CAPABILITIES` must match (`tests/electron/reader-capabilities.test.cjs` compares them). Adding a capability means both files, plus the docs table in `docs/OPEN_SOURCE_PUBLISHER_TARGETING_AUDIT.md`.
- **Format mechanics live in `public/assets/article-format-support.js`** (`app-action-links`, heading/bullet normalization, external-graphics gallery, redirector unwrap, `GraphicThumb`). Never re-add an `isUpToDate*`-style or publisher-named reader helper.
- **Rich inline blocks (`span[data-type=video|image|link|bonus]`) are recognized by presence in the content** — no capability flag or platform string is consulted.
- **Optional manifest data:** `reader.assets.{mediaDir,localMediaDir,originalSrcDir}`, `reader.schema`, `reader.markup`, and `appearance` (`mingming`|`nbme`|`amboss`). A resource that declares `appearance` picks its own skin; without it the legacy publisher/platform mapping still applies.
- **Name sniffers are legacy-only:** `legacyPlatformFromName` / `legacyDbTypeFromName` (deprecated aliases `platformFromName` / `dbTypeFromName` still exported) must only run for folders with no manifest.

## Adapter Rules
- **`QuestionBankAdapter` serves ALL three question-bank keys** (`ADAPTER_KEY.UWORLD`, `.AMBOSS`, `.NBME`). The registry registers three *separate instances* of `QuestionBankAdapter` so one bank's cached column map can never be read for another. Platform is data, not class identity.
- **`AccessMedicineAdapter` is kept on purpose** — it is the most primitive adapter (no question-bank capability; `getHarrisonsParts` / `getTOCPaginated` / `getTotalChapterCount` / `getChaptersForPart` are called by nothing today). The user chose to retain it for a future implementation pass. **Do not delete it as dead code.** See `docs/ADAPTER_AND_SESSION_MODE_AUDIT.md` §2.7.
- Adapter-selection order in `settings-config.js` `adapterKeyFor()` is **load-bearing**: Lexi / AccessMedicine are checked *before* the library-type test (otherwise a Lexi library resolves to the generic article reader). Changing the order reintroduces bug `6b06184`.
- `FlashcardDatabaseAdapter` (FlashcardViewer.js) bypasses the registry on purpose — flashcards are a separate capability, not a content-DB kind. `visualdx` has no adapter because it is not SQLite; `ArticleMode.js` serves it via its own data service.
- UWorld banks intentionally render with the **NBME-style UI** (`APPEARANCE.NBME`). Do not "fix" this into an `uworld` skin — the skin is named for what the UI looks like, and `platform-keys.js` `appearanceForPlatform()` is the only place that mapping lives.
- **"Highlight full words" is a global preference.** The toggle lives only in Settings → Preferences (`UserSettings.js` `HighlightSettingsCard`), not in `ReaderSettingsModal` — do not re-add it there. Value is `highlightFullWords` in `LS_KEYS.QBANK_QUIZ_SETTINGS`, read/written through `highlight-word.js` (`readHighlightFullWords` / `writeHighlightFullWords`); `expandRangeToWord` does the expansion. The article reader reads it at highlight time; quiz screens read it when preferences load.
- **Keyboard cursor is a global preference.** `keyboard-caret.js` owns the read-only caret overlay; the prefs are `keyboardCaret`, `selectToHighlight` and `multicolorCaret` in `LS_KEYS.QBANK_QUIZ_SETTINGS`, read/written only through `readKeyboardCaretEnabled` / `writeKeyboardCaretEnabled`, `readSelectToHighlight` / `writeSelectToHighlight` and `readMulticolorCaret` / `writeMulticolorCaret`. Horizontal arrows move word-by-word when `readHighlightFullWords()` is on — `Ctrl` is not required. The toggle lives only in Settings → Preferences (`KeyboardCursorSettingsCard` in `UserSettings.js`), never in `ReaderSettingsModal`. The caret drives the **native selection** — it must never make content `contenteditable`, or highlight storage, copy and the selection toolbar break. Critical geometry/colour is set inline so a stale stylesheet cannot hide it; `document.hasFocus()` is deliberately not a visibility guard (WebKitGTK lies in Tauri). `Alt+←/→` must always pass through to question navigation. Contract: `docs/KEYBOARD_CURSOR.md`.
- **Page colour is a global reader preference.** `page-themes.js` owns `MINGMING_PAGE_THEMES/LABELS/SWATCHES/getPageThemeCssVars` and the canonical pref (`LS_KEYS.PAGE_THEME`, compat-read from `MM_qbank_quiz_settings.mingmingPageTheme` and `MM_reader_settings.pageTheme`). Article reader and qbank NBME/Mingming skins expose the picker via shared `ReaderSettingsModal`; **AMBOSS remains presentation-only** (no page-theme override). “App theme” means follow the app theme. Do not reintroduce publisher-named theme logic or duplicate theme registries.
- **Content typography is universal.** Bold text in rendered content is always `#A6530D` (`--content-bold`) and links are always a blue with a real underline (`--content-link` / `--content-link-hover`), on every surface (article readers, qbank explanations, the table modal). These tokens live in `mm-ui-legacy.css`; stems and answer choices are excluded by scope. Do not reintroduce the retired `mm-accent-bold` / `accentBoldOption` toggle.
- The `platform` default of `uworld` is intentional **for question banks** (PassMedicine/BoardVitals are UWorld-schema). It is invalid for libraries — that is what broke Lexi.

## ES Module Import Rules
- **Import by export name, not local variable name.** If `export { zo as SessionService }` exists, import as `import { SessionService }`. Left side of `as` = internal; right side = public contract.
- **ES modules fail all exports on any missing named import.** Removing an export requires removing every consumer import of that name.
- Gate: `node scripts/check-exports.cjs` cross-checks every named import against every module's real export surface. Run after touching exports.

## LocalStorage Keys
- **New localStorage keys go in `public/assets/constants.js` (`LS_KEYS`) — nowhere else.** Import `LS_KEYS` from there; do not add a key literal in a feature module or a second key file. This is the single vocabulary file.
- **Keep the stored string unchanged** when moving an existing key into `LS_KEYS` (`mm_update_last_prompt_date` stays `mm_update_last_prompt_date`). Renaming the value loses that user's stored data.
- A classic script cannot `import` the module. If it needs a key, **convert it to an ES module** (`<script type="module">`) rather than duplicating the literal — see `public/assets/update-checker.js` (fixed v0.14.3) and `docs/UPDATE_CHECKER.md`.
- Keys already declared locally elsewhere are pre-existing debt: migrate them opportunistically, never as a mass rename.

## Library Table of Contents
- The TOC of a large library holds hundreds of thousands of rows (uptodate: 197 192). **Never truncate it with a fixed `LIMIT`.** The root is split: the **categories** (a row without a document — `docId` is null or 0; the `leaf` column lies, the amboss and uworld libraries mark their categories as `leaf=1`) are always returned in full, the **articles** are paged with a **keyset cursor** over the id (`id > ?` — an index seek, not an OFFSET scan).
- A child level is complete — the widest node holds 473 children. The old `LIMIT 200` hid **46 223 entries** across 304 nodes.
- The TOC name is searched through the FTS index in Rust (`toc_fts` over `TOC(name)`, built on demand by `ensure_fts`) and ranked by bm25. A `LIKE` scan is only the fallback.

## Progress Storage Layout
- Progress is **one row per question**: `<scoped key>_<bankId>__<questionId>`, plus a meta row `<scoped key>_<bankId>` holding the aggregates and the subject/system stats. It used to be one blob per user, so every answer rewrote 393 KB.
- The separator is `_` (not `/`) **on purpose**: the backup rescope (`ui-components.js` `rescopeUserKey`) cuts at the first `_` after a known prefix, so `<prefix>_<userId>_<bankId>` keeps the bank id when the user id is replaced. `__` separates the bank from the question id.
- A legacy single-blob row is still read and migrated into the row layout; the blob wins for the bank it covers (it is a full snapshot) but the rows keep what the blob does not have.
- `settings-config.js` `questionBankProgressService` owns the layout. `helpers.safeLocalStorage.entriesWithPrefix()` is how the rows are enumerated.

- **App is offline/free except two live network paths: Gemini AI** (user-provided API key, `geminiService.js` + `secure-key-manager.js`) **and the startup update check** (`public/assets/update-checker.js` → `Grung-khan/MingMing-releases/releases/latest`; see `docs/UPDATE_CHECKER.md`). Every user is owner. No server sync, auth, analytics, avatar, Supabase/Firebase/Sentry calls — all dead. Do NOT delete the Gemini AI path.
- **`_` is Device (Capacitor), `s` is React** — vendor aliases; true even though Capacitor is removed.
- **`at` = `safeLocalStorage` from `helpers.js`** — NOT from `local-storage-service.js`.
- **`cn` = className merge utility** — defined locally in `ui-components.js` and separately in `index.js`.

## Deletion Discipline (learned the hard way — read before removing code)
- **Never delete a whole `const a = …, b = …` statement without listing every declarator.** A deleted sibling declarator left `ReferenceError: Fs is not defined` at runtime while the full gate stayed green.
- **Removing a binding means removing every *use* of it — search the identifier, not the property key.** Minified destructuring (`aiQuestions: y`) tells you nothing about the hundreds of places `y` is read.
- **An unbound identifier is not always a loud `ReferenceError`.** In a browser it can resolve to a DOM node or a library global and produce a wrong-value bug far from the edit. Treat "this name should no longer exist here" as an invariant worth asserting.
- `node --check` only proves a file parses. It cannot prove a name still resolves. **Drive the real app after any bulk deletion** (Playwright MCP sweep across Libraries / Qbanks / Flashcards / Settings) — but note the sweep cannot open a question-bank session (it needs the Tauri DB bridge), so a real session is the only proof there.

## CSS Sources & Editing
- **Sidebar/drawer = ONE live component:** `ui-components.js` `AppSidebar` (chrome classes `.mm-app-sidebar`, `.mm-app-sidebar-footer`, nav items `.mm-nav-item`). The old radix `Sheet` `AppSidebar` in `index.js` was **deleted** (2026-09) — do not re-add. `qbank.js` chrome bars (`ReviewItemStatusBar` header / `ReviewBlockTimer`) share `.mm-surface-header`.
- **`mm-ui-legacy.css` is the single home for runtime patch CSS** — section banners inside it: app drawer/about modal, resource tab grid, theme safety nets, drawer nav items + chrome + qbank surface bars.
- **Format app CSS files** with `node scripts/prettify-css.cjs <file.css>...` (postcss AST, token-preserving, verified by token-dump diff). Back up a file that currently parses before formatting it.

## Versioning & Git
- `package.json` `"version"` is the single source of truth, synced to Tauri via `scripts/sync-version.cjs` → `Cargo.toml` + `tauri.conf.json` (runs automatically via `version:bump:*` and `tauri:build*`). It does **not** touch `Cargo.lock` — update that yourself.
- Bump version: `npm run version:bump:patch` / `:minor` / `:major` (no auto-tag).
- After bumping: update `CHANGELOG.md` (include the Downloads table at the end of the release section), commit `Release vX.Y.Z`, tag `vX.Y.Z` if releasing.
- `RELEASE.md` has the release checklist (Tauri-only).
- Branching: `master` stable; feature branches fork from `master`, merge back `--no-ff`.
- **Commit author:** Always `GulRungKhan <gulrungkhan@mingming.app>`.

## Release Workflow
- Code repo private: `Grung-khan/MingMing`. Public distribution repo: `Grung-khan/MingMing-releases` (README documents download + DB schema).
- Build artifacts (Tauri): Windows NSIS + Linux deb/rpm under `src-tauri/target/release/bundle/`; Android APK/AAB via `tauri:android:build*`.
- `npm run release:public` creates the public GitHub Release via `scripts/create-release.cjs` — sources Windows NSIS, Linux deb/rpm, and the Tauri Android APK from `src-tauri/target/` + `src-tauri/gen/android/`.
- Flow: bump version → changelog → commit → build (tauri) → release.
- **Changelog downloads table (required):** every release section in `CHANGELOG.md` must end with a `### Downloads` table so users can pick the right file. Use this format (replace `X.Y.Z`):

  | Platform | File | Download |
  |---|---|---|
  | Android | `MingMing-X.Y.Z.apk` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/vX.Y.Z/MingMing-X.Y.Z.apk) |
  | Windows | `MingMing_X.Y.Z_x64-setup.exe` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/vX.Y.Z/MingMing_X.Y.Z_x64-setup.exe) |
  | Linux (deb) | `MingMing_X.Y.Z_amd64.deb` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/vX.Y.Z/MingMing_X.Y.Z_amd64.deb) |
  | Linux (rpm) | `MingMing-X.Y.Z-1.x86_64.rpm` | [Download](https://github.com/Grung-khan/MingMing-releases/releases/download/vX.Y.Z/MingMing-X.Y.Z-1.x86_64.rpm) |

## Key Commands
| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server, port 5123 (primary testing method) |
| `npm run build-vendor` | Rebuild the `vendor.js` esbuild facade (needed after changing `package.json` deps) |
| `npm run smoke:vendor` | Boot the app headlessly to catch missing vendor imports |
| `npm run tauri:dev` | Tauri desktop dev (vite + cargo, devtools enabled) |
| `npm run tauri:build` | Tauri build for host platform |
| `npm run tauri:build:win` | Windows NSIS (cargo-xwin cross-build), staging minified |
| `npm run tauri:build:linux` | Linux deb/rpm (host arch) |
| `npm run tauri:build:linux:arm64` | Linux arm64 deb/rpm (cross-build from amd64; aarch64 sysroot via `ARM64_SYSROOT`, see `scripts/build-linux-arm64.cjs`) |
| `npm run tauri:android:dev` | Tauri Android dev |
| `npm run tauri:android:build` / `:build:arm64` / `:debug:arm64` | Tauri Android builds (ABI via `scripts/set-target-abi.cjs`) |
| `npm run build:pwa` | PWA build → `dist/pwa/` |
| `npm run deploy:pwa` | PWA build + push to `Grung-khan/MingMing-pwa` gh-pages |
| `npm run generate-db-index` | Regenerate static `public/local-databases/index.json` |
| `node scripts/prettify-css.cjs public/**/*.css` | Format/beautify CSS (postcss AST; back up before use; verify via parse + token-dump diff) |
| `npm run version:bump:patch` / `:minor` / `:major` | Bump version (no git tag) |
| `npm run test:electron` | Source-level test suite (see Testing) |
| `npm run gate` | One-shot full pre-commit gate: syntax → check-exports → check-imports → check-mapdeps → tauri-lint → test:electron |
| `npm run export-coverage` | Zero-consumer export report across `public/assets` (dead-code hints; verify before deleting — consumers can live outside the module graph) |


## Testing
- **Primary gate:** `npm run gate` — runs in order: `node --check` every `public/assets/*.js` + root IIFEs → `scripts/check-exports.cjs` → `scripts/check-imports.cjs` → `scripts/check-mapdeps.cjs` (mapDeps catalog/index integrity) → `scripts/tauri-lint.cjs` (custom-scheme fetch + dev-only route tripwires) → `npm run test:electron`. One failure = exit 1. `--skip <name,step>` skips a step.
- Tests: `node --test tests/electron/*.test.cjs` (CommonJS despite `"type": "module"`).
- Run one: `node --test tests/electron/<name>.test.cjs`. Run all: `npm run test:electron`.
- **These tests are largely obsolete** — cheap source-grep assertions, several reference superseded architecture (Electron packaging, Capacitor importers). Keep them green when trivial, but they are NOT proof of correctness. Real verification = drive the running app.
- Some tests grep source anchors by symbol name — update anchors when renaming (pattern: `tests/electron/ai-menu-tooltip-label.test.cjs`, `lab-values-nbme-reference.test.cjs`).
- For runtime evidence (console/pageerror/network): `npm run capture-logs -- --url http://localhost:5123 --routes "/"`. Needs `npx playwright install chromium` once (the browser is not bundled with the npm package).
- **Proxy gotcha:** `http_proxy`/`https_proxy` are set in this environment and break localhost — use `curl --noproxy '*'`.
- **Adapter behaviour can be exercised headlessly:** adapters are importable in Node if you stub `window`, `__TAURI__.core.invoke` (route `db_query` to a `node:sqlite` `DatabaseSync`), `navigator` and `document`. **Bind params** — a hand-rolled sqlite stub that ignores `params` makes every `WHERE name IN (?)` return nothing, which looks exactly like a broken discipline filter.

## Data & Import
- Local DB root (Tauri): `dirs::data_dir()/MingMing/local-databases/` → `%APPDATA%/MingMing/local-databases` (Windows), `~/.local/share/MingMing/local-databases` (Linux). Fallback `dirs::data_local_dir()`. On Android the external files dir is preferred.
- `public/local-databases/` excluded from packaged builds — bundled content is not production source of truth.
- ZIP import (Tauri): JS file picker → buffer → Rust `import_database_zip` → safe extraction (sanitizes Windows-illegal chars, skips `__MACOSX`) → validates single top-level folder → promotes to `local-databases/`.
- Resource types discovered across qbank/library/flashcard/uptodate folders; `scripts/generate-db-index.cjs` writes the static index. The Vite dev server re-scans the folder live via `/local-databases/index.json`.
- Legacy (frozen, deleted 2026-09): `electron/import-flow.cjs`, Capacitor `MingMingZipImporterPlugin.java`, `better-sqlite3` asar unpacking. `better-sqlite3` is gone from deps; only two offline content-prep scripts (`build-compact-uptodate.cjs`, `uptodate-article-reader.cjs`) referenced it.

## Tauri (primary platform)
- `src-tauri/tauri.conf.json` `frontendDist` → `build/staging/tauri-web/` (generated by `scripts/prepare-tauri-build.cjs`).
- **CRITICAL:** `beforeBuildCommand` runs during BOTH `tauri dev` AND `tauri build`. NEVER delete source files there (a past incident wiped `public/local-databases/` permanently).
- Custom protocol `mingming-local://` in `lib.rs`: percent-decoded paths, CORS OPTIONS preflight, `Content-Length` header.
- WebView2 limitation: custom URI schemes unusable in `fetch()` — interceptors rewrite to `http://mingming-local.localhost/`.
- `withGlobalTauri: true` so classic scripts get `window.__TAURI__` without a bundler.
- DevTools only in dev builds (`devtools` Cargo feature + `tauri-dev.conf.json`). Release binaries contain zero DevTools code.
- CSP disabled (`null`); desktop app has no web exposure.
- Staging is minified post-copy (`prepare-tauri-build.cjs` / Terser) — never touches source `public/`. `vendor.js` itself is skipped by the minifier (Terser corrupts the esbuild export interop).
- Linux WebKitGTK flicker is an upstream dmabuf bug, not app code — confirm with `WEBKIT_DISABLE_DMABUF_RENDERER=1 npm run tauri:dev` (`docs/LINUX_WEBKIT_FLICKER.md`).

## Output Directories (do not hand-edit)
- `src-tauri/target/` — Rust/Tauri build output + bundles
- `build/staging/tauri-web/` — staged web assets for Tauri
- `dist/pwa/` — PWA build
- `public/assets/vendor.js` — generated facade (gitignored)
- `graphify-out/` — generated knowledge graph (gitignored)

## Logger
- `public/assets/logger.js` — singleton, exports `loggerService`, `logger`, `loggerModule`.
- API: `logger.info(msg, data, context)`, `logger.warn`, `logger.error` (Error or plain object), `logger.action(name, data)`, `logger.debug`. The context tag identifies the source (e.g. `"QbankDashboard"`, `"ZIP Import"`).
- **Use `logger`, not `console`.** In classic scripts without imports, fall back to `console.log(LOG, …)` with a file-level prefix.

## OpenCode Config
- `.opencode/opencode.json` is minimal; the graphify plugin is wired through `.opencode/plugins/graphify.js` (it prepends a graphify reminder to the first bash call of a session).
- `.opencode/mcp.json` configures a Playwright MCP server (`npx @playwright/mcp`).
- **Playwright MCP** — use for ANY UI/UX verification in the running app: navigate `http://localhost:5123`, screenshot, read console output, probe network. It beats reading `.md` files. It cannot exercise Tauri-only paths (`mingming-local://`, native DB open) or open a question-bank session — for those use a real `tauri:dev` run.
- `.opencode/agents/` holds repo-local subagents (code-reviewer, explore, reality-checker, evidence-collector, …). Additional global skills (caveman, cavecrew, graphify) come from the user config, not this repo.
- `.opencode/plans/` holds working notes; `.serena/` holds Serena memory files (untracked, local-only).

## graphify

Knowledge graph lives at `graphify-out/` (god nodes, communities, cross-file edges). The `graphify` CLI is installed globally; `/graphify` invokes the skill first.

Rules:
- **Use graphify FIRST for codebase questions** — before grep. `graphify query "<question>"`; `graphify path "<A>" "<B>"` for relationships; `graphify explain "<concept>"` for focused lookups. A scoped subgraph beats raw grep.
- **`graphify update .` after every code change** keeps the map fresh (AST-only, free). Don't skip the update pass at the end of an edit session.
- Dirty `graphify-out/` files are expected (hooks/incremental updates) — not a reason to skip graphify. The directory is gitignored.
- God nodes with single-letter names (`o r t e n i`) = minified vendor.js internals — symbol soup, not real abstractions. Trust community grouping and file-level edges instead.
- The "N file(s) had syntax errors" warning from `graphify update` is expected — they are Kotlin files in the vendored `src-tauri/vendor/wry/` crate, not your code.
- Read `GRAPH_REPORT.md` only for broad reviews.
