// ----------------------------------------------------------------
// settings-config.js — Database definitions & services
// ----------------------------------------------------------------
// Extracted from index.js. Database metadata, progress tracking,
// resource loading, and platform detection.
//
// Used by: qbank.js, ui-components.js, DatabaseReaderAdapter.js
// ----------------------------------------------------------------

// ---------------------------------------------------------------------------
// Imports
// ---------------------------------------------------------------------------

// Vite runtime helpers (dynamic-import shim, dependency-map)
import { _ as I } from "./vendor.js";

import { getRuntime, initRuntime } from './runtime-bridge.js';
import { getProgressScopeId } from './platform.js';
import { PLATFORM, DB_TYPE, ADAPTER_KEY, isLibraryType, familyForAdapterKey, familiesForMethod, legacyPlatformFromName, legacyDbTypeFromName, normalizePlatform, normalizeAdapterKey } from './platform-keys.js';

const __vite__mapDeps = (i, m = __vite__mapDeps, d = m.f || (m.f = ["./vendor.js", "./ImageCacheService.js", "./deviceDisplay.js", "./ConfirmationModal.js", "./HomeScreen.js", "./SessionSetup.js", "./subjectDatabaseUtils.js", "./favoritesService.js", "./idUtils.js", "./SessionSetupWrapper.js", "./imageInterceptor.js", "./ImageViewer.js", "./progressService.js", "./ArticleMode.js", "./DatabaseReaderAdapter.js", "./shared-components.js", "./button.js", "./geminiService.js", "./FlashcardViewer.js", "./flashcardProgressService.js", "./dropdown-menu.js", "./switch.js", "./DatabaseReaderAdapter.css", "./DrugReferenceAdapter.js", "./ArticleMode.css", "./UserSettings.js", "./qbank.js", "./qbankSessionService.js", "./crossBankAnalysisService.js", "./qbank.css", "./FlashcardModeWrapper.js", "./notebook-screen.js", "./resource-manager-screen.js"])) => i.map(i => d[i]);

// Logger
import { logger as Xe } from "./logger.js";

// Local-storage wrapper (provides getItem / setItem / getJSON / setJSON / removeItem)
import { safeLocalStorage as at, runStorageCanary, base64ToBytes, sanitizeSqlIdentifier } from "./helpers.js";

// Network / offline detection (import removed — was only used by deleted cloud-sync code)

// Cache keys
import { LS_KEYS as He } from "./constants.js";

// Database adapter classes (article, textbook, generic/study/exam qbank)
import { ArticleDatabaseAdapter as Mn, TextbookAdapter as Nn, QuestionBankAdapter as Pn, resolveDbId } from "./session-services.js";
import { dbInvoke } from "./db-invoke.js";

// Cluster-1 resource-model helpers (canonical home: unified-resource-manager.js).
// Imported here for cluster 2 (catalog/discovery) — no cycle (URM does not
// import settings-config).
import {
  readImportedResources,
  writeImportedResources,
  reconcileCatalogSources,
  syncAndroidImportedResources,
  parseLocalDirFromPath,
  titleFromId,
  resourceType,
  platformFromId,
} from "./unified-resource-manager.js";

// ---------------------------------------------------------------------------
// Inline helper — matches the Vite/Rollup defineProperty shorthand `t()`
// used throughout the bundle to set class fields and static members.
// ---------------------------------------------------------------------------
function defineClassField(target, key, value) {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: false,
    configurable: true,
  });
}

// One choke point for manifest-declared schema names. A JSON manifest is
// untrusted input and its table/column names are interpolated into SQL (they
// cannot be bound as parameters), so anything that is not a plain identifier
// is dropped here. Callers keep their own `|| "TOC"` / `|| "id"` fallbacks.
// Numeric field types are interpolated too, so only integers survive.
function normalizeDeclaredSchema(declared) {
  if (!declared || typeof declared !== "object" || Array.isArray(declared)) return null;
  const schema = {};
  if (declared.tables && typeof declared.tables === "object" && !Array.isArray(declared.tables)) {
    const tables = {};
    for (const [key, value] of Object.entries(declared.tables)) {
      const identifier = sanitizeSqlIdentifier(value, null);
      if (identifier) tables[key] = identifier;
    }
    schema.tables = tables;
  }
  if (declared.columns && typeof declared.columns === "object" && !Array.isArray(declared.columns)) {
    const columns = {};
    for (const [table, tableColumns] of Object.entries(declared.columns)) {
      if (!tableColumns || typeof tableColumns !== "object" || Array.isArray(tableColumns)) continue;
      const clean = {};
      for (const [key, value] of Object.entries(tableColumns)) {
        const identifier = sanitizeSqlIdentifier(value, null);
        if (identifier) clean[key] = identifier;
      }
      if (Object.keys(clean).length) columns[table] = clean;
    }
    schema.columns = columns;
  }
  if (declared.fieldTypes && typeof declared.fieldTypes === "object" && !Array.isArray(declared.fieldTypes)) {
    const fieldTypes = {};
    for (const [key, value] of Object.entries(declared.fieldTypes)) {
      if (typeof value === "number" && Number.isInteger(value)) fieldTypes[key] = value;
    }
    if (Object.keys(fieldTypes).length) schema.fieldTypes = fieldTypes;
  }
  return schema;
}

// ---------------------------------------------------------------------------
// Lines 9187-9244 — PlatformDetector class
// ---------------------------------------------------------------------------

class PlatformDetector {
    constructor() {
        defineClassField(this, "currentPlatform", null), defineClassField(this, "cachedEngine", null);
    }
    async detectPlatform() {
        if (this.currentPlatform) return this.currentPlatform;
        try {
            const {Capacitor: e} = await I(async () => {
                const {Capacitor: e} = await import("./vendor.js").then(e => e.di);
                return {
                    Capacitor: e
                };
            }, [], import.meta.url), t = e.getPlatform();
            this.currentPlatform = "web" === t ? "web" : "android" === t ? "android" : "ios" === t ? "ios" : "unknown";
        } catch {
            this.currentPlatform = "web";
        }
        return this.currentPlatform;
    }
    async isNative() {
        const e = await this.detectPlatform();
        return "android" === e || "ios" === e;
    }
    async isWeb() {
        return "web" === await this.detectPlatform();
    }
    isLiveReloadMode() {
        const e = window.location?.protocol, t = window.location?.hostname, r = window.location?.port;
        return !!(("http:" === e || "https:" === e) && (r && [ "5173", "3000", "8080", "8100" ].includes(r) || ("localhost" !== t && "127.0.0.1" !== t || r) && (/^192\.168\.\d+\.\d+$/.test(t) || /^10\.\d+\.\d+\.\d+$/.test(t)) && r));
    }
    async getEngine() {
        // Phase 2 content-db: sql.js WASM engine retired. Queries go through
        // the Rust SQLite pool (session-services engineQuery). Kept as a
        // stub so legacy callers don't crash; returns null.
        return null;
    }
    reset() {
        this.currentPlatform = null;
    }
}

// ---------------------------------------------------------------------------
// Lines 9246-9251 — PlatformDetector instance + module-style freeze
// ---------------------------------------------------------------------------

const platformDetector = new PlatformDetector, platformDetectorExports = Object.freeze(Object.defineProperty({
    __proto__: null,
    PlatformDetector: PlatformDetector,
    platformDetector: platformDetector
}, Symbol.toStringTag, {
    value: "Module"
}));

// ---------------------------------------------------------------------------
// Lines 9252-9553 — Unified Database Service (databaseRegistry)
// ---------------------------------------------------------------------------

// NOTE: Mn, Nn, Pn are adapter classes defined elsewhere in index.js.
// They are referenced but not extracted here; callers must supply them.

