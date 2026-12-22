// ai-evidence-policy.js - pure policy checks for whether an AI answer is
// actually supported by the sources retrieved in the same conversation.
//
// No AI calls, no storage, no DOM, no network, no library access. The caller
// supplies the answer text, the ids it cites, the retrieved source entries, an
// optional quote-verification summary and the question context; this module
// only classifies what it was given.
//
// Every entry point is defensive: malformed input yields a safe report, never
// an exception. Model output is untrusted, so nothing here executes or fetches
// anything.

export const EVIDENCE_STATUS = Object.freeze({
    SUPPORTED: "supported",
    UNSUPPORTED: "unsupported",
    CONFLICT: "conflict",
    UNVERIFIED: "unverified",
});

const MAX_REASONS = 16;

// A doc-ish id: letters, digits, dots, underscores, colons and dashes.
const ID_CHARS = "[A-Za-z0-9._:-]+";
const CITATION_TRAILING = /[.,;:!?\])}]+$/;
const CITATION_NOT_ID = /^(?:id|doc|docs|document)$/i;

// Units that make a bare number a medical value worth checking.
const UNIT_PATTERN = "mmHg|mEq|mmol|mL|mg|bpm|°C|%";
const NUMBER_WITH_UNIT = new RegExp(
    `(?<![\\d.])(\\d+(?:\\.\\d+)?)\\s*(${UNIT_PATTERN})(?![A-Za-z])`,
    "gi",
);

const ABSOLUTE_RE = /\b(always|never|proves|definitely)\b/gi;

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function arrayOf(value) {
    return Array.isArray(value) ? value : [];
}

function idOf(value) {
    if (value === undefined || value === null) return "";
    return String(value).trim();
}

function firstString(...values) {
    for (const value of values) {
        if (typeof value === "string" && value.trim().length > 0) return value.trim();
    }
    return "";
}

