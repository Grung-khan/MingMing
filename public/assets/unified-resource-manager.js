// ----------------------------------------------------------------
// unified-resource-manager.js — Local resource manager (fully offline)
// ----------------------------------------------------------------
// Owns the ZIP-import pipeline, the imported-resources catalog
// (localStorage), catalog browsing helpers, and IndexedDB-backed
// legacy file access. The app is fully offline: resources come into
// existence only through ZIP import (Tauri native dialog / PWA folder
// picker) or the statically bundled local-databases catalog.
//
// Exports: UnifiedResourceManager, unifiedResourceManager, imported-
//          resource helpers (IMPORTED_RESOURCES_KEY, readImportedResources,
//          writeImportedResources, addImportedResources, ...)
// Imports: logger.js, helpers.js, runtime-bridge.js, constants.js,
//          local-storage-service.js, resource-event-emitter.js,
//          settings-config.js, platform-keys.js
// Used by: settings-config, session screens, database readers
// ----------------------------------------------------------------
import { logger as Xe } from "./logger.js";
import { safeLocalStorage as at } from "./helpers.js";
import { getRuntime } from './runtime-bridge.js';
import { LS_KEYS as He } from "./constants.js";
import { localStorageService as Br } from "./local-storage-service.js";
import { resourceEventEmitter as ms } from "./resource-event-emitter.js";
import { legacyPlatformFromName } from './platform-keys.js';
import { importDatabaseFile, wasmInvoke } from "./wasm-runtime.js";
import { unzipEntries } from "./zip-utils.js";


// === defineProperty helper ===
var e = Object.defineProperty, t = (t, r, s) => ((t, r, s) => r in t ? e(t, r, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: s
}) : t[r] = s)(t, "symbol" != typeof r ? r + "" : r, s);

// === Local constants and stubs ===
const globalScope = globalThis;

// Catalog service — delegates to settings-config loadCatalogResources()
const catalogLoaderService = new (class {
    constructor() { this._cache = null; this._loading = null; }
    async loadCatalog() {
        if (this._cache) return this._cache;
        if (this._loading) return this._loading;
        let resolve;
        this._loading = new Promise(r => { resolve = r; });
        try {
            const loader = window.__MM_CATALOG__?.loadCatalogResources || window.loadCatalogResources;
            const resources = typeof loader === "function" ? await loader() : [];
            this._cache = resources;
            resolve(this._cache);
        } catch (e) {
            console.error("[CatalogService] Failed to load catalog:", e);
            this._loading = null; resolve([]);
        }
        return this._cache || [];
    }
    async initialize() {}
    async getCatalog() { return this.loadCatalog(); }
    async getResources(e) { return this.loadCatalog(); }
    async getResourcesPreferCache(e) { return this.loadCatalog(); }
    async getResourcesByType(e) { return this.loadCatalog(); }
    async getResourcesByTypePreferCache(e) { return this.loadCatalog(); }
    async getResource(e) { return (await this.loadCatalog()).find(r => r.id === e) || null; }
    async searchResources(e) {
        const all = await this.loadCatalog();
        const q = (e || "").toLowerCase();
        return q ? all.filter(r => (r.name || "").toLowerCase().includes(q) || (r.description || "").toLowerCase().includes(q)) : all;
    }
    async getFeaturedResources() { return (await this.loadCatalog()).filter(r => r.isFeatured); }
    async refreshCatalogInBackground() { this._cache = null; await this.loadCatalog(); }
    clearCache() { this._cache = null; this._loading = null; }
})();

// Bridge local-resources-ready event to catalog refresh.
// Don't re-enter loadCatalogResources here: settings-config dispatches this
// at the end of loadCatalogResources, and calling back into it causes a
// Firefox sync recursion loop.
// Named + flag-guarded so dispose() can remove exactly this listener
// and initialize() can re-install it after teardown (see class below);
// installed at import as before — boot behavior unchanged.
const onLocalResourcesReady = () => {
    const resources = window.__LOCAL_RESOURCES__ || catalogLoaderService._cache || [];
    catalogLoaderService._cache = resources;
    catalogLoaderService._loading = null;
    ms.emitCatalogRefreshed(resources.length, resources);
};
let catalogBridgeInstalled = false;
function installCatalogBridge() {
    if (catalogBridgeInstalled || typeof window === "undefined") return;
    window.addEventListener("local-resources-ready", onLocalResourcesReady);
    catalogBridgeInstalled = true;
}
function uninstallCatalogBridge() {
    if (!catalogBridgeInstalled) return;
    catalogBridgeInstalled = false;
    if (typeof window !== "undefined") window.removeEventListener("local-resources-ready", onLocalResourcesReady);
}
installCatalogBridge();

// Keep catalog reads in one module: catalogLoaderService (above) is the only
// reader of loadCatalogResources(); the deprecated on-disk forward stub for it
// was removed with the Electron download pipeline.

// ---------------------------------------------------------------------------
// Cluster 1 — Imported-resources / resource-model helpers
// (Canonical home; migrated from fix_myqbanks.js F3. fix_myqbanks keeps thin
//  local delegating copies for its own load-time/runtime patches until F7.)
// ---------------------------------------------------------------------------
const IMPORTED_RESOURCES_KEY = "MM_imported_resources_catalog";
const MM_RESOURCE_DIR_BY_ID = new Map;