const databaseRegistry = (() => {
    const adapters = new Map();
    const databaseConfigs = new Map();
    let engineInitialized = false;

// Precedence (order is load-bearing — see docs/ADAPTER_AND_SESSION_MODE_AUDIT.md):
    //   0. v0.15 (approved 2026-11-01): the manifest decides routing when it
    //      says so — `resource.manifest.adapter` wins outright. The library
    //      opening UI is the adapter (article / article-parts / drug-reference); a
    //      qbank's skin is decided later by `publisher`, not here. The three
    //      name-keyed qbank rows only serve the no-manifest fallback now.
    //      clinical-workflow keeps its bespoke pre-registry data path (its own
    //      data service in the article reader, unchanged) - the wrong registry
    //      row is deliberately unreachable for it.
    //   1. drug-reference and textbook are checked FIRST, before the type test.
    //      Both are libraries, but they have their own bespoke data shapes, so
    //      they must not fall through to the generic article adapter.
    //   2. `type: book|library` selects the article adapter for everything else.
    //      This is what gives libraries getTOC/getTOCChildren/getDocument, and it
    //      deliberately wins over platform: a library filed under a qbank
    //      platform is reference content, not a question bank.
    //   3. Remaining question banks select by platform family.
    //   4. Default to article.
    //   Manifest adapter and platform values are normalised first, so a
    //   persisted legacy value routes exactly as its canonical member does.
    function adapterKeyFor(config) {
        const manifestAdapter = normalizeAdapterKey(config?.manifest?.adapter);
        const platform = normalizePlatform(config?.platform);
        if (manifestAdapter === ADAPTER_KEY.QBANK) return ADAPTER_KEY.QBANK;
        if (manifestAdapter === ADAPTER_KEY.STUDY_QBANK) return ADAPTER_KEY.STUDY_QBANK;
        if (manifestAdapter === ADAPTER_KEY.EXAM_QBANK) return ADAPTER_KEY.EXAM_QBANK;
        if (manifestAdapter === ADAPTER_KEY.ARTICLE) return ADAPTER_KEY.ARTICLE;
        if (manifestAdapter === ADAPTER_KEY.ARTICLE_PARTS) return ADAPTER_KEY.ARTICLE_PARTS;
        if (manifestAdapter === ADAPTER_KEY.DRUG_REFERENCE) return ADAPTER_KEY.DRUG_REFERENCE;
        if (manifestAdapter === ADAPTER_KEY.TEXTBOOK) return ADAPTER_KEY.TEXTBOOK;
        if (manifestAdapter === ADAPTER_KEY.FLASHCARD) return ADAPTER_KEY.QBANK; // deprecated mapping: no registry row
        if (manifestAdapter === ADAPTER_KEY.CCS) return ADAPTER_KEY.CCS;
        if (manifestAdapter === ADAPTER_KEY.CLINICAL_WORKFLOW) return ADAPTER_KEY.ARTICLE;
        if (config.type === "ccs") return ADAPTER_KEY.CCS;
        if (platform === PLATFORM.DRUG_REFERENCE) return ADAPTER_KEY.DRUG_REFERENCE;
        if (platform === PLATFORM.TEXTBOOK) return ADAPTER_KEY.TEXTBOOK;
        if (isLibraryType(config.type)) return ADAPTER_KEY.ARTICLE;
        if (platform === PLATFORM.QBANK) return ADAPTER_KEY.QBANK;
        if (platform === PLATFORM.EXAM_QBANK) return ADAPTER_KEY.EXAM_QBANK;
        if (platform === PLATFORM.STUDY_QBANK) return ADAPTER_KEY.STUDY_QBANK;
        return ADAPTER_KEY.ARTICLE;
    }

    function getAdapter(config) {
        const key = adapterKeyFor(config);
        const adapter = adapters.get(key);
        if (!adapter) throw new Error(`No adapter registered for key "${key}" (platform=${config.platform}, type=${config.type})`);
        return adapter;
    }

    // ------------------------------------------------------------------
    // Dispatch helper (Phase E of the adapter contract split)
    //
    // Each registry method used to repeat the same four lines and then fail
    // with a generic "Adapter does not support X". The two adapter families
    // are disjoint by contract, so a missing capability is now reported with
    // the family, the key and the bank name.
    // NOTE: the adapter always receives `config` as its first argument.
    // ------------------------------------------------------------------
    function resolveAdapter(dbId, requiredMethod) {
        let resolvedDbId = dbId;
        let config = databaseConfigs.get(resolvedDbId);
        if (!config && typeof resolvedDbId === "string" && resolvedDbId && !resolvedDbId.startsWith("local:")) {
            const prefixed = `local:${resolvedDbId}`;
            config = databaseConfigs.get(prefixed);
            if (config) {
                Xe.warn("resolveAdapter: normalized missing local: prefix", { dbId: resolvedDbId, resolved: prefixed }, "databaseRegistry");
                resolvedDbId = prefixed;
            }
        }
        if (!config) {
            const knownLocal = Array.from(databaseConfigs.keys()).filter(k => k.startsWith("local:")).slice(0, 12);
            Xe.warn("Database config not found", { dbId: resolvedDbId, requested: dbId, knownLocalIds: knownLocal, total: databaseConfigs.size }, "databaseRegistry");
            throw new Error(`Database not found: ${dbId}`);
        }
        const key = adapterKeyFor(config);
        const adapter = adapters.get(key);
        if (!adapter) throw new Error(`No adapter registered for key "${key}" (platform=${config.platform}, type=${config.type})`);
        if (requiredMethod && typeof adapter[requiredMethod] !== "function") {
            const family = familyForAdapterKey(key) || "unknown";
            const allowed = familiesForMethod(requiredMethod);
            const detail = allowed
                ? `${requiredMethod} is a ${allowed.join("/")}-family capability`
                : `${requiredMethod} is not part of any adapter contract`;
            throw new Error(`Adapter "${key}" (${family} family) does not implement ${requiredMethod} - ${detail}. Bank: ${config.name || resolvedDbId}`);
        }
        return { config, adapter, key };
    }

    return {
        adapters,
        databaseConfigs,
        get engineInitialized() { return engineInitialized; },
        set engineInitialized(v) { engineInitialized = v; },

        registerAdapter(key, adapter) {
            adapters.set(key, adapter);
        },

        registerDatabase(config) {
            databaseConfigs.set(config.id, config);
        },

        getAdapter(config) {
            return getAdapter(config);
        },

        async initialize() {
            if (engineInitialized) return;
            if (!getRuntime() && typeof initRuntime === "function") {
                try {
                    await initRuntime();
                } catch (err) {
                    Xe.warn("[databaseRegistry] initRuntime() failed", err, "databaseRegistry");
                }
            }
            const { ArticleDatabaseAdapter: Mn, TextbookAdapter: Nn,
                    QuestionBankAdapter: Pn } =
                await import("./session-services.js");
            adapters.set(ADAPTER_KEY.ARTICLE, new Mn());
            adapters.set(ADAPTER_KEY.TEXTBOOK, new Nn());
            // One question-bank reader serves all three keys. The three
            // per-bank classes were deleted 2026-10-17 - see
            // docs/ADAPTER_AND_SESSION_MODE_AUDIT.md S2.6. Separate instances so
            // one bank's cached column map can never be read for another.
            // QBANK is both the generic-platform key and the manifest key, so
            // these three rows are the whole question-bank registry.
            adapters.set(ADAPTER_KEY.QBANK, new Pn());
            adapters.set(ADAPTER_KEY.STUDY_QBANK, new Pn());
            adapters.set(ADAPTER_KEY.EXAM_QBANK, new Pn());
            // v0.15 manifest vocabulary keys. ARTICLE_PARTS serves the article
            // family reader. ADAPTER_KEY.FLASHCARD gets NO registry row on
            // purpose: FlashcardDatabaseAdapter (FlashcardViewer.js) bypasses
            // the registry - flashcards are a separate capability, not a
            // content-DB kind. adapterKeyFor maps a manifest "flashcard"
            // adapter to QBANK only so getAdapter never throws; nothing
            // should open it as a question bank.
            adapters.set(ADAPTER_KEY.ARTICLE_PARTS, new Mn());
            const { CCSAdapter } = await import("./ccs-adapter.js");
            adapters.set(ADAPTER_KEY.CCS, new CCSAdapter());
            const { DrugReferenceAdapter } = await import("./DrugReferenceAdapter.js");
            adapters.set(ADAPTER_KEY.DRUG_REFERENCE, new DrugReferenceAdapter());
            engineInitialized = true;
        },

        async registerLocalDatabase(name, manifestHint = null) {
            await this.initialize();
            name = String(name || "").replace(/^local:/, "").trim();
            if (!name) throw new Error("registerLocalDatabase: name is required");
            const id = `local:${name}`;

            // v0.15 (approved 2026-11-01): a shipped manifest.json decides the
            // resource's identity when the folder carries one. Discovery
            // (Rust list_local_databases, lenient) attaches it verbatim to
            // window.__LOCAL_RESOURCES__; comparing canonical ids because the
            // folder name and the catalog id agree there. Fall back to the
            // persisted imported catalog so a caller that has not awaited
            // discovery yet still gets the right type/adapter/primaryDb.
            const findManifestForResource = (resName) => {
                if (manifestHint && typeof manifestHint === "object" && !Array.isArray(manifestHint)) {
                    return manifestHint;
                }
                const canonical = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
                const wanted = canonical(resName);
                const sources = [];
                if (Array.isArray(window.__LOCAL_RESOURCES__)) sources.push(window.__LOCAL_RESOURCES__);
                try { sources.push(readImportedResources()); } catch (_) {}
                for (const list of sources) {
                    for (const res of Array.isArray(list) ? list : []) {
                        if (res && res.manifest && typeof res.manifest === "object" &&
                            (canonical(res.id) === wanted || canonical(res.name) === wanted)) {
                            return res.manifest;
                        }
                    }
                }
                return null;
            };
            const manifest = findManifestForResource(name);

            // The JS config can outlive the Rust pool entry (db_close on
            // unmount), and the AI read-only handle requires a registered
            // path. Re-register even when the config already exists. The
            // non-SQLite clinical-workflow data service is never registered.
            const manifestAdapterKey = normalizeAdapterKey(manifest?.adapter);
            const nonSqlite = manifestAdapterKey === ADAPTER_KEY.CLINICAL_WORKFLOW ||
                (!manifest && (name.toLowerCase().includes("clinical-workflow") ||
                    name.toLowerCase().includes("clinicalworkflow") ||
                    name.toLowerCase().includes("visualdx")));
            let registeredPoolId = null;
            if (!nonSqlite) {
                try {
                    const registerRel = manifest?.primaryDb
                        ? `local-databases/${name}/${manifest.primaryDb}`
                        : `local-databases/${name}/${name}.db`;
                    // Explicit db id: Rust would otherwise derive it from the
                    // primaryDb stem while the rest of the app addresses this
                    // resource as local:<name>. The AI read-only handle needs
                    // the exact id.
                    registeredPoolId = await dbInvoke("db_register", { path: registerRel, dbId: name, schema: {} });
                } catch (e) {
                    Xe.warn("db_register failed, continuing with local id", e, "databaseRegistry");
                }
            }

            if (databaseConfigs.has(id)) {
                const existingConfig = databaseConfigs.get(id);
                const existingManifest = existingConfig && existingConfig.manifest && typeof existingConfig.manifest === "object"
                    ? existingConfig.manifest
                    : null;
                // Keep a previously registered config unless it was built
                // without a manifest (or with a different one) and manifest
                // discovery now has the authoritative identity. Without this
                // an early registration poisoned the config for the session
                // (e.g. a CCS bank cached as a generic question bank).
                const sameManifest = !manifest || (existingManifest && JSON.stringify(existingManifest) === JSON.stringify(manifest));
                if (sameManifest) {
                    registeredPoolId && Xe.info("Content db path re-registered", {
                        dbId: id,
                        poolId: registeredPoolId
                    }, "databaseRegistry");
                    return id;
                }
                Xe.info("Rebuilding local database config with manifest", {
                    dbId: id,
                    previousType: existingConfig?.type,
                    type: manifest.type,
                    adapter: manifest.adapter
                }, "databaseRegistry");
            }

            // Clinical-workflow resources are deliberately NOT registered
            // here: they are not a SQLite database at all. They are served by
            // their own data service in ArticleMode.js (ClinicalWorkflow data
            // cache), which bypasses this registry. Returning the id without a
            // config keeps callers happy while making the boundary explicit —
            // getAdapter has no "clinical-workflow" row on purpose. A manifest
            // declares it; the name check is the pre-manifest legacy path only
            // (folders imported before manifests existed).
            if (manifestAdapterKey === ADAPTER_KEY.CLINICAL_WORKFLOW ||
                (!manifest && (name.toLowerCase().includes("clinical-workflow") ||
                    name.toLowerCase().includes("clinicalworkflow") ||
                    name.toLowerCase().includes("visualdx")))) return id;

            // One canonical resolver (platform-keys.js). The four substring
            // matchers that used to live here disagreed with the resource
            // manager's: the same imported library folder was recorded under
            // platform "other" by one and its canonical family by the other -
            // two components disagreeing about the same folder, the same
            // metadata/selection mismatch shape that caused the 0.13.1
            // regressions. An unrecognised QUESTION BANK still defaults to the
            // generic "qbank" platform (that column layout is the de-facto
            // standard across the banks this app can open); that default is
            // not valid for libraries, which is why the resolver takes the
            // type into account.
            // Manifest keys decide identity/routing (no name sniffing). No manifest
            // with a legacy-recognizable name shape keeps the qbank default above;
            // a resource with neither a recognized manifest type/adapter nor a
            // legacy-recognizable name is UNKNOWN and fails closed below instead
            // of being guessed as a qbank.
            const MANIFEST_TYPE_TO_DB_TYPE = {
                qbank: DB_TYPE.QUESTION_BANK,
                library: DB_TYPE.LIBRARY,
                flashcard: DB_TYPE.FLASHCARD,
                ccs: DB_TYPE.CCS,
            };
            // Fail closed for truly unknown resources. Recognized means: a
            // manifest declaring a known type or adapter (canonical or legacy
            // alias), or (no manifest) a folder name the legacy sniffers
            // recognize by an explicit token — derived from their outputs,
            // since their fallthrough defaults (qbank type / qbank platform)
            // are exactly the guess being refused here. Legacy-recognizable
            // names keep the defaults below byte-identical.
            const MANIFEST_ADAPTER_TOKENS = new Set([
                ADAPTER_KEY.QBANK, ADAPTER_KEY.STUDY_QBANK, ADAPTER_KEY.EXAM_QBANK,
                ADAPTER_KEY.ARTICLE, ADAPTER_KEY.ARTICLE_PARTS,
                ADAPTER_KEY.DRUG_REFERENCE, ADAPTER_KEY.CLINICAL_WORKFLOW,
                ADAPTER_KEY.TEXTBOOK, ADAPTER_KEY.FLASHCARD, ADAPTER_KEY.CCS,
            ]);
            const recognized = manifest
                ? Boolean(MANIFEST_TYPE_TO_DB_TYPE[manifest.type]) || MANIFEST_ADAPTER_TOKENS.has(manifestAdapterKey)
                : legacyPlatformFromName(name, DB_TYPE.LIBRARY) !== PLATFORM.OTHER || legacyDbTypeFromName(name) !== DB_TYPE.QUESTION_BANK;
            if (!recognized) {
                Xe.warn("Unrecognized resource: no recognized manifest or legacy shape; refusing to guess its type", { dbId: id }, "databaseRegistry");
                throw new Error(`Unrecognized resource: ${id}`);
            }
            const type = (manifest && MANIFEST_TYPE_TO_DB_TYPE[manifest.type]) || DB_TYPE.QUESTION_BANK;
            const PLATFORM_BY_ADAPTER = {
                [ADAPTER_KEY.DRUG_REFERENCE]: PLATFORM.DRUG_REFERENCE,
                [ADAPTER_KEY.ARTICLE_PARTS]: PLATFORM.ARTICLE_PARTS,
                [ADAPTER_KEY.CLINICAL_WORKFLOW]: PLATFORM.CLINICAL_WORKFLOW,
                [ADAPTER_KEY.TEXTBOOK]: PLATFORM.TEXTBOOK,
            };
            // `platform` is optional display metadata and NEVER the adapter key
            // (that conflation is what made every platform-keyed presentation
            // gate dead — plan 2026-11-16 §2.1). A manifest may name a platform
            // explicitly; the adapter mapping is only a default. Legacy
            // platform values normalise to canonical members.
            const platform = manifest
                ? normalizePlatform(manifest.platform || PLATFORM_BY_ADAPTER[manifestAdapterKey] || PLATFORM.OTHER)
                : PLATFORM.QBANK;

            // Schema defaults are a property of the content KIND, not of a
            // publisher: a library opens through the generic library tables,
            // a question bank resolves its columns with PRAGMA table_info.
            // A library may ship an explicit schema in manifest.reader.schema.
            const GENERIC_LIBRARY_SCHEMA = {
                tables: { toc: "TOC", docs: "Docs", images: "images", search: "Search" },
                columns: {
                    toc: { id: "id", name: "name", docId: "docId", section: "section",
                           parentId: "parentId", leaf: "leaf" },
                    docs: { id: "id", title: "title", path: "path", content: "doc" },
                    search: { text: "text", content: "content", contentId: "contentId" }
                }
            };
            const GRAPHICS_LIBRARY_SCHEMA = {
                tables: { toc: "TOC", docs: "Docs", search: "Search" },
                columns: {
                    toc: { id: "id", name: "name", docId: "docId", parentId: "parentId", leaf: "leaf" },
                    docs: { id: "id", title: "title", content: "doc" },
                    search: { text: "text", content: "content", contentId: "contentId" }
                }
            };
            const CCS_SCHEMA = {
                tables: { meta: "Meta", cases: "Cases", orders: "Orders" },
                columns: {
                    meta: { key: "key", value: "value" },
                    cases: {
                        id: "id", rank: "rank", system: "system", location: "location",
                        start_minutes: "start_minutes", duration_minutes: "duration_minutes",
                        patient_name: "patient_name", patient_age_years: "patient_age_years",
                        patient_age_days: "patient_age_days", patient_sex: "patient_sex",
                        diagnosis: "diagnosis", vignette: "vignette",
                        search_text: "search_text", payload_json: "payload_json"
                    },
                    orders: {
                        id: "id", category: "category", name: "name", aliases: "aliases",
                        delay_minutes: "delay_minutes", is_iv: "is_iv",
                        is_invasive: "is_invasive", default_result: "default_result",
                        payload_json: "payload_json"
                    }
                }
            };
            const declaredSchema = normalizeDeclaredSchema(manifest?.reader?.schema);
            let schema = { tables: {}, columns: {} };
            if (declaredSchema && declaredSchema.tables) {
                schema = declaredSchema;
            } else if (type === DB_TYPE.CCS) {
                schema = CCS_SCHEMA;
            } else if (type === DB_TYPE.LIBRARY) {
                // A library whose format keeps figures/tables in a separate
                // `Graphics` table declares `external-graphics`; the table set
                // follows from the capability, not from who supplied the data.
                const declaredCaps = Array.isArray(manifest?.reader?.capabilities)
                    ? manifest.reader.capabilities
                    : [];
                schema = declaredCaps.includes("external-graphics") ? GRAPHICS_LIBRARY_SCHEMA : GENERIC_LIBRARY_SCHEMA;
            }

            const config = {
                id: `local:${name}`,
                name: name.split("-").map(s => s.charAt(0).toUpperCase() + s.slice(1)).join(" "),
                path: `local:${name}`,
                type,
                platform,
                isLocal: true,
                schema,
                manifest: manifest || undefined
            };
            if (manifest?.displayName) config.name = manifest.displayName;

            // The adapter key IS the capability contract. Readers must gate on
            // this, never on a publisher/platform string: `platform` is data,
            // `adapterKey` is behaviour (plan 2026-11-16 §2.1/§2.4).
            config.adapterKey = adapterKeyFor(config);

            databaseConfigs.set(config.id, config);
            if (type === DB_TYPE.CCS) {
                Xe.info("Registered CCS database config", {
                    id: config.id,
                    name,
                    primaryDb: manifest?.primaryDb || `${name}.db`,
                    adapterKey: config.adapterKey,
                    poolId: registeredPoolId || null
                }, "databaseRegistry");
            }
            return config.id;
        },

        isLocalDatabase(id) {
            return id && id.startsWith("local:");
        },

        getResourceIdFromLocalDb(id) {
            return id && id.startsWith("local:") ? id.replace("local:", "") : null;
        },

        async getMetadata(dbId) {
            await this.initialize();
            // The only method both families implement.
            const { config, adapter } = resolveAdapter(dbId, "getMetadata");
            return await adapter.getMetadata(config);
        },

        async getDocument(dbId, docId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getDocument");
            return await adapter.getDocument(config, docId);
        },

        async getTOC(dbId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getTOC");
            return await adapter.getTOC(config);
        },

        /**
         * One page of the table-of-contents root. A library can have tens of
         * thousands of top level entries, so the root is paged with a keyset
         * cursor over the id. Returns { nodes, nextCursor }; nextCursor is
         * null when the level is exhausted.
         */
        async getTOCPage(dbId, cursor = null, limit = 200) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getTOCPage");
            return await adapter.getTOCPage(config, cursor, limit);
        },

        async getTOCChildren(dbId, parentId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getTOCChildren");
            return await adapter.getTOCChildren(config, parentId);
        },

        async searchTOC(dbId, query, offset = 0) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "searchTOC");
            return await adapter.searchTOC(config, query, offset);
        },

        async getExternalGraphic(dbId, graphicId) {
            await this.initialize();
            const config = databaseConfigs.get(dbId);
            if (!config) return null;
            const { adapter } = resolveAdapter(dbId);
            // Optional capability: only ArticleDatabaseAdapter implements it.
            if (typeof adapter.getExternalGraphic !== "function") return null;
            return await adapter.getExternalGraphic(config, graphicId);
        },

        async getQuestions(dbId, params) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getQuestions");
            return await adapter.getQuestions(config, params);
        },

        async getQuestionIds(dbId, params) {
            await this.initialize();
            // Mandatory on QuestionBankAdapter since Phase D — the old
            // getQuestions().map(q => q.id) fallback is gone because the hoisted
            // implementation was verified to return identical id sets.
            const { config, adapter } = resolveAdapter(dbId, "getQuestionIds");
            return await adapter.getQuestionIds(config, params);
        },

        async getQuestionMeta(dbId) {
            await this.initialize();
            // The analytics read (ROADMAP §P2c item 1): qbank_question_meta in
            // Rust — buildQuestionPool's input, no HTML crossing the boundary.
            // Question-bank family only; a library fails fast with the
            // capability message like every other mismatched route.
            const { config, adapter } = resolveAdapter(dbId, "getQuestionMeta");
            return await adapter.getQuestionMeta(config);
        },

        async getAnswerChoices(dbId, questionId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getAnswerChoices");
            return await adapter.getAnswerChoices(config, questionId);
        },

        /**
         * Linked sets. A shared-context set (item 1..N, case question
         * 1..N) is one indivisible unit: if any member is picked for
         * a session, every member has to be. So the index is read for the
         * WHOLE bank — never through the session filters.
         * Returns [{ id, parentQId, questionType, itemIndex }].
         */
        async getQuestionSets(dbId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getQuestionSets");
            return await adapter.getQuestionSets(config);
        },

        /**
         * Batched answer choices (ROADMAP §P2c item 4b). One call for a whole
         * question list instead of one IPC round trip pair per question — the
         * preview and session-record builds fan out to 100+ questions.
         * Returns a Map keyed by the id the caller passed.
         *
         * The capability gate is `getAnswerChoices` (question-bank family) and
         * the batch method itself is optional on the adapter, so a runtime
         * whose reader predates it still answers through the per-question
         * path instead of throwing at the call site.
         */
        async getAnswerChoicesBatch(dbId, questionIds) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getAnswerChoices");
            if (typeof adapter.getAnswerChoicesBatch === "function") {
                return await adapter.getAnswerChoicesBatch(config, questionIds);
            }
            const ids = Array.isArray(questionIds) ? questionIds : [];
            const pairs = await Promise.all(ids.map(async (id) => {
                try {
                    return [ id, await adapter.getAnswerChoices(config, id) ];
                } catch (error) {
                    return [ id, [] ];
                }
            }));
            return new Map(pairs);
        },

        async getDisciplines(dbId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getDisciplines");
            return await adapter.getDisciplines(config);
        },

        async getSystems(dbId, disciplineId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getSystems");
            return await adapter.getSystems(config, disciplineId);
        },

        async getQuestionCountsByCategory(dbId) {
            await this.initialize();
            // Phase F: the SQL moved into QuestionBankAdapter; this now delegates.
            const { config, adapter } = resolveAdapter(dbId, "getQuestionCountsByCategory");
            return await adapter.getQuestionCountsByCategory(config);
        },

        async getQuestionCategoryMap(dbId) {
            await this.initialize();
            // Phase F: the SQL moved into QuestionBankAdapter; this now delegates.
            const { config, adapter } = resolveAdapter(dbId, "getQuestionCategoryMap");
            return await adapter.getQuestionCategoryMap(config);
        },

        async getTopics(dbId, topicId, level) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getTopics");
            return await adapter.getTopics(config, topicId, level);
        },

        async search(dbId, query, limit) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "search");
            return await adapter.search(config, query, limit);
        },

        async getCCSMetadata(dbId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getMetadata");
            if (typeof adapter.getCCSMetadata === "function") return await adapter.getCCSMetadata(config);
            return await adapter.getMetadata(config);
        },

        async getCCSCases(dbId, opts) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getCCSCases");
            return await adapter.getCCSCases(config, opts);
        },

        async getCCSCase(dbId, caseId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getCCSCase");
            return await adapter.getCCSCase(config, caseId);
        },

        async getCCSOrders(dbId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getCCSOrders");
            return await adapter.getCCSOrders(config);
        },

        async getCCSSystems(dbId) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "getCCSSystems");
            return await adapter.getCCSSystems(config);
        },

        async searchCCS(dbId, query, limit) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId, "searchCCS");
            return await adapter.searchCCS(config, query, limit);
        },

        async findTocEntryByDocPath(dbId, docPath) {
            await this.initialize();
            const { config, adapter } = resolveAdapter(dbId);
            // Only ArticleDatabaseAdapter implements this; the registry keeps a
            // generic SQL fallback below for adapters that do not.
            if (typeof adapter.findTocEntryByDocPath === "function") {
                return await adapter.findTocEntryByDocPath(config, docPath);
            }
            try {
                const dbIdResolved = resolveDbId(config.path) || dbId;
                const tocTable = config.schema?.tables?.toc || "TOC";
                const docsTable = config.schema?.tables?.docs || "Docs";
                const rows = await dbInvoke("db_query", {
                    dbId: resolveDbId(config.path) || dbId,
                    sql: `SELECT t.id FROM ${tocTable} t
         INNER JOIN ${docsTable} d ON t.docId = d.id
         WHERE d.path LIKE ? OR d.path LIKE ?
         LIMIT 1`,
                    params: [`%/${docPath}.html`, `%${docPath}%`]
                });
                if (rows.length && rows[0].id) return String(rows[0].id);

                const rows2 = await dbInvoke("db_query", {
                    dbId: resolveDbId(config.path) || dbId,
                    sql: `SELECT id FROM ${tocTable} WHERE docId = (SELECT id FROM ${docsTable} WHERE path LIKE ? LIMIT 1) LIMIT 1`,
                    params: [`%${docPath}%`]
                });
                if (rows2.length && rows2[0].id) return String(rows2[0].id);
            } catch {}
            return null;
        },

        async getReferences(dbId, docId) {
            await this.initialize();
            const config = databaseConfigs.get(dbId);
            if (!config) return [];
            const { adapter } = resolveAdapter(dbId);
            // Optional capability: implemented by QuestionBankAdapter, gated on the Refs table.
            if (typeof adapter.getReferences !== "function") return [];
            return await adapter.getReferences(config, docId);
        },

        getDatabaseIds() {
            return Array.from(databaseConfigs.keys());
        },

        getConfig(id) {
            return databaseConfigs.get(id);
        },

        async closeDatabase() { /* no-op */ },
        async clearArticleCache() { /* no-op */ },
        async closeAll() { /* no-op */ }
    };
})();

