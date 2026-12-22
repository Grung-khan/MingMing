// ai-library-suggest.js - the pure half of the Library-button suggestion
// picker: query derivation from the open question, candidate shaping across
// the three suggestion sources, and the doc-id guard that keeps a pick inside
// the result set it was shown from.
//
// Pure: no DOM, no invoke, no storage. Every entry point is defensive - bad
// input yields empty/defaults, never a throw.
//
// Nothing here decides what question data may be sent to the model: the query
// strings are local search text for find_articles / the NCBI search tools and
// are derived from the fields the caller passes. Before submit only the topic,
// system, discipline and stem are read; the answer, explanation and tip are
// post-answer material.

import { extractQueryTerms } from "./ai-article-index.js";

// The local query feeds db_search (the Rust search_rows strategy), which
// accepts one token per query; the online query feeds deriveOnlineQuery,
// which keeps at most eight terms and 160 characters. Mirroring both caps
// here means neither query can carry a whole vignette even before the
// tool-side reduction runs.
const LOCAL_MAX_TERMS = 6;
const LOCAL_MAX_CHARS = 300;
const ONLINE_MAX_TERMS = 8;
const ONLINE_MAX_CHARS = 160;

// Why an empty local query is empty, for the picker's diagnostics.
const EMPTY_NO_TEXT = "no question text";
const EMPTY_NO_TERMS = "no terms";

function isRecord(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function textOf(value) {
    return typeof value === "string" ? value : "";
}

// Append the content terms of one field to the shared pool. First appearance
// wins: a word repeated in a lower-priority field keeps its early position,
// and filler is dropped by the shared extractor.
function collectTerms(pool, seen, value) {
    const text = textOf(value);
    if (!text) return;
    for (const term of extractQueryTerms(text).terms) {
        if (seen.has(term)) continue;
        seen.add(term);
        pool.push(term);
    }
}

// Cut a joined query to `maxChars` without splitting a term (same rule as
// deriveOnlineQuery).
function capQuery(text, maxChars) {
    const value = String(text ?? "");
    if (value.length <= maxChars) return value;
    const cut = value.slice(0, maxChars);
    const boundary = cut.lastIndexOf(" ");
    return (boundary > 0 ? cut.slice(0, boundary) : cut).trim();
}

// Derive the two suggestion queries from the open question.
//
// Field priority: topic, system, discipline, stem terms. After a real submit
// the correct-answer concept and explanation terms may join the local query;
// they never join the online one. `selectedAnswerText` and `attendingTip` are
// accepted for shape compatibility and deliberately never used: the correct
// answer already carries the concept, and the tip is commentary, not a search
// term. Only a strict boolean `submitted: true` unlocks post-answer fields.
//
// The local query is ONE term on purpose. The Rust `search_rows` strategy
// picks per database:
//
//   1. a shipped FTS `Search` table -> `quote_fts_query()` quotes every
//      whitespace token and ANDs them with a prefix wildcard. Quoting removes
//      all FTS syntax, so an `OR` would be ANDed as the literal word "or";
//   2. a plain `Search` table -> one LIKE over `%<query>%` against text and
//      content, so a space becomes an exact-adjacency requirement;
//   3. no `Search` table -> `quote_fts_query()` over the FTS index on `Docs`.
//
// A multi-term string is therefore a conjunction in the two FTS families and
// a literal phrase in the LIKE family. Both return nothing for a
// heterogeneous term list (topic + system + discipline + stem words), which
// is what left the picker empty. A single token is the only shape all three
// strategies accept, so `localQuery` carries the highest-priority term and
// `localQueries` lists every term as its own single-term query: a caller that
// wants OR behaviour runs several searches and merges the hits. Never send
// raw MATCH syntax.
//
// `emptyReason` is "" when there is a query, otherwise "no question text"
// (no consulted field carried text) or "no terms" (text, but only filler or
// too-short words survived). It is diagnostic only; nothing branches on it.
export function buildLibrarySuggestionQuery(input = {}) {
    try {
        const fields = isRecord(input) ? input : {};
        const submitted = fields.submitted === true;

        const pool = [];
        const seen = new Set();
        let hasText = false;
        const collect = (value) => {
            if (textOf(value).trim()) hasText = true;
            collectTerms(pool, seen, value);
        };
        collect(fields.topic);
        collect(fields.system);
        collect(fields.discipline);
        collect(fields.questionText);
        // Everything collected so far is pre-answer: the online query may use
        // these and nothing else.
        const baseCount = pool.length;

        if (submitted) {
            collect(fields.correctAnswerText);
            collect(fields.explanation);
        }

        const localTerms = pool.slice(0, LOCAL_MAX_TERMS);
        const onlineTerms = pool.slice(0, Math.min(baseCount, ONLINE_MAX_TERMS));
        const localQuery = capQuery(localTerms[0] || "", LOCAL_MAX_CHARS);

        return {
            localQuery,
            onlineQuery: capQuery(onlineTerms.join(" "), ONLINE_MAX_CHARS),
            terms: localTerms,
            localQueries: localTerms.slice(),
            emptyReason: localQuery ? "" : hasText ? EMPTY_NO_TERMS : EMPTY_NO_TEXT,
        };
    } catch (_) {
        return {
            localQuery: "",
            onlineQuery: "",
            terms: [],
            localQueries: [],
            emptyReason: EMPTY_NO_TEXT,
        };
    }
}

// ---------------------------------------------------------------------------
// Candidate shaping
// ---------------------------------------------------------------------------

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 50;
const TITLE_MAX = 300;
const WHY_MAX = 240;

// Tier order is the display order: the question's own references first, then
// library hits, then online records.
const TIERS = Object.freeze(["reference", "local", "online"]);

// Input list names differ from the item source names.
const LIST_KEYS = Object.freeze({ reference: "references", local: "local", online: "online" });

function cleanText(value, max) {
    if (typeof value !== "string" && typeof value !== "number") return "";
    const text = String(value).replace(/\s+/g, " ").trim();
    return text.length > max ? text.slice(0, max).trim() : text;
}

function idText(value) {
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "bigint") return "";
    return String(value).trim();
}

