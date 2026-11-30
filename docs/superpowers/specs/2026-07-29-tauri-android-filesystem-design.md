# Tauri Android Filesystem Plugin — Design Spec

## Problem

Tauri Android APK builds succeed but the app has no filesystem access:
- No `getExternalFilesDir()` integration → no local databases discovered
- ZIP import via SAF content:// URIs broken (Rust `import_database_zip` expects raw bytes)
- Web layer (`fix_myqbanks.js`) checks for `window.Capacitor.Plugins.MingMingZipImporter` which doesn't exist on Tauri

## Approach

**Tauri Plugin API** — Create a `FileSystemPlugin` extending `app.tauri.plugin.Plugin`, register via `PluginManager.load()`. JS calls through `window.__TAURI__.core.invoke('plugin:filesystem:<command>')`, which flows through Rust JNI → `PluginManager.runCommand()` → `FileSystemPlugin`.

### Why Not `@JavascriptInterface`

Simpler to implement but bypasses Tauri's lifecycle and IPC. Tauri Plugin API is the correct architectural path.

## Components

### 1. `FileSystemPlugin.kt` — Kotlin plugin class

**Location:** `src-tauri/gen/android/app/src/main/java/com/mingming/app/plugins/FileSystemPlugin.kt`  
**Package:** `com.mingming.app.plugins`

```kotlin
@TauriPlugin
class FileSystemPlugin(private val activity: Activity) : Plugin(activity) {
    // Commands annotated with @Command
}
```

#### Commands

| Command | Parameters | Returns | Description |
|---|---|---|---|
| `list_databases` | none | `{ resources: [...], count: N }` | Scan `getExternalFilesDir(null)/local-databases/` for `.db/.sqlite/.sqlite3/.bin` files, return resource objects |
| `read_file` | `{ path: string }` | `{ data: string, size: number }` | Read file from external files dir, return base64-encoded content |
| `import_zip` | `{ uri: string }` | `{ resourceId: string, type: string, files: [...] }` | Import ZIP from SAF content:// URI, extract to local-databases/ |
| `get_external_files_dir` | none | `{ path: string }` | Return external files dir path for JS fallback paths |

#### Internal Methods

- `scanLocalDatabases(baseDir: File): List<ResourceObject>` — recursive walk (max depth 4), find primary DB per subdirectory, skip asset image dirs
- `buildResource(dir: File, dbFile: File, primaryDb: String): JsonObject` — extract resourceId, type, category from dir name + metadata.json
- `extractZip(uri: Uri): ResourceResult` — open `ContentResolver.openInputStream(uri)` → `ZipInputStream` → validate single top folder → extract to `local-databases/{resourceId}/` → backup if exists → rollback on failure
- `safeResolve(root: File, relPath: String): File` — canonical path traversal protection

### 2. `MainActivity.kt` — Registration

Register plugin in `onCreate()`:

```kotlin
class MainActivity : TauriActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        PluginManager.load(null, "filesystem", FileSystemPlugin(this), "{}")
    }
}
```

Plugin loads deferred — `plugin.load(webView)` called when `PluginManager.onWebViewCreated(webView)` fires after WebView initialization.

### 3. Frontend JS Integration Points

#### `fix_myqbanks.js`

Three changes:

**Resource discovery** (around line 851-877): Add Tauri Android path after Capacitor plugin check:
```js
if (window.__TAURI__) {
    const result = await window.__TAURI__.core.invoke('plugin:filesystem:list_databases');
    syncTauriResources(result.resources);
}
```

**File reading — `patchFetch()`** (around line 1196-1224): Add Tauri path:
```js
if (window.__TAURI__) {
    const result = await window.__TAURI__.core.invoke('plugin:filesystem:read_file', { path: rel });
    // result.data is base64 → Uint8Array → Response
}
```