// const zn = Object.freeze(Object.defineProperty({
//     __proto__: null,
//     ALL_DATABASES: Dn,
//     ARTICLE_DATABASES: En,
//     QUESTION_BANK_DATABASES: kn,
//     databaseService: databaseRegistryRef,
//     unifiedDatabaseService: databaseRegistry
// }, Symbol.toStringTag, {
//     value: "Module"
// }));

// ---------------------------------------------------------------------------
// Lines 9574-9582 — Sync-enabled check
// ---------------------------------------------------------------------------

const PROGRESS_STORAGE_KEY = "qbank_progress";

const returnFalseStub = () => false;

// ---------------------------------------------------------------------------
// Lines 9584-10118 — Question Bank Progress Service (progressService)
// ---------------------------------------------------------------------------

const progressService = new class {
    constructor() {
        defineClassField(this, "cache", new Map), defineClassField(this, "saveTimeout", null), defineClassField(this, "pendingStorage", null), defineClassField(this, "dirtyBanks", new Set), defineClassField(this, "dirtyQuestions", new Map);
    }
    getStorageScopeUserId() {
        return getProgressScopeId();
    }
    getScopedStorageKey() {
        return `${PROGRESS_STORAGE_KEY}_${this.getStorageScopeUserId()}`;
    }
    /**
     * Progress is stored as:
     *   <scoped key>_<bankId>          -> the bank meta (aggregates, subjects, systems)
     *   <scoped key>_<bankId>__<qid>  -> one question
     *
     * It used to be one row per user holding every bank, so a single
     * answered question re-serialized the whole thing (402 KB on a machine
     * with nine banks) and rewrote the row. Per bank that still meant 369 KB
     * for the big bank - every answer rewrote every question of it. Per
     * question an answer writes ~300 bytes.
     *
     * The separator is "_" on purpose: the backup rescope
     * (ui-components.js rescopeUserKey) cuts at the first "_" after the
     * known prefix, so "<prefix>_<userId>_<bankId>" keeps the bank id when
     * the user id is replaced. A "/" separator would drop it. The "__"
     * between the bank and the question id cannot appear in a bank id.
     */
    getBankStoragePrefix() {
        return `${PROGRESS_STORAGE_KEY}_${this.getStorageScopeUserId()}_`;
    }
    getBankStorageKey(e) {
        return `${this.getBankStoragePrefix()}${e}`;
    }
    getQuestionStorageKey(e, t) {
        return `${this.getBankStorageKey(e)}__${t}`;
    }
    /**
     * Mark a bank as changed so the next flush rewrites its meta row, and
     * optionally one of its questions so only that row is rewritten.
     */
    markDirty(e, t) {
        this.dirtyBanks.add(e);
        if (null != t) {
            let r = this.dirtyQuestions.get(e);
            r || this.dirtyQuestions.set(e, r = new Set), r.add(t);
        }
    }
    /** Write the rows of the banks and questions that changed. */
    flushDirtyBanks() {
        if (!this.dirtyBanks.size) return true;
        let r = true;
        for (const e of this.dirtyBanks) {
            const t = this.cache.get(e);
            if (t) {
                const s = t.questions || {}, n = Object.assign({}, t);
                delete n.questions;
                !at.setItem(this.getBankStorageKey(e), JSON.stringify(n)) && (r = !1);
                const o = this.dirtyQuestions.get(e);
                if (o) for (const a of o) {
                    const i = s[a];
                    i ? !at.setItem(this.getQuestionStorageKey(e, a), JSON.stringify(i)) && (r = !1) : at.removeItem(this.getQuestionStorageKey(e, a)) || (r = !1);
                }
            }
            this.dirtyQuestions.delete(e);
        }
        this.dirtyBanks.clear();
        return r;
    }
    /**
     * Move the banks of a legacy single-blob row into the row layout.
     * The blob is only removed once every bank landed.
     */
    migrateLegacyBlob(e) {
        const t = this.getBankStoragePrefix();
        let r = true;
        for (const [s, o] of Object.entries(e || {})) {
            const n = Object.assign({}, o), i = n.questions;
            delete n.questions;
            if (!at.setItem(`${t}${s}`, JSON.stringify(n))) {
                r = !1;
                continue;
            }
            for (const [a, c] of Object.entries(i || {})) !at.setItem(`${t}${s}__${a}`, JSON.stringify(c)) && (r = !1);
        }
        return r && at.removeItem(this.getScopedStorageKey()), r;
    }
    migrateLegacyStorageIfNeeded(e) {
        if (null !== at.getItem(e)) return;
        const t = at.getItem(PROGRESS_STORAGE_KEY);
        if (null === t) return;
        if (!at.setItem(e, t)) return void Xe.error("Legacy progress migration FAILED — legacy blob kept", {
            key: e
        }, "questionBankProgressService");
        at.removeItem(PROGRESS_STORAGE_KEY) || Xe.error("Legacy progress blob could not be removed after migration", {
            key: PROGRESS_STORAGE_KEY
        }, "questionBankProgressService");
    }
    initializeProgress(e, t, r) {
        return {
            bankId: e,
            bankName: t,
            lastUpdated: (new Date).toISOString(),
            version: 1,
            totalQuestions: r,
            usedQuestions: 0,
            totalCorrect: 0,
            totalIncorrect: 0,
            totalOmitted: 0,
            testsCreated: 0,
            testsCompleted: 0,
            testsSuspended: 0,
            correctToIncorrect: 0,
            incorrectToCorrect: 0,
            incorrectToIncorrect: 0,
            questions: {},
            subjects: {},
            systems: {}
        };
    }
    loadStorage() {
        const e = this.getScopedStorageKey();
        this.migrateLegacyStorageIfNeeded(e);
        try {
            const t = at.getItem(e);
            let r = null;
            if (t) {
                const a = JSON.parse(t);
                a && a.banks && (r = a);
            }
            // The rows are the current storage format: one meta row per bank
            // and one row per question.
            // ROADMAP §P2c item 4: when the repo holds the parsed rows (the
            // JSON is parsed in Rust at boot), they are used as they are; the
            // per-row JSON.parse only runs on the web fallback now.
            const parsedRows = typeof at.entriesWithPrefixParsed === "function"
                ? at.entriesWithPrefixParsed(this.getBankStoragePrefix())
                : null;
            const rows = parsedRows ?? at.entriesWithPrefix(this.getBankStoragePrefix());
            const s = {};
            for (const [a, o] of Object.entries(rows)) {
                if (!a) continue;
                const i = a.indexOf("__");
                const n = i < 0 ? a : a.slice(0, i), u = i < 0 ? null : a.slice(i + 2);
                let c;
                if (typeof o === "string") {
                    try {
                        c = JSON.parse(o);
                    } catch {
                        continue;
                    }
                } else c = o;
                if (!c || "object" != typeof c) continue;
                const l = s[n] || (s[n] = { bankId: n, questions: {} });
                null == u ? Object.assign(l, c, { questions: l.questions }) : l.questions[u] = c;
            }
            if (r) {
                // A legacy blob is still around. It is a full snapshot (an
                // import writes one), so it wins over the rows it covers -
                // but the rows keep whatever the blob does not have.
                const n = {};
                for (const [a, o] of Object.entries(r.banks || {})) {
                    const u = s[a] || {};
                    n[a] = Object.assign({}, u, o, {
                        questions: Object.assign({}, u.questions, o.questions)
                    });
                }
                if (this.migrateLegacyBlob(r.banks || {})) {
                    for (const [a, o] of Object.entries(n)) s[a] = o;
                    return {
                        version: 1,
                        banks: s,
                        lastSync: r.lastSync || (new Date).toISOString()
                    };
                }
                // Migration could not write every bank: keep the blob and
                // serve the merged view instead of losing anything.
                for (const [a, o] of Object.entries(n)) s[a] = o;
                return {
                    version: 1,
                    banks: s,
                    lastSync: r.lastSync || (new Date).toISOString()
                };
            }
            if (!Object.keys(s).length) return {
                version: 1,
                banks: {},
                lastSync: (new Date).toISOString()
            };
            return {
                version: 1,
                banks: s,
                lastSync: (new Date).toISOString()
            };
        } catch (t) {
            return Xe.error("Error loading progress data", t, "questionBankProgressService"), 
            {
                version: 1,
                banks: {},
                lastSync: (new Date).toISOString()
            };
        }
    }
    getStorageWithCache() {
        const e = this.pendingStorage ?? this.loadStorage();
        for (const [t, r] of this.cache.entries()) e.banks[t] = r;
        return e;
    }
    saveStorage(e) {
        const t = this.getScopedStorageKey();
        this.pendingStorage = e, this.saveTimeout && clearTimeout(this.saveTimeout), this.saveTimeout = setTimeout(() => {
            e.lastSync = (new Date).toISOString();
            const r = this.flushDirtyBanks();
            r ? Xe.debug("Progress data saved successfully", void 0, "questionBankProgressService") : Xe.error("Progress data save FAILED — storage write rejected (quota or unavailable). New answers from this session will be lost on restart.", {
                key: t
            }, "questionBankProgressService");
        }, 500);
    }
    findPreviousVersionProgress(e, t) {
        const r = e.replace(/-(?:\d{4}|\d+\.\d+.*|v\d+.*)$/i, "");
        if (r === e) return null;
        for (const [s, a] of Object.entries(t.banks)) if (s !== e && s.replace(/-(?:\d{4}|\d+\.\d+.*|v\d+.*)$/i, "") === r && a && Object.keys(a.questions).length > 0) return {
            oldKey: s,
            progress: a
        };
        return null;
    }
    getProgress(e, t, r) {
        if (this.cache.has(e)) {
            const t = this.cache.get(e);
            if (t) return t;
        }
        const s = this.pendingStorage ?? this.loadStorage();
        let a = s.banks[e];
        if (!a || 0 === Object.keys(a.questions).length) {
            const r = this.findPreviousVersionProgress(e, s);
            r && (Xe.info(`Migrating progress from "${r.oldKey}" to "${e}"`, {
                questionCount: Object.keys(r.progress.questions).length
            }, "questionBankProgressService"), a = {
                ...r.progress,
                bankId: e,
                bankName: t || r.progress.bankName
            }, s.banks[e] = a, this.markDirty(e), Object.keys(a.questions || {}).forEach(t => this.markDirty(e, t)), this.saveStorage(s));
        }
        if (!a && t && void 0 !== r) {
            a = this.initializeProgress(e, t, r), s.banks[e] = a, this.markDirty(e), 
            this.saveStorage(s);
        }
        return a && this.cache.set(e, a), a || this.initializeProgress(e, t || "Unknown", r || 0);
    }
    recordAnswer(e, t, r, s, a, n, o = !1, i = !1, c) {
        const l = this.getStorageWithCache();
        let d = l.banks[e];
        d || (d = this.initializeProgress(e, e, 0), l.banks[e] = d, Xe.debug(`Progress auto-initialized for bank during recordAnswer: ${e}`, void 0, "questionBankProgressService"));
        const u = r === s, m = {
            timestamp: (new Date).toISOString(),
            selectedAnswer: r,
            correctAnswer: s,
            isCorrect: u,
            timeSpent: a,
            usedHint: i
        };
        let h = d.questions[t];
        const p = !h;
        h || (h = {
            questionId: t,
            attempts: 0,
            correct: null,
            lastAttempt: null,
            timeSpent: 0,
            marked: !1,
            omitted: !1,
            usedHint: !1,
            answerHistory: []
        }, d.questions[t] = h, d.usedQuestions++), null !== h.correct && (h.correct && !u ? d.correctToIncorrect++ : !h.correct && u ? d.incorrectToCorrect++ : h.correct || u || d.incorrectToIncorrect++);
        const g = h.correct, f = h.omitted;
        h.attempts++, h.correct = u, h.lastAttempt = m.timestamp, h.timeSpent += a, h.omitted = o, 
        i && u && (h.usedHint = !0), h.answerHistory.push(m), p ? o ? d.totalOmitted++ : u ? d.totalCorrect++ : d.totalIncorrect++ : f && !o ? (d.totalOmitted = Math.max(0, d.totalOmitted - 1), 
        u ? d.totalCorrect++ : d.totalIncorrect++) : !f && o ? (g ? d.totalCorrect = Math.max(0, d.totalCorrect - 1) : d.totalIncorrect = Math.max(0, d.totalIncorrect - 1), 
        d.totalOmitted++) : g && !u ? (d.totalCorrect = Math.max(0, d.totalCorrect - 1), 
        d.totalIncorrect++) : !g && u && (d.totalIncorrect = Math.max(0, d.totalIncorrect - 1), 
        d.totalCorrect++), n && this.updateSubjectProgress(d, n, t, u, o, p, g, f), c && this.updateSystemProgress(d, c, t, u, o, p, g, f), 
        d.lastUpdated = (new Date).toISOString(), this.cache.set(e, d), this.markDirty(e, t), this.saveStorage(l);
    }
    updateSubjectProgress(e, t, r, s, a, n, o, i) {
        e.subjects[t] || (e.subjects[t] = {
            name: t,
            totalQuestions: 0,
            attempted: 0,
            correct: 0,
            incorrect: 0,
            omitted: 0,
            accuracy: 0
        });
        const c = e.subjects[t];
        n ? (c.attempted++, a ? c.omitted++ : s ? c.correct++ : c.incorrect++) : i && !a ? (c.omitted = Math.max(0, c.omitted - 1), 
        s ? c.correct++ : c.incorrect++) : !i && a ? (o ? c.correct = Math.max(0, c.correct - 1) : c.incorrect = Math.max(0, c.incorrect - 1), 
        c.omitted++) : o && !s ? (c.correct = Math.max(0, c.correct - 1), c.incorrect++) : !o && s && (c.incorrect = Math.max(0, c.incorrect - 1), 
        c.correct++);
        const l = c.correct + c.incorrect;
        c.accuracy = l > 0 ? Math.round(c.correct / l * 100) : 0;
    }
    updateSystemProgress(e, t, r, s, a, n, o, i) {
        e.systems || (e.systems = {}), e.systems[t] || (e.systems[t] = {
            name: t,
            totalQuestions: 0,
            attempted: 0,
            correct: 0,
            incorrect: 0,
            omitted: 0,
            accuracy: 0
        });
        const c = e.systems[t];
        n ? (c.attempted++, a ? c.omitted++ : s ? c.correct++ : c.incorrect++) : i && !a ? (c.omitted = Math.max(0, c.omitted - 1), 
        s ? c.correct++ : c.incorrect++) : !i && a ? (o ? c.correct = Math.max(0, c.correct - 1) : c.incorrect = Math.max(0, c.incorrect - 1), 
        c.omitted++) : o && !s ? (c.correct = Math.max(0, c.correct - 1), c.incorrect++) : !o && s && (c.incorrect = Math.max(0, c.incorrect - 1), 
        c.correct++);
        const l = c.correct + c.incorrect;
        c.accuracy = l > 0 ? Math.round(c.correct / l * 100) : 0;
    }
    toggleMark(e, t) {
        const r = this.getStorageWithCache();
        let s = r.banks[e];
        s || (s = this.initializeProgress(e, e, 0), r.banks[e] = s), s.questions[t] || (s.questions[t] = {
            questionId: t,
            attempts: 0,
            correct: null,
            lastAttempt: null,
            timeSpent: 0,
            marked: !1,
            omitted: !1,
            usedHint: !1,
            answerHistory: []
        });
        const a = s.questions[t];
        return a.marked = !a.marked, s.lastUpdated = (new Date).toISOString(), this.cache.set(e, s), this.markDirty(e, t), 
        this.saveStorage(r), a.marked;
    }
    getSubjectStats(e) {
        const t = this.getProgress(e);
        return Object.values(t.subjects).sort((e, t) => t.attempted - e.attempted);
    }
    getSystemStats(e) {
        const t = this.getProgress(e);
        return Object.values(t.systems || {}).sort((e, t) => t.attempted - e.attempted);
    }
    backfillSubjectsAndSystems(e, t) {
        const r = this.getStorageWithCache(), s = r.banks[e];
        if (!s) return !1;
        const a = s.questions;
        if (!a || 0 === Object.keys(a).length) return !1;
        const n = !s.subjects || 0 === Object.keys(s.subjects).length, o = !s.systems || 0 === Object.keys(s.systems).length;
        if (!n && !o) return !1;
        let i = !1;
        s.subjects || (s.subjects = {}), s.systems || (s.systems = {});
        for (const [c, l] of Object.entries(a)) {
            const e = t.get(c);
            if (!e) continue;
            const r = !0 === l.correct, a = !0 === l.omitted;
            if (n && e.subject) {
                s.subjects[e.subject] || (s.subjects[e.subject] = {
                    name: e.subject,
                    totalQuestions: 0,
                    attempted: 0,
                    correct: 0,
                    incorrect: 0,
                    omitted: 0,
                    accuracy: 0
                });
                const t = s.subjects[e.subject];
                t.attempted++, a ? t.omitted++ : r ? t.correct++ : t.incorrect++, i = !0;
            }
            if (o && e.system) {
                s.systems[e.system] || (s.systems[e.system] = {
                    name: e.system,
                    totalQuestions: 0,
                    attempted: 0,
                    correct: 0,
                    incorrect: 0,
                    omitted: 0,
                    accuracy: 0
                });
                const t = s.systems[e.system];
                t.attempted++, a ? t.omitted++ : r ? t.correct++ : t.incorrect++, i = !0;
            }
        }
        if (i) {
            for (const e of Object.values(s.subjects)) {
                const t = e.correct + e.incorrect;
                e.accuracy = t > 0 ? Math.round(e.correct / t * 100) : 0;
            }
            for (const e of Object.values(s.systems)) {
                const t = e.correct + e.incorrect;
                e.accuracy = t > 0 ? Math.round(e.correct / t * 100) : 0;
            }
            s.lastUpdated = (new Date).toISOString(), this.cache.set(e, s), this.markDirty(e), this.saveStorage(r), 
            Xe.info(`Backfilled subjects/systems for bank ${e}`, {
                subjects: Object.keys(s.subjects).length,
                systems: Object.keys(s.systems).length
            }, "questionBankProgressService");
        }
        return i;
    }
    calculateStats(e) {
        const t = this.getProgress(e), r = t.usedQuestions, s = t.totalQuestions > 0 ? Math.round(r / t.totalQuestions * 100) : 0, a = t.totalCorrect + t.totalIncorrect, n = r > 0 ? Math.round(a / r * 100) : 0, o = a > 0 ? Math.round(t.totalCorrect / a * 100) : 0, i = a > 0 ? Math.round(t.totalIncorrect / a * 100) : 0, c = Object.values(t.questions).reduce((e, t) => e + (t.timeSpent || 0), 0), l = Math.floor(c / 3600), d = Math.floor(c % 3600 / 60), u = l > 0 ? `${l}h ${d}m` : `${d}m`, m = new Set(Object.values(t.questions).map(e => e.lastAttempt).filter(e => Boolean(e)).map(e => e.split("T")[0])).size;
        return {
            totalSeen: r,
            seenPercentage: s,
            correct: t.totalCorrect,
            correctPercentage: o,
            incorrect: t.totalIncorrect,
            incorrectPercentage: i,
            attempted: a,
            attemptedPercentage: n,
            averageScore: o,
            totalStudyTime: u,
            streak: m
        };
    }
    incrementTestCreated(e) {
        const t = this.getStorageWithCache(), r = t.banks[e];
        r && (r.testsCreated++, r.lastUpdated = (new Date).toISOString(), this.cache.set(e, r), this.markDirty(e), 
        this.saveStorage(t));
    }
    incrementTestCompleted(e) {
        const t = this.getStorageWithCache(), r = t.banks[e];
        r && (r.testsCompleted++, r.lastUpdated = (new Date).toISOString(), this.cache.set(e, r), this.markDirty(e), 
        this.saveStorage(t));
    }
    incrementTestSuspended(e) {
        const t = this.getStorageWithCache(), r = t.banks[e];
        r && (r.testsSuspended = (r.testsSuspended || 0) + 1, r.lastUpdated = (new Date).toISOString(), 
        this.cache.set(e, r), this.markDirty(e), this.saveStorage(t));
    }
    isQuestionAttempted(e, t) {
        return !!this.getProgress(e).questions[t];
    }
    getQuestionProgress(e, t) {
        return this.getProgress(e).questions[t] || null;
    }
    // ROADMAP §P2c item 3: the only two consumers of exportProgress were the
    // analytics, and both JSON.parse'd the string immediately — a full-store
    // stringify for nothing, twice per analytics mount and twice per session
    // end. exportProgressParsed hands the live object over; the JSON-text
    // exportProgress wrapper had no consumer left and was removed.
    exportProgressParsed() {
        return this.getStorageWithCache();
    }
    importProgress(e) {
        try {
            const t = JSON.parse(e);
            let ok = !0;
            if (t && t.banks && "object" == typeof t.banks) {
                // The current format: a meta row per bank, a row per question.
                for (const [r, n] of Object.entries(t.banks)) {
                    const o = Object.assign({}, n), i = o.questions;
                    delete o.questions;
                    at.setItem(this.getBankStorageKey(r), JSON.stringify(o)) || (ok = !1);
                    for (const [a, c] of Object.entries(i || {})) at.setItem(this.getQuestionStorageKey(r, a), JSON.stringify(c)) || (ok = !1);
                }
                at.removeItem(this.getScopedStorageKey()) || (ok = !1);
            } else at.setItem(this.getScopedStorageKey(), JSON.stringify(t)) || (ok = !1);
            return this.cache.clear(), this.pendingStorage = null, this.dirtyBanks.clear(), this.dirtyQuestions.clear(),
            ok ? Xe.debug("Progress data imported successfully", void 0, "questionBankProgressService") : Xe.error("Progress import INCOMPLETE — some rows were rejected by storage", {
                key: this.getScopedStorageKey()
            }, "questionBankProgressService"), ok;
        } catch (t) {
            return Xe.error("Error importing progress data", t, "questionBankProgressService"),
            !1;
        }
    }
    resetBankProgress(e) {
        const t = this.getStorageWithCache();
        if (!t.banks[e]) return;
        delete t.banks[e], this.cache.delete(e), this.dirtyBanks.delete(e), this.dirtyQuestions.delete(e);
        let r = at.removeItem(this.getBankStorageKey(e));
        for (const t of Object.keys(at.entriesWithPrefix(this.getQuestionStorageKey(e, "")))) r = at.removeItem(this.getQuestionStorageKey(e, t)) && r;
        r ? Xe.debug(`Progress reset for bank: ${e}`, void 0, "questionBankProgressService") : Xe.error(`Progress reset INCOMPLETE for bank: ${e}`, {
            bankId: e
        }, "questionBankProgressService");
    }
    resetAllProgress() {
        this.cache.clear(), this.pendingStorage = null, this.dirtyBanks.clear(), this.dirtyQuestions.clear();
        let ok = !0;
        for (const e of Object.keys(at.entriesWithPrefix(this.getBankStoragePrefix()))) ok = at.removeItem(this.getBankStorageKey(e)) && ok;
        ok = at.removeItem(this.getScopedStorageKey()) && ok, ok = at.removeItem(PROGRESS_STORAGE_KEY) && ok, Xe.debug("All progress data reset (localStorage + in-memory caches)", void 0, "questionBankProgressService"), ok || Xe.error("Reset progress INCOMPLETE — some rows could not be removed", void 0, "questionBankProgressService");
    }
    forceSave() {
        this.saveTimeout && (clearTimeout(this.saveTimeout), this.saveTimeout = null);
        const e = this.pendingStorage ?? this.loadStorage();
        for (const [t, r] of this.cache.entries()) e.banks[t] = r;
        e.lastSync = (new Date).toISOString();
        // Only the banks that changed need rewriting - every other bank is
        // already in its own row.
        const t = this.flushDirtyBanks();
        t || Xe.error("forceSave FAILED — storage write rejected (quota or unavailable)", {
            key: this.getScopedStorageKey()
        }, "questionBankProgressService");
    }
    /**
     * Drop the in-memory copy. Call after something else wrote the
     * progress store (a backup import), so the next read picks it up.
     */
    invalidate() {
        this.cache.clear(), this.pendingStorage = null, this.dirtyBanks.clear();
    }
    registerBankPlatform(e, t) {}
};

