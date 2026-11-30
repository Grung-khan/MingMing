# Function Index

## electron/main.cjs
- `createWindow()` - creates hardened BrowserWindow and loads `public/index.html`.
- `hardenDevTools(win)` - blocks common devtools shortcuts/events.
- `getLocalDatabaseBases()` - returns primary + legacy local DB roots.
- `resolveUserDataLocalDbPath(relPath)` - normalizes/guards local DB path under base.
- `resolveAnyExistingLocalDbPath(relPath)` - probes all DB bases for existing file.
- `resolveBundledPublicPath(relPath)` - resolves guarded path under packaged `public/`.
- `discoverUserDataResources()` - scans installed local DBs and emits normalized resource objects.
- `verifyImportedQbankDb(absPath)` - validates imported SQLite has likely question tables with rows.
- `walkDatabaseFiles(root, current, depth)` - recursive DB/bin file discovery with depth and count cap.
- `pickPrimaryDb(files)` - selects primary DB/bin candidate from discovered files.
- `safeResourceId(value)` - normalizes import names to safe resource IDs.

## electron/import-flow.cjs
- `extractZipToTemp(zipPath, tmpBase, safeResourceId)` - extracts ZIP into staged temp directory.
- `validateExtractedDb(extractedTopDir, verifyValidName)` - validates extracted DB structure and selects main file.
- `promoteValidatedImport(stagingRoot, finalRoot)` - promotes staged import atomically with backup/rollback.
- `moveDir(src, dest)` - recursive move helper.
- `cleanupPath(target)` - force-removes temp/backup paths.
- `listFilesRecursive(root, current)` - recursive file list for validation and metadata.

## electron/preload.cjs
- `importDatabaseZip()` - invokes `mingming:importDatabaseZip` IPC handler.
- `readLocalDbFile(relPath)` - invokes `mingming:readLocalDbFile`.
- `readBundledFile(relPath)` - invokes `mingming:readBundledFile`.
- `listLocalDatabases()` - invokes `mingming:listLocalDatabases`.

## vite.config.js
- `serveStatic(req, res, next)` - custom static + dynamic dev middleware.
- `discoverResources()` - scans `public/local-databases` and returns resource index (filtered to `qbank`).
- `walkDatabaseFiles(root, current, depth)` - recursive DB/bin discovery for indexing.
- `inferResourceType(id, files)` - classifies resource (`qbank`/`library`/`flashcard`).
- `inferPlatform(id)` - infers provider label from ID string.
- `titleFromId(id)` - transforms slug-like IDs into display names.

## scripts/uptodate-article-reader.cjs
- `readUpToDateArticle(dbPath, id)` - primary exported reader with native-module mismatch fallback.
- `readWithBetterSqlite(dbPath, numericId)` - fast read path via `better-sqlite3`.
- `readWithNodeSqlite(dbPath, numericId)` - fallback reader path when native binary mismatch occurs.

## scripts/generate-db-index.cjs
- `discoverResources()` - filesystem scan and static index resource generation.
- `walkDatabaseFiles(root, current, depth)` - recursive file scanner for index input.
- `inferResourceType(id, files)` - resource type inference helper.
- `inferPlatform(id)` - provider/platform inference helper.
- `titleFromId(id)` - display name normalization helper.

## scripts/build-compact-uptodate.cjs
- Streams/compacts source UpToDate DB into compact target DB.
- Creates compact schema/doc/toc inserts inside transactions.

## Bundle adapter functions (index.js)
- `Pn` (class, line 14285) - Amboss adapter, `getAnswerChoices` at line 14474.
- `Rn` (class, line 14861) - NBME adapter, `getAnswerChoices` at line 15007.
- `Ln` (class, line 15066) - UWorld adapter, `getAnswerChoices` at line 15296.
- `registerLocalDatabase()` (line 15476) - platform detection from resource ID; third-party qbanks (passmedicine etc.) map to UWorld adapter.
- See [[docs/ADAPTER_SYSTEM.md]] for full adapter architecture and the `===`→`==` fix.

## src/runtime.js
- `registerDebug(win)` - attaches debug utilities to runtime state.

## src/trace.js
- `trace(scope, event, payload)` - scoped tracing utility.
- `logger.*` methods (`cache`, `db`, `lifecycle`, `media`, `network`, `react`) - category wrappers around trace behavior.
