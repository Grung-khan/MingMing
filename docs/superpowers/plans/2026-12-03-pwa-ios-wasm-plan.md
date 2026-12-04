# PWA / iOS via static site + Rust WASM

**Date**: 2026-12-03
**Status**: Approved — implementation started
**Goal**: make MingMing installable as a PWA from a static site (GitHub Pages), usable on iOS Safari, with the least renderer rewrite. Reuse Rust logic through WASM; use `sqlite-wasm` as the SQL engine.

## Decisions (locked with user)

| Topic | Decision |
|---|---|
| Hosting | GitHub Pages / generic static. No COOP/COEP headers → SQLite `opfs-sahpool` VFS (Safari 16.4+, worker-only, no headers). |
| Database content | Bring-your-own import into OPFS. No DB files shipped on the site. |
| Rust reuse | Pragmatic hybrid: Rust WASM keeps SQL builders / row mapping / pure logic; official `sqlite-wasm` executes SQL. |
| Offline | App shell cached by service worker; imported DBs live in OPFS and work offline. |

## Current blockers (verified 2026-12-03)

- `public/assets/db-invoke.js:24` throws `Tauri invoke not available`; `npm run dev` has no `window.__TAURI__`, and the JS SQL engine was deleted. Catalog loads; opening a DB fails.
- `settings-config.js:1510` `openDatabase()` is retired; `ROADMAP.md:478-481` records PWA as shell-only since v0.13.1.
- Web import plumbing exists (`bootstrap.js:38-105` IDB stores, `unified-resource-manager.js:693-773` directory handle, `:774-898` `webkitdirectory`) but no SQL engine consumes it. Safari has no `showDirectoryPicker`.
- Native Rust is 7,153 lines / 43 Tauri commands. `tauri`, `rusqlite` (bundled C), `hostname`, `dirs`, `std::fs`, `spawn_blocking` block `wasm32-unknown-unknown`. No wasm-bindgen/wasm-pack infrastructure exists.

## Target architecture

```
renderer ──dbInvoke(web branch)──> worker client ──{cmd,args}──> DB worker
                                                      ├─ sqlite-wasm + opfs-sahpool (SQL engine, OPFS files)
                                                      └─ mm_web_core.wasm (Rust: SQL strings, filters, FTS escaping,
                                                                            row mapping, manifest, Anki JSON)
```

Command names and `{ req: { snake_case } }` argument shapes stay identical. Worker replies mimic Tauri results. Renderer call sites do not change.

## Phase 0 — spike / go-no-go

1. Tiny `wasm-bindgen` crate calling an imported JS sqlite-style function.
2. `sqlite-wasm` + `opfs-sahpool` inside a WebKit (Playwright `webkit`) worker: create DB, import bytes via `importDb('/mm/x.db', bytes)`, query, export bytes, reload persistence.
3. Verify FTS5 present; if absent, Rust `search_rows` LIKE fallback already exists.
4. Verify row shape matches `value_ref_to_json` (`db_commands.rs:779`): int/float/text/null/blob→base64.

Exit: WebKit can import → query → reload → query same DB. Fallback if SAHPool fails on WebKit: `kvvfs` (5 MB, one DB) or `opfs-wasmfs` (needs headers — ruled out by host choice).

## Phase 1 — make `npm run dev` a working web app

- `db-invoke.js`: web branch → `window.__MM_WASM_INVOKE__` when no Tauri. Preserve `REQ_COMMANDS` arg shape exactly.
- `runtime-bridge.js`: add `runtime-wasm.js` (`initRuntime()` on non-Tauri) for list/import/asset URLs.
- `public/wasm/db-worker.js`: sqlite-wasm init, SAHPool install (`initialCapacity` ≥ 3× expected DB count), OPFS registry, message dispatch for `db_register`, `db_query`, `db_exec`, `db_search`, `db_search_questions`, `db_toc_search`, `db_toc_index`, `qbank_*`.
- `db_close`/`db_list` handled in worker (no Rust needed).
- Import UI: `<input type="file" accept=".db,.sqlite,.sqlite3">` → `ArrayBuffer` transferred to worker → `importDb`. Register resource so existing `local-resources-ready` discovery works.
- Fix subpath URLs: `imageInterceptor.js:184,345` and `local-resource-resolver.js:68` use root-absolute `/local-databases/...`; make base-relative for `/MingMing-pwa/`.
- Fix `bootstrap.js:14-20` unregisters **all** service workers; scope it to stale ones only.

Exit: dev server opens an imported qbank and a library; session builds; no `Tauri invoke` error; Chromium + WebKit probes green.

## Phase 2 — Rust core extraction (least rewrite)

Create `mm-core` crate + `mm-web-core` (wasm-bindgen) crate. Both native `src-tauri` and WASM consume the same source.