function readImportedResources() {
    try {
        const raw = localStorage.getItem(IMPORTED_RESOURCES_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
        return [];
    }
}
function writeImportedResources(resources) {
    try {
        localStorage.setItem(IMPORTED_RESOURCES_KEY, JSON.stringify(resources || [])); // failure is logged in the catch
        return true;
    } catch (error) {
        Xe.error("Failed to persist the imported resources catalog", error, "UnifiedResourceManager");
        return false;
    }
}

// Sources that come from a live filesystem/IPC scan of the resource folder.
// A live entry wins over an index.json or imported copy of the same id.
const LIVE_CATALOG_SOURCES = new Set([
    "tauri-desktop-local-databases",
    "tauri-android-local-databases",
    "android-local-databases",
    "electron-userdata",
]);

/**
 * Pure merge/prune step for the local resource catalog.
 *
 * `liveScanOk` is true only when every attempted live scan resolved. When it
 * is false (a scan threw, or one of several failed) nothing is pruned: a
 * failed scan must never look like "the user deleted every resource".
 * A resolved scan that returns zero resources IS authoritative and prunes.
 */
function reconcileCatalogSources(raw, { liveScanIds, liveScanOk, normId } = {}) {
    const normalize = typeof normId === "function" ? normId : value => String(value || "");
    const liveIds = liveScanIds instanceof Set ? liveScanIds : new Set(liveScanIds || []);
    const byId = new Map;
    for (const resource of Array.isArray(raw) ? raw : []) {
        if (!resource || typeof resource !== "object") continue;
        const id = normalize(resource.id || resource.resourceId);
        if (!id) continue;
        resource.id = id;
        resource.resourceId = id;
        const existing = byId.get(id) || {};
        const existingIsLive = LIVE_CATALOG_SOURCES.has(existing.__source);
        byId.set(id, existingIsLive ? existing : { ...existing, ...resource });
    }
    const resources = [];
    const pruned = [];
    for (const resource of byId.values()) {
        const id = resource.id || resource.resourceId;
        if (liveScanOk && !liveIds.has(id)) {
            pruned.push(resource);
            continue;
        }
        resources.push(resource);
    }
    const survivingImported = resources.filter(resource => resource.__source === "imported");
    return { resources, survivingImported, pruned };
}
function addImportedResources(resources) {
    const next = Array.isArray(resources) ? resources : [];
    if (!next.length) return 0;
    const current = readImportedResources();
    const byId = new Map;
    for (const r of current) {
        const id = r && (r.id || r.resourceId);
        if (id) byId.set(String(id), r);
    }
    for (const r of next) {
        const id = r && (r.id || r.resourceId);
        if (!id) continue;
        byId.set(String(id), {
            ...r,
            __source: "imported"
        });
    }
    const merged = Array.from(byId.values());
    writeImportedResources(merged);
    return next.length;
}
function isAndroidCachedResource(resource) {
    if (!resource) return false;
    const path = String(resource.storage_path || resource.remoteUrl || "");
    return resource.isAndroidFilesystem === true || resource.__source === "android-local-databases" || path.startsWith("local-databases/");
}
function syncAndroidImportedResources(resources) {
    const normalized = (Array.isArray(resources) ? resources : []).map(buildImportedResource).filter(Boolean);
    const current = readImportedResources();
    const nextIds = new Set(normalized.map(resource => String(resource.id || resource.resourceId)).filter(Boolean));
    let removed = 0;
    const byId = new Map;
    for (const resource of current) {
        const id = resource && (resource.id || resource.resourceId);
        if (!id) continue;
        if (isAndroidCachedResource(resource) && !nextIds.has(id)) {
            removed += 1;
            continue;
        }
        byId.set(String(id), resource);
    }
    for (const resource of normalized) {
        const id = resource && (resource.id || resource.resourceId);
        if (!id) continue;
        byId.set(String(id), {
            ...resource,
            isAndroidFilesystem: true,
            __source: "android-local-databases"
        });
    }
    writeImportedResources(Array.from(byId.values()));
    const count = normalized.length;
    return {
        count: count,
        removed: removed,
        resources: normalized,
        changed: removed > 0 || count > 0
    };
}
function canonicalId(value) {
    return String(value || "").toLowerCase().replace(/medicine/g, "med").replace(/[^a-z0-9]/g, "");
}
function parseLocalDirFromPath(pathValue) {
    const value = String(pathValue || "");
    const match = value.match(/local-databases\/([^/\\]+)\//i);
    return match ? match[1] : "";
}
function resolveResourceDir(resourceId) {
    const id = String(resourceId || "");
    if (!id) return id;
    if (MM_RESOURCE_DIR_BY_ID.has(id)) return MM_RESOURCE_DIR_BY_ID.get(id);
    const canonical = canonicalId(id);
    for (const [key, dir] of MM_RESOURCE_DIR_BY_ID.entries()) {
        if (canonicalId(key) === canonical) return dir;
    }
    return id;
}
function titleFromId(id) {
    return String(id || "").split("-").map(part => part ? part.charAt(0).toUpperCase() + part.slice(1) : part).join(" ");
}
function resourceType(resource) {
    // Manifest is authoritative for type. Without a manifest, do not infer
    // library/flashcard from name/id — fallback to qbank adapter.
    const manifest = resource && resource.manifest;
    if (manifest && typeof manifest === "object" && manifest.type) return String(manifest.type).toLowerCase();
    const explicit = String((resource && (resource.type || resource.category)) || "").toLowerCase();
    if (resource && resource.__source === "imported") {
        // imported records may carry an explicit type; trust it only if it came
        // from a manifest-backed import (manifest field present) — handled above.
    }
    if (explicit === "ccs" || explicit === "ccs-cases") return "ccs";
    if (explicit.includes("qbank") || explicit === "question-bank" || explicit === "question-banks") return "qbank";
    // No manifest: qbank fallback (libs/flashcards must ship manifests).
    return "qbank";
}
/**
 * Platform: manifest wins when present. Without manifest, resolve as qbank.
 */
function platformFromId(id, type, manifest) {
    if (manifest && typeof manifest === "object") {
        if (manifest.platform) return String(manifest.platform).toLowerCase();
    }
    return legacyPlatformFromName(id, type || "qbank");
}
function sanitizeResourceId(value) {
    return String(value || "").toLowerCase().trim().replace(/\.(zip|db|sqlite|sqlite3|bin)$/i, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `imported-${Date.now()}`;
}
function buildImportedResource(entry) {
    const id = sanitizeResourceId(entry.id || entry.resourceId || entry.localDir || entry.name);
    const files = Array.isArray(entry.files) ? entry.files.filter(Boolean) : [];
    // v0.15: a validated manifest rides along verbatim from
    // import_database_zip_from_path / list_local_databases. It wins over the
    // legacy name-sniffed fields wherever it declares them.
    // Manifest is authoritative. Without it, preserve an explicit type when
    // present (defensive for CCS and other imported resources) and only fall
    // back to qbank when nothing is declared.
    const manifest = entry.manifest && typeof entry.manifest === "object" && !Array.isArray(entry.manifest) ? entry.manifest : null;
    const localFile = (manifest && manifest.primaryDb) || entry.localFile || files[0] || `${id}.db`;
    const explicitType = String(entry.type || entry.category || "").toLowerCase();
    const type = manifest && manifest.type
        ? String(manifest.type).toLowerCase()
        : (explicitType === "ccs" || explicitType === "ccs-cases") ? "ccs"
        : (explicitType === "library" || explicitType === "libraries") ? "library"
        : (explicitType === "flashcard" || explicitType === "flashcards") ? "flashcard"
        : (explicitType === "qbank" || explicitType === "question-bank" || explicitType === "question-banks") ? "qbank"
        : "qbank";
    // `adapter` routes; `platform` is optional display metadata. Folding the
    // adapter into `platform` is what killed every platform-keyed reader gate
    // (plan 2026-11-16 §2.1).
    const adapter = manifest ? (manifest.adapter || null) : null;
    // A declared resource never has its publisher guessed: `platform` is
    // optional display metadata, "other" is the honest default.
    const platform = manifest ? (manifest.platform || "other") : (entry.platform || legacyPlatformFromName(id, type || "qbank"));
    const size = Number(entry.size_bytes || entry.size || manifest?.sizeBytes || 0) || 0;
    const localDir = entry.localDir || id;
    const displayName = (manifest && manifest.displayName) || entry.display_name || entry.name || titleFromId(id);
    return {
        id: id,
        resourceId: id,
        name: displayName,
        display_name: displayName,
        category: type === "qbank" ? "question-banks" : type === "library" ? "libraries" : type === "flashcard" ? "flashcards" : type === "ccs" ? "ccs-cases" : "question-banks",
        type: type,
        platform: platform,
        adapter: adapter,
        version: (manifest && manifest.version) || entry.version || "local",
        size: size,
        size_bytes: size,
        storage_path: `local-databases/${localDir}/${localFile}`,
        remoteUrl: `local-databases/${localDir}/${localFile}`,
        files: files.length ? files : [ localFile ],
        localDir: localDir,
        localFile: localFile,
        tags: (manifest && Array.isArray(manifest.tags) && manifest.tags.length ? [...manifest.tags] : [platform, type, "local", "imported"].filter(Boolean)),
        isDownloaded: true,
        downloaded: true,
        installed: true,
        downloadStatus: "downloaded",
        status: "downloaded",
        isAndroidFilesystem: !!entry.isAndroidFilesystem,
        ...(manifest ? { manifest } : {})
    };
}

// Namespace object published on window for cross-module consumers and legacy
// fix_myqbanks delegation (classic script cannot import).
const importedResourceHelpers = {
    IMPORTED_RESOURCES_KEY,
    readImportedResources,
    writeImportedResources,
    reconcileCatalogSources,
    addImportedResources,
    isAndroidCachedResource,
    syncAndroidImportedResources,
    canonicalId,
    parseLocalDirFromPath,
    resolveResourceDir,
    titleFromId,
    resourceType,
    platformFromId,
    sanitizeResourceId,
    buildImportedResource,
};
// Published for fix_myqbanks + other classic/global consumers.
// Guarded so initialize() can re-publish after dispose() unpublishes.
function publishImportedResourceHelpers() {
    if (typeof window !== "undefined" && !window.__MM_IMPORTED_RESOURCES_HELPERS__) {
        window.__MM_IMPORTED_RESOURCES_HELPERS__ = importedResourceHelpers;
    }
}
publishImportedResourceHelpers();

const UnifiedResourceManager = class e {
    constructor() {
        t(this, "isInitialized", !1);
    }
    static getInstance() {
        return e.instance || (e.instance = new e), e.instance;
    }
    async initialize() {
        if (!this.isInitialized) try {
            // installCatalogBridge/publishImportedResourceHelpers are
            // no-ops on the boot path (already installed/published at
            // import); they restore the wiring after dispose().
            await Br.initialize(), this.isInitialized = !0, installCatalogBridge(), publishImportedResourceHelpers();
        } catch (e) {
            throw Xe.error("Failed to initialize Unified Resource Manager", {
                error: e
            }), e;
        }
    }
    // Teardown symmetry for initialize() (this class's lifecycle
    // idiom). Removes the catalog bridge listener, clears the catalog
    // cache, and unpublishes the helpers global — only if it still
    // points at ours. WHY the singleton is not reset: importers hold
    // the live `unifiedResourceManager` binding, so nulling the
    // instance would orphan them; isInitialized=false routes the next
    // ensureInitialized() back through initialize() above. Idempotent.
    dispose() {
        uninstallCatalogBridge();
        catalogLoaderService.clearCache();
        if (typeof window !== "undefined" && window.__MM_IMPORTED_RESOURCES_HELPERS__ === importedResourceHelpers) {
            delete window.__MM_IMPORTED_RESOURCES_HELPERS__;
        }
        this.isInitialized = false;
    }
    async getResources(e) {
        return await this.ensureInitialized(), catalogLoaderService.getResources(e);
    }
    async getResourcesPreferCache(e) {
        return await this.ensureInitialized(), catalogLoaderService.getResourcesPreferCache(e);
    }
    async getResourcesByType(e) {
        return await this.ensureInitialized(), catalogLoaderService.getResourcesByType(e);
    }
    async getResourcesByTypePreferCache(e) {
        return await this.ensureInitialized(), catalogLoaderService.getResourcesByTypePreferCache(e);
    }
    async getResource(e) {
        return await this.ensureInitialized(), catalogLoaderService.getResource(e);
    }
    async searchResources(e) {
        return await this.ensureInitialized(), catalogLoaderService.searchResources(e);
    }
    async getCatalog(e) {
        return await this.ensureInitialized(), catalogLoaderService.getCatalog(e);
    }
    async getCatalogPreferCache() {
        return await this.ensureInitialized(), catalogLoaderService.getCatalog();
    }
    async getCatalogPreferCache() {
        return await this.ensureInitialized(), catalogLoaderService.getCatalog();
    }
    async deleteResource(e, t = {}) {
        await this.ensureInitialized();
        try {
            if (!1 !== t.deleteFromLocal) {
                const n = await this.openIndexedDB();
                await this.deleteResourceFromIndexedDB(n, e), await Br.deleteQuestions(e);
            }
            at.removeItem(He.resourceManifest(e)) || Xe.warn("Resource manifest could not be removed", {
                resourceId: e
            }, "UnifiedResourceManager");
            const r = await this.getResource(e);
            ms.emitResourceDeleted(e, r?.name || e);
        } catch (n) {
            throw Xe.error("Failed to delete resource", {
                resourceId: e,
                error: n
            }), n;
        }
    }
    async deleteResourceFromIndexedDB(e, t) {
        await new Promise((r, s) => {
            const a = e.transaction([ "resource_manifests" ], "readwrite").objectStore("resource_manifests").delete(t);
            a.onsuccess = () => r(), a.onerror = () => s(a.error);
        }), await new Promise((r, s) => {
            const a = e.transaction([ "resource_files" ], "readwrite").objectStore("resource_files").index("resourceId").openCursor(IDBKeyRange.only(t));
            a.onsuccess = e => {
                const t = e.target.result;
                t ? (t.delete(), t.continue()) : r();
            }, a.onerror = () => s(a.error);
        });
    }
    async requestStoragePersistence(e, t) {
        try {
            if (!navigator.storage?.persist) return Xe.warn("Storage persistence API not available", {}, "UnifiedResourceManager"), 
            !1;
            if (await navigator.storage.persisted()) return Xe.debug("Storage is already persistent", {}, "UnifiedResourceManager"), 
            !0;
            const r = await navigator.storage.persist();
            return r ? Xe.info("Storage persistence granted — resources will not be evicted by the browser", {
                resourceId: e,
                resourceSize: t ? `${(t / 1024 / 1024).toFixed(0)}MB` : void 0
            }, "UnifiedResourceManager") : Xe.warn("Storage persistence was NOT granted by the browser. Large resource stores may be evicted if the device runs low on disk space. Consider using the desktop app for large qbanks.", {
                resourceId: e,
                resourceSize: t ? `${(t / 1024 / 1024).toFixed(0)}MB` : void 0
            }, "UnifiedResourceManager"), r;
        } catch (r) {
            return Xe.warn("Failed to request storage persistence", {
                error: r
            }, "UnifiedResourceManager"), !1;
        }
    }
    async openIndexedDB() {
        const e = "MingMingResources";
        const open = (name, version) => new Promise((t, r) => {
            const s = indexedDB.open(name, version);
            s.onerror = () => r(new Error("Failed to open IndexedDB")), s.onsuccess = () => {
                const a = s.result, n = a.objectStoreNames.contains("resource_files"), o = a.objectStoreNames.contains("resource_manifests");
                if (!n || !o) {
                    Xe.warn("IndexedDB opened but stores still missing. Will retry with version bump."), 
                    a.close();
                    const s = indexedDB.open(name, 5);
                    return s.onerror = () => r(new Error("Failed to upgrade IndexedDB")), s.onsuccess = () => {
                        const e = s.result;
                        e.objectStoreNames.contains("resource_manifests") || Xe.error("IndexedDB upgrade failed to create stores. Data may be inaccessible."), 
                        t(e);
                    }, void (s.onupgradeneeded = e => {
                        const t = e.target.result;
                        this.createObjectStores(t);
                    });
                }
                t(a);
            }, s.onupgradeneeded = e => {
                const t = e.target.result;
                this.createObjectStores(t);
            };
        });
        try {
            return await open(e, 4);
        } catch (err) {
            Xe.warn("Failed to open IndexedDB store MingMingResources", { error: err });
            throw err;
        }
    }
    createObjectStores(e) {
        e.objectStoreNames.contains("resource_files") || e.createObjectStore("resource_files", {
            keyPath: [ "resourceId", "filePath" ]
        }).createIndex("resourceId", "resourceId", {
            unique: !1
        }), e.objectStoreNames.contains("resource_manifests") || e.createObjectStore("resource_manifests", {
            keyPath: "resourceId"
        });
    }
    async ensureInitialized() {
        this.isInitialized || await this.initialize();
    }
    async refreshCatalog() {
        await catalogLoaderService.refreshCatalogInBackground();
    }
    async isResourceInstalled(e) {
        try {
            await this.ensureInitialized();
            // Fully offline: a resource is installed when the catalog knows it
            // (ZIP import / bundled local-databases), or when a legacy manifest
            // from the retired download pipeline is still intact and readable.
            const catalog = await this.getCatalog();
            if (catalog.some(r => r.id === e || r.resourceId === e)) return true;
            const idb = await this.openIndexedDB();
            const manifest = await this.getManifestFromIndexedDB(idb, e);
            if (manifest && manifest.files && manifest.files.length > 0) {
                return !!(await this.getFileFromIndexedDB(idb, e, manifest.files[0]));
            }
            try {
                const raw = at.getItem(He.resourceManifest(e));
                if (raw) {
                    const legacy = JSON.parse(raw);
                    if (legacy && legacy.files && legacy.files.length > 0) return true;
                }
            } catch {}
            return false;
        } catch (err) {
            return Xe.error("Error checking resource installation", {
                resourceId: e,
                error: err
            }), !1;
        }
    }
    async getResourceFile(e, t) {
        try {
            const n = await this.openIndexedDB(), l = await this.getFileFromIndexedDB(n, e, t);
            return l;
        } catch (a) {
            return Xe.error("Error retrieving resource file", {
                resourceId: e,
                filePath: t,
                error: a
            }), null;
        }
    }
    async getManifestFromIndexedDB(e, t) {
        return new Promise((r, s) => {
            const a = e.transaction([ "resource_manifests" ], "readonly").objectStore("resource_manifests").get(t);
            a.onsuccess = () => r(a.result || null), a.onerror = () => s(a.error);
        });
    }
    async getFileFromIndexedDB(e, t, r) {
        return new Promise((s, a) => {
            const n = e.transaction([ "resource_files" ], "readonly").objectStore("resource_files").get([ t, r ]);
            n.onsuccess = () => {
                const e = n.result;
                if (!e || !e.data) return void s(null);
                const a = e.data;
                if (a instanceof Uint8Array) s(a); else if (a instanceof ArrayBuffer) s(new Uint8Array(a)); else if ("object" == typeof a && null !== a && "buffer" in a) {
                    const e = a;
                    s(new Uint8Array(e.buffer, e.byteOffset ?? 0, e.byteLength ?? e.buffer.byteLength));
                } else Xe.warn("Unexpected data type from IndexedDB", {
                    resourceId: t,
                    filePath: r,
                    type: typeof a
                }), s(null);
            }, n.onerror = () => a(n.error);
        });
    }
    // Register/reconcile imported resources (exposed for the Database Refresh
    // UI path previously served by window.MingMingZipImporter.registerResources).
    registerResources(resources) {
        if (!Array.isArray(resources)) resources = [];
        const synced = syncAndroidImportedResources(resources);
        // Invalidate catalog cache so a following read reflects the change
        if (typeof window.__MM_CATALOG__?.resetCatalogCache === "function") {
            window.__MM_CATALOG__.resetCatalogCache();
        }
        return synced;
    }
    listImported() {
        return readImportedResources();
    }
    clearImported() {
        writeImportedResources([]);
    }
    // Cluster 3 — ZIP import pipeline (F3 migration).
    // progressCb optional: function receiving {phase, ...extra} progress objects
    // (importing/scanning/copying/done/error — same shapes fix_myqbanks emitted).
    // options.optional: { signal: AbortSignal } for cancellation
    async importDatabaseZipFromPicker(progressCb, options) {
        const _progressCb = typeof progressCb === "function" ? progressCb : null;
        const _progress = (phase, extra) => {
            if (_progressCb) _progressCb(Object.assign({ phase: phase }, extra));
        };
        const signal = options && options.signal;
        // Tauri: native file picker → path → Rust import_database_zip_from_path
        // (ROADMAP §P2c item 6: the ZIP never crosses the IPC boundary any
        // more). The angled input + chunked base64 write stays as the fallback
        // for a runtime whose dialog plugin is not registered.
        if (window.__TAURI__) {
            const tauriDialog = window.__TAURI__.dialog;
            if (tauriDialog && typeof tauriDialog.open === "function") {
                const invoke = window.__TAURI__.core.invoke;
                const listen = window.__TAURI__.event.listen;
                Xe.info("[unifiedResourceManager] Tauri ZIP import (native path-based)");
                try {
                    const zipPath = await tauriDialog.open({
                        multiple: false,
                        directory: false,
                        title: "Import a question bank ZIP",
                        filters: [{ name: "ZIP archive", extensions: ["zip"] }]
                    });
                    if (!zipPath) return { count: 0, resources: [], cancelled: true };
                    if (signal && signal.aborted) throw new Error("USER_CANCELLED");
                    _progress("writing", { detail: "Preparing ZIP file...", done: 0, total: 0 });
                    // The chunked flow cleaned up its own temp copy; the native
                    // path reads the user's file where it sits — nothing to
                    // remove, and no temp-chunk cleanup applies here.
                    // Android: the dialog plugin returns a content:// URI
                    // (scoped storage); std::fs cannot read it and the Rust
                    // command answers ZIP_FILE_NOT_FOUND. The Kotlin bridge
                    // resolves the URI once and stages a real file in the app
                    // cache — after that the normal path to
                    // import_database_zip_from_path applies, unchanged, still
                    // with no base64 round trip (ROADMAP §P2c item 6). Known
                    // since the stage had no dialog plugin: 0.13.5 Android
                    // imported via the chunked input flow, which is why the
                    // URI case only showed up here.
                    let bridge = null;
                    let tempPath = null;
                    let effZipPath = zipPath;
                    if (typeof zipPath === "string" && zipPath.startsWith("content://")) {
                        bridge = window.MingMingFileSystem;
                        if (!bridge || typeof bridge.copyUriToTemp !== "function") {
                            throw new Error("NO_ANDROID_FILESYSTEM_BRIDGE");
                        }
                        const res = JSON.parse(bridge.copyUriToTemp(zipPath));
                        if (res.error) throw new Error(res.error);
                        tempPath = res.path;
                        effZipPath = tempPath;
                    }
                    let unlisten = null;
                    try {
                        unlisten = await listen('import-progress', (event) => {
                            if (_progressCb) _progressCb(event.payload);
                        });
                        const result = await invoke('import_database_zip_from_path', { zipPath: effZipPath });
                        const resources = Array.isArray(result?.resources) ? result.resources : [];
                        const normalized = resources.map(buildImportedResource).filter(Boolean);
                        const count = addImportedResources(normalized);
                        return this._afterImport({ count, resources: normalized });
                    } finally {
                        if (unlisten) { try { unlisten(); } catch (_) {} }
                        if (tempPath && bridge) { try { bridge.deleteTempFile(tempPath); } catch (_) {} }
                    }
                } catch (e) {
                    if (signal && signal.aborted && e && e.message === "USER_CANCELLED") {
                        Xe.info("[unifiedResourceManager] Tauri ZIP import aborted by user");
                    } else {
                        Xe.error("[unifiedResourceManager] Tauri ZIP import failed:", e);
                    }
                    throw e;
                }
            }
            Xe.info("[unifiedResourceManager] Tauri ZIP import (chunked path-based fallback)");
            const invoke = window.__TAURI__.core.invoke;
            const listen = window.__TAURI__.event.listen;
            const CHUNK_SIZE = 10 * 1024 * 1024; // 10MB per chunk
            const bufferToBase64 = (uint8Array) => {
                let binary = '';
                const sub = 65536;
                for (let i = 0; i < uint8Array.length; i += sub) {
                    binary += String.fromCharCode.apply(null, uint8Array.subarray(i, Math.min(i + sub, uint8Array.length)));
                }
                return btoa(binary);
            };
            return new Promise((resolve, reject) => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.zip';
                input.style.display = 'none';
                document.body.appendChild(input);
                input.addEventListener('change', async () => {
                    let unlisten = null;
                    let tempPath = null;
                    let tempFilename = null;
                    try {
                        const file = input.files?.[0];
                        if (!file) { resolve({ count: 0, resources: [], cancelled: true }); return; }

                        // Yield to event loop so React can render the modal before heavy work
                        _progress("writing", { detail: "Preparing ZIP file...", done: 0, total: file.size });
                        await new Promise(r => setTimeout(r, 0));

                        if (signal && signal.aborted) { reject(new Error("USER_CANCELLED")); return; }

                        const timestamp = Date.now();
                        tempFilename = `${timestamp}.zip`;
                        const totalChunks = Math.ceil(file.size / CHUNK_SIZE);

                        for (let i = 0; i < totalChunks; i++) {
                            if (signal && signal.aborted) { reject(new Error("USER_CANCELLED")); return; }

                            const start = i * CHUNK_SIZE;
                            const end = Math.min(start + CHUNK_SIZE, file.size);
                            const chunk = new Uint8Array(await file.slice(start, end).arrayBuffer());
                            const b64 = bufferToBase64(chunk);

                            await invoke('write_zip_chunk', { data: b64, filename: tempFilename });

                            _progress("writing", {
                                detail: `Sending chunk ${i + 1}/${totalChunks}...`,
                                done: end,
                                total: file.size
                            });
                        }

                        if (signal && signal.aborted) { reject(new Error("USER_CANCELLED")); return; }

                        tempPath = await invoke('finalize_zip_chunks', { filename: tempFilename });

                        unlisten = await listen('import-progress', (event) => {
                            const payload = event.payload;
                            if (_progressCb) {
                                _progressCb(payload);
                            }
                        });

                        const result = await invoke('import_database_zip_from_path', { zipPath: tempPath });
                        const resources = Array.isArray(result?.resources) ? result.resources : [];
                        const normalized = resources.map(buildImportedResource).filter(Boolean);
                        const count = addImportedResources(normalized);
                        resolve({ count, resources: normalized });
                    } catch (e) {
                        if (signal && signal.aborted && e && e.message === "USER_CANCELLED") {
                            Xe.info("[unifiedResourceManager] Tauri ZIP import aborted by user");
                        } else {
                            Xe.error("[unifiedResourceManager] Tauri ZIP import failed:", e);
                        }
                        reject(e);
                    } finally {
                        if (unlisten) { try { unlisten(); } catch (_) {} }
                        if (tempFilename) { try { await invoke('remove_zip_chunks', { filename: tempFilename }); } catch (_) {} }
                        input.remove();
                    }
                });
                input.addEventListener('cancel', () => {
                    input.remove();
                    resolve({ count: 0, resources: [] });
                });
                input.click();
            }).then(output => this._afterImport(output));
        }
        const rt = getRuntime();
        if (rt && typeof rt.importDatabaseZip === "function") {
            const result = await rt.importDatabaseZip();
            const resources = Array.isArray(result && result.resources) ? result.resources : result && result.resource ? [ result.resource ] : [];
            const normalized = resources.map(buildImportedResource).filter(Boolean);
            const count = addImportedResources(normalized);
            return this._afterImport({ count: count, resources: normalized });
        }
        // Web/PWA BYO import: pick .db/.sqlite/.sqlite3/.zip files and store in
        // browser storage (OPFS/IndexedDB via WASM DB worker). No folder picker.
        return this._importWebFiles(_progress, _progressCb, signal);
    }

    async _importWebFiles(_progress, _progressCb, signal) {
        _progress("importing", { detail: "Choose a database file (.zip, .db, .sqlite, .sqlite3)..." });
        const files = await new Promise((resolve) => {
            const input = document.createElement("input");
            input.type = "file";
            input.multiple = true;
            input.accept = ".zip,.db,.sqlite,.sqlite3,.bin";
            input.style.display = "none";
            document.body.appendChild(input);
            input.addEventListener("change", () => { const list = Array.from(input.files || []); input.remove(); resolve(list); }, { once: true });
            input.addEventListener("cancel", () => { input.remove(); resolve([]); }, { once: true });
            input.click();
        });
        if (!files.length) return { count: 0, resources: [], cancelled: true };
        const normalized = [];
        let fileDone = 0;
        for (const file of files) {
            if (signal && signal.aborted) throw new Error("USER_CANCELLED");
            const name = String(file.name || "database");
            const lower = name.toLowerCase();
            const sizeMb = (file.size / 1048576).toFixed(1);
            _progress("reading", { detail: `File ${fileDone + 1}/${files.length}: ${name} (${sizeMb} MB)`, done: fileDone, total: files.length, fileName: name });
            try {
                if (lower.endsWith(".zip")) {
                    const entries = await this._importZipToBrowser(file, _progress, signal, fileDone, files.length);
                    normalized.push(...entries);
                } else if (/\.(db|sqlite|sqlite3|bin)$/.test(lower)) {
                    const entry = await this._importDbToBrowser(file, _progress, fileDone, files.length);
                    if (entry) normalized.push(entry);
                } else {
                    _progress("importing", { detail: `Skipped unsupported file: ${name}` });
                }
            } catch (e) {
                Xe.error("[unifiedResourceManager] Web import failed for file:", name, e);
                throw e;
            }
            fileDone++;
        }
        _progress("registering", { detail: `Registering ${normalized.length} resource(s)...`, done: files.length, total: files.length });
        const count = addImportedResources(normalized);
        _progress("done", { detail: count > 0 ? `Imported ${count} resource(s) into browser storage` : "No resources imported", done: files.length, total: files.length });
        return this._afterImport({ count, resources: normalized });
    }

    async _importDbToBrowser(file, _progress, fileDone = 0, fileTotal = 1) {
        const name = String(file.name || "database");
        const baseName = name.replace(/\.(db|sqlite|sqlite3|bin)$/i, "");
        const id = sanitizeResourceId(baseName);
        const sizeMb = (file.size / 1048576).toFixed(1);
        _progress("reading", { detail: `Reading ${name} (${sizeMb} MB)...`, done: fileDone, total: fileTotal, fileName: name });
        _progress("storing", { detail: `Storing ${name} in browser database storage...`, done: fileDone, total: fileTotal, fileName: name });
        await importDatabaseFile(file, id);
        _progress("registering", { detail: `Registering ${baseName}...`, done: fileDone, total: fileTotal, fileName: name });
        return buildImportedResource({
            id, resourceId: id, name: titleFromId(id), display_name: baseName, localDir: id, localFile: name,
            files: [name], type: resourceType({ id, type: "", files: [name] }), platform: platformFromId(id, resourceType({ id, type: "", files: [name] })),
            size: file.size, __source: "browser-import",
        });
    }

    async _importZipToBrowser(file, _progress, signal, fileDone = 0, fileTotal = 1) {
        const name = String(file.name || "archive.zip");
        const sizeMb = (file.size / 1048576).toFixed(1);
        _progress("reading", { detail: `Reading ZIP ${name} (${sizeMb} MB)...`, done: fileDone, total: fileTotal, fileName: name });
        const buffer = new Uint8Array(await file.arrayBuffer());
        if (signal && signal.aborted) throw new Error("USER_CANCELLED");

        _progress("parsing", { detail: `Parsing ZIP archive ${name}...`, done: fileDone, total: fileTotal, fileName: name });
        let extracted = 0;
        const entries = await unzipEntries(buffer, async (entry, n, totalEntries) => {
            extracted = n;
            if (_progress) _progress("extracting", { detail: `Extracting ${entry.name.split("/").pop() || entry.name} (${n}/${totalEntries})`, done: n, total: totalEntries, fileName: entry.name });
        });
        if (signal && signal.aborted) throw new Error("USER_CANCELLED");
        _progress("extracting", { detail: `Extracted ${entries.length} files from ${name}`, done: entries.length, total: entries.length, fileName: name });

        // Group by top-level folder (Tauri expects single top-level folder).
        const groups = new Map();
        for (const e of entries) {
            const parts = String(e.name).split("/").filter(Boolean);
            if (parts.length < 2) continue;
            const top = parts[0];
            if (!groups.has(top)) groups.set(top, []);
            groups.get(top).push({ ...e, relPath: parts.slice(1).join("/"), top });
        }
        if (!groups.size) {
            const top = name.replace(/\.zip$/i, "");
            groups.set(top, entries.map(e => ({ ...e, relPath: e.name, top })));
        }

        const out = [];
        let groupIdx = 0;
        for (const [top, files] of groups.entries()) {
            if (signal && signal.aborted) throw new Error("USER_CANCELLED");
            groupIdx++;
            const manifestEntry = files.find(f => f.relPath === "manifest.json" || f.relPath.endsWith("/manifest.json"));
            let manifest = null;
            if (manifestEntry) { try { manifest = JSON.parse(new TextDecoder().decode(manifestEntry.data)); } catch {} }
            const dbFiles = files.filter(f => /\.(db|sqlite|sqlite3|bin)$/i.test(f.relPath) && !/-(wal|shm)$/i.test(f.relPath));
            if (!dbFiles.length) continue;
            let primary = dbFiles[0];
            if (manifest && manifest.primaryDb) {
                const byManifest = dbFiles.find(f => f.relPath === manifest.primaryDb || f.relPath.endsWith("/" + manifest.primaryDb) || f.relPath.split("/").pop() === manifest.primaryDb);
                if (byManifest) primary = byManifest;
            } else {
                primary = dbFiles.slice().sort((a, b) => (b.size || b.data.length) - (a.size || a.data.length))[0];
            }
            const resourceId = sanitizeResourceId((manifest && (manifest.id || manifest.resourceId)) || top);
            const dbMb = ((primary.data?.length || 0) / 1048576).toFixed(1);
            _progress("storing", { detail: `Storing database ${resourceId} (${dbMb} MB) in browser storage...`, done: groupIdx - 1, total: groups.size, fileName: primary.relPath.split("/").pop() });
            await wasmInvoke("import_database", { id: resourceId, bytes: primary.data, schema: manifest && manifest.schema ? manifest.schema : null });

            const assetFiles = files.filter(f => !(/\.(db|sqlite|sqlite3|bin)$/i.test(f.relPath) && !/-(wal|shm)$/i.test(f.relPath)));
            if (window.__PWA_DB_STORE__ && assetFiles.length) {
                let stored = 0;
                for (const f of assetFiles) {
                    try {
                        const key = `${resourceId}/${f.relPath}`;
                        const ext = (f.relPath.split(".").pop() || "").toLowerCase();
                        const mime = { json: "application/json", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", css: "text/css", js: "text/javascript", html: "text/html", txt: "text/plain", xml: "text/xml" }[ext] || "application/octet-stream";
                        await window.__PWA_DB_STORE__.put(key, new Blob([f.data], { type: mime }));
                    } catch (e) { console.warn("[unifiedResourceManager] Failed to store asset", f.relPath, e); }
                    stored++;
                    if (stored % 25 === 0 || stored === assetFiles.length) {
                        _progress("storing", { detail: `Storing assets for ${resourceId} (${stored}/${assetFiles.length})...`, done: stored, total: assetFiles.length, fileName: f.relPath });
                    }
                }
            }

            _progress("registering", { detail: `Registering ${resourceId}...`, done: groupIdx, total: groups.size });
            const allFileNames = files.map(f => f.relPath);
            const entry = buildImportedResource({
                id: resourceId, resourceId,
                name: (manifest && (manifest.displayName || manifest.name)) || titleFromId(resourceId),
                display_name: (manifest && (manifest.displayName || manifest.name)) || top,
                localDir: resourceId, localFile: primary.relPath.split("/").pop(), files: allFileNames,
                type: manifest && manifest.type ? manifest.type : resourceType({ id: resourceId, type: "", files: [primary.relPath] }),
                platform: manifest && manifest.platform ? manifest.platform : platformFromId(resourceId, resourceType({ id: resourceId, type: "", files: [primary.relPath] })),
                size: files.reduce((sum, f) => sum + (f.data?.length || f.size || 0), 0),
                manifest: manifest || undefined, __source: "browser-import",
            });
            if (entry) out.push(entry);
        }
        _progress("importing", { detail: `ZIP ${name} processed: ${out.length} resource(s) found`, done: fileDone + 1, total: fileTotal });
        return out;
    }
    // After import: refresh catalog and notify listeners (mirrors old facade).
    async _afterImport(output) {
        try {
            if (typeof window.__MM_CATALOG__?.loadCatalogResources === "function") {
                if (typeof window.__MM_CATALOG__.resetCatalogCache === "function") {
                    window.__MM_CATALOG__.resetCatalogCache();
                }
                await window.__MM_CATALOG__.loadCatalogResources();
            }
        } catch (_) {}
        return output;
    }
};

// === Singleton and exports ===
t(UnifiedResourceManager, "instance");

let UnifiedResourceManagerClass = UnifiedResourceManager;
const unifiedResourceManager = UnifiedResourceManagerClass.getInstance();

export {
  UnifiedResourceManagerClass as UnifiedResourceManager,
  unifiedResourceManager,
  // Cluster 1 — imported-resources / resource-model helpers (F3)
  IMPORTED_RESOURCES_KEY,
  readImportedResources,
  writeImportedResources,
  reconcileCatalogSources,
  addImportedResources,
  isAndroidCachedResource,
  syncAndroidImportedResources,
  canonicalId,
  parseLocalDirFromPath,
  resolveResourceDir,
  titleFromId,
  resourceType,
  platformFromId,
  sanitizeResourceId,
  buildImportedResource,
  importedResourceHelpers,
};