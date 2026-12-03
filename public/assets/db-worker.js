// Browser DB worker: sqlite-wasm + Rust WASM core.
// Speaks the same command names/argument shapes as the Tauri db commands so
// dbInvoke can fall back to it without touching renderer call sites.
import sqlite3InitModule from "../wasm/sqlite3.mjs";
import initCore, { ping, query } from "../wasm/mm_web_core.js";

let sqlite3 = null;
let pool = null;
let storageMode = "opfs";
let coreReady = false;
const dbs = new Map();
let activeDb = null;

function stripLocal(id) {
    return String(id || "").replace(/^local:/, "").replace(/\.sqlite3$/, "");
}

function resourceIdFrom(args) {
    const raw = String(args.dbId || args.path || "");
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

function idb() {
    return new Promise((resolve, reject) => {
        const req = indexedDB.open("MingMingPWADB", 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains("databaseFiles")) db.createObjectStore("databaseFiles");
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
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

// Imported by mm_web_core.wasm through wasm-bindgen. Rust decides SQL +
// params; sqlite-wasm executes them on the active DB.
globalThis.__mmSqliteQuery = function (sql, paramsJson) {
    if (!activeDb) throw new Error("no active database");
    const params = JSON.parse(paramsJson || "[]");
    return JSON.stringify(activeDb.selectObjects(sql, params));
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
    return { id, name: dbName(id), written, storageMode, baseUrl };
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

async function init() {
    if (coreReady) return { ok: true };
    await initCore();
    sqlite3 = await sqlite3InitModule({ print() {}, printErr: (s) => console.error(s) });
    if (typeof sqlite3.installOpfsSAHPoolVfs === "function") {
        try {
            pool = await sqlite3.installOpfsSAHPoolVfs({
                name: "opfs-sahpool",
                directory: ".mm-pwa-dbs",
                initialCapacity: 12
            });
            storageMode = "opfs";
        } catch (error) {
            // Safari/WebKit can throw UnknownError from OPFS. Fall back to an
            // in-memory DB serialized to IndexedDB after writes.
            console.warn("[mm-wasm] opfs-sahpool unavailable, using IndexedDB fallback", error);
            storageMode = "idb";
        }
    } else {
        storageMode = "idb";
    }
    coreReady = true;
    return { ok: true, ping: ping(), sqliteVersion: sqlite3.version.libVersion, storageMode };
}

function rowsFromJson(text) {
    const rows = JSON.parse(text || "[]");
    return Array.isArray(rows) ? rows : [];
}

async function handle(cmd, args = {}) {
    const baseUrl = args.__baseUrl || "";
    switch (cmd) {
        case "init":
            return { ok: true, ping: ping(), sqliteVersion: sqlite3?.version?.libVersion || null, storageMode };

        case "ping":
            return { pong: ping(), storageMode };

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
                if (!bytes && args.path) bytes = await fetchDatabase(args.path, baseUrl);
                if (!bytes) throw new Error(`database not available: ${args.path || id}`);
                await importBytes(id, bytes, args.schema || null, baseUrl);
            }
            return `local:${id}`;
        }

        case "db_query": {
            useDb(args.dbId);
            return rowsFromJson(query(args.sql || "", JSON.stringify(args.params || [])));
        }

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
            return Array.from(dbs.keys()).map((id) => ({ db_id: `local:${id}`, path: dbName(id) }));
        }

        default:
            throw new Error(`unsupported wasm command: ${cmd}`);
    }
}

self.addEventListener("message", async (event) => {
    const { id, cmd, args } = event.data || {};
    try {
        await init();
        const result = await handle(cmd, args);
        self.postMessage({ id, ok: true, result });
    } catch (error) {
        console.error("[mm-wasm] command failed", cmd, error?.stack || error);
        self.postMessage({ id, ok: false, error: String(error?.message || error), stack: error?.stack || "" });
    }
});