// ---------------------------------------------------------------------------
// Lines 10120-10139 — Window event listeners for force-save & sync
// ---------------------------------------------------------------------------

"undefined" != typeof window && (window.addEventListener("beforeunload", () => {
    progressService.forceSave();
}), window.addEventListener("pagehide", () => {
    progressService.forceSave();
}), document.addEventListener("visibilitychange", () => {
    "hidden" === document.visibilityState && progressService.forceSave();
}));

// ---------------------------------------------------------------------------
// Storage canary — surface a full/read-only localStorage at boot (WebKit
// enforces a ~5 MiB localStorage quota; failures are otherwise silent).
// ---------------------------------------------------------------------------
"undefined" != typeof window && "undefined" != typeof localStorage && setTimeout(() => {
    runStorageCanary() || Xe.error("Storage canary FAILED at boot — localStorage is not accepting writes", void 0, "settings-config");
}, 1500);

// ---------------------------------------------------------------------------
// Lines 10141-10146 — Progress service module export (frozen)
// ---------------------------------------------------------------------------

// const Hn = Object.freeze(Object.defineProperty({
//     __proto__: null,
//     questionBankProgressService: progressService
// }, Symbol.toStringTag, {
//     value: "Module"
// }));

// ---------------------------------------------------------------------------
// Lines 10148-10191 — File utility functions
// ---------------------------------------------------------------------------

