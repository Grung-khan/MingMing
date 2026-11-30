# PWA Direct File System Access API

**Date:** 2026-06-28
**Status:** Draft
**Supersedes:** `pwa-build-deployment.md` (IndexedDB-based offline storage section)

## Problem

The current PWA copies imported database and image files into IndexedDB (`MingMingPWADB`). This is impractical for qbank folders exceeding 1 GB — the browser UI freezes during the copy, storage quotas are hit, and the user can't simply manage files on disk.

## Goal

Replace IndexedDB file storage with the **File System Access API** (`showDirectoryPicker`). The app reads `.db` and image files directly from the user's disk. A separate progress persistence mechanism is added later.

## Solution Overview

```
┌─────────────┐      ┌──────────────────────┐      ┌─────────────────┐
│ User's disk  │      │  PWA (patch.js)       │      │  App bundle     │
│              │      │                       │      │                 │
│ QBanks/      │◄────►│  __PWA_ROOT_HANDLE__  │◄────►│  openDatabase() │
│  ├ Amboss/   │      │  (DirectoryHandle)    │      │  fetch()        │
│  │ ├ db.db   │      │                       │      │  <img> tags     │
│  │ └ images/ │      │  __PWA_RESOLVE_FILE__ │      │                 │
│  └ UWorld/   │      │  (walk helper)        │      │                 │
│    ├ db.db   │      └──────────────────────┘      └─────────────────┘
│    └ images/ │
│  .mingming/  │   (progress — later scope)
└─────────────┘
```

## Key Design Decisions

1. **Read-write permission** — `showDirectoryPicker({ mode: "readwrite" })`. One permission grant, everything in one folder. Progress (later) writes to `.mingming/` inside the same folder.
2. **On-demand directory walking** — no pre-enumeration. Each file request walks the handle tree via `getDirectoryHandle()`/`getFileHandle()`. Handles have ~thousands of entries max; walk time is negligible.
3. **Handle persisted in IndexedDB** — `FileSystemDirectoryHandle` is serializable via Structured Clone and stored in a new IndexedDB store (`MingMingPWAHandles`). No file contents are stored.
4. **Backward compatibility** — existing IndexedDB store (`__PWA_DB_STORE__`) is kept. Fetch interceptor tries handle first, then IndexedDB fallback, then original fetch.

## Architecture

### Handle Storage Schema

New IndexedDB database: `MingMingPWAHandles`, object store: `handles`

```js
// Key: "root"
{
  name: "QBanks",                    // directory name shown in picker
  handle: FileSystemDirectoryHandle, // stored via structured clone
  createdAt: 1719500000000,          // timestamp
  resources: [
    {
      id: "amboss-usmle-step3",
      displayName: "Amboss",
      type: "qbank",
      platform: "amboss",
      dbFiles: ["ambossqb-USMLE Step3.db", "database.bin"],
      mediaFolders: ["images", "Image", "Picture"],
      size: 0,                       // total size in bytes
      fileCount: 42
    },
    {
      id: "uworld-step3",
      displayName: "UWorld",
      type: "qbank",
      platform: "uworld",
      dbFiles: ["database.db"],
      mediaFolders: ["images", "media"],
      size: 0,
      fileCount: 128
    }
  ]
}
```

Resources are discovered by walking only the **first level** of subdirectories under the root. Each subdirectory containing `.db`/`.sqlite`/`.bin` files becomes a resource.

### Globals

```
window.__PWA_ROOT_HANDLE__   — FileSystemDirectoryHandle (root)
window.__PWA_MANIFEST__      — { resources: [...] } from handle store
window.__PWA_RESOLVE_FILE__  — async (relativePath) => File | null
```

### Helper: `__PWA_RESOLVE_FILE__(relativePath)`

```js
/**
 * Walk the root handle tree to find a file.
 * @param {string} relativePath - e.g. "amboss-usmle-step3/images/photo.png"
 * @returns {File|null}
 */
async function resolveFile(relativePath) {
  const root = window.__PWA_ROOT_HANDLE__;
  if (!root) return null;
  const parts = relativePath.split('/').filter(Boolean);
  let current = root;
  for (let i = 0; i < parts.length - 1; i++) {
    try {
      current = await current.getDirectoryHandle(parts[i]);
    } catch {
      return null;
    }
  }
  try {
    const fileHandle = await current.getFileHandle(parts[parts.length - 1]);
    return await fileHandle.getFile();
  } catch {
    return null;
  }
}
```

### Permission Lifecycle

```
Page Load
  └─► Check IndexedDB for stored handle
       ├─► No handle → show "Import" UI
       └─► Has handle
            └─► handle.queryPermission({ mode: 'readwrite' })
                 ├─► "granted" → __PWA_ROOT_HANDLE__ = handle; app ready
                 ├─► "prompt" → handle.requestPermission()
                 │              ├─► granted → ready
                 │              └─► denied → show "Re-select folder" UI
                 └─► "denied" → show "Re-select folder" UI
```

The browser persists permission grants across sessions. Chrome shows a brief permission check on page load; the user sees a system dialog the first time, then it's automatic for the same origin.

## Files Changed

### 1. `public/patch.js` — Core plumbing

**New IndexedDB store** (alongside existing `__PWA_DB_STORE__`):
- Database: `MingMingPWAHandles`, store: `handles`
- Methods: `storeHandle(data)`, `getHandle()`, `clearHandle()`
- `window.__PWA_HANDLE_STORE__` global

**New globals + helpers:**
- `window.__PWA_ROOT_HANDLE__` — set after permission verification
- `window.__PWA_MANIFEST__` — resource manifest from handle store
- `window.__PWA_RESOLVE_FILE__` — async helper (walks handle tree)
- `async function ensureHandlePermission()` — checks/requests permission