// First value that cleans to a non-empty string: a malformed title falls
// through to the next candidate instead of hiding it.
function firstText(max, ...values) {
    for (const value of values) {
        const text = cleanText(value, max);
        if (text) return text;
    }
    return "";
}

// A PMID is one to nine digits, the shape the online tools accept.
function pmidText(value) {
    const id = idText(value);
    return /^\d{1,9}$/.test(id) ? id : "";
}

function pmcidText(value) {
    const id = idText(value);
    const match = /^(?:PMC)?(\d{1,9})$/i.exec(id);
    return match ? `PMC${match[1]}` : "";
}

function matchedTermsOf(entry) {
    const raw = entry.matchedTerms;
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : [];
    const seen = new Set();
    const terms = [];
    for (const value of list) {
        if (typeof value !== "string") continue;
        const term = value.trim();
        if (!term || seen.has(term.toLowerCase())) continue;
        seen.add(term.toLowerCase());
        terms.push(term);
    }
    return terms;
}

// Why this candidate was returned, from its own ranking fields only: the
// matched terms, then the coverage when it is partial (below 1).
function whyOf(entry) {
    const parts = [];
    const terms = matchedTermsOf(entry);
    if (terms.length) parts.push(terms.join(", "));
    const coverage = Number(entry.coverage);
    if (Number.isFinite(coverage) && coverage > 0 && coverage < 1) {
        parts.push(`${Math.round(coverage * 100)}% coverage`);
    }
    return cleanText(parts.join(" \u00b7 "), WHY_MAX);
}

// A local row found only through TOC navigation is a table-of-contents hit;
// anything full-text search touched (or an unknown source) is full text.
function localBadge(entry) {
    const sources = Array.isArray(entry.sources)
        ? entry.sources.map((value) => String(value).toLowerCase())
        : [];
    const tocOnly = sources.length > 0 && sources.includes("toc") && !sources.includes("search");
    if (entry.kind === "toc" || tocOnly) return "TOC";
    return "Full text";
}

function referenceBadge(entry) {
    if (entry.kind === "toc" || entry.fullText === false) return "TOC";
    return "Full text";
}

function referenceItem(entry) {
    const title = firstText(TITLE_MAX, entry.title, entry.name, entry.link, entry.url, entry.docId);
    if (!title) return null;
    const item = { source: "reference", title, why: whyOf(entry), badge: referenceBadge(entry) };
    const docId = idText(entry.docId);
    if (docId) item.docId = docId;
    return item;
}

function localItem(entry) {
    const docId = idText(entry.docId ?? entry.id);
    const title = firstText(TITLE_MAX, entry.title, entry.name, docId);
    if (!title) return null;
    const item = { source: "local", title, why: whyOf(entry), badge: localBadge(entry) };
    if (docId) item.docId = docId;
    return item;
}

