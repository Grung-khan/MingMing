# Build-time Minification

**Date:** 2026-06-27
**Status:** Draft

## Problem

When building the app for release (both Electron and Android), JavaScript and CJS files are packaged verbatim — unminified, with full whitespace, long variable names, and comments. This inflates install size, slows startup parsing, and exposes patch logic in clear text.

## Scope

Minify every `.js` and `.cjs` file that ends up in a release artifact, immediately before packaging. Source files in the repo are never modified — only copies or temporary outputs are minified.

### Files to minify (12 total)

**Public patches (6 files):**
- `public/patch.js`
- `public/catalog_patch.js`
- `public/fix_myqbanks.js`
- `public/local-menu.js`
- `public/fix_images.js`
- `public/profile-db-refresh.js`

**Public assets (3 files, pre-minified by Vite but receiving terser pass):**
- `public/assets/index.js`
- `public/assets/vendor.js`
- `public/assets/qbank.js`

**Electron main process (3 files):**
- `electron/main.cjs`
- `electron/preload.cjs`
- `electron/import-flow.cjs`

---

## Approach: Platform-specific minification with shared minifier

A single `scripts/minify-for-release.cjs` script does the actual minification. Each platform has its own wrapper that handles staging/backup/restore differently.

### Component: `scripts/minify-for-release.cjs`

```
node scripts/minify-for-release.cjs <dir1> [dir2 ...]
```

**Behavior:**
1. Walks each directory recursively
2. Finds files matching `*.js` or `*.cjs`
3. Reads each file
4. Calls `terser.minify(input, options)` with:
   - `compress.drop_console: false` (keep logging for debugging)
   - `compress.passes: 2` (aggressive compression)
   - `mangle: true` (shorten identifiers)
   - `output.comments: false` (strip comments)
5. Writes minified output to the **same path** (replacing original)

This script is **not used in isolation** — it's always called from a wrapper that has backed up originals or is working on a staging copy.

**Dual interface** — supports both CLI and `require()`:
```js
// CLI
// node scripts/minify-for-release.cjs electron public

// require()
const { minifyForRelease } = require('../minify-for-release.cjs');
minifyForRelease(['electron', 'public']);
```
The module checks `require.main === module` to detect CLI mode.

**Options rationale:**
- `drop_console: false` — the patch files use `console.log` for diagnostics that users may need to report bugs. Console calls are already small relative to total size.
- `passes: 2` — terser default is 1. Passes 2 catches more compression opportunities (e.g., inlining constants across scopes).

### Component: `scripts/electron/build-release.cjs` (wrapper for Electron)

```
node scripts/electron/build-release.cjs
```

**Flow (try/finally guaranteed):**

```
1. Determine backup dir: build/temp/electron-backup-{timestamp}/
2. Backup:
   - Copy electron/*.cjs → backup/electron/
   - Copy public/*.js public/assets/*.js → backup/public/
3. Minify:
   - node scripts/minify-for-release.cjs electron public
4. Build:
   - electron-builder --win nsis
5. Restore (finally):
   - Copy everything from backup/ back to original paths
   - Delete backup dir
```

**Why in-place + restore instead of staging dir:**
- electron-builder reads `"build"` config from `package.json` and resolves `"files"` patterns, `asarUnpack`, and `node_modules` relative to the project root.
- A staging dir would need either `--projectDir` (which breaks `node_modules` resolution for `better-sqlite3`) or copying the entire project (slow, wasteful).
- In-place with try/finally backup is simpler, has zero config impact, and always restores even on crash/abort.

### Component: `scripts/android/stage-web-assets.cjs` (modified)

**Existing behavior (unchanged):**
Copies `public/` to `build/staging/android-web/`, excluding `local-databases/`.

**Added behavior:**
After the copy loop completes, call `minify-for-release` on the staging directory:

```js
// end of stage-web-assets.cjs
const { minifyForRelease } = require('../minify-for-release.cjs');
minifyForRelease(['build/staging/android-web/']);
```

No backup needed — staging dir is `.gitignore`d, ephemeral, regenerated on every build.

**Caveat:** `electron/*.cjs` files are not relevant to Android and are not staged there.

---

## Integration into existing build commands

### Package.json changes

```json
{
  "scripts": {
    "electron:build:win": "node scripts/electron/build-release.cjs"
  }
}
```

The `electron:build:win` script points to the wrapper instead of directly to `electron-builder`. The Android scripts need no changes — they already call `build:web:android` which triggers the modified `stage-web-assets.cjs`.

### Build pipeline flow

**Electron release:**
```
npm run electron:build:win
  → electron/build-release.cjs
    → backup electron/ + public/ to build/temp/
    → minify-for-release electron/ public/
    → electron-builder --win nsis
    → restore from backup (always)
```

**Android release:**
```
npm run android:apk:release
  → (check-java, ensure-local-properties, generate-icons)
  → build:web:android
    → stage-web-assets.cjs
      → copy public/ → build/staging/android-web/
      → minify-for-release build/staging/android-web/
  → cap sync android
  → gradle assembleRelease
```

---

## Error handling

### Electron wrapper
- Backups are taken **before** minification
- The `restore` step runs in a `finally` block, guaranteeing execution even if `electron-builder` crashes or throws
- If the backup itself fails, the script aborts before minification
- Timestamps in backup dir name prevent collisions between concurrent builds

### Android staging
- `minify-for-release` runs on a staging copy; if it fails, the build fails before `cap sync`
- Staging is regenerated each time, so partial state is never an issue

---

## Testing

### Source-level assertions
1. After `electron/build-release.cjs` runs, all original files in `electron/` and `public/` are byte-identical to their pre-build state
2. The backup dir is fully deleted after the build

### Minification verification
1. Any `.js` or `.cjs` file in the staging/output is smaller than the original
2. Minified files do not contain `//` comment markers (confirms comment stripping)
3. Minified files do not contain multi-word variable names longer than 3 characters (confirms mangling)

### Integration
1. Run `npm run electron:build:win` on a test branch — verify the NSIS installer is produced and the ASAR contents are minified
2. Run `npm run android:apk:debug` — verify the APK's web assets are minified
3. Run the test suite (`npm run test:electron`) — all previously passing tests must still pass (minification must not break syntax)

---

## Tradeoffs considered

### Why no staging dir for Electron
Considered creating `build/staging/electron/` with a copy of the project, then building from there via `--projectDir`. Rejected because:
- `node_modules/better-sqlite3` (needed by `asarUnpack`) would need to be copied or symlinked
- `npmRebuild: false` means electron-builder doesn't install deps, but it still needs node_modules available relative to the project dir
- Adding a 4GB+ node_modules copy to a staging step is wasteful
- In-place with backup is simpler and has no config surface area

### Why not a Vite production build
The existing `public/assets/*.js` files are pre-compiled bundles from a prior Vite run (with version hash suffixes that we already stripped). Configuring Vite to rebuild them from source would require reconstituting the original component tree and rollup config — high risk for marginal gain over a terser pass.

### Why not CI-only
The user wants local dev builds to also be minified. A CI-only solution would leave local builds unminified, which doesn't match the requirement.

---

## Future considerations

- If the app grows, consider adding source maps for minified files (stored alongside, not shipped)
- If `drop_console` becomes desirable for production, make it a CLI flag: `--drop-console`
- If terser becomes a bottleneck (> 2s per build), switch to `esbuild` for faster minification