**Updated fetch interceptor** (database section, ~lines 276-312):
- Before falling through to IndexedDB, try `__PWA_RESOLVE_FILE__`:
  - Extract relative path from URL (strip `/local-databases/`)
  - `resolveFile(relativePath)` → `file.arrayBuffer()` for DBs, `file` for images
  - Return `new Response(buffer/blob, {...})` with correct MIME type
- Existing IndexedDB fallback remains for backward compat

**Updated `openDatabase` prototype patch:**
- Already uses `fetch()` — no change needed (fetch interceptor handles it)

### 2. `public/fix_myqbanks.js` — Import flow

**Rewrite PWA fallback in `importZipViaNativePlugin()`** (lines 371-491):

Current: reads all files → copies to IndexedDB
New:
1. `showDirectoryPicker({ mode: "readwrite" })`
2. Walk first-level entries, find subdirectories containing `.db` files
3. For each subdirectory with DBs:
   - Detect type (`qbank`/`library`/`flashcard`) from dirname
   - Detect platform (`amboss`/`uworld`/etc.) from dirname
   - Scan for media subdirectories (images/, Image/, media/, etc.)
   - Build resource metadata
4. Store handle + manifest in `MingMingPWAHandles`
5. Set `window.__PWA_ROOT_HANDLE__` and `window.__PWA_MANIFEST__`
6. Register resources with `addImportedResources()` (builds catalog entries)
7. No file copying, no IndexedDB storage

**Update `importFromPicker()`:**
- Calls updated `importZipViaNativePlugin()`
- Loads catalog resources from the manifest (not from IndexedDB data)
- Dispatches `mingming-local-databases-refresh` event

### 3. `public/fix_images.js` — Image loading

**Update `fetchImageAsBlob()`:**
- Replace the IndexedDB direct lookup (lines 109-118) with:
  ```js
  if (window.__PWA_RESOLVE_FILE__) {
    const relMatch = srcPath.match(/\/local-databases\/(.+)/i);
    if (relMatch) {
      const file = await window.__PWA_RESOLVE_FILE__(relMatch[1]);
      if (file) {
        const url = URL.createObjectURL(file);
        blobUrlCache.set(cacheKey, url);
        return url;
      }
    }
  }
  ```
- The existing `fetch(path)` fallback already works (fetch interceptor serves from handle)

## Data Flow: File Request

```
Request: GET ./local-databases/amboss-usmle-step3/images/photo.png
         │
         ▼
patch.js fetch interceptor
         │
         ├─► URL matches /local-databases/
         │
         ▼
Extract relative path: "amboss-usmle-step3/images/photo.png"
         │
         ▼
__PWA_RESOLVE_FILE__("amboss-usmle-step3/images/photo.png")
         │
         ├─► root.getDirectoryHandle("amboss-usmle-step3")
         │       └─► .getDirectoryHandle("images")
         │              └─► .getFileHandle("photo.png")
         │                     └─► .getFile()
         │
         ▼
File object → URL.createObjectURL(file)   (for images)
or File → .arrayBuffer() → new Response   (for DBs)
         │
         ▼
Return Response to caller
```

## Backward Compatibility

| Scenario | Handling |
|---|---|
| Existing IDB data (old PWA) | Handle checked first; if not found, IDB fallback kicks in |
| Clean install | No handle → no IDB → show "Import QBank folder" UI |
| Handle stored but permission denied | Fall through to IDB if data exists; otherwise show import UI |

## Error Handling

- **No handle stored:** Import button is always available on the UI
- **Permission revoked:** `queryPermission` returns `"denied"` → show UI with "Your folder access was denied. Please select your QBank folder again."
- **File not found:** `getFileHandle` throws → `resolveFile` returns null → fetch interceptor falls through to IDB fallback → if IDB also misses → original `fetch` returns 404
- **Browser doesn't support File System Access API:** Safari/Firefox as of 2026 — `showDirectoryPicker` is `undefined` → fall back to `webkitdirectory` (mobile) or show "Your browser doesn't support folder access. Try Chrome or Edge."

## Progress Persistence (Future Scope)

Outline of the planned second pass:
- Write progress to `.mingming/<resourceId>.json` inside the root folder
- Use `root.getDirectoryHandle('.mingming', { create: true })` then `getFileHandle` + `createWritable()`
- Progress JSON: `{ answered: { questionId: "correct"|"incorrect" }, bookmarks: [...], testHistory: [...] }`
- Debounced writes (500ms after last change)
- Need to hook into the app's progress service to capture changes

## Test Plan

1. **Folder selection** — pick a root folder with 2+ qbank subdirs, verify resources are discovered
2. **Database opening** — open a qbank, verify questions load from disk
3. **Image loading** — navigate to a question with images, verify they display
4. **Permission re-verification** — reload page, verify handle is restored from IDB and permission is re-granted
5. **Permission denial** — revoke permission in browser dev tools → verify import UI appears
6. **Fallback** — old IndexedDB data (if any) still loads when no handle is stored
7. **Large folder** — test with a real 1GB+ qbank folder, verify no performance issues
8. **Import button visibility** — verify the import button in the sidebar still works

## Files Summary

| File | Changes |
|---|---|
| `scripts/build-pwa.cjs` | None (handle-related code is runtime-only) |
| `.github/workflows/deploy-pwa.yml` | None |
| `public/patch.js` | + handle store, resolver, permission check; ~updated fetch interceptor |
| `public/fix_myqbanks.js` | ~rewritten PWA import flow (no IDB copy) |
| `public/fix_images.js` | ~updated first-chance lookup (handle → IDB fallback) |