function validateDbFileList(e, t) {
    t.filter(e => e.toLowerCase().endsWith(".db") || e.toLowerCase().endsWith(".sqlite") || e.toLowerCase().endsWith(".sqlite3") || e.toLowerCase().includes("database")), 
    t.forEach(e => {
        e.includes("\\"), e.startsWith("/"), e.includes("..");
    });
}

function normalizeDbPath(e) {
    let t = e.replace(/^\.\//, "").replace(/\\/g, "/").replace(/^\//, "").trim();
    return t = t.replace(/\/+/g, "/"), t;
}


function pickPrimaryDbFile(e, t) {
    if (!e || 0 === e.length) return null;
    const files = e.filter(f => "string" == typeof f);
    if (files.length === 0) return null;
    if (t) {
        const r = normalizeDbPath(t), s = files.find(e => {
            const s = normalizeDbPath(e);
            return s === r || s.endsWith("/" + r) || e === t;
        });
        if (s) return s;
    }
    files.map(e => normalizeDbPath(e));
    const r = [ /\.sqlite3?$/i, /\.db$/i, /database/i, /data/i, /\.json$/i, /\.bin$/i ];
    for (const s of r) {
        const t = files.find(e => {
            const t = normalizeDbPath(e);
            return s.test(t) && !/search|index|fts/i.test(t);
        });
        if (t) return t;
        const r = files.find(e => s.test(normalizeDbPath(e)));
        if (r) return r;
    }
    return null;
}


// ---------------------------------------------------------------------------
// Lines 10193-10204 — File utilities module export (frozen)
// ---------------------------------------------------------------------------

// const Xn = Object.freeze(Object.defineProperty({
//     __proto__: null,
//     debugIndexedDBFile: Qn,
//     debugResourceManifest: validateDbFileList,
//     findDatabaseFile: pickPrimaryDbFile,
//     isDatabaseFile: function(e) {
//         const t = e.toLowerCase();
//         return !!(t.endsWith(".db") || t.endsWith(".sqlite") || t.endsWith(".sqlite3") || t.endsWith(".sql") || t.includes("database") || t.includes("data") || t.endsWith(".json") && t.includes("questions") || "database.bin" === t);
//     },
// ---------------------------------------------------------------------------
// Lines 10205-11323 — File utilities module export (frozen)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// LocalResourceLoader — local resource manifests + IndexedDB legacy
// file access
// ---------------------------------------------------------------------------
// The sql.js query engine is gone: content DBs are queried through the
// Rust SQLite pool (see session-services.js engineQuery). This loader keeps
// the manifest duties used by resource discovery (FlashcardViewer
// isConfigAvailable, subject lookup, qbank MedicalLibraryPanel). The
// Electron/Android download pipelines, encryption-identity handling, and
// the IndexedDB→disk migration it used to serve are deleted.
// ---------------------------------------------------------------------------


class LocalResourceLoader {
    // 5 min manifest cache TTL (was the minified `t(eo, "MANIFEST_CACHE_TTL", 3e5)`
    // class self-binding, lost in the 5acf057 rename sweep).
    static MANIFEST_CACHE_TTL = 3e5;

    constructor() {
        defineClassField(this, "dbName", "MingMingResources"), defineClassField(this, "dbVersion", 4), defineClassField(this, "manifestCache", new Map);
    }

    async openIndexedDB() {
        const openDB = (name) => new Promise((resolve, reject) => {
            const request = indexedDB.open(name, this.dbVersion);
            request.onerror = () => {
                Xe.error("Failed to open IndexedDB", request.error);
                reject(new Error("Failed to open IndexedDB"));
            };
            request.onsuccess = () => {
                resolve(request.result);
            };
            request.onupgradeneeded = (event) => {
                const db = event.target.result;
                if (!db.objectStoreNames.contains("resource_files")) {
                    db.createObjectStore("resource_files", {
                        keyPath: ["resourceId", "filePath"]
                    }).createIndex("resourceId", "resourceId", {
                        unique: false
                    });
                }
                if (!db.objectStoreNames.contains("resource_manifests")) {
                    db.createObjectStore("resource_manifests", {
                        keyPath: "resourceId"
                    });
                }
            };
        });
        return await openDB(this.dbName);
    }

    async isResourceAvailable(e) {
        try {
            try {
                const t = await this.openIndexedDB();
                if (await new Promise(r => {
                    const s = t.transaction([ "resource_manifests" ], "readonly").objectStore("resource_manifests").get(e);
                    s.onsuccess = () => r(!!s.result), s.onerror = () => r(!1);
                })) return !0;
            } catch {}
            const t = at.getItem(He.resourceManifest(e));
            if (t) try {
                const r = JSON.parse(t);
                if (r && r.files && r.files.length > 0) return Xe.info("isResourceAvailable: found in localStorage", {
                    resourceId: e
                }), !0;
            } catch {}
            return !1;
        } catch (t) {
            return Xe.error("Error checking resource availability", {
                resourceId: e,
                error: t
            }), !1;
        }
    }

    async getResourceManifest(t) {
        const r = this.manifestCache.get(t);
        if (r && Date.now() - r.ts < LocalResourceLoader.MANIFEST_CACHE_TTL) return r.manifest;
        try {
            const e = await this.openIndexedDB(), r = await new Promise((r, s) => {
                const a = e.transaction([ "resource_manifests" ], "readonly").objectStore("resource_manifests").get(t);
                a.onsuccess = () => {
                    r(a.result || null);
                }, a.onerror = () => {
                    s(a.error);
                };
            });
            if (r) {
                if (Xe.info("[getResourceManifest] IndexedDB returned result", {
                    resourceId: t,
                    hasFiles: !!(r.files && r.files.length > 0),
                    fileCount: r.files?.length ?? 0
                }), r && r.files && r.files.length > 0 && (r.description || r.publisher) && r.icon) return Xe.debug("Manifest loaded from IndexedDB", {
                    resourceId: t,
                    fileCount: r.files?.length ?? 0
                }), this.manifestCache.set(t, {
                    manifest: r,
                    ts: Date.now()
                }), r;
                Xe.warn("IndexedDB manifest found but has no files", {
                    resourceId: t
                });
            } else {
                Xe.info("[getResourceManifest] Exact key not found, trying fuzzy match", {
                    resourceId: t
                });
                try {
                    const r = await new Promise(t => {
                        const r = e.transaction([ "resource_manifests" ], "readonly").objectStore("resource_manifests").getAllKeys();
                        r.onsuccess = () => t((r.result || []).map(String)), r.onerror = () => t([]);
                    }), s = t.toLowerCase().replace(/[-_]+/g, " ").split(/\s+/).filter(e => e.length > 2);
                    if (s.length > 0) {
                        const a = r.find(e => {
                            if (e === t) return !1;
                            const r = e.toLowerCase();
                            return s.every(e => r.includes(e));
                        });
                        if (a) {
                            Xe.info("[getResourceManifest] Fuzzy match found!", {
                                resourceId: t,
                                matchedKey: a
                            });
                            const r = await new Promise((t, r) => {
                                const s = e.transaction([ "resource_manifests" ], "readonly").objectStore("resource_manifests").get(a);
                                s.onsuccess = () => t(s.result || null), s.onerror = () => r(s.error);
                            });
                            if (r && r.files && r.files.length > 0 && (r.description || r.publisher) && r.icon) return Xe.info("[getResourceManifest] Fuzzy-matched manifest loaded", {
                                requestedId: t,
                                actualKey: a,
                                fileCount: r.files?.length ?? 0
                            }), this.manifestCache.set(t, {
                                manifest: r,
                                ts: Date.now()
                            }), r;
                        } else Xe.info("[getResourceManifest] No fuzzy match among keys", {
                            resourceId: t,
                            allKeys: r,
                            idTokens: s
                        });
                    }
                } catch (s) {
                    Xe.warn("[getResourceManifest] Fuzzy key matching failed", {
                        resourceId: t,
                        error: s
                    });
                }
            }
        } catch (a) {
            Xe.warn("Failed to read manifest from IndexedDB, trying fallbacks", {
                resourceId: t,
                error: a
            });
        }
        try {
            const e = at.getItem(He.resourceManifest(t));
            if (e) {
                const r = JSON.parse(e);
                if (r && r.files && r.files.length > 0 && (r.description || r.publisher) && r.icon) return Xe.info("Manifest recovered from localStorage", {
                    resourceId: t,
                    fileCount: r.files?.length ?? 0
                }), this.resaveManifestToIndexedDB(t, r), this.manifestCache.set(t, {
                    manifest: r,
                    ts: Date.now()
                }), r;
            }
        } catch (a) {
            Xe.warn("Failed to read manifest from localStorage", {
                resourceId: t,
                error: a
            });
        }
        // v0.15: last-resort source - read the manifest file from the dev
        // static server (Tauri backend injects the same file via its data dir).
        try {
            const fetchUrl = `/local-databases/${String(t).toLowerCase().replace(/[^a-z0-9-]/g, "")}/manifest.json`;
            const fetched = await fetch(fetchUrl, { cache: "no-store" });
            if (fetched && fetched.ok) {
                const parsed = await fetched.json();
                if (parsed && parsed.files && parsed.files.length > 0 && (parsed.description || parsed.publisher)) {
                    this.manifestCache.set(t, { manifest: parsed, ts: Date.now() });
                    return parsed;
                }
            }
        } catch (a) {
            Xe.warn("Failed to fetch manifest from dev server", {
                resourceId: t,
                error: a
            });
        }
        return Xe.error("Manifest not found in IndexedDB or localStorage", {
            resourceId: t
        }), this.manifestCache.set(t, {
            manifest: null,
            ts: Date.now()
        }), null;
    }



    async resaveManifestToIndexedDB(e, t) {
        try {
            const r = await this.openIndexedDB();
            await new Promise((s, a) => {
                const n = r.transaction([ "resource_manifests" ], "readwrite").objectStore("resource_manifests").put({
                    ...t,
                    resourceId: e
                });
                n.onsuccess = () => s(), n.onerror = () => a(n.error);
            }), Xe.info("Manifest re-saved to IndexedDB from fallback", {
                resourceId: e
            });
        } catch (r) {
            Xe.warn("Failed to re-save manifest to IndexedDB", {
                resourceId: e,
                error: r
            });
        }
    }



    async getDownloadedResources() {
        try {
            const e = await this.openIndexedDB();
            const idbResources = await new Promise((t, r) => {
                const s = e.transaction([ "resource_manifests" ], "readonly").objectStore("resource_manifests").getAll();
                s.onsuccess = () => t(s.result || []);
                s.onerror = () => r(s.error);
            });
            const discoveredResources = await loadCatalogResources();
            const activeIds = new Set(discoveredResources.map(r => r.id || r.resourceId).filter(Boolean));
            const seen = new Set();
            const merged = [];
            const staleIds = [];
            for (const r of idbResources) {
                const id = r.resourceId || r.id;
                if (!id || seen.has(id)) continue;
                if (!activeIds.has(id)) {
                    Xe.info("Pruned stale IndexedDB manifest", { resourceId: id });
                    staleIds.push(id);
                    continue;
                }
                seen.add(id);
                merged.push(r);
            }
            for (const r of discoveredResources) {
                const id = r.id || r.resourceId;
                if (id && !seen.has(id)) {
                    merged.push(r);
                    seen.add(id);
                }
            }
            if (staleIds.length > 0) {
                try {
                    const w = e.transaction([ "resource_manifests" ], "readwrite").objectStore("resource_manifests");
                    for (const id of staleIds) {
                        w.delete(id);
                        at.removeItem(He.resourceManifest(id)); // best-effort cache
                    }
                    Xe.info("Deleted stale manifests from IndexedDB", { ids: staleIds });
                } catch (delErr) {
                    Xe.error("Failed to delete stale manifests from IndexedDB", delErr);
                }
            }
            return merged;
        } catch (e) {
            return Xe.error("Error getting downloaded resources", e), [];
        }
    }

    closeDatabase() { /* Phase 2: connections owned by the Rust pool */ }
    closeAllDatabases() { /* Phase 2: connections owned by the Rust pool */ }
    openDatabase() { throw new Error("openDatabase retired: queries run in the Rust pool"); }

}

const localResourceLoader = new LocalResourceLoader();

// ---------------------------------------------------------------------------
// Database configuration arrays (extracted from original index.js)
// ---------------------------------------------------------------------------

// Legacy local-resource descriptors.
//
// These are PATH + SCHEMA descriptors for folders imported before manifests
// existed. They are not a content catalog: nothing here is displayed unless
// the folder is actually present on disk (see buildCatalogItems), and no
// publisher attribution or marketing copy ships in code. Display copy comes
// from the resource manifest, or from the folder id the user supplied.
const legacyDescriptorLabel = id => String(id || "")
    .split(/[-_]/)
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");

const LEGACY_LIBRARY_DESCRIPTORS = [ {
    id: "lexi-drugs-2024",
    path: "local:lexi-drugs-2024",
    type: "library",
    platform: "drug-reference",
    schema: {
        tables: {
            document: "document",
            field: "field",
            chapter: "chapter",
            view: "view",
            viewfield: "viewfield",
            indexitem: "indexitem",
            indexitem_document: "indexitem_document",
            indextype: "indextype",
            media: "media"
        },
        columns: {
            document: {
                id: "id",
                globalid: "globalid",
                title: "title",
                chapter_id: "chapter_id"
            },
            field: {
                id: "id",
                document_id: "document_id",
                fieldtype_id: "fieldtype_id",
                content: "content"
            },
            viewfield: {
                id: "id",
                view_id: "view_id",
                fieldtype_id: "fieldtype_id",
                label: "label",
                sequence: "sequence"
            },
            media: {
                id: "id",
                filename: "filename",
                filesize: "filesize",
                data: "data"
            }
        }
    }
}, {
    id: "uworld-library",
    path: "local:uworld-library",
    type: "library",
    platform: "qbank",
    schema: {
        tables: {
            docs: "Docs",
            toc: "TOC",
            search: "Search",
            images: "images"
        },
        columns: {
            docs: {
                id: "id",
                title: "title",
                content: "doc",
                path: "path"
            },
            toc: {
                id: "id",
                name: "name",
                docId: "docId",
                parentId: "parentId",
                leaf: "leaf",
                section: "section"
            },
            search: {
                text: "text",
                content: "content",
                contentId: "contentId"
            }
        }
    }
}, {
    id: "uptodate",
    path: "local:uptodate",
    type: "library",
    platform: "article-parts",
    schema: {
        tables: {
            docs: "Docs",
            toc: "TOC",
            search: "Search",
            graphics: "Graphics"
        },
        columns: {
            docs: {
                id: "id",
                title: "title",
                content: "doc"
            },
            toc: {
                id: "id",
                name: "name",
                docId: "docId",
                parentId: "parentId",
                leaf: "leaf"
            },
            search: {
                text: "text",
                content: "content",
                contentId: "contentId"
            }
        }
    }
} ].map(entry => ({
    ...entry,
    name: legacyDescriptorLabel(entry.id),
    author: "Local resource",
    description: "Local resource (legacy pre-manifest descriptor).",
    publishedDate: "local",
}));

const QUESTION_BANK_DESCRIPTORS = [ {
    id: "uworld-step1",
    path: "local:uworld-step1",
    type: "question-bank",
    platform: "qbank",
}, {
    id: "amboss-step1",
    path: "local:amboss-step1",
    type: "question-bank",
    platform: "study-qbank",
}, {
    id: "uworld-step2",
    path: "local:uworld-step2",
    type: "question-bank",
    platform: "qbank",
}, {
    id: "uworld-step3",
    path: "local:uworld-step3",
    type: "question-bank",
    platform: "qbank",
}, {
    id: "uworld-ukmla",
    path: "local:uworld-ukmla",
    type: "question-bank",
    platform: "qbank",
}, {
    id: "nbme-cbssa-form31",
    path: "local:nbme-cbssa-form31",
    type: "question-bank",
    platform: "exam-qbank",
} ].map(entry => ({
    ...entry,
    name: legacyDescriptorLabel(entry.id),
    author: "Local resource",
    description: "Local resource (legacy pre-manifest descriptor).",
    publishedDate: "local",
}));

const FLASHCARD_DESCRIPTORS = [ {
    id: "step1-flashcards",
    path: "local:step1-flashcards",
    type: "flashcard",
    platform: "qbank",
}, {
    id: "step2-flashcards",
    path: "local:step2-flashcards",
    type: "flashcard",
    platform: "qbank",
} ].map(entry => ({
    ...entry,
    name: legacyDescriptorLabel(entry.id),
    author: "Local resource",
    description: "Local resource (legacy pre-manifest descriptor).",
    publishedDate: "local",
}));

// Backwards-compatible export names: they are descriptor lists, not catalogs.
const ARTICLE_DATABASES = LEGACY_LIBRARY_DESCRIPTORS;
const QUESTION_BANK_DATABASES = QUESTION_BANK_DESCRIPTORS;

const ALL_DATABASES = [ ...ARTICLE_DATABASES, ...QUESTION_BANK_DATABASES, ...FLASHCARD_DESCRIPTORS ];

// Register pre-defined databases (initialization is lazy — triggered on first use)
ALL_DATABASES.forEach(e => {
    databaseRegistry.registerDatabase(e);
});

// ---------------------------------------------------------------------------
// Canonical home for local-resource discovery, DB_FILE_MAP build and
// __LOCAL_RESOURCES__ / __LOCAL_CATALOG__ population. No hardcoded catalog:
// resources come from manifests + live/local discovery sources.
// ---------------------------------------------------------------------------
function getCatalogBaseUrl() {
    if (window.location.protocol === "file:") return ".";
    const path = window.location.pathname;
    if (path.includes("/public/")) return "/public";
    return "";
}
const CATALOG_BASE = getCatalogBaseUrl();
const LOCAL_INDEX_URL = `${CATALOG_BASE}/local-databases/index.json`;
const CATALOG_LOG = "[settings-config/cluster2]";
let localCatalogPromise = null;
// One warning per failure streak, not one per catalog access.
let catalogScanFailureLogged = false;
// Identifies the in-flight catalog build so a finishing failed run only
// clears its own memo, never a newer run started after resetCatalogCache().
let catalogRunToken = null;
const MM_CATALOG_RESOURCE_DIR = new Map;
// Sources produced by a live scan of the resource folder (the same set
// unified-resource-manager.js reconciles against).
const LIVE_CATALOG_SOURCES = new Set([
    "tauri-desktop-local-databases",
    "tauri-android-local-databases",
    "android-local-databases",
    "electron-userdata",
]);

function basename(path) {
    return String(path || "").split(/[\\/]/).filter(Boolean).pop() || "";
}

function normalizeResource(resource) {
    const id = resource.id || resource.resourceId;
    const fromPath = resource.storage_path || resource.remoteUrl || resource.database || resource.databaseFile || resource.db || "";
    const parsedLocalDir = parseLocalDirFromPath(fromPath);
    const pathFile = basename(fromPath);
    const files = [ ...new Set([ pathFile, ...resource.files || [] ].filter(Boolean)) ];
    const primaryFile = files[0] || `${id}.db`;
    const manifest = resource.manifest && typeof resource.manifest === "object" ? resource.manifest : null;
    // Manifest is authoritative. No manifest => qbank adapter (no name-based library/flashcard fallback).
    const type = manifest && manifest.type ? String(manifest.type).toLowerCase() : "qbank";
    // `adapter` routes, `platform` is display metadata. Never fold the two, and
    // never guess a publisher for a resource that declared itself.
    const adapter = manifest ? (manifest.adapter || null) : (resource.adapter || null);
    const platform = manifest
        ? (manifest.platform || "other")
        : (resource.__manifestlessPlatform || platformFromId(id, "qbank"));
    const displayName = (manifest && manifest.displayName) || resource.display_name || resource.name || titleFromId(id);
    return {
        ...resource,
        id: id,
        resourceId: id,
        name: displayName,
        display_name: displayName,
        type: type,
        category: type === "qbank" ? "question-banks" : type === "library" ? "libraries" : type === "flashcard" ? "flashcards" : type === "ccs" ? "ccs-cases" : "question-banks",
        platform: platform,
        adapter: adapter,
        version: (manifest && manifest.version) || resource.version || "offline",
        size: resource.size_bytes || resource.size || 0,
        size_bytes: resource.size_bytes || resource.size || 0,
        storage_path: fromPath || `local-databases/${id}/${primaryFile}`,
        remoteUrl: resource.remoteUrl || fromPath || `local-databases/${id}/${primaryFile}`,
        localDir: resource.localDir || parsedLocalDir || id,
        localFile: (manifest && manifest.primaryDb) || resource.localFile || primaryFile,
        files: files,
        subscription_tier: "free",
        requiredSubscription: "free",
        is_featured: true,
        isFeatured: true,
        thumbnail_url: resource.thumbnail_url || resource.thumbnailUrl || null,
        thumbnailUrl: resource.thumbnailUrl || resource.thumbnail_url || null,
        releaseDate: resource.releaseDate || "",
        lastUpdated: resource.lastUpdated || "",
        content_count: resource.content_count || 0,
        contentCount: resource.contentCount || 0,
        md5: resource.md5 || "local",
        tags: [ ...Array.isArray(resource.tags) ? resource.tags : [ platform, type, "local" ].filter(Boolean), "Downloaded" ],
        installed: true,
        is_installed: true,
        isInstalled: true,
        downloaded: true,
        isDownloaded: true,
        is_downloaded: true,
        downloadStatus: "downloaded",
        status: "downloaded",
        isAvailable: true,
        is_available: true,
        is_library: type === "library",
        is_qbank: type === "qbank",
        is_flashcard: type === "flashcard",
        is_ccs: type === "ccs",
        progress: 100,
        state: "downloaded",
        subscription: { status: "active", tier: "premium", active: true },
        ...(manifest ? { manifest } : {})
    };
}

async function loadCatalogResources() {
    if (localCatalogPromise) return localCatalogPromise;
    const runToken = Symbol("catalog-run");
    catalogRunToken = runToken;
    localCatalogPromise = (async () => {
        let raw = [];
        // Live scans are counted so a failure is never mistaken for "the user
        // has no resources". A resolved call counts even when it returns zero.
        let liveAttempted = 0;
        let liveResolved = 0;
        // Static PWA/web: no bundled local-databases; resources come from BYO
        // browser-storage imports. Dev/Tauri still discover local-databases.
        const canDiscoverLocalIndex = !!window.__TAURI__ || window.__MM_DEV__ === true ||
            !!(import.meta && import.meta.env && import.meta.env.DEV);
        if (canDiscoverLocalIndex) try {
            const response = await fetch(`${LOCAL_INDEX_URL}?v=${Date.now()}`);
            if (response.ok) {
                const index = await response.json();
                const discovered = Array.isArray(index.resources) ? index.resources : [];
                raw.push(...discovered.map(resource => ({ ...resource, __source: "discovered" })));
                Xe.info(`${CATALOG_LOG} local index loaded: ${discovered.length}`);
            }
        } catch (error) {
            Xe.warn(`${CATALOG_LOG} local index unavailable`, error);
        }
        try {
            const cap = window.Capacitor;
            const plugin = cap && cap.Plugins && (cap.Plugins.MingMingZipImporter || cap.Plugins.DatabaseZipImporter || cap.Plugins.ZipImporter);
            if (plugin && typeof plugin.listLocalDatabases === "function") {
                liveAttempted += 1;
                let result = null;
                for (let attempt = 0; attempt < 3; attempt++) {
                    try {
                        result = await plugin.listLocalDatabases();
                        if (result) break;
                    } catch (e) {
                        if (attempt < 2) {
                            Xe.warn(`${CATALOG_LOG} android discovery attempt ${attempt + 1} failed, retrying...`);
                            await new Promise(r => setTimeout(r, 500));
                        } else {
                            throw e;
                        }
                    }
                }
                liveResolved += 1;
                const discovered = Array.isArray(result && result.resources) ? result.resources : [];
                syncAndroidImportedResources(discovered);
                if (discovered.length) {
                    raw.push(...discovered.map(resource => ({ ...resource, __source: "android-local-databases" })));
                    Xe.info(`${CATALOG_LOG} android local-databases resources loaded: ${discovered.length}`);
                }
            }
        } catch (error) {
            Xe.warn(`${CATALOG_LOG} android local-databases discovery failed`, error);
        }
        try {
            if (window.__TAURI__ && navigator.userAgent.includes('Android')) {
                const bridge = window.MingMingFileSystem;
                if (bridge && typeof bridge.listDatabases === 'function') {
                    liveAttempted += 1;
                    const resultJson = bridge.listDatabases();
                    const parsed = JSON.parse(resultJson);
                    liveResolved += 1;
                    const discovered = Array.isArray(parsed && parsed.resources) ? parsed.resources : [];
                    syncAndroidImportedResources(discovered);
                    if (discovered.length) {
                        raw.push(...discovered.map(resource => ({ ...resource, __source: "tauri-android-local-databases" })));
                        Xe.info(`${CATALOG_LOG} tauri android local-databases resources loaded: ${discovered.length}`);
                    }
                }
            }
        } catch (error) {
            Xe.warn(`${CATALOG_LOG} tauri android local-databases discovery failed`, error);
        }
        try {
            if (window.__TAURI__ && !navigator.userAgent.includes('Android')) {
                const invoke = window.__TAURI__.core?.invoke || window.__TAURI__.invoke;
                if (invoke) {
                    liveAttempted += 1;
                    const result = await invoke('list_local_databases');
                    liveResolved += 1;
                    const discovered = Array.isArray(result && result.resources) ? result.resources : [];
                    if (discovered.length) {
                        raw.push(...discovered.map(resource => ({ ...resource, __source: "tauri-desktop-local-databases" })));
                        Xe.info(`${CATALOG_LOG} tauri desktop local-databases resources loaded: ${discovered.length}`);
                    }
                }
            }
        } catch (error) {
            Xe.warn(`${CATALOG_LOG} tauri desktop local-databases discovery failed`, error);
        }
        try {
            const imported = readImportedResources();
            if (imported.length) {
                raw.push(...imported.map(resource => ({ ...resource, __source: resource.__source || "imported" })));
                Xe.info(`${CATALOG_LOG} imported local resources loaded: ${imported.length}`);
            }
        } catch (error) {
            Xe.warn(`${CATALOG_LOG} imported resources load failed`, error);
        }
        try {
            const _rt = getRuntime();
            if (_rt && typeof _rt.listLocalDatabases === "function") {
                liveAttempted += 1;
                const result = await _rt.listLocalDatabases();
                liveResolved += 1;
                const discovered = Array.isArray(result && result.resources) ? result.resources : [];
                if (discovered.length) {
                    raw.push(...discovered.map(resource => ({ ...resource, __source: "electron-userdata" })));
                    Xe.info(`${CATALOG_LOG} electron userData resources loaded: ${discovered.length}`);
                }
            }
        } catch (error) {
            Xe.warn(`${CATALOG_LOG} electron userData discovery failed`, error);
        }
        // Normalize IDs the same way buildImportedResource/sanitizeResourceId does
        // to prevent duplicates between raw filesystem scan IDs and sanitized localStorage IDs.
        const normId = v => String(v || "").toLowerCase().trim().replace(/\.(zip|db|sqlite|sqlite3|bin)$/i, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
        // A live scan is authoritative only when every attempted source
        // resolved. The static index.json may be stale, so it is filtered
        // against the live ids - but only after a fully successful scan.
        const liveScanIds = new Set();
        for (const _r of raw) {
            if (LIVE_CATALOG_SOURCES.has(_r.__source)) {
                const _id = normId(_r.id || _r.resourceId);
                if (_id) liveScanIds.add(_id);
            }
        }
        const liveScanOk = liveAttempted > 0 && liveResolved === liveAttempted;
        const scanFailed = liveAttempted > 0 && !liveScanOk;
        const reconciled = reconcileCatalogSources(raw, { liveScanIds, liveScanOk, normId });
        const byId = new Map(reconciled.resources.map(resource => [ resource.id || resource.resourceId, resource ]));
        for (const resource of reconciled.resources) {
            const parsedDir = parseLocalDirFromPath(resource.storage_path || resource.remoteUrl || "");
            if (parsedDir) MM_CATALOG_RESOURCE_DIR.set(resource.id || resource.resourceId, parsedDir);
        }
        // Compatibility aliases for legacy ids (only when the real target exists)
        const aliasMap = { "step1-flashcards": "step1-flashcards-demo", "step2-flashcards": "step2-flashcards-demo" };
        for (const [alias, target] of Object.entries(aliasMap)) {
            if (!byId.has(alias) && byId.has(target)) {
                byId.set(alias, { ...byId.get(target), id: alias, resourceId: alias });
            }
        }
        for (const resource of reconciled.pruned) {
            Xe.info(`${CATALOG_LOG} Filtered stale ${resource.__source || "unknown"} entry: ${resource.id || resource.resourceId}`);
        }
        const resources = Array.from(byId.values()).filter(resource => resource.id || resource.resourceId).map(normalizeResource);
        for (const resource of resources) {
            if (resource.id && resource.localDir) {
                MM_CATALOG_RESOURCE_DIR.set(resource.id, resource.localDir);
            }
        }
        const fileMap = {};
        for (const resource of resources) {
            fileMap[resource.id] = {
                dir: resource.localDir,
                file: resource.localFile,
                files: resource.files,
                alternateFiles: resource.files.filter(file => file !== resource.localFile),
                type: resource.localFile.match(/\.(db|sqlite|sqlite3)$/i) ? "sqlite" : "binary",
                resource: resource
            };
        }
        window.DB_FILE_MAP = fileMap;
        // Sweep stale resource_manifest_* keys and write fresh manifests.
        // The sweep is a prune: only run it on a fully resolved live scan.
        const survivingIds = new Set(resources.map(r => r.id).filter(Boolean));
        if (liveScanOk) {
            const manifestPrefix = He.resourceManifest("");
            for (const key of Object.keys(localStorage)) {
                if (key.startsWith(manifestPrefix)) {
                    const rid = key.slice(manifestPrefix.length);
                    if (!survivingIds.has(rid)) localStorage.removeItem(key); // best-effort prune
                }
            }
        }
        for (const resource of resources) {
            const key = He.resourceManifest(resource.id);
            try {
                localStorage.setItem(key, JSON.stringify(buildSyntheticManifest(resource))); // failure is logged in the catch
            } catch (error) {
                Xe.error(`Could not persist the manifest for ${resource.id}`, error, CATALOG_LOG);
            }
        }
        // Flush stale imported resources back to localStorage. A failed scan
        // leaves the persisted catalog exactly as it was.
        if (liveScanOk) {
            const survivingImportedIds = new Set(reconciled.survivingImported.map(r => r.id || r.resourceId));
            const survivingImported = resources.filter(r => r.__source === "imported" && survivingImportedIds.has(r.id))
                // v0.15: the manifest is part of the persisted record — without it
                // the next boot loses the routing data the import validated.
                // Keep name/size too: the web storage card reads them back.
                .map(r => ({ id: r.id, resourceId: r.resourceId, name: r.name, display_name: r.display_name, type: r.type, platform: r.platform, size: r.size, size_bytes: r.size_bytes, storage_path: r.storage_path, localDir: r.localDir, localFile: r.localFile, files: r.files, manifest: r.manifest, __source: "imported" }));
            writeImportedResources(survivingImported);
            catalogScanFailureLogged = false;
        } else if (scanFailed && !catalogScanFailureLogged) {
            catalogScanFailureLogged = true;
            Xe.warn(`${CATALOG_LOG} live resource scan failed; keeping the persisted catalog`, {
                attempted: liveAttempted,
                resolved: liveResolved
            });
        }
        const mapped = resources.map(r => ({ ...r, isDownloaded: true, downloaded: true, status: "downloaded", downloadStatus: "downloaded", installed: true }));
        window.__LOCAL_RESOURCES__ = mapped;
        window.__LOCAL_CATALOG__ = { resources: mapped, generatedAt: (new Date).toISOString() };
        Xe.info(`${CATALOG_LOG} local resource index ready: ${resources.length}`);
        window.dispatchEvent(new CustomEvent("local-resources-ready"));
        // A failed scan is retried on the next access instead of being
        // memoized forever. The current caller still gets the kept catalog.
        if (scanFailed && catalogRunToken === runToken) localCatalogPromise = null;
        return mapped;
    })().catch(error => {
        if (catalogRunToken === runToken) localCatalogPromise = null;
        throw error;
    });
    return localCatalogPromise;
}

// Invalidate the memoized catalog so a subsequent loadCatalogResources()
// re-discovers from index/live sources and manifests.
function resetCatalogCache() {
    localCatalogPromise = null;
}

function openMingMingResourcesDB() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open("MingMingResources", 4);
        request.onupgradeneeded = () => {
            const db = request.result;
            if (!db.objectStoreNames.contains("resource_files")) {
                db.createObjectStore("resource_files", { keyPath: [ "resourceId", "filePath" ] }).createIndex("resourceId", "resourceId", { unique: false });
            }
            if (!db.objectStoreNames.contains("resource_manifests")) {
                db.createObjectStore("resource_manifests", { keyPath: "resourceId" });
            }
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
        request.onblocked = () => Xe.warn(`${CATALOG_LOG} IndexedDB open is blocked by another app tab`);
    });
}

