// ai-explanation-cache.js - AI explanation cache: memory LRU + optional disk.
//
// Only AI EXPLANATIONS are cached. Chat is never stored here.
//
// Memory is an LRU capped at MEMORY_LIMIT entries: a Map keeps insertion
// order, so the first key is the least recently used one. `get` moves a hit
// to the end.
//
// Disk persistence is Tauri-only and opt-in. When
// `window.__TAURI__.core.invoke` is missing (web/PWA), every disk function is
// a no-op that reports `supported: false`; none of them throws.
//
// The four Rust commands (src-tauri/src/ai_cache.rs) are always called as
//   invoke("db_ai_cache_read",    { req: { db_id } })
//   invoke("db_ai_cache_append",  { req: { db_id, entry } })
//   invoke("db_ai_cache_clear",   { req: { db_id } })
//   invoke("db_ai_cache_compact", { req: { db_id } })
// The renderer never names a path; the bank folder comes from the db_id.
//
// Explanation text is never logged and never put into an error/reason string.

export const MEMORY_LIMIT = 300;

// key -> entry, in least-recently-used order.
const memory = new Map();

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function nonEmptyString(value) {
    return typeof value === "string" && value.length > 0;
}

// The Tauri invoke bridge, or null outside Tauri. Read at call time so a test
// (or a runtime swap) can install it after this module was loaded.
function tauriInvoke() {
    const invoke = globalThis.window?.__TAURI__?.core?.invoke;
    return typeof invoke === "function" ? invoke : null;
}

function errorReason(error) {
    if (typeof error === "string" && error) return error;
    if (error && typeof error.message === "string" && error.message) return error.message;
    return "invoke failed";
}

function validDbId(dbId) {
    return nonEmptyString(dbId);
}

// ---------------------------------------------------------------------------
// Entry validation
// ---------------------------------------------------------------------------

// A storable entry is a plain object with non-empty string qid and promptHash
// and a non-empty string text. Returns a normalized copy, or null when the
// entry is invalid (nothing is stored for null). `missingCreatedAt` is used
// when the entry has no timestamp: "now" for a fresh entry, 0 for a disk row,
// which keeps file order (older lines first) as the tie-breaker.
function normalizeEntry(entry, missingCreatedAt = Date.now()) {
    if (!isPlainObject(entry)) return null;
    const { qid, promptHash, text } = entry;
    if (!nonEmptyString(qid)) return null;
    if (!nonEmptyString(promptHash)) return null;
    if (!nonEmptyString(text)) return null;

    const normalized = {
        qid,
        promptHash,
        model: typeof entry.model === "string" ? entry.model : "",
        text,
        createdAt: Number.isFinite(entry.createdAt) ? entry.createdAt : missingCreatedAt
    };
    if (Array.isArray(entry.references)) normalized.references = entry.references.slice();
    if (isPlainObject(entry.tokens)) normalized.tokens = { ...entry.tokens };
    else if (typeof entry.tokens === "number" && Number.isFinite(entry.tokens)) normalized.tokens = entry.tokens;
    return normalized;
}

// ---------------------------------------------------------------------------
// Memory LRU
// ---------------------------------------------------------------------------

function refresh(key) {
    const entry = memory.get(key);
    if (entry === undefined) return null;
    memory.delete(key);
    memory.set(key, entry);
    return entry;
}

function evict() {
    while (memory.size > MEMORY_LIMIT) {
        const oldest = memory.keys().next().value;
        memory.delete(oldest);
    }
}

// A caller must not be able to mutate the cached copy through the returned
// object, including its optional arrays/objects.
function cloneEntry(entry) {
    const copy = { ...entry };
    if (Array.isArray(copy.references)) copy.references = copy.references.slice();
    if (isPlainObject(copy.tokens)) copy.tokens = { ...copy.tokens };
    return copy;
}

// The cached explanation for a full cache key, or null. A hit becomes the
// most recently used entry.
export function getCachedExplanation(key) {
    if (!nonEmptyString(key)) return null;
    const entry = refresh(key);
    return entry ? cloneEntry(entry) : null;
}

// Store one entry under a full cache key. Invalid entries are rejected and
// return false; a stored entry becomes the most recently used one.
export function putCachedExplanation(key, entry) {
    if (!nonEmptyString(key)) return false;
    const normalized = normalizeEntry(entry);
    if (!normalized) return false;
    memory.delete(key);
    memory.set(key, normalized);
    evict();
    return true;
}

// ---------------------------------------------------------------------------
// Cache key
// ---------------------------------------------------------------------------

// `${bankKey}::${questionId}::${promptHash}::${model}::${contextHash}`.
// Every part is required; a missing or empty part yields "".
//
// Each part is URI-encoded before the join so a value that itself contains the
// `::` separator (e.g. a bank key `a::b`) cannot produce the same key as a
// different split of the same string (`a` + `b`). Encoding is injective, so
// two different part lists always produce two different keys.
export function cacheKey({ bankKey, questionId, promptHash, model, contextHash } = {}) {
    const parts = [bankKey, questionId, promptHash, model, contextHash].map((value) => {
        if (value === undefined || value === null) return "";
        return encodeURIComponent(String(value));
    });
    if (parts.some((part) => part.length === 0)) return "";
    return parts.join("::");
}