**ZIP import** (around line 434-459): Add Tauri path. On Android, ZIP import must go through the plugin (not Rust `import_database_zip`) because the plugin writes to external storage `getExternalFilesDir()` while Rust writes to internal `dirs::data_dir()`. Different locations = fragmented DB pool.
```js
if (window.__TAURI__) {
    const buffer = await file.arrayBuffer();
    const result = await window.__TAURI__.core.invoke(
      'plugin:filesystem:import_zip',
      { data: Array.from(new Uint8Array(buffer)), name: file.name }
    );
    // result = { resourceId, type, files }
}
```

#### `imageInterceptor.js`

**Image resolution** (around line 87-113): Add Tauri path:
```js
if (window.__TAURI__) {
    const result = await window.__TAURI__.core.invoke('plugin:filesystem:read_file', { path: rel });
    // result.data base64 → Blob → blob:// URL
}
```

#### `runtime-bridge.js`

No change — `window.__TAURI__` detection already works. On Android Tauri, `isTauri()` returns `true` and loads `runtime-tauri.js` which provides `window.__TAURI__`.

## Data Flow

### Discovery
```
JS (fix_myqbanks.js)
  → invoke('plugin:filesystem:list_databases')
    → Rust JNI ipc()
      → PluginManager.runCommand()
        → FileSystemPlugin.listDatabases()
          → scan getExternalFilesDir(null)/local-databases/
  ← JSON resource objects
```

### File Read
```
JS (patchFetch/interceptor)
  → invoke('plugin:filesystem:read_file', { path })
    → same IPC path
      → FileSystemPlugin.readFile()
        → File(path).readBytes()
        → Base64.encode()
  ← { data: base64, size: N }
```

### ZIP Import

**Primary path — plugin receives bytes from JS:**
```
JS (file picker → File object)
  → file.arrayBuffer()
  → invoke('plugin:filesystem:import_zip', { data: [...], name: "archive.zip" })
    → FileSystemPlugin.importZip()
      → write bytes to temp file (cache dir)
      → ZipInputStream → extract to getExternalFilesDir()/local-databases/
      → validate single top folder, pick primary DB
      → backup existing → promote → rollback on failure
  ← { resourceId, type, files }
```

**Fallback — SAF content:// URI (older WebView):**
```
JS → invoke('plugin:filesystem:import_zip_uri', { uri: string })
  → FileSystemPlugin.importZipFromUri()
    → ContentResolver.openInputStream(uri) → same extract pipeline
  ← { resourceId, type, files }
```

## Error Handling

- All command methods wrapped in try/catch → `invoke.reject(msg)` on failure
- File not found → reject with `"FILE_NOT_FOUND"` + path
- ZIP malformed/no single top folder → reject with descriptive message
- ZIP import: backup existing resource before overwrite, restore on failure (same pattern as Capacitor)
- Path traversal: `safeResolve()` prevents reads outside `getExternalFilesDir()`

## Build Config

No changes needed:
- `:tauri-android` dependency already provides `app.tauri.plugin.*` API classes
- Plugin class autodiscovered at compile time in `app` module
- No new Gradle dependencies
- ProGuard: may need `-keep class com.mingming.app.plugins.** { *; }` in proguard rules if obfuscation strips the plugin

## Resource Object Format

Matches existing Capacitor plugin return format for compatibility:

```json
{
    "id": "unique-id",
    "resourceId": "uworld-step2-ck",
    "name": "UWorld Step 2 CK",
    "type": "qbank",
    "category": "qbank",
    "platform": "android",
    "storage_path": "/local-databases/uworld-step2-ck/",
    "localFile": "uworld-step2-ck/uworld.db",
    "files": ["uworld.db", "metadata.json", "media/image001.jpg"],
    "isAndroidFilesystem": true,
    "primaryDb": "uworld.db"
}
```

## Out of Scope

- Downloading/streaming remote files (app is fully offline)
- Writing/modifying databases (read-only access)
- File management UI (purely backend support)
- Desktop Tauri changes (already working)
