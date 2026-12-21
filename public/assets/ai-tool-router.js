// ai-tool-router.js - one executor over the confined AI tool sessions.
//
// The AI chat can be grounded in more than one confined session at the same
// time: the local-library session (one selected library, read-only) and the
// online session (NCBI, opt-in). Each session already closes over its own
// confinement. This router only maps a tool name to the one session that
// declared it and merges what the sessions return.
//
// The router holds no database id, path, host or budget of its own. `execute`
// never adds an argument to a tool call: it forwards the model's values to the
// owning session, which validates them against its own fixed contract.
//
// Duplicate tool names are resolved by source order: the first source keeps
// the name and a later source that repeats it is dropped whole (its unique
// tools too) and reported by `getDuplicates()`. That is fail-closed on
// purpose: one name can never reach two sessions, and a collision cannot leave
// half a source declared. A duplicate inside one source keeps its first
// declaration.

// A session may expose declarations as a method (the online session could,
// later) or as a plain array; a source may also carry its declarations itself.
// The first shape that is present wins, in that order.
function readDeclarations(entry) {
    const session = entry.session;
    if (session && typeof session.declarations === "function") {
        const declared = session.declarations();
        if (Array.isArray(declared)) return declared;
    }
    if (Array.isArray(entry.declarations)) return entry.declarations;
    if (session && Array.isArray(session.declarations)) return session.declarations;
    return [];
}

// Accepts an AbortSignal or any object with an `aborted` flag.
function isAborted(signal) {
    return Boolean(signal && signal.aborted === true);
}

export function createAiToolRouter({ sources, signal } = {}) {
    // One entry per named source, in caller order. A null session is simply
    // inactive: the source is skipped, never replaced by another session.
    const entries = [];
    for (const source of Array.isArray(sources) ? sources : []) {
        if (!source || typeof source !== "object") continue;
        const name = typeof source.source === "string" ? source.source.trim() : "";
        if (!name || !source.session) continue;
        if (entries.some((entry) => entry.source === name)) continue;
        entries.push({ source: name, session: source.session, declarations: source.declarations });
    }

    // The owner map is built once: a tool name resolves to exactly one source
    // for the whole life of the router, even when a later source repeats it.
    const owners = new Map();
    const toolDeclarations = [];
    const duplicates = [];
    for (const entry of entries) {
        // One source never declares the same name twice: keep the first.
        const seen = new Set();
        const unique = [];
        for (const declaration of readDeclarations(entry)) {
            const name = declaration && typeof declaration.name === "string" ? declaration.name : "";
            if (!name) continue;
            if (seen.has(name)) {
                duplicates.push({ name, owner: entry.source, source: entry.source });
                continue;
            }
            seen.add(name);
            unique.push(declaration);
        }
        // A source that repeats an earlier source's tool is dropped whole, so
        // a collision can never leave half of it declared.
        const clashes = unique.filter((declaration) => owners.has(declaration.name));
        if (clashes.length > 0) {
            for (const declaration of clashes) {
                duplicates.push({ name: declaration.name, owner: owners.get(declaration.name), source: entry.source });
            }
            continue;
        }
        for (const declaration of unique) {
            owners.set(declaration.name, entry.source);
            toolDeclarations.push(declaration);
        }
    }

    const bySource = new Map(entries.map((entry) => [entry.source, entry]));

    // Active source names, in caller order.
    function getSources() {
        return entries.map((entry) => entry.source);
    }

    // The source a tool name belongs to, or null. Used by the chat's audit log
    // to name a db id only for the local source.
    function sourceOf(name) {
        const owner = typeof name === "string" ? owners.get(name) : undefined;
        return owner === undefined ? null : owner;
    }

    // The model-facing declarations: unique tools only, in source order.
    function declarations() {
        return toolDeclarations.slice();
    }

    // Route one call to its owner. An unknown name is refused here; a request
    // whose signal is already aborted is refused even when the name is known.
    // The router never adds a db id, a path or a host - the owning session
    // supplies its own.
    async function execute(name, args) {
        const owner = sourceOf(name);
        if (!owner) return { ok: false, code: "unknown_tool" };
        if (isAborted(signal)) return { ok: false, code: "no_session" };
        const entry = bySource.get(owner);
        if (!entry || typeof entry.session.execute !== "function") {
            return { ok: false, code: "no_session" };
        }
        return entry.session.execute(name, args);
    }

    // Merged provenance: docs keep each session's order, carry the source
    // name, and are deduped by source + doc id (the same id in two sources is
    // two different documents).
    function getRetrievedDocs() {
        const merged = [];
        const seen = new Set();
        for (const entry of entries) {
            if (typeof entry.session.getRetrievedDocs !== "function") continue;
            const docs = entry.session.getRetrievedDocs();
            for (const doc of Array.isArray(docs) ? docs : []) {
                if (!doc || typeof doc !== "object") continue;
                const key = `${entry.source}:${String(doc.docId ?? "")}`;
                if (seen.has(key)) continue;
                seen.add(key);
                merged.push({ ...doc, source: entry.source });
            }
        }
        return merged;
    }

    // Verify quotes against what each source actually retrieved: an id is
    // dispatched only to the session that owns it, and sessions without the
    // method (the online one today) are skipped. An optional source name
    // confines the dispatch to that one session: a numeric local doc id and a
    // PMID can be the same string, so a caller verifying a citation passes the
    // citation's source rather than letting the id match both.
    function getIndexedSources(docIds, source, options) {
        // Back-compat: the second argument used to be the options object.
        if (source && typeof source === "object" && !Array.isArray(source)) {
            options = source;
            source = undefined;
        }
        const only = typeof source === "string" && source.trim() ? source.trim() : null;
        const wanted = Array.isArray(docIds) ? docIds : [];
        const merged = [];
        for (const entry of entries) {
            if (only && entry.source !== only) continue;
            if (typeof entry.session.getIndexedSources !== "function") continue;
            const owned = new Set(
                (typeof entry.session.getRetrievedDocs === "function" ? entry.session.getRetrievedDocs() : [])
                    .map((doc) => String(doc?.docId ?? ""))
                    .filter(Boolean)
            );
            const subset = wanted.filter((id) => owned.has(String(id)));
            if (subset.length === 0) continue;
            const found = entry.session.getIndexedSources(subset, options);
            for (const item of Array.isArray(found) ? found : []) {
                // The source is provenance the session itself cannot know.
                merged.push(item && typeof item === "object" ? { ...item, source: entry.source } : item);
            }
        }
        return merged;
    }

    // Per-source counters, only the fields a session exposes. A session that
    // reports nothing still gets an (empty) entry so the source set is visible.
    function getStats() {
        const stats = {};
        for (const entry of entries) {
            const session = entry.session;
            const item = {};
            if (typeof session.calls === "number") item.calls = session.calls;
            if (typeof session.chars === "number") item.chars = session.chars;
            if (typeof session.getRetrievedDocs === "function") {
                const docs = session.getRetrievedDocs();
                if (Array.isArray(docs)) item.docs = docs.length;
            }
            stats[entry.source] = item;
        }
        return stats;
    }

    // Copies: a caller can read the report but never edit the owner map.
    function getDuplicates() {
        return duplicates.map((duplicate) => ({ ...duplicate }));
    }

    return {
        declarations,
        execute,
        sourceOf,
        getRetrievedDocs,
        getIndexedSources,
        getSources,
        getStats,
        getDuplicates
    };
}
