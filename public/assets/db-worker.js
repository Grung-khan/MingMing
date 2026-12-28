// Browser DB worker: sqlite-wasm + Rust WASM core.
// Speaks the same command names/argument shapes as the Tauri db commands so
// dbInvoke can fall back to it without touching renderer call sites.
import sqlite3InitModule from "../wasm/sqlite3.mjs";
import initCore, { ping, query, calculate_difficulty, correct_percentage } from "../wasm/mm_web_core.js";
import { openIdb } from "./idb-connection.js";
import { searchRows, searchQuestions, tocSearch, tocIndex, aiSearchRows, aiTocSearchRows, tocChildrenRows, readDocumentRows, qbankSystems } from "./db-worker-queries.js";
import { decodeHtmlEntities } from "./html-utils.js";

let sqlite3 = null;
let pool = null;
let storageMode = "opfs";
// Stable reason code for the storage decision actually taken (OPFS fallback
// or a missing/failed cross-tab lock). Carried on every reply envelope so
// wasm-runtime.js can logger.warn it on the main thread, where the app's
// diagnostics live; this worker's own logger would never be seen there.
let storageReason = null;
let storageErrorName = null;
let coreReady = false;
const dbs = new Map();
let activeDb = null;

function stripLocal(id) {
    return String(id || "").replace(/^local:/, "").replace(/\.sqlite3$/, "");
}

function setStorageReason(reason, error) {
    storageReason = reason;
    storageErrorName = error ? String(error.name || "Error") : null;
    console.warn(`[mm-wasm] storage fallback: ${reason}`, { reason, errorName: storageErrorName });
}

function setLockReason(reason, error) {
    // A lock problem never overrides an OPFS fallback already recorded in init.
    if (storageReason) return;
    setStorageReason(reason, error);
}