function escapeRegExp(value) {
    return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Lowercase, drop markdown emphasis and quotation marks, collapse whitespace.
// Both sides of a quote comparison go through this.
function normalizeText(text) {
    if (typeof text !== "string") return "";
    return text
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, "-")
        .replace(/\u00a0/g, " ")
        .toLowerCase()
        .replace(/[*_`~"]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

// ---------------------------------------------------------------------------
// Input normalization
// ---------------------------------------------------------------------------

// Citation ids from an array of ids or {docId|id} entries, deduped, in order.
function normalizeIdList(list) {
    const ids = [];
    const seen = new Set();
    for (const item of arrayOf(list)) {
        const raw = isPlainObject(item) ? item.docId ?? item.id : item;
        const id = idOf(raw);
        if (!id || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
    }
    return ids;
}

// Retrieved entries as {docId, read, conflict, source}. A repeated id merges:
// read and conflict survive if any entry carried them. A bare id is a
// retrieved document whose read state is unknown, so it counts as unread.
function normalizeRetrieved(list) {
    const byId = new Map();
    for (const item of arrayOf(list)) {
        let id = "";
        let read = false;
        let conflict = false;
        let source = "";
        if (isPlainObject(item)) {
            id = idOf(item.docId ?? item.id);
            read = Boolean(item.read);
            conflict = Boolean(item.conflict);
            source = typeof item.source === "string" ? item.source : "";
        } else {
            id = idOf(item);
        }
        if (!id) continue;
        const previous = byId.get(id);
        if (previous) {
            previous.read = previous.read || read;
            previous.conflict = previous.conflict || conflict;
            if (!previous.source && source) previous.source = source;
        } else {
            byId.set(id, { docId: id, read, conflict, source });
        }
    }
    return [...byId.values()];
}

// Source entries of a quote summary as {docId, text}.
function normalizeSources(sources) {
    const out = [];
    for (const item of arrayOf(sources)) {
        if (isPlainObject(item)) {
            const docId = idOf(item.docId ?? item.id);
            if (docId) out.push({ docId, text: firstString(item.text, item.snippet, item.quote) });
        } else {
            const docId = idOf(item);
            if (docId) out.push({ docId, text: "" });
        }
    }
    return out;
}

// The quote summary as {verifiedDocIds:Set, snippets:string[]}. A mark is a
// verified quote unless it is explicitly `verified:false`. When no marks are
// supplied, `matched` attributes the first N sources instead.
function normalizeQuote(quote) {
    const result = { verifiedDocIds: new Set(), snippets: [] };
    if (!isPlainObject(quote)) return result;

    const marks = arrayOf(quote.marks);
    for (const mark of marks) {
        let docId = "";
        let text = "";
        let verified = true;
        if (isPlainObject(mark)) {
            docId = idOf(mark.docId ?? mark.id);
            verified = mark.verified !== false;
            text = firstString(mark.text, mark.snippet, mark.quote);
        } else {
            docId = idOf(mark);
        }
        if (!verified || !docId) continue;
        result.verifiedDocIds.add(docId);
        if (text) result.snippets.push(text);
    }

    const sources = normalizeSources(quote.sources);
    const matched = Number(quote.matched);
    if (marks.length === 0 && Number.isFinite(matched) && matched > 0) {
        for (const source of sources.slice(0, Math.floor(matched))) {
            result.verifiedDocIds.add(source.docId);
            if (source.text) result.snippets.push(source.text);
        }
    }

    if (typeof quote.text === "string") result.snippets.push(quote.text);
    if (typeof quote.snippet === "string") result.snippets.push(quote.snippet);
    for (const snippet of arrayOf(quote.snippets)) {
        if (typeof snippet === "string") {
            result.snippets.push(snippet);
        } else if (isPlainObject(snippet)) {
            const docId = idOf(snippet.docId);
            const text = firstString(snippet.text, snippet.snippet, snippet.quote);
            if (text && (!docId || result.verifiedDocIds.has(docId))) result.snippets.push(text);
        }
    }
    for (const source of sources) {
        if (result.verifiedDocIds.has(source.docId) && source.text) result.snippets.push(source.text);
    }

    result.snippets = [...new Set(result.snippets.map((text) => text.trim()).filter(Boolean))];
    return result;
}

// ---------------------------------------------------------------------------
// Text scanning
// ---------------------------------------------------------------------------

// Local doc ids named in the answer: "Docs #12", "[doc:12]", "Doc ID: 12".
function scanCitedIds(text) {
    const source = typeof text === "string" ? text : "";
    if (!source) return [];
    const patterns = [
        new RegExp(`\\bdocs?\\s*#\\s*(${ID_CHARS})`, "gi"),
        new RegExp(`\\[\\s*doc\\s*[:#]?\\s*(${ID_CHARS})\\s*\\]`, "gi"),
        new RegExp(`\\b(?:doc|docs|document)\\s+id\\s*[:#]\\s*(${ID_CHARS})`, "gi"),
    ];
    const ids = [];
    const seen = new Set();
    for (const pattern of patterns) {
        for (const match of source.matchAll(pattern)) {
            const id = match[1].replace(CITATION_TRAILING, "");
            if (!id || CITATION_NOT_ID.test(id) || seen.has(id)) continue;
            seen.add(id);
            ids.push(id);
        }
    }
    return ids;
}

function supportsNumber(number, unit, haystack) {
    const pattern = new RegExp(
        `(?<![\\d.])${escapeRegExp(number)}\\s*${escapeRegExp(unit)}(?![A-Za-z])`,
        "i",
    );
    return pattern.test(haystack);
}

// Numbers with a unit that appear in neither the question context nor a
// verified quote snippet. Returned as written, deduped by value + unit.
function findUnsourcedNumbers(text, questionContext, snippets) {
    const haystacks = [questionContext, ...snippets].filter(
        (value) => typeof value === "string" && value.length > 0,
    );
    const out = [];
    const seen = new Set();
    for (const match of text.matchAll(NUMBER_WITH_UNIT)) {
        const number = match[1];
        const unit = match[2];
        const key = `${number}|${unit.toLowerCase()}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (haystacks.some((haystack) => supportsNumber(number, unit, haystack))) continue;
        out.push(match[0].replace(/\s+/g, " ").trim());
    }
    return out;
}

function splitSentences(text) {
    return text
        .split(/(?<=[.!?])\s+|\n+/)
        .map((sentence) => sentence.trim())
        .filter((sentence) => sentence.length > 0);
}

// The absolute word is the first token: imperative advice, not a claim.
function startsWithAbsolute(sentence, index) {
    return sentence.slice(0, index).trim().length === 0;
}

// A sentence makes a claim when, without the absolute word, it still has a
// few content words, a number or a citation.
function makesClaim(sentence, word) {
    const stripped = sentence.replace(new RegExp(`\\b${word}\\b`, "gi"), " ");
    const words = stripped.match(/[A-Za-z][A-Za-z'-]+/g) || [];
    return words.length >= 3 || /\d/.test(stripped) || scanCitedIds(stripped).length > 0;
}

function hasVerifiedQuote(sentence, normalizedSnippets) {
    const normalized = normalizeText(sentence);
    if (!normalized) return false;
    return normalizedSnippets.some((snippet) => {
        if (normalized.includes(snippet)) return true;
        // A block quote can span several sentences, so a sentence inside a
        // verified quote is covered too.
        return normalized.length >= 8 && snippet.includes(normalized);
    });
}

// Absolute words in a sentence that makes a claim but carries no verified
// quote. Each entry is {word, sentence}.
function findOverstatements(text, snippets) {
    const out = [];
    const seen = new Set();
    const normalizedSnippets = snippets.map(normalizeText).filter((snippet) => snippet.length >= 8);
    for (const sentence of splitSentences(text)) {
        if (sentence.endsWith("?")) continue;
        const matches = [...sentence.matchAll(ABSOLUTE_RE)];
        if (matches.length === 0) continue;
        if (hasVerifiedQuote(sentence, normalizedSnippets)) continue;
        for (const match of matches) {
            const word = match[1].toLowerCase();
            if (startsWithAbsolute(sentence, match.index)) continue;
            if (!makesClaim(sentence, word)) continue;
            const key = `${word}|${sentence}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({ word, sentence });
        }
    }
    return out;
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

function safeReport(status = EVIDENCE_STATUS.UNVERIFIED, reason = "Evidence check could not run on this input.") {
    return {
        status,
        citedRead: [],
        citedUnread: [],
        sourcesWithVerifiedQuote: 0,
        droppedCitations: [],
        unsourcedNumbers: [],
        overstatements: [],
        needsRepair: false,
        reasons: [reason],
    };
}

function evaluate(input) {
    const text = typeof input.text === "string" ? input.text : "";
    const citations = normalizeIdList(input.citations);
    const retrieved = normalizeRetrieved(input.retrieved);
    const quote = normalizeQuote(input.quote);
    const questionContext = typeof input.questionContext === "string" ? input.questionContext : "";
    const toolsAvailable = input.toolsAvailable === true;

    const retrievedById = new Map(retrieved.map((entry) => [entry.docId, entry]));

    // The explicit citation list plus every id the answer names in text.
    const citedIds = [...citations];
    const citedSeen = new Set(citedIds);
    for (const id of scanCitedIds(text)) {
        if (citedSeen.has(id)) continue;
        citedSeen.add(id);
        citedIds.push(id);
    }

    const citedRead = [];
    const citedUnread = [];
    const droppedCitations = [];
    for (const id of citedIds) {
        const entry = retrievedById.get(id);
        if (!entry) droppedCitations.push(id);
        else if (entry.read) citedRead.push(id);
        else citedUnread.push(id);
    }

    const readSourceCount = retrieved.filter((entry) => entry.read).length;
    const conflictIds = retrieved.filter((entry) => entry.conflict).map((entry) => entry.docId);
    const sourcesWithVerifiedQuote = quote.verifiedDocIds.size;

    const unsourcedNumbers = findUnsourcedNumbers(text, questionContext, quote.snippets);
    const overstatements = findOverstatements(text, quote.snippets);

    const citedWithoutQuote = citedIds.filter((id) => !quote.verifiedDocIds.has(id));
    const needsRepair = (toolsAvailable && readSourceCount === 0) || citedWithoutQuote.length > 0;

    let status;
    if (conflictIds.length > 0) status = EVIDENCE_STATUS.CONFLICT;
    else if (toolsAvailable && readSourceCount === 0) status = EVIDENCE_STATUS.UNVERIFIED;
    else if (citedUnread.length > 0 || droppedCitations.length > 0) status = EVIDENCE_STATUS.UNSUPPORTED;
    else if (text.trim() === "") status = EVIDENCE_STATUS.UNVERIFIED;
    else status = EVIDENCE_STATUS.SUPPORTED;

    const reasons = [];
    for (const id of conflictIds) reasons.push(`Source ${id} reports conflicting content.`);
    for (const id of citedUnread) reasons.push(`Citation ${id} was retrieved but never read.`);
    for (const id of droppedCitations) reasons.push(`Citation ${id} was not retrieved and was dropped.`);
    if (toolsAvailable && readSourceCount === 0) reasons.push("Tools were available but no source was read.");
    for (const id of citedWithoutQuote) reasons.push(`Cited source ${id} has no verified quote.`);
    for (const number of unsourcedNumbers) reasons.push(`Value "${number}" is not in the question or a verified quote.`);
    for (const item of overstatements) reasons.push(`Absolute claim "${item.word}" has no verified quote in its sentence.`);
    if (text.trim() === "") reasons.push("No answer text to verify.");

    return {
        status,
        citedRead,
        citedUnread,
        sourcesWithVerifiedQuote,
        droppedCitations,
        unsourcedNumbers,
        overstatements,
        needsRepair,
        reasons: reasons.slice(0, MAX_REASONS),
    };
}

// Check one AI answer against the sources retrieved for it. Every field is
// optional; unknown or malformed input is ignored rather than thrown on.
export function checkAnswerEvidence(input = {}) {
    try {
        return evaluate(isPlainObject(input) ? input : {});
    } catch (_error) {
        return safeReport();
    }
}
