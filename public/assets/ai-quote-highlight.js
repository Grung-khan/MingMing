// ai-quote-highlight.js - pure helpers for verifying quoted text in an AI
// answer against the library passages the AI actually retrieved.
//
// No AI calls, no storage, no DOM, no library access. The caller supplies the
// answer markdown and the retrieved sources; this module finds the quotes,
// checks each normalized quote against the normalized source text in retrieval
// order, and returns segments that cover the original answer exactly.
//
// Every entry point is defensive: malformed input yields an empty result, never
// an exception. Model output is untrusted, so nothing here executes or fetches
// anything.

export const QUOTE_LIMITS = Object.freeze({
    minChars: 12,
    maxChars: 600,
    maxSources: 20,
    maxQuoteChars: 4000,
});

const SUMMARY_QUOTE_MAX = 80;

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

function stringOf(value) {
    return typeof value === "string" ? value : "";
}

// Cut to at most `max` characters, marker included.
function truncate(text, max, marker = "...") {
    if (text.length <= max) return text;
    if (max <= marker.length) return text.slice(0, max);
    return `${text.slice(0, max - marker.length).trimEnd()}${marker}`;
}

// ---------------------------------------------------------------------------
// Normalization
// ---------------------------------------------------------------------------

// Lowercase, drop markdown emphasis markers and backticks, collapse whitespace.
// Both sides of a match go through this, so the comparison ignores formatting
// the model added around a passage.
export function normalizeForMatch(text) {
    if (typeof text !== "string") return "";
    return text
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u201C\u201D]/g, '"')
        .replace(/[\u2013\u2014]/g, "-")
        .replace(/\u00a0/g, " ")
        .toLowerCase()
        .replace(/[*_`~]/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

// Citation markers and doc-id parentheticals are metadata a model copies out of
// a passage. They are removed before comparison so a quote that carries them
// still verifies against the clean source text (and the source text, which may
// carry them too, is cleaned the same way).
const CITATION_PATTERNS = Object.freeze([
    /\[\s*(?:pmid|pmcid|doc)\s*:[^\]]*\]/gi,
    /\(\s*docs?\s*#[^)]*\)/gi,
    /\(\s*doc\s*id\s*:[^)]*\)/gi,
]);

export function stripCitationMarkers(text) {
    if (typeof text !== "string") return "";
    let result = text;
    for (const pattern of CITATION_PATTERNS) result = result.replace(pattern, " ");
    return result;
}

// ---------------------------------------------------------------------------
// Extraction
// ---------------------------------------------------------------------------

// Fenced code blocks (``` or ~~~), as [start, end) ranges over the input.
function fenceRanges(markdown) {
    const ranges = [];
    let open = null;
    let offset = 0;
    for (const line of markdown.split("\n")) {
        const lineEnd = offset + line.length;
        const match = /^\s*(`{3,}|~{3,})/.exec(line);
        if (match) {
            const marker = match[1][0];
            if (open === null) {
                open = { start: offset, marker };
            } else if (marker === open.marker) {
                ranges.push({ start: open.start, end: lineEnd });
                open = null;
            }
        }
        offset = lineEnd + 1;
    }
    if (open !== null) ranges.push({ start: open.start, end: markdown.length });
    return ranges;
}

function overlapsRanges(start, end, ranges) {
    return ranges.some((range) => start < range.end && end > range.start);
}

// Build one quoted span. Quotes shorter than minChars are not quotes; a quote
// longer than maxChars is kept (not dropped) with its matching text truncated
// and `longQuote` set, so a long blockquote can still verify on its opening.
function quoteSpan(start, end, raw, inline) {
    const quote = typeof raw === "string" ? raw.trim() : "";
    if (quote.length < QUOTE_LIMITS.minChars) return null;
    const longQuote = quote.length > QUOTE_LIMITS.maxChars;
    const bounded = longQuote ? quote.slice(0, QUOTE_LIMITS.maxChars).trimEnd() : quote;
    return { start, end, quote: bounded, inline, longQuote };
}

// Markdown blockquote lines (`> ...`). Consecutive quote lines merge into one
// span; a non-quote line ends it.
function blockquoteSpans(markdown) {
    const spans = [];
    let current = null;
    let offset = 0;

    const flush = () => {
        if (current === null) return;
        const span = quoteSpan(current.start, current.end, current.parts.join("\n"), false);
        if (span) spans.push(span);
        current = null;
    };

    for (const line of markdown.split("\n")) {
        const lineStart = offset;
        const lineEnd = offset + line.length;
        const match = /^\s{0,3}>/.exec(line);
        if (match) {
            const content = line.slice(match[0].length).replace(/^\s/, "");
            if (current === null) {
                current = { start: lineStart + match[0].length - 1, end: lineEnd, parts: [content] };
            } else {
                current.parts.push(content);
                current.end = lineEnd;
            }
        } else {
            flush();
        }
        offset = lineEnd + 1;
    }
    flush();
    return spans;
}

// Decide what a straight `"` does. It is the same character on both ends, so the
// surrounding text decides: at depth 0 it opens unless nothing follows it, and
// inside a quote it closes after a word but opens after a boundary.
function straightQuoteAction(text, index, depth) {
    const prev = index > 0 ? text[index - 1] : "";
    const next = index + 1 < text.length ? text[index + 1] : "";
    const prevBoundary = prev === "" || /[\s([{“‘]/.test(prev);
    const nextBoundary = next === "" || /[\s)\]},.;:!?“”]/.test(next);
    if (depth === 0) return nextBoundary ? "ignore" : "open";
    if (!prevBoundary) return "close";
    if (!nextBoundary) return "open";
    return "close";
}

function pushInlineSpan(spans, markdown, start, end) {
    const span = quoteSpan(start, end, markdown.slice(start + 1, end - 1), true);
    if (span) spans.push(span);
}

// Double and curly-double quoted text. Apostrophes and single quotes are not
// quotes here. A depth counter keeps nested quotes inside the outer span instead
// of emitting each pair as its own span.
function inlineQuoteSpans(markdown) {
    const spans = [];
    let depth = 0;
    let start = -1;

    const open = (index) => {
        if (depth === 0) start = index;
        depth += 1;
    };
    const close = (index) => {
        if (depth === 0) return;
        depth -= 1;
        if (depth === 0 && start >= 0) {
            pushInlineSpan(spans, markdown, start, index + 1);
            start = -1;
        }
    };

    for (let index = 0; index < markdown.length; index += 1) {
        const char = markdown[index];
        if (char === "“") {
            open(index);
        } else if (char === "”") {
            close(index);
        } else if (char === '"') {
            const action = straightQuoteAction(markdown, index, depth);
            if (action === "open") open(index);
            else if (action === "close") close(index);
        }
    }
    return spans;
}

// Quoted spans over the original markdown, in order, never overlapping.
// Fenced code is ignored, and spans outside the length limits are skipped.
export function extractQuotedSpans(markdown) {
    if (typeof markdown !== "string" || markdown.length === 0) return [];
    const fences = fenceRanges(markdown);

    const candidates = [...blockquoteSpans(markdown), ...inlineQuoteSpans(markdown)]
        .filter((span) => !overlapsRanges(span.start, span.end, fences))
        .sort((a, b) => a.start - b.start || b.end - a.end);

    const spans = [];
    let lastEnd = 0;
    for (const span of candidates) {
        if (span.start < lastEnd) continue;
        spans.push(span);
        lastEnd = span.end;
    }
    return spans;
}

// ---------------------------------------------------------------------------
// Matching
// ---------------------------------------------------------------------------

function containsInOrder(haystack, needles) {
    let cursor = 0;
    for (const needle of needles) {
        const at = haystack.indexOf(needle, cursor);
        if (at === -1) return false;
        cursor = at + needle.length;
    }
    return true;
}

// The rungs below exact: ellipsis-separated fragments, then sentences. Each
// piece must be long enough to be meaningful and all pieces must appear in
// order, so a paraphrase with one stray word cannot match.
function ellipsisFragments(quote) {
    if (!/(?:\.{3}|…)/.test(quote)) return [];
    return quote
        .split(/\s*(?:\.{3}|…)\s*/)
        .map((part) => part.trim())
        .filter((part) => part.length > 0);
}

function quoteSentences(quote) {
    const sentences = [];
    let current = "";
    for (const char of quote) {
        current += char;
        if (/[.!?]/.test(char)) {
            const sentence = current.trim();
            if (sentence.length > 0) sentences.push(sentence);
            current = "";
        }
    }
    const tail = current.trim();
    if (tail.length > 0) sentences.push(tail);
    return sentences;
}

// "" when the quote is not in the source, otherwise the strongest rung it hit.
function matchQuoteAgainstSource(quote, sourceText) {
    if (!quote || !sourceText) return "";
    if (sourceText.includes(quote)) return "verified";

    const fragments = ellipsisFragments(quote);
    if (fragments.length >= 2
        && fragments.every((fragment) => fragment.length >= QUOTE_LIMITS.minChars)
        && containsInOrder(sourceText, fragments)) {
        return "partial";
    }

    const sentences = quoteSentences(quote);
    if (sentences.length >= 2 && containsInOrder(sourceText, sentences)) return "partial";
    return "";
}

function bestMatch(matches) {
    return matches.find((match) => match.status === "verified") || matches[0];
}

function matchedSpan(base, source, status, longQuote) {
    return {
        ...base,
        verified: status === "verified",
        status,
        longQuote,
        docId: source.docId,
        title: source.title,
    };
}

// Attach verification metadata to spans. Each source is tried on a ladder:
// exact normalized substring -> verified; ellipsis fragments in order -> partial;
// sentences in order -> partial. A cited source is preferred over retrieval
// order; without a citation, a quote that matches more than one source is
// ambiguous and claims no docId. Only `verified` may be marked inline.
export function matchQuotesToSources(spans, sources, options = {}) {
    const spanList = Array.isArray(spans) ? spans : [];
    const cited = new Set(
        (isPlainObject(options) && Array.isArray(options.citedDocIds) ? options.citedDocIds : [])
            .filter((id) => id !== null && id !== undefined && id !== "")
            .map((id) => String(id))
    );
    const sourceList = (Array.isArray(sources) ? sources : [])
        .slice(0, QUOTE_LIMITS.maxSources)
        .filter(isPlainObject)
        .map((source) => ({
            docId: source.docId,
            title: source.title,
            text: normalizeForMatch(stripCitationMarkers(source.text)),
        }))
        .filter((source) => source.text.length > 0);

    return spanList.map((span) => {
        const base = isPlainObject(span) ? { ...span } : {};
        const longQuote = base.longQuote === true;
        const quote = normalizeForMatch(stripCitationMarkers(stringOf(base.quote)));
        if (!quote) return { ...base, verified: false, status: "unverified", longQuote };

        const matches = [];
        for (const source of sourceList) {
            const status = matchQuoteAgainstSource(quote, source.text);
            if (status) matches.push({ source, status });
        }
        if (matches.length === 0) return { ...base, verified: false, status: "unverified", longQuote };

        const citedMatches = matches.filter((match) => cited.has(String(match.source.docId)));
        if (citedMatches.length > 0) {
            const best = bestMatch(citedMatches);
            return matchedSpan(base, best.source, best.status, longQuote);
        }

        // Several passages from one document are one source, not a conflict.
        const distinct = new Set(matches.map((match) => (match.source.docId === null || match.source.docId === undefined
            ? `anonymous-${matches.indexOf(match)}`
            : String(match.source.docId))));
        if (distinct.size > 1) {
            return { ...base, verified: false, status: "ambiguous", ambiguous: true, longQuote };
        }

        const only = bestMatch(matches);
        return matchedSpan(base, only.source, only.status, longQuote);
    });
}

// ---------------------------------------------------------------------------
// Annotation
// ---------------------------------------------------------------------------

// Split the markdown into text and quote segments that reproduce it exactly.
// Unverified quotes are also collected (up to maxQuoteChars in total).
export function annotateLibraryQuotes(markdown, sources) {
    const text = stringOf(markdown);
    if (text.length === 0) return { segments: [], unmatched: [], matchedCount: 0 };

    const spans = matchQuotesToSources(extractQuotedSpans(text), sources);
    const segments = [];
    const unmatched = [];
    let matchedCount = 0;
    let unmatchedChars = QUOTE_LIMITS.maxQuoteChars;
    let cursor = 0;

    for (const span of spans) {
        const start = span.start;
        const end = span.end;
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < cursor || end > text.length) continue;

        if (start > cursor) segments.push({ type: "text", text: text.slice(cursor, start) });

        // Only an exact match may be drawn inline; partial and ambiguous
        // matches are listed like any other unverified quote.
        const verified = span.status ? span.status === "verified" : span.verified === true;
        const segment = { type: "quote", text: text.slice(start, end), verified };
        if (verified) {
            matchedCount += 1;
            segment.docId = span.docId;
            segment.title = span.title;
        } else {
            const quote = stringOf(span.quote).trim();
            if (quote.length > 0 && quote.length <= unmatchedChars) {
                unmatched.push({ quote, inline: span.inline !== false });
                unmatchedChars -= quote.length;
            }
        }
        segments.push(segment);
        cursor = end;
    }

    if (cursor < text.length) segments.push({ type: "text", text: text.slice(cursor) });
    return { segments, unmatched, matchedCount };
}

// One short Markdown line for the unverified quotes, or "" when there are none.
export function summarizeUnmatchedQuotes(unmatched) {
    const list = (Array.isArray(unmatched) ? unmatched : [])
        .filter((entry) => isPlainObject(entry))
        .map((entry) => stringOf(entry.quote).replace(/\s+/g, " ").trim())
        .filter((quote) => quote.length > 0);
    if (list.length === 0) return "";
    return `Unverified quotes: "${truncate(list[0], SUMMARY_QUOTE_MAX)}" (${list.length})`;
}
