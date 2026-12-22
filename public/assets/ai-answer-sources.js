// ai-answer-sources.js - pure helpers that turn what a tool session retrieved
// into reference material for an AI answer.
//
// No AI calls, no storage, no DOM, no network. The caller supplies the
// retrieved-document entries of the local and online sessions, the ids the
// answer cited, and the quote summary it already built; this module only
// normalizes, merges and formats them. Every entry point is defensive:
// malformed input yields an empty result, never an exception.

export const ANSWER_SOURCE_LIMITS = Object.freeze({
    maxLines: 4,
    titleMax: 120,
});

const TRUNCATION_MARKER = "\u2026";

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function textOf(value) {
    if (value == null) return "";
    return String(value).trim();
}

function oneLine(value) {
    return textOf(value).replace(/\s+/g, " ");
}

function truncateText(value, max) {
    const text = oneLine(value);
    if (max <= 0) return "";
    if (text.length <= max) return text;
    if (max <= TRUNCATION_MARKER.length) return text.slice(0, max);
    return `${text.slice(0, max - TRUNCATION_MARKER.length).trimEnd()}${TRUNCATION_MARKER}`;
}

function limitOf(value, fallback) {
    const number = typeof value === "number" ? value : Number(value);
    if (!Number.isFinite(number) || number < 0) return fallback;
    return Math.floor(number);
}

// ---------------------------------------------------------------------------
// Retrieved documents
// ---------------------------------------------------------------------------

// One retrieved entry as {docId, source, title, pmid, pmcid, read}. `source` is
// "online" only when the entry says so; anything else is the local library.
function normalizeEntry(item) {
    if (!isPlainObject(item)) return null;
    const docId = textOf(item.docId ?? item.id);
    if (!docId) return null;
    return {
        docId,
        source: item.source === "online" ? "online" : "local",
        title: oneLine(item.title),
        pmid: textOf(item.pmid),
        pmcid: textOf(item.pmcid).toUpperCase(),
        read: item.read === true,
    };
}

// Merge the retrieved docs of every session (local and online) into one list,
// first occurrence wins, input order kept. A repeated id keeps the richer
// entry: a read flag, a title or an id a later copy carries is not lost.
export function collectRetrieved(entries) {
    const list = Array.isArray(entries) ? entries : [];
    const byId = new Map();
    for (const item of list) {
        const entry = normalizeEntry(item);
        if (!entry) continue;
        const previous = byId.get(entry.docId);
        if (!previous) {
            byId.set(entry.docId, entry);
            continue;
        }
        previous.read = previous.read || entry.read;
        if (!previous.title && entry.title) previous.title = entry.title;
        if (!previous.pmid && entry.pmid) previous.pmid = entry.pmid;
        if (!previous.pmcid && entry.pmcid) previous.pmcid = entry.pmcid;
        if (previous.source !== "online" && entry.source === "online") previous.source = "online";
    }
    return [...byId.values()];
}

// Ids worth asking a session for when verifying quotes: every retrieved id
// first, then cited ids the retrieval did not record (a session ignores ids it
// never read, so an unknown one costs nothing). Deduped, order kept.
export function quoteSourceIds(retrieved, citations) {
    const ids = [];
    const seen = new Set();
    const add = value => {
        const id = textOf(value);
        if (!id || seen.has(id)) return;
        seen.add(id);
        ids.push(id);
    };
    for (const entry of Array.isArray(retrieved) ? retrieved : []) {
        add(isPlainObject(entry) ? entry.docId ?? entry.id : entry);
    }
    for (const citation of Array.isArray(citations) ? citations : []) {
        add(isPlainObject(citation) ? citation.docId ?? citation.id : citation);
    }
    return ids;
}

// Ask each session for the indexed text of the ids and merge the results. A
// session is any object with a getIndexedSources(ids) method; a missing method
// is skipped. When two sessions know one id, the longer text wins. One object
// per id: { docId, title, text }.
export function mergeIndexedSources(sessions, docIds) {
    const ids = Array.isArray(docIds) ? docIds : [];
    const list = Array.isArray(sessions) ? sessions : [];
    const byId = new Map();
    for (const session of list) {
        if (!session || typeof session.getIndexedSources !== "function") continue;
        let sources = [];
        try {
            sources = session.getIndexedSources(ids);
        } catch (_error) {
            sources = [];
        }
        for (const item of Array.isArray(sources) ? sources : []) {
            if (!isPlainObject(item)) continue;
            const docId = textOf(item.docId ?? item.id);
            const text = typeof item.text === "string" ? item.text : "";
            if (!docId || !text) continue;
            const previous = byId.get(docId);
            if (!previous) {
                byId.set(docId, { docId, title: oneLine(item.title), text });
                continue;
            }
            if (!previous.title && item.title) previous.title = oneLine(item.title);
            if (text.length > previous.text.length) previous.text = text;
        }
    }
    return [...byId.values()];
}

// ---------------------------------------------------------------------------
// Reference lines
// ---------------------------------------------------------------------------

// The short tail that names one source, e.g. "PubMed PMID 12345678" or
// "Docs #1234". Empty when the entry carries nothing to name it with.
function sourceLabel(entry) {
    if (entry.source === "online") {
        if (entry.pmcid) return `PMC ${entry.pmcid}`;
        if (entry.pmid) return `PubMed PMID ${entry.pmid}`;
        return /^PMC\d+$/i.test(entry.docId) ? `PMC ${entry.docId.toUpperCase()}` : entry.docId ? `PubMed ${entry.docId}` : "";
    }
    return entry.docId ? `Docs #${entry.docId}` : "";
}

// Compact reference lines for an answer that cited nothing: what was actually
// consulted, read documents only, deduped and capped. `hasReference` is true
// when the answer already carries a citation or a quote line - then nothing is
// added, because the reader already has references. Each line is
// "Consulted: <title> - <label>", or "Consulted: <label>" without a title.
export function buildConsultedLines(retrieved, options = {}) {
    const settings = isPlainObject(options) ? options : {};
    if (settings.hasReference === true) return [];
    const limit = limitOf(settings.limit, ANSWER_SOURCE_LIMITS.maxLines);
    if (limit <= 0) return [];
    const titleMax = limitOf(settings.titleMax, ANSWER_SOURCE_LIMITS.titleMax);

    const lines = [];
    for (const entry of collectRetrieved(retrieved)) {
        if (!entry.read) continue;
        const label = sourceLabel(entry);
        if (!label) continue;
        const title = truncateText(entry.title, titleMax);
        lines.push(title ? `Consulted: ${title} - ${label}` : `Consulted: ${label}`);
        if (lines.length >= limit) break;
    }
    return lines;
}