function onlineItem(entry) {
    const pmid = pmidText(entry.pmid ?? entry.uid ?? entry.id);
    const fallback = pmid ? `PMID ${pmid}` : pmcidText(entry.pmcid);
    const title = firstText(TITLE_MAX, entry.title, entry.name, fallback);
    if (!title) return null;
    const item = { source: "online", title, why: whyOf(entry), badge: "PubMed" };
    if (pmid) item.pmid = pmid;
    return item;
}

const ITEM_BUILDERS = Object.freeze({
    reference: referenceItem,
    local: localItem,
    online: onlineItem,
});

// Dedupe key per tier: local rows are one document per docId, online records
// are one record per pmid (a pmcid or the title only when no pmid is known).
// References are not deduped - two citations can share a title legitimately.
function dedupeKey(source, entry, item) {
    if (source === "local") return item.docId ? `doc:${item.docId}` : "";
    if (source === "online") {
        if (item.pmid) return `pmid:${item.pmid}`;
        const pmcid = pmcidText(entry.pmcid);
        if (pmcid) return `pmcid:${pmcid}`;
        return item.title ? `title:${item.title.toLowerCase()}` : "";
    }
    return "";
}

function resolveLimit(options) {
    const value = isRecord(options) ? options.limit : undefined;
    if (value === undefined) return DEFAULT_LIMIT;
    const number = Number(value);
    if (!Number.isFinite(number)) return DEFAULT_LIMIT;
    return Math.max(0, Math.min(MAX_LIMIT, Math.trunc(number)));
}

// Merge the three suggestion sources into one capped list.
//
// `items` is the flat list in tier order; `groups` is the same items split per
// source (`[{ source, items }]`, non-empty groups only, tier order) so a picker
// can render sections without re-grouping.
export function shapeLibraryCandidates(input = {}, options = {}) {
    try {
        const data = isRecord(input) ? input : {};
        const limit = resolveLimit(options);
        const items = [];
        const seen = new Set();

        for (const source of TIERS) {
            if (items.length >= limit) break;
            const rows = Array.isArray(data[LIST_KEYS[source]]) ? data[LIST_KEYS[source]] : [];
            for (const raw of rows) {
                if (items.length >= limit) break;
                const entry = typeof raw === "string" ? { title: raw } : isRecord(raw) ? raw : null;
                if (!entry) continue;
                const item = ITEM_BUILDERS[source](entry);
                if (!item) continue;
                const key = dedupeKey(source, entry, item);
                if (key) {
                    if (seen.has(key)) continue;
                    seen.add(key);
                }
                items.push(item);
            }
        }

        const groups = [];
        for (const source of TIERS) {
            const groupItems = items.filter((item) => item.source === source);
            if (groupItems.length) groups.push({ source, items: groupItems });
        }

        return { items, groups };
    } catch (_) {
        return { items: [], groups: [] };
    }
}

// ---------------------------------------------------------------------------
// Doc-id guard
// ---------------------------------------------------------------------------

// A library key is a non-empty string (or a finite number); anything else is
// invalid. null is kept distinct from "" so the caller can tell "no key" from
// "an empty key", but neither can ever allow a pick.
function keyOf(value) {
    if (typeof value === "string") return value.trim();
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (value === null || value === undefined) return "";
    return null;
}

// Snapshot which doc ids the current suggestion list may open, and for which
// library. `isAllowed` is true only for an id in that snapshot AND while the
// library key is still the one captured here: a switched library (or an
// invalid key) rejects everything, so a stale pick can never open in another
// library. An empty key is rejected on both sides - a guard built without a
// library must not allow a pick just because the current key is also empty.
export function createAllowedDocIdGuard(items, libraryKey) {
    const key = keyOf(libraryKey);
    const allowed = new Set();
    const list = Array.isArray(items) ? items : isRecord(items) && Array.isArray(items.items) ? items.items : [];
    for (const item of list) {
        if (!isRecord(item)) continue;
        const docId = idText(item.docId);
        if (docId) allowed.add(docId);
    }

    return {
        isAllowed(docId, currentLibraryKey) {
            try {
                if (!key) return false;
                const current = keyOf(currentLibraryKey);
                if (!current || current !== key) return false;
                const id = idText(docId);
                return id ? allowed.has(id) : false;
            } catch (_) {
                return false;
            }
        },
    };
}