function pruneStaleLocalRecords(store, activeLocalIds) {
    try {
        const request = store.openCursor();
        request.onsuccess = function() {
            const cursor = request.result;
            if (!cursor) return;
            const value = cursor.value || {};
            const id = value.resourceId || value.id;
            const isLocal = value.isLocalResource === true || value.isLocal === true;
            if (isLocal && id && !activeLocalIds.has(id)) {
                cursor.delete();
            }
            cursor.continue();
        };
    } catch (_) {}
}

async function populateMingMingResourcesDB() {
    const resources = await loadCatalogResources();
    const db = await openMingMingResourcesDB();
    return new Promise((resolve, reject) => {
        const tx = db.transaction([ "resource_manifests", "resource_files" ], "readwrite");
        const manifestStore = tx.objectStore("resource_manifests");
        const filesStore = tx.objectStore("resource_files");
        const now = (new Date).toISOString();
        const activeLocalIds = new Set(resources.map(resource => resource.id));
        pruneStaleLocalRecords(manifestStore, activeLocalIds);
        pruneStaleLocalRecords(filesStore, activeLocalIds);
        for (const resource of resources) {
            const files = resource.files.length ? resource.files : [ resource.localFile ];
            manifestStore.put({
                resourceId: resource.id,
                id: resource.id,
                name: resource.name,
                display_name: resource.display_name,
                type: resource.type,
                version: resource.version,
                downloadedAt: resource.downloadedAt || now,
                lastAccessedAt: now,
                totalSize: resource.size_bytes || resource.size || 0,
                files: files,
                localDir: resource.localDir,
                localFile: resource.localFile,
                icon: resource.icon,
                isLocalResource: true,
                isDownloaded: true,
                is_downloaded: true,
                downloadStatus: "downloaded",
                status: "downloaded"
            });
            for (const file of files) {
                filesStore.put({
                    resourceId: resource.id,
                    filePath: file,
                    size: 1,
                    data: new Uint8Array(1),
                    timestamp: now,
                    isLocal: true
                });
            }
        }
        tx.oncomplete = () => {
            db.close();
            Xe.info(`${CATALOG_LOG} resource manifests and file placeholders populated: ${resources.length}`);
            resolve();
        };
        tx.onerror = () => {
            const error = tx.error;
            db.close();
            reject(error);
        };
    });
}