Move (not duplicate):
- `db_commands.rs`: `json_id :479`, FTS query escaping `:510-529`, all SQL builders (`search_rows :544`, `search_questions :627`, `toc_search_rows :1008`, `toc_index :1194`), `value_ref_to_json` shape contract `:779`.
- `qbank.rs`: `question_rows :870`, `set_rows :768`, filters `:913-969`, HTML helpers `:431-621`, difficulty math `:286-305`, structs `:150-241`.
- `resource_manifest.rs`: validation/vocabulary/capabilities `:52-477` (only `primary_db_for_folder :494` stays FS-bound in native).
- `backup.rs` / `user_data.rs`: pure merge/rescope helpers.
- `anki.rs`: pure JSON/checksum/ID builders `:47-325`.

Rust WASM imports `js_query(sql, paramsJson) -> rowsJson` and `js_exec(sql) -> count`. Native keeps rusqlite. `tauri`, `rusqlite`, `hostname`, `dirs`, `std::fs`, `spawn_blocking` stay behind `#[cfg(not(target_arch = "wasm32"))]`.

`zip` in WASM must be `default-features = false, features = ["deflate"]` (native defaults pull bzip2/zstd C crates).

Exit: command-by-command parity test on one fixture DB — native result JSON == WASM result JSON.

## Phase 3 — iOS PWA finish

- Manifest: 192/512 PNG icons with `purpose: "any maskable"` (build already generates sizes), `<link rel="apple-touch-icon">`, keep `display: standalone`, `start_url/scope: "./"` (`build-pwa.cjs:103-136`).
- Import UX for iOS: file input only (Safari has no `showDirectoryPicker`). Single `.db` first; `.zip` via small `fflate` dependency (primary DB + manifest + media). Show `navigator.storage.estimate()` and warn/reject huge files (sample DBs hit 220 MB; spec warns >1 GB). Call `navigator.storage.persist()`.
- Media: `Graphics` blobs → object URLs via SQL; ZIP media → OPFS files resolved by worker/fetch interceptor; transparent GIF placeholder on miss.
- Service worker: add `.wasm` + sqlite-wasm JS to Workbox precache glob (`build-pwa.cjs:138-152` glob currently omits wasm); never cache DB bytes/OPFS.
- Concurrency: Web Locks (`navigator.locks.request`) to elect a single tab owning the SAHPool; clear "close other tabs" error, since SAHPool permits only one connection per origin.
- Native build unaffected: `prepare-tauri-build.cjs` staging must exclude WASM artifacts; headless smoke keeps asserting zero `.wasm` requests on native.

Exit: install from GitHub Pages subpath → import DB → kill network → open qbank/session → highlight → Anki export.

## Phase 4 — remaining gaps

- `export_anki` (`FlashcardModeWrapper.js:253`) → Rust WASM pure builders + JS zip; native path unchanged.
- `ud_*` user data: web already uses localStorage (`user-data-repository.js:123-126`); leave, but keep backup/export prominent (Safari ITP eviction risk).
- `read_local_db_file` direct calls in `qbank.js:3892,11203,16451` are Tauri media paths; browser uses resolver/blob URLs — verify no dead throw.
- Retire legacy IDB DB blob store / directory-handle spec only after OPFS import is proven; keep image IDB cache meanwhile.

### Phase 3 follow-up (shipped 2026-12-04)

- Voluntary web update: `build-pwa.cjs` writes `version.json` (excluded from SW precache); `public/assets/pwa-update.js` checks it with `cache: "no-store"` + query bust, shows a dismissible banner, and on "Update now" unregisters SWs, deletes all caches, and hard-reloads with `?__mm_update=…`. Native update-checker.js delegates to it on web (no more .exe/.apk modal). Dismissed version stored in `LS_KEYS.PWA_UPDATE_DISMISSED`.
- Settings → Browser storage (web only): `navigator.storage.estimate()` usage/quota bar; "Check for web update"; list of imported resources with per-resource Delete. Worker `delete_database` closes + unlinks OPFS / deletes IDB `wasm:<id>`; renderer removes the imported-resource record and refreshes the catalog.

## Gates and tests

- `npm run gate` must stay green; update the wasm-zero assertions (`scripts/smoke-vendor.cjs:51-61`, `tests/electron/anki-export.test.cjs`) to be **native-only**, not globally.
- New: Rust `cargo test -p mm-core`, WASM parity test vs native on fixture DB.
- Playwright: Chromium + WebKit, fixture SQLite with `Questions/Answers/TOC/Search FTS`, import → query → session → highlight → offline reload.
- Real iOS Safari manual test is the only proof for installation/OPFS/quota.

## Docs to update when implementing

`AGENTS.md`, `ROADMAP.md:478-481` + PWA non-issues, `docs/superpowers/specs/pwa-build-deployment.md` (stale SW rules), `pwa-direct-file-system-api.md` (Safari has no `showDirectoryPicker`), `content-db-rust-query-layer.md` ("PWA abandoned" decision reversed), `docs/DATABASE_LIFECYCLE.md` (stale sql.js sections), `CHANGELOG.md`.

## Risks / open items

- SAHPool single-connection + two tabs → Web Locks mitigation, must test on iOS.
- iOS storage eviction → `persist()` + backup UX; cannot guarantee persistence.
- FTS5 in `sqlite-wasm` build unverified; LIKE fallback exists.
- Rust WASM extraction touches 7k lines of Rust source — do incrementally behind `mm-core`, never rewrite in place.
