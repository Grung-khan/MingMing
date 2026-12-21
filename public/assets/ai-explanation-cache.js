// ai-explanation-cache.js - AI explanation cache: memory LRU + optional disk.
//
// Only AI EXPLANATIONS are cached. Chat is never stored here.
//
// Identity is the full cache key: bank db id, question id, prompt hash, the
// requested model and the mode hash (answer-shaping user choices only). One
// identity can hold several VARIANTS: the same answer produced with different
// references, grounding state or library. Each variant carries its provenance,
// and a lookup picks exact provenance first, then the same context signature,
// then the newest variant - so a late reference list or a library that finishes
// registering never turns a reusable explanation into a miss.
//
// Memory is an LRU of identities capped at MEMORY_LIMIT. A Map keeps insertion
// order, so the first identity is the least recently used one; a lookup moves
// it to the end. The active bank can be pinned (pinBankCache) so loading or
// using another bank can never evict it.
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
// Variants kept per identity: enough for references/grounding/library changes,
// bounded so one question cannot grow without limit.
export const MAX_VARIANTS_PER_KEY = 6;

// identity key -> Map(variant signature -> entry), in least-recently-used order.
const memory = new Map();

// Encoded bank segment of the active bank, or null. See pinBankCache.
let pinnedBank = null;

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

// Stable local hash (FNV-1a). Used for the mode hash, context signature and
// references signature, so the same input always yields the same token.
export function stableHash(value) {
    const input = String(value ?? "");
    let hash = 0x811c9dc5;
    for (let index = 0; index < input.length; index += 1) {
        hash ^= input.charCodeAt(index);
        hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, "0");
}

// Hash of the ONLY user choices that shape the answer: independent review,
// concise explanations and sending question images. References, grounding,
// the selected library and the actual model are deliberately absent - they are
// provenance, not identity.
export function modeHash({ independentReview = false, conciseExplanations = false, sendImages = true } = {}) {
    return stableHash([
        independentReview === true ? "independent-review" : "standard-review",
        conciseExplanations === true ? "concise" : "full",
        sendImages === false ? "no-images" : "images"
    ].join("|"));
}

// ---------------------------------------------------------------------------
// Entry validation
// ---------------------------------------------------------------------------

// Provenance records how one variant was produced. Only these fields are
// stored: never a citation, quote, path or key.
function normalizeProvenance(provenance, entry) {
    const source = isPlainObject(provenance) ? provenance : {};
    const createdAt = Number.isFinite(source.createdAt)
        ? source.createdAt
        : Number.isFinite(entry.createdAt) ? entry.createdAt : 0;
    return {
        contextSignature: typeof source.contextSignature === "string" ? source.contextSignature : "",
        referencesSignature: typeof source.referencesSignature === "string" ? source.referencesSignature : "",
        libraryKey: typeof source.libraryKey === "string" ? source.libraryKey : "",
        grounding: source.grounding === true,
        model: typeof source.model === "string" ? source.model : (typeof entry.model === "string" ? entry.model : ""),
        createdAt
    };
}

// A storable entry is a plain object with non-empty string qid and promptHash
// and a non-empty string text. Returns a normalized copy, or null when the
// entry is invalid (nothing is stored for null). `missingCreatedAt` is used
// when the entry has no timestamp: "now" for a fresh entry, 0 for a disk row,
// which keeps file order (older lines first) as the tie-breaker.
//
// Only documented fields survive: citations, quotes and anything else a caller
// attaches are dropped here, so they can never reach the sidecar.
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
    normalized.provenance = normalizeProvenance(entry.provenance, normalized);
    return normalized;
}

// ---------------------------------------------------------------------------
// Memory LRU
// ---------------------------------------------------------------------------

function refresh(key) {
    const bucket = memory.get(key);
    if (bucket === undefined) return null;
    memory.delete(key);
    memory.set(key, bucket);
    return bucket;
}

// The bank segment is the first encoded part of a cache key.
function bankSegmentOf(key) {
    const index = key.indexOf("::");
    return index < 0 ? key : key.slice(0, index);
}

// Pin (or, with a falsy value, unpin) the bank whose entries eviction must
// never touch. The hook pins the open bank, so loading another bank cannot
// push the active one out of memory.
export function pinBankCache(bankKey) {
    pinnedBank = nonEmptyString(bankKey) ? encodeURIComponent(bankKey) : null;
}

function isPinnedKey(key) {
    if (!pinnedBank) return false;
    return bankSegmentOf(key) === pinnedBank;
}

function evict() {
    while (memory.size > MEMORY_LIMIT) {
        let oldest = null;
        for (const key of memory.keys()) {
            if (isPinnedKey(key)) continue;
            oldest = key;
            break;
        }
        if (oldest === null) break;
        memory.delete(oldest);
    }
}

