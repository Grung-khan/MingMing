// Browser-side invoke transport. The DB worker exposes the same command
// names/argument shapes as Tauri; dbInvoke falls back to wasmInvoke when the
// Tauri global is absent (Vite dev server and static PWA).

let worker = null;
let sequence = 0;
const pending = new Map();
const baseUrl = (typeof document !== "undefined" && document.baseURI) ? new URL("./", document.baseURI).href : (typeof location !== "undefined" && location.href ? new URL("./", location.href).href : "");

function ensureWorker() {
    if (worker) return worker;
    worker = new Worker(new URL("./db-worker.js", import.meta.url), { type: "module" });
    worker.addEventListener("message", (event) => {
        const { id, ok, result, error, stack } = event.data || {};
        const entry = pending.get(id);
        if (!entry) return;
        pending.delete(id);
        if (ok) entry.resolve(result);
        else {
            const err = new Error(error || "WASM worker error");
            err.stack = stack || err.stack;
            entry.reject(err);
        }
    });
    worker.addEventListener("error", (event) => {
        for (const entry of pending.values()) entry.reject(new Error(event.message || "WASM worker crashed"));
        pending.clear();
        worker = null;
    });
    return worker;
}

export async function wasmInvoke(cmd, args = {}, transfer = []) {
    const w = ensureWorker();
    const id = ++sequence;
    return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        const message = { id, cmd, args: { ...args, __baseUrl: baseUrl } };
        if (transfer && transfer.length) w.postMessage(message, transfer);
        else w.postMessage(message);
    });
}

export async function initWasmRuntime() {
    return wasmInvoke("init");
}

export async function importDatabaseFile(file, id) {
    if (!file) throw new Error("no database file selected");
    const bytes = new Uint8Array(await file.arrayBuffer());
    const resourceId = id || String(file.name).replace(/\.(db|sqlite|sqlite3|bin)$/i, "");
    // Plain typed array (no transfer list): WebKit clones nested ArrayBuffers
    // unreliably, which silently produced zero-byte imports.
    const result = await wasmInvoke("import_database", { id: resourceId, bytes, schema: null });
    return result;
}

export async function deleteDatabaseFile(id) {
    return wasmInvoke("delete_database", { id });
}

export async function storageBreakdown() {
    return wasmInvoke("storage_breakdown", {});
}

if (typeof window !== "undefined") window.__MM_WASM_INVOKE__ = wasmInvoke;
