// Browser-side invoke transport. The DB worker exposes the same command
// names/argument shapes as Tauri; dbInvoke falls back to wasmInvoke when the
// Tauri global is absent (Vite dev server and static PWA).

let worker = null;
let sequence = 0;
const pending = new Map();
const baseUrl = (typeof document !== "undefined" && document.baseURI) ? new URL("./", document.baseURI).href : (typeof location !== "undefined" && location.href ? new URL("./", location.href).href : "");

// A worker that accepts a request and then never answers would otherwise
// leave the promise pending forever. Init and import are the only commands
// that may legitimately take minutes (installing the OPFS pool, copying a
// large database); a caller can override either limit with args.__timeoutMs.
const DEFAULT_TIMEOUT_MS = 120000;
const LONG_TIMEOUT_MS = 600000;
const LONG_COMMANDS = new Set([ "init", "import_database" ]);

function timeoutFor(cmd, args) {
    const override = Number(args && args.__timeoutMs);
    if (Number.isFinite(override) && override > 0) return override;
    return LONG_COMMANDS.has(cmd) ? LONG_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

function rejectPending(error) {
    for (const entry of pending.values()) entry.reject(error);
    pending.clear();
}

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
    // The worker answered with something this side could not deserialize.
    worker.addEventListener("messageerror", () => {
        rejectPending(new Error("WASM worker message could not be deserialized"));
    });
    worker.addEventListener("error", (event) => {
        // A crashed worker is unusable: terminate it so the next call starts
        // a fresh one, and fail everything that was waiting on it.
        try { worker?.terminate(); } catch (_) {}
        worker = null;
        rejectPending(new Error(event.message || "WASM worker crashed"));
    });
    return worker;
}

export async function wasmInvoke(cmd, args = {}, transfer = []) {
    const w = ensureWorker();
    const id = ++sequence;
    const timeoutMs = timeoutFor(cmd, args);
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            if (!pending.has(id)) return;
            pending.delete(id);
            reject(new Error(`WASM worker request timed out after ${timeoutMs}ms: ${cmd}`));
        }, timeoutMs);
        pending.set(id, {
            resolve(value) {
                clearTimeout(timer);
                resolve(value);
            },
            reject(error) {
                clearTimeout(timer);
                reject(error);
            }
        });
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