function resourceIdFrom(args) {
    const raw = String(args.dbId || args.db_id || args.path || "");
    const fromDbId = stripLocal(raw);
    if (raw === fromDbId) {
        const match = raw.match(/^local-databases\/([^/]+)\//);
        if (match) return match[1];
    }
    return stripLocal(fromDbId);
}

function dbName(id) {
    return `/${String(id || "default").replace(/[^A-Za-z0-9_-]/g, "_")}.sqlite3`;
}

const PWA_DB = "MingMingPWADB";

function idb() {
    return openIdb(PWA_DB, 1, (db) => {
        if (!db.objectStoreNames.contains("databaseFiles")) db.createObjectStore("databaseFiles");
    });
}

async function idbGet(key) {
    const db = await idb();
    return new Promise((resolve, reject) => {
        const req = db.transaction("databaseFiles", "readonly").objectStore("databaseFiles").get(key);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function idbPut(key, value) {
    const db = await idb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction("databaseFiles", "readwrite");
        tx.objectStore("databaseFiles").put(value, key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function idbKeys() {
    const db = await idb();
    return new Promise((resolve, reject) => {
        const req = db.transaction("databaseFiles", "readonly").objectStore("databaseFiles").getAllKeys();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
    });
}

async function idbDelete(key) {
    const db = await idb();
    return new Promise((resolve, reject) => {
        const tx = db.transaction("databaseFiles", "readwrite");
        tx.objectStore("databaseFiles").delete(key);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
    });
}

async function deleteDatabase(id) {
    const entry = dbs.get(id);
    if (entry) {
        try { entry.db.close(); } catch (_) {}
        dbs.delete(id);
        if (activeDb === entry.db) activeDb = null;
    }
    // OPFS: unlink the primary DB and any -wal/-shm/-journal sidecars the pool
    // created for it (sqlite keeps those as separate virtual files).
    const name = dbName(id);
    if (storageMode === "opfs" && pool) {
        const prefix = name.replace(/\.sqlite3$/, "");
        try {
            for (const file of pool.getFileNames()) {
                if (file === name || file.startsWith(prefix + "-")) {
                    try { pool.unlink(file); } catch (_) {}
                }
            }
        } catch (_) {
            try { pool.unlink(name); } catch (_) {}
        }
    }
    // IndexedDB: the DB bytes, the size marker, AND every asset the web
    // importer stored under `<id>/...` (media/, icon.png, manifest.json …).
    // Leaving assets behind is why deleting a resource only freed a fraction
    // of its reported size.
    const prefix = `${id}/`;
    try {
        for (const key of await idbKeys()) {
            const k = String(key);
            if (k === `wasm:${id}` || k === `size:${id}` || k.startsWith(prefix)) {
                await idbDelete(k);
            }
        }
    } catch (_) {}
    return { id, deleted: true };
}

// Imported by mm_web_core.wasm through wasm-bindgen. Rust decides SQL +
// params; sqlite-wasm executes them on the active DB.
globalThis.__mmSqliteQuery = function (sql, paramsJson) {
    if (!activeDb) throw new Error("no active database");
    const params = JSON.parse(paramsJson || "[]");
    return stringifyRows(activeDb.selectObjects(sql, params));
};

function openMemoryDb(bytes) {
    const db = new sqlite3.oo1.DB(":memory:", "c");
    // Content DBs ship in WAL mode. An in-memory DB cannot create -wal/-shm
    // files, and WebKit refuses a journal_mode pragma here. Patch the header
    // to rollback-journal mode before deserializing (the SAHPool VFS does the
    // same on import). Content DBs are read-only, so no committed data is lost.
    const patched = new Uint8Array(bytes);
    if (patched.length >= 20) {
        patched[18] = 1;
        patched[19] = 1;
    }
    const ptr = sqlite3.wasm.allocFromTypedArray(patched);
    const flags = sqlite3.capi.SQLITE_DESERIALIZE_FREEONCLOSE | sqlite3.capi.SQLITE_DESERIALIZE_RESIZEABLE;
    const rc = sqlite3.capi.sqlite3_deserialize(db.pointer, "main", ptr, patched.length, patched.length, flags);
    if (rc !== 0) throw new Error(`sqlite3_deserialize failed: ${rc}`);
    return db;
}

async function persistDb(id) {
    const entry = dbs.get(id);
    if (!entry || storageMode === "opfs") return;
    const bytes = sqlite3.capi.sqlite3_js_db_export(entry.db.pointer);
    await idbPut(`wasm:${id}`, bytes);
}

async function importBytes(id, bytes, schema = null, baseUrl = "") {
    let db;
    let written;
    if (storageMode === "opfs") {
        written = pool.importDb(dbName(id), bytes);
        db = new pool.OpfsSAHPoolDb(dbName(id));
    } else {
        db = openMemoryDb(bytes);
        await idbPut(`wasm:${id}`, bytes);
        written = bytes.length;
    }
    dbs.set(id, { db, schema });
    try { await idbPut(`size:${id}`, written); } catch (_) {}
    return { id, name: dbName(id), written, storageMode, storageReason, storageErrorName, baseUrl };
}

async function fetchDatabase(path, baseUrl) {
    if (!path) throw new Error("no database path");
    const clean = String(path).replace(/^\/+/, "");
    const url = new URL(clean, baseUrl || self.location.href);
    const response = await fetch(url);
    if (!response.ok) throw new Error(`fetch database failed: ${response.status} ${url}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (!bytes.length) throw new Error(`empty database at ${url}`);
    return bytes;
}

function useDb(dbId) {
    const id = stripLocal(dbId);
    const entry = dbs.get(id) || dbs.get(stripLocal(dbName(id)));
    if (!entry) throw new Error(`database not open: ${dbId}`);
    activeDb = entry.db;
    return entry;
}

let lockHeld = false;
async function acquireStorageLock() {
    if (!navigator.locks?.request) { setLockReason("web-lock-unavailable"); return; }
    try {
        await navigator.locks.request("mingming-pwa-db", { ifAvailable: true }, async (lock) => {
            lockHeld = !!lock;
            if (!lock) { setLockReason("web-lock-held-by-other-tab"); return; }
            await new Promise(() => {}); // hold for worker lifetime
        });
    } catch (e) { setLockReason("web-lock-request-failed", e); }
}

async function init() {
    if (coreReady) return { ok: true };
    await initCore();
    sqlite3 = await sqlite3InitModule({ print() {}, printErr: (s) => console.error(s) });
    if (typeof sqlite3.installOpfsSAHPoolVfs === "function") {
        try {
            acquireStorageLock(); // background, do not block init
            pool = await sqlite3.installOpfsSAHPoolVfs({
                name: "opfs-sahpool",
                directory: ".mm-pwa-dbs",
                initialCapacity: 12
            });
            storageMode = "opfs";
        } catch (error) {
            // Safari/WebKit can throw UnknownError from OPFS. Fall back to an
            // in-memory DB serialized to IndexedDB after writes.
            setStorageReason("opfs-sahpool-unavailable", error);
            storageMode = "idb";
        }
    } else {
        setStorageReason("opfs-sahpool-unsupported");
        storageMode = "idb";
    }
    coreReady = true;
    return { ok: true, ping: ping(), sqliteVersion: sqlite3.version.libVersion, storageMode, storageReason, storageErrorName };
}

function rowsFromJson(text) {
    const rows = JSON.parse(text || "[]");
    return Array.isArray(rows) ? rows : [];
}

async function handle(cmd, args = {}) {
    const baseUrl = args.__baseUrl || "";
    // dbInvoke sends camelCase on this path, but the AI library tools unwrap
    // their { req: { db_id, parent_id, doc_id } } before calling dbInvoke, so
    // snake_case keys arrive here too. Accept both spellings for every command.
    for (const [snake, camel] of [["db_id", "dbId"], ["parent_id", "parentId"], ["doc_id", "docId"], ["question_ids", "questionIds"], ["media_dir", "mediaDir"], ["is_local", "isLocal"]]) {
        if (args[camel] === undefined && args[snake] !== undefined) args[camel] = args[snake];
    }
    switch (cmd) {
        case "init":
            return { ok: true, ping: ping(), sqliteVersion: sqlite3?.version?.libVersion || null, storageMode, storageReason, storageErrorName };

        case "ping":
            return { pong: ping(), storageMode, storageReason, storageErrorName };

        case "import_database": {
            if (!args.bytes) throw new Error("missing database bytes");
            const bytes = args.bytes instanceof Uint8Array ? args.bytes : new Uint8Array(args.bytes);
            if (!bytes.length) throw new Error("empty database bytes");
            return importBytes(stripLocal(args.id || "imported"), bytes, args.schema || null, baseUrl);
        }

        case "db_register": {
            const id = resourceIdFrom(args);
            if (!dbs.has(id)) {
                let bytes = null;
                if (storageMode === "idb") bytes = await idbGet(`wasm:${id}`);
                if (!bytes && storageMode === "opfs" && pool) {
                    const name = dbName(id);
                    try {
                        const names = pool.getFileNames ? pool.getFileNames() : [];
                        if (names.includes(name)) dbs.set(id, { db: new pool.OpfsSAHPoolDb(name), schema: args.schema || null });
                    } catch {}
                }
                if (!dbs.has(id) && !bytes && args.path) {
                    try { bytes = await fetchDatabase(args.path, baseUrl); } catch {}
                }
                if (!dbs.has(id) && bytes) await importBytes(id, bytes, args.schema || null, baseUrl);
                if (!dbs.has(id)) throw new Error(`database not available: ${args.path || id}`);
            }
            return `local:${id}`;
        }

        case "db_query": {
            useDb(args.dbId);
            return rowsFromJson(query(args.sql || "", JSON.stringify(args.params || [])));
        }

        // PWA-only by design: S2 removed db_exec from the Tauri/Rust surface,
        // but the web worker is the only store here and writes persist via
        // persistDb. Not drift — do not "align" this one away.
        case "db_exec": {
            const id = stripLocal(args.dbId);
            useDb(args.dbId);
            activeDb.exec(args.sql || "");
            const rows = activeDb.selectObjects("SELECT changes() AS changes");
            await persistDb(id);
            return rows.length ? Number(rows[0].changes) : 0;
        }

        case "db_close": {
            const id = stripLocal(args.dbId);
            const entry = dbs.get(id);
            if (entry) {
                await persistDb(id);
                entry.db.close();
                dbs.delete(id);
            }
            if (activeDb === entry?.db) activeDb = null;
            return null;
        }

        case "db_list": {
            // Rust DbInfo is { id, path, size }; size is not tracked in memory
            // here (storage_breakdown carries per-resource bytes instead).
            return Array.from(dbs.keys()).map((id) => ({ id: `local:${id}`, db_id: `local:${id}`, path: dbName(id) }));
        }

        case "delete_database": {
            const id = stripLocal(args.id || args.dbId || "");
            if (!id) throw new Error("missing database id");
            return deleteDatabase(id);
        }

        case "storage_breakdown": {
            // Total bytes per resource = primary DB + every asset stored under
            // `<id>/...` (media/, icon.png, manifest.json, …). The DB size is
            // recorded as `size:<id>` at import; assets live in the same IDB
            // store under `<id>/<relPath>` keys written by the web importer.
            const out = {};
            let keys = [];
            try { keys = (await idbKeys()).map(String); } catch (_) {}
            try {
                for (const key of keys) {
                    if (!key.startsWith("size:")) continue;
                    const id = key.slice(5);
                    out[id] = (out[id] || 0) + (Number(await idbGet(key)) || 0);
                }
            } catch (_) {}
            // Legacy DB payloads (pre-`size:` metadata), IDB mode.
            try {
                for (const key of keys) {
                    if (!key.startsWith("wasm:")) continue;
                    const id = key.slice(5);
                    if (out[id]) continue;
                    const blob = await idbGet(key);
                    if (blob) out[id] = (out[id] || 0) + (blob.byteLength || blob.size || 0);
                }
            } catch (_) {}
            // Legacy DB payloads in the OPFS SAHPool.
            try {
                if (pool) for (const name of pool.getFileNames()) {
                    const m = String(name).match(/^\/([^/]+)\.sqlite3$/);
                    if (!m || out[m[1]]) continue;
                    try { out[m[1]] = (out[m[1]] || 0) + (pool.exportFile(name).byteLength || 0); } catch (_) {}
                }
            } catch (_) {}
            // Assets (media, icons, manifest) stored under `<id>/...`.
            try {
                for (const key of keys) {
                    const slash = key.indexOf("/");
                    if (slash <= 0 || key.startsWith("size:") || key.startsWith("wasm:")) continue;
                    const id = key.slice(0, slash);
                    const blob = await idbGet(key);
                    if (blob) out[id] = (out[id] || 0) + (blob.byteLength || blob.size || 0);
                }
            } catch (_) {}
            return out;
        }

        case "qbank_question_meta": {
            useDb(args.dbId);
            return questionMeta();
        }

        case "qbank_question_sets": {
            useDb(args.dbId);
            return questionSets();
        }

        case "qbank_systems": {
            useDb(args.dbId);
            return qbankSystems(activeDb, args.subjects || []);
        }

        case "qbank_category_counts": {
            useDb(args.dbId);
            return categoryCounts();
        }

        case "qbank_category_map": {
            useDb(args.dbId);
            return categoryMap();
        }

        case "qbank_answer_choices": {
            useDb(args.dbId);
            return answerChoices(args.questionIds || [], args.mediaDir || null, args.isLocal === true);
        }

        case "db_search": {
            useDb(args.dbId);
            return searchRows(activeDb, args.query || "", args.limit || 20);
        }

        case "db_search_questions": {
            useDb(args.dbId);
            return searchQuestions(activeDb, args.query || "", args.limit || 50);
        }

        case "db_toc_search": {
            useDb(args.dbId);
            return tocSearch(activeDb, args.query || "", args.limit || 20, args.offset || 0);
        }

        case "db_toc_index": {
            useDb(args.dbId);
            return { dbId: args.dbId, ...tocIndex(activeDb) };
        }

        case "db_ai_search": {
            useDb(args.dbId);
            return aiSearchRows(activeDb, args.query || "", args.limit ?? 20);
        }

        case "db_ai_toc_search": {
            useDb(args.dbId);
            return aiTocSearchRows(activeDb, args.query || "", args.limit ?? 20, args.offset ?? 0);
        }

        case "db_ai_toc_children": {
            useDb(args.dbId);
            return tocChildrenRows(activeDb, args.parentId, args.limit ?? 500);
        }

        case "db_ai_read_document": {
            useDb(args.dbId);
            return readDocumentRows(activeDb, args.docId);
        }

        case "qbank_questions":
            // Intentional divergence: the full session read stays in Rust; on
            // this path session-services catches it and uses its JS fallback
            // reader over db_query. The "unsupported" prefix keeps the worker
            // console at debug level instead of an error per session load.
            throw new Error("unsupported wasm command: qbank_questions (web/PWA uses the JS fallback reader)");

        case "export_anki":
            throw new Error("Anki export is not yet available in the web/PWA build. Use the desktop app.");

        default:
            throw new Error(`unsupported wasm command: ${cmd}`);
    }
}

function tableColumns(name) {
    try { return activeDb.selectObjects(`PRAGMA table_info(${name})`).map((c) => String(c.name)); }
    catch { return []; }
}

function nameMap(table) {
    try {
        const rows = activeDb.selectObjects(`SELECT id, name FROM ${table}`);
        const map = new Map();
        for (const r of rows) map.set(String(r.id), r.name);
        return map;
    } catch { return new Map(); }
}

function resolveName(map, id) {
    if (id === null || id === undefined) return null;
    return map.get(String(id)) ?? null;
}

function num(v, fallback = 0) { const n = Number(v); return Number.isFinite(n) ? n : fallback; }
function jsonSafe(v) { if (typeof v === "bigint") return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(-Number.MAX_SAFE_INTEGER) ? Number(v) : v.toString(); return v; }
function stringifyRows(rows) { return JSON.stringify(rows, (k, v) => jsonSafe(v)); }
function safeClone(value) { return JSON.parse(JSON.stringify(value ?? null, (k, v) => jsonSafe(v))); }

function questionMeta() {
    const cols = tableColumns("Questions");
    if (!cols.includes("id")) return [];
    const has = (c) => cols.includes(c);
    const select = ["q.id"];
    if (has("pplTaken")) select.push("q.pplTaken");
    if (has("corrTaken")) select.push("q.corrTaken");
    if (has("title")) select.push("q.title");
    if (has("subId")) select.push("q.subId");
    if (has("sysId")) select.push("q.sysId");
    const rows = activeDb.selectObjects(`SELECT ${select.join(", ")} FROM Questions q`);
    const subjects = nameMap("Subjects");
    const systemsMap = nameMap("Systems");
    return rows.map((r) => {
        const ppl = num(r.pplTaken, 0);
        const corr = num(r.corrTaken, 0);
        return {
            question_id: String(r.id ?? "null"),
            answer_percent: correct_percentage(corr, ppl),
            difficulty: calculate_difficulty(corr, ppl),
            discipline: has("subId") ? resolveName(subjects, r.subId) : null,
            system: has("sysId") ? resolveName(systemsMap, r.sysId) : null,
            topic: r.title ?? null
        };
    });
}

function parseItemIndex(html) {
    const m = String(html || "").match(/(?:Item|Question)\s+(\d+)\s+of\s+\d+/i);
    return m ? Number(m[1]) : 0;
}

function questionSets() {
    const cols = tableColumns("Questions");
    if (!cols.includes("id")) return [];
    const hasParent = cols.includes("parentQId");
    const hasType = cols.includes("questionType");
    const hasQuestion = cols.includes("question");
    const select = ["q.id"];
    if (hasParent) select.push("q.parentQId");
    if (hasType) select.push("q.questionType");
    if (hasParent && hasQuestion) select.push("CASE WHEN q.parentQId > 0 THEN q.question ELSE NULL END AS setQuestion");
    const rows = activeDb.selectObjects(`SELECT ${select.join(", ")} FROM Questions q`);
    return rows.map((r) => ({
        id: String(r.id ?? "0"),
        parentQId: hasParent ? num(r.parentQId, 0) : 0,
        questionType: hasType ? num(r.questionType, 0) : 0,
        itemIndex: hasParent ? parseItemIndex(r.setQuestion) : 0
    }));
}

function categoryCounts() {
    return { bySubject: countByName("subId", "Subjects"), bySystem: countByName("sysId", "Systems") };
}

function countByName(col, nameTable) {
    try {
        const names = nameMap(nameTable);
        const rows = activeDb.selectObjects(`SELECT ${col} AS val, COUNT(*) AS n FROM Questions WHERE ${col} IS NOT NULL GROUP BY ${col}`);
        const out = {};
        for (const r of rows) {
            const first = String(r.val ?? "").split(",")[0].trim();
            if (!first) continue;
            const name = names.get(first) || names.get(String(r.val)) || null;
            if (!name) continue;
            out[name] = (out[name] || 0) + num(r.n, 0);
        }
        return out;
    } catch { return {}; }
}

function categoryMap() {
    const cols = tableColumns("Questions");
    const hasSub = cols.includes("subId");
    const hasSys = cols.includes("sysId");
    const select = ["id"];
    if (hasSub) select.push("subId");
    if (hasSys) select.push("sysId");
    const subjects = nameMap("Subjects");
    const systems = nameMap("Systems");
    try {
        const rows = activeDb.selectObjects(`SELECT ${select.join(", ")} FROM Questions`);
        return rows.map((r) => {
            const sub = hasSub ? (subjects.get(String(r.subId)) ?? subjects.get(String(String(r.subId ?? "").split(",")[0].trim())) ?? null) : null;
            const sys = hasSys ? (systems.get(String(r.sysId)) ?? systems.get(String(String(r.sysId ?? "").split(",")[0].trim())) ?? null) : null;
            return { id: r.id, subject: sub, system: sys };
        });
    } catch { return []; }
}

function answerChoices(questionIds, mediaDir, isLocal) {
    const ids = (Array.isArray(questionIds) ? questionIds : []).map((x) => String(x));
    if (!ids.length) return [];
    const placeholders = ids.map(() => "?").join(",");
    try {
        const qRows = activeDb.selectObjects(`SELECT id, corrAns, pplTaken, corrTaken FROM Questions WHERE id IN (${placeholders})`, ids);
        const qStats = new Map();
        for (const q of qRows) qStats.set(String(q.id), { corrAns: num(q.corrAns, NaN), ppl: num(q.pplTaken, 0), corr: num(q.corrTaken, 0) });
        const rows = activeDb.selectObjects(`SELECT id, qId, answerId, answerText, correctPercentage FROM Answers WHERE qId IN (${placeholders}) ORDER BY qId, answerId`, ids);
        const byQ = new Map();
        for (const r of rows) {
            const qid = String(r.qId ?? "");
            if (!byQ.has(qid)) byQ.set(qid, []);
            byQ.get(qid).push(r);
        }
        const out = [];
        for (const [qid, answers] of byQ.entries()) {
            const st = qStats.get(qid);
            if (!st) continue;
            const sumPct = answers.reduce((s, a) => s + num(a.correctPercentage, 0), 0);
            const wrongCount = answers.filter(a => String(a.answerId) !== String(st.corrAns)).length || 1;
            for (const r of answers) {
                const answerId = num(r.answerId, 0);
                const isCorrect = Number.isFinite(st.corrAns) ? answerId === st.corrAns : false;
                let answerPercent = 0;
                if (sumPct > 0) answerPercent = (num(r.correctPercentage, 0) / sumPct) * 100;
                else if (st.ppl > 0) answerPercent = isCorrect ? (st.corr / st.ppl) * 100 : ((st.ppl - st.corr) / st.ppl) * 100 / wrongCount;
                const raw = r.answerText ?? "";
                const text = isLocal ? decodeHtmlEntities(raw) : rewriteMediaSrc(raw, mediaDir || "media");
                const label = answerId >= 1 && answerId <= 26 ? String.fromCharCode(64 + answerId) : String(answerId);
                out.push({ id: num(r.id, 0), questionId: num(r.qId, 0), label, text, isCorrect, answerPercent });
            }
        }
        return out;
    } catch { return []; }
}

function rewriteMediaSrc(html, dir) {
    if (!dir) return html;
    const d = dir.startsWith("/databases/") ? dir : `/databases${dir}`;
    return String(html || "").replace(/src=(["'])(?!https?:|data:|blob:|file:|\/)([^"']+)\1/gi, (m, q, src) => `src=${q}${d}/media/${src}${q}`);
}

self.addEventListener("message", async (event) => {
    const { id, cmd, args } = event.data || {};
    try {
        await init();
        const result = await handle(cmd, args);
        self.postMessage({ id, ok: true, result: safeClone(result), storageMode, storageReason, storageErrorName });
    } catch (error) {
        const msg = String(error?.message || error);
        if (msg.startsWith("unsupported wasm command:")) console.debug("[mm-wasm]", msg);
        else console.error("[mm-wasm] command failed", cmd, error?.stack || error);
        self.postMessage({ id, ok: false, error: msg, stack: error?.stack || "", storageMode, storageReason, storageErrorName });
    }
});