// A variant signature excludes createdAt: regenerating the same request
// overwrites the chosen variant instead of piling up copies.
function variantSignature(provenance) {
    return [
        provenance.contextSignature,
        provenance.referencesSignature,
        provenance.libraryKey,
        provenance.grounding ? "1" : "0",
        provenance.model
    ].map(part => encodeURIComponent(String(part ?? ""))).join("|");
}

function sameProvenance(left, right) {
    if (!left || !right) return false;
    return left.contextSignature === right.contextSignature
        && left.referencesSignature === right.referencesSignature
        && left.libraryKey === right.libraryKey
        && left.grounding === right.grounding
        && left.model === right.model;
}

function variantTime(entry) {
    const time = entry?.provenance?.createdAt;
    if (Number.isFinite(time)) return time;
    return Number.isFinite(entry?.createdAt) ? entry.createdAt : 0;
}

function variantsNewestFirst(bucket) {
    return [...bucket.values()].sort((left, right) => variantTime(right) - variantTime(left));
}

// Lookup order: exact provenance, then the same context signature (references,
// grounding and library ignored), then the newest variant.
function chooseVariant(bucket, provenance) {
    const newest = variantsNewestFirst(bucket);
    if (!provenance) return newest[0] || null;
    const exact = newest.find(entry => sameProvenance(entry.provenance, provenance));
    if (exact) return exact;
    const context = nonEmptyString(provenance.contextSignature)
        ? newest.find(entry => entry.provenance?.contextSignature === provenance.contextSignature)
        : null;
    return context || newest[0] || null;
}

// A caller must not be able to mutate the cached copy through the returned
// object, including its optional arrays/objects.
function cloneEntry(entry) {
    const copy = { ...entry };
    if (Array.isArray(copy.references)) copy.references = copy.references.slice();
    if (isPlainObject(copy.tokens)) copy.tokens = { ...copy.tokens };
    if (isPlainObject(copy.provenance)) copy.provenance = { ...copy.provenance };
    return copy;
}

// The best cached explanation for an identity, or null. Without a provenance
// the newest variant is returned. A hit becomes the most recently used entry.
export function getCachedExplanation(key, provenance = null) {
    if (!nonEmptyString(key)) return null;
    const bucket = refresh(key);
    if (!bucket) return null;
    const chosen = chooseVariant(bucket, isPlainObject(provenance) ? normalizeProvenance(provenance, {}) : null);
    return chosen ? cloneEntry(chosen) : null;
}

// Store one entry under an identity key, replacing the variant with the same
// provenance signature. Invalid entries are rejected and return false.
export function putCachedExplanation(key, entry) {
    if (!nonEmptyString(key)) return false;
    const normalized = normalizeEntry(entry);
    if (!normalized) return false;
    const bucket = memory.get(key) || new Map();
    memory.delete(key);
    bucket.delete(variantSignature(normalized.provenance));
    bucket.set(variantSignature(normalized.provenance), normalized);
    while (bucket.size > MAX_VARIANTS_PER_KEY) {
        let oldestKey = null;
        let oldestTime = Infinity;
        for (const [signature, variant] of bucket) {
            const time = variantTime(variant);
            if (time < oldestTime) {
                oldestTime = time;
                oldestKey = signature;
            }
        }
        if (oldestKey === null) break;
        bucket.delete(oldestKey);
    }
    memory.set(key, bucket);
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

// Read a bank's cache from disk and merge every variant into memory, keeping
// the newest copy per (identity, variant signature). Malformed or keyless
// lines are skipped, never thrown.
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
    // identity -> variant signature -> newest disk entry.
    const newest = new Map();
    let skipped = 0;
    for (const row of list) {
        const key = isPlainObject(row) && nonEmptyString(row.cacheKey) ? row.cacheKey : "";
        const entry = normalizeEntry(row, 0);
        if (!key || !entry) {
            skipped += 1;
            continue;
        }
        const signature = variantSignature(entry.provenance);
        const variants = newest.get(key) || new Map();
        const previous = variants.get(signature);
        if (previous === undefined || variantTime(entry) >= variantTime(previous)) {
            variants.delete(signature);
            variants.set(signature, entry);
        }
        newest.set(key, variants);
    }

    // A disk row must not overwrite a memory variant that is newer: an
    // explanation generated while this read was in flight is the fresh one,
    // the file still holds the older copy. Ties keep memory (a missing disk
    // timestamp is 0, so a fresh in-memory entry always wins).
    let loaded = 0;
    for (const [key, variants] of newest) {
        for (const [signature, entry] of variants) {
            const existing = memory.get(key)?.get(signature);
            if (existing !== undefined && variantTime(existing) >= variantTime(entry)) continue;
            if (putCachedExplanation(key, entry)) loaded += 1;
        }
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

// Remove the bank's disk cache first, then every memory identity for that
// bank key. `bankKey` is the first segment of a cache key, so the dbId is not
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