// ---------------------------------------------------------------------------
// Disk layer (Tauri only)
// ---------------------------------------------------------------------------

export function isPersistenceSupported() {
    return tauriInvoke() !== null;
}

// The disk entry keeps the full cache key next to the documented entry
// fields: the file only stores qid/promptHash/model, which cannot rebuild a
// key that also contains bankKey and contextHash. Rust preserves unknown
// fields, so a read returns it unchanged. It is stripped again on load.
function diskEntry(key, entry) {
    return { ...entry, cacheKey: key };
}

// Read a bank's cache from disk and merge the newest entry per key into
// memory. Malformed or keyless lines are skipped, never thrown.
export async function loadBankCache(dbId) {
    const invoke = tauriInvoke();
    if (!invoke || !validDbId(dbId)) {
        return { loaded: 0, skipped: 0, supported: false };
    }

    let rows;
    try {
        rows = await invoke("db_ai_cache_read", { req: { db_id: dbId } });
    } catch (error) {
        return { loaded: 0, skipped: 0, reason: errorReason(error) };
    }

    const list = Array.isArray(rows) ? rows : [];
    const newest = new Map();
    let skipped = 0;
    for (const row of list) {
        const key = isPlainObject(row) && nonEmptyString(row.cacheKey) ? row.cacheKey : "";
        const entry = normalizeEntry(row, 0);
        if (!key || !entry) {
            skipped += 1;
            continue;
        }
        const previous = newest.get(key);
        if (previous === undefined || entry.createdAt >= previous.createdAt) {
            // Delete first so a newer duplicate also moves to the end.
            newest.delete(key);
            newest.set(key, entry);
        }
    }

    // A disk row must not overwrite a memory entry that is newer: an
    // explanation generated while this read was in flight is the fresh one,
    // the file still holds the older copy. Ties keep memory (a missing disk
    // timestamp is 0, so a fresh in-memory entry always wins).
    let loaded = 0;
    for (const [key, entry] of newest) {
        const existing = memory.get(key);
        if (existing !== undefined && existing.createdAt >= entry.createdAt) continue;
        if (putCachedExplanation(key, entry)) loaded += 1;
    }
    return { loaded, skipped };
}

// Store an explanation in memory, then append it to the bank's disk cache
// when persistence is available. A Rust `written: false` reason is passed
// through unchanged.
export async function persistExplanation(dbId, key, entry) {
    const normalized = normalizeEntry(entry);
    if (!nonEmptyString(key) || !normalized) {
        return { written: false, reason: "invalid entry" };
    }
    putCachedExplanation(key, normalized);

    const invoke = tauriInvoke();
    if (!invoke || !validDbId(dbId)) {
        return { written: false, reason: "unsupported" };
    }

    try {
        const result = await invoke("db_ai_cache_append", {
            req: { db_id: dbId, entry: diskEntry(key, normalized) }
        });
        if (result && result.written === true) return { written: true };
        const reason = result && nonEmptyString(result.reason) ? result.reason : "not written";
        return { written: false, reason };
    } catch (error) {
        return { written: false, reason: errorReason(error) };
    }
}

// Remove the bank's disk cache first, then every memory entry for that bank
// key. `bankKey` is the first segment of a cache key, so the dbId is not
// needed to find the memory rows.
//
// Memory is only dropped when the disk clear really succeeded (resolved, even
// when `removed` is false because the file was already gone) or persistence is
// unsupported. A failed clear keeps memory and returns `error`, so a caller
// can surface it instead of telling the user the cache is clear while the file
// still holds the data. Never throws: `{ removed, supported, error? }`.
export async function clearBankCache(dbId, bankKey) {
    const invoke = tauriInvoke();
    const result = { removed: false, supported: invoke !== null };

    if (invoke) {
        if (!validDbId(dbId)) {
            result.error = "invalid db id";
            return result;
        }
        try {
            const disk = await invoke("db_ai_cache_clear", { req: { db_id: dbId } });
            result.removed = Boolean(disk && disk.removed);
        } catch (error) {
            result.error = errorReason(error);
            return result;
        }
    }

    if (nonEmptyString(bankKey)) {
        // cacheKey encodes every part, so the bank segment on a stored key is
        // the encoded bankKey. Matching the raw bankKey would let `a::b` clear
        // the entries of `a` (and `a::b::c`).
        const encodedBankKey = encodeURIComponent(bankKey);
        const prefix = `${encodedBankKey}::`;
        for (const key of [...memory.keys()]) {
            if (key === encodedBankKey || key.startsWith(prefix)) memory.delete(key);
        }
    }
    return result;
}

// Deduplicate and shrink the bank's disk cache.
export async function compactBankCache(dbId) {
    const invoke = tauriInvoke();
    if (!invoke || !validDbId(dbId)) {
        return { kept: 0, dropped: 0, supported: false };
    }
    try {
        const result = await invoke("db_ai_cache_compact", { req: { db_id: dbId } });
        const kept = Number(result && result.kept);
        const dropped = Number(result && result.dropped);
        return {
            kept: Number.isFinite(kept) ? kept : 0,
            dropped: Number.isFinite(dropped) ? dropped : 0
        };
    } catch (error) {
        return { kept: 0, dropped: 0, reason: errorReason(error) };
    }
}
