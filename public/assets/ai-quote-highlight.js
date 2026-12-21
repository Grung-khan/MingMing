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

// Markdown blockquote lines (`> ...`). Consecutive quote lines merge into one
// span; a non-quote line ends it.
function blockquoteSpans(markdown) {
    const spans = [];
    let current = null;
    let offset = 0;

    const flush = () => {
        if (current === null) return;
        const quote = current.parts.join("\n").trim();
        if (quote.length >= QUOTE_LIMITS.minChars && quote.length <= QUOTE_LIMITS.maxChars) {
            spans.push({ start: current.start, end: current.end, quote, inline: false });
        }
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

// Double and curly-double quoted text. Apostrophes and single quotes are not
// quotes here.
function inlineQuoteSpans(markdown) {
    const spans = [];
    const pattern = /"([^"]*)"|“([^”]*)”/g;
    let match;
    while ((match = pattern.exec(markdown)) !== null) {
        const quote = (match[1] !== undefined ? match[1] : match[2]).trim();
        if (quote.length < QUOTE_LIMITS.minChars || quote.length > QUOTE_LIMITS.maxChars) continue;
        spans.push({ start: match.index, end: match.index + match[0].length, quote, inline: true });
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

// Attach verification metadata to spans. A span verifies when its normalized
// quote is a substring of a normalized source text; the first source in
// retrieval order wins. Unverified spans carry no docId or title.
export function matchQuotesToSources(spans, sources) {
    const spanList = Array.isArray(spans) ? spans : [];
    const sourceList = (Array.isArray(sources) ? sources : [])
        .slice(0, QUOTE_LIMITS.maxSources)
        .filter(isPlainObject)
        .map((source) => ({ docId: source.docId, title: source.title, text: normalizeForMatch(source.text) }))
        .filter((source) => source.text.length > 0);

    return spanList.map((span) => {
        const base = isPlainObject(span) ? { ...span } : {};
        const quote = normalizeForMatch(base.quote);
        if (!quote) return { ...base, verified: false };
        for (const source of sourceList) {
            if (source.text.includes(quote)) {
                return { ...base, verified: true, docId: source.docId, title: source.title };
            }
        }
        return { ...base, verified: false };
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

        const verified = span.verified === true;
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