function getLocalResourcesSafe() {
    const full = window.__LOCAL_RESOURCES__;
    if (!Array.isArray(full) || full.length === 0) return [];
    return full;
}

function buildSyntheticManifest(resource) {
    return {
        resourceId: resource.id,
        id: resource.id,
        name: resource.name,
        display_name: resource.display_name,
        type: resource.type,
        version: resource.version || "offline",
        downloadedAt: resource.downloadedAt || (new Date).toISOString(),
        lastAccessedAt: (new Date).toISOString(),
        totalSize: resource.size_bytes || resource.size || 0,
        files: resource.files || [ resource.localFile ],
        localDir: resource.localDir,
        localFile: resource.localFile,
        icon: resource.icon,
        isLocalResource: true,
        isDownloaded: true,
        is_downloaded: true,
        downloadStatus: "downloaded",
        status: "downloaded",
        isElectronDownload: false,
        isAndroidFilesystem: !!resource.isAndroidFilesystem
    };
}

function buildSyntheticMetadata(resource) {
    return {
        id: resource.id,
        resourceId: resource.id,
        name: resource.name || resource.display_name || resource.id,
        status: "downloaded",
        downloadStatus: "downloaded",
        version: resource.version || "offline",
        size: resource.size_bytes || resource.size || 0,
        totalSize: resource.size_bytes || resource.size || 0,
        downloadedAt: (new Date).toISOString(),
        lastAccessedAt: (new Date).toISOString(),
        files: resource.files || [ resource.localFile ],
        isLocalResource: true
    };
}

function isLocalId(id) {
    if (!id) return false;
    const lowId = String(id).toLowerCase();
    const localResources = getLocalResourcesSafe();
    if (localResources.some(r => {
        const rid = String(r.id || r.resourceId || "").toLowerCase();
        return rid === lowId || rid.replace(/-/g, "") === lowId.replace(/-/g, "") || rid.includes(lowId) || lowId.includes(rid);
    })) return true;
    if (window.DB_FILE_MAP) {
        if (window.DB_FILE_MAP[id] || window.DB_FILE_MAP[lowId]) return true;
        const keys = Object.keys(window.DB_FILE_MAP);
        if (keys.some(k => {
            const rId = k.toLowerCase();
            return rId === lowId || rId.replace(/-/g, "") === lowId.replace(/-/g, "") || rId.includes(lowId) || lowId.includes(rId);
        })) return true;
    }
    return false;
}

// Publish globals consumed by other module/classic code. Also expose the
// catalog-load surface for the ZIP import method in unified-resource-manager.
const clusterCatalog = {
    loadCatalogResources,
    resetCatalogCache,
    openMingMingResourcesDB,
    populateMingMingResourcesDB,
    pruneStaleLocalRecords,
    normalizeResource,
    basename,
    buildSyntheticManifest,
    buildSyntheticMetadata,
    getLocalResourcesSafe,
    isLocalId,
};
window.__MM_CATALOG__ = clusterCatalog;
window.loadCatalogResources = loadCatalogResources;

// ---------------------------------------------------------------------------
// Exports
// ---------------------------------------------------------------------------

export {
  // Platform detection
  PlatformDetector as PlatformDetector,
  platformDetector as platformDetector,
  platformDetectorExports as platformModule,

  // Unified database service
  databaseRegistry as unifiedDatabaseService,
  databaseRegistry as databaseService,

  // Question bank progress
  progressService as questionBankProgressService,

  // File utilities
  validateDbFileList as debugResourceManifest,
  normalizeDbPath as normalizeFilePath,
  pickPrimaryDbFile as findDatabaseFile,

  // Local resource loader (manifests + IndexedDB legacy file access)
  LocalResourceLoader as LocalResourceLoader,
  localResourceLoader as localResourceLoader,

  // Sync check (always false — app is fully offline)
  returnFalseStub as isSyncEnabled,
  PROGRESS_STORAGE_KEY,

  // Database configuration arrays
  ARTICLE_DATABASES,
  QUESTION_BANK_DATABASES,
  ALL_DATABASES,

  // Cluster 2 — catalog & discovery (F3)
  loadCatalogResources,
  openMingMingResourcesDB,
  populateMingMingResourcesDB,
  pruneStaleLocalRecords,
  normalizeResource,
  basename,
  buildSyntheticManifest,
  buildSyntheticMetadata,
  getLocalResourcesSafe,
  isLocalId,
};
