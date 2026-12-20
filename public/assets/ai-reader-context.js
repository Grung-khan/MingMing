// ai-reader-context.js - bounded context for a reader AI chat.
//
// Pure helpers only: no DOM, no storage, no network. The caller supplies the
// current article state and this module decides which sections may be sent and
// how much of each fits under a hard character cap.
//
// The reading order is fixed. The selected text is protected: it is shortened
// only when the total cap cannot hold it, and it is never dropped to make room
// for another section. Every other section is all-or-nothing - a section that
// does not fit is omitted, never cut in half.
//
// No file path, database id or API key is ever emitted. A doc id that looks
// like a path is omitted, not sanitized.

import { stripHtmlForAi } from "./ai-context.js";

export const READER_CONTEXT_DEFAULTS = Object.freeze({
    includeArticle: false,
    maxSelectionChars: 2000,
    maxSectionChars: 4000,
    maxTocChars: 300,
    maxArticleChars: 8000,
    maxTotalChars: 10000,
});

const SECTION_LABELS = Object.freeze({
    library: "Library",
    title: "Article",
    docId: "Document id",
    toc: "Table of contents",
    sectionLabel: "Current section",
    selection: "Selected text",
    sectionText: "Section text",
    article: "Article excerpt",
});

// Reading order in the final text.
const READING_ORDER = [
    "library",
    "title",
    "docId",
    "toc",
    "sectionLabel",
    "selection",
    "sectionText",
    "article",
];

// Budget priority after the protected selection. Lowest priority is last.
const BUDGET_PRIORITY = [
    "sectionText",
    "toc",
    "article",
    "sectionLabel",
    "docId",
    "title",
    "library",
];

const ELLIPSIS = "\u2026";
const TRUNCATED_MARKER = "[truncated]";
const SEPARATOR = "\n\n";
const SEPARATOR_LENGTH = SEPARATOR.length;

// ---------------------------------------------------------------------------
// Small value helpers
// ---------------------------------------------------------------------------

function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}

// Anything the caller supplies is text, a list of text, or nothing. Objects are
// never guessed at, so no field is invented from a malformed input.
function asText(value) {
    if (value == null) return "";
    if (Array.isArray(value)) return value.map(asText).filter(Boolean).join("\n");
    if (isPlainObject(value)) return "";
    return String(value);
}

function inlineText(value) {
    return asText(value).replace(/\s+/g, " ").trim();
}

function oneLineHtml(value) {
    return inlineText(stripHtmlForAi(asText(value)));
}

function blockHtml(value) {
    return stripHtmlForAi(asText(value)).trim();
}

function positiveLimit(value, fallback) {
    const amount = Math.floor(Number(value));
    if (!Number.isFinite(amount) || amount <= 0) return fallback;
    return amount;
}

function truncateWithEllipsis(text, max) {
    if (max <= 0 || !text) return "";
    if (text.length <= max) return text;
    if (max <= 1) return text.slice(0, max);
    const head = text.slice(0, max - 1).replace(/\s+$/, "");
    return `${head}${ELLIPSIS}`;
}

function truncateWithMarker(text, max) {
    if (max <= 0 || !text) return "";
    if (text.length <= max) return text;
    if (max <= TRUNCATED_MARKER.length) return text.slice(0, max);
    const room = max - TRUNCATED_MARKER.length;
    const head = text.slice(0, room).replace(/\s+$/, "");
    // Keep a space before the marker only when it still fits the cap.
    return head.length < room ? `${head} ${TRUNCATED_MARKER}` : `${head}${TRUNCATED_MARKER}`;
}

// A doc id is only sent when it is a real id: non-empty, not a placeholder and
// not something that names a file or a path fragment.
const DOC_ID_FILE_EXTENSION = /\.(db|html?|xhtml|sqlite3?|pdf|md|json|xml|txt|csv)$/i;

function cleanDocId(value) {
    let id = "";
    if (typeof value === "number") id = Number.isFinite(value) ? String(value) : "";
    else id = inlineText(value);
    if (!id) return "";
    if (/^(unknown|null|undefined|none|n\/a)$/i.test(id)) return "";
    if (id.includes("/") || id.includes("\\")) return "";
    if (id === "." || id === "..") return "";
    // A drive letter ("C:", "C:file.db") is a location, never an id.
    if (/^[A-Za-z]:/.test(id)) return "";
    if (DOC_ID_FILE_EXTENSION.test(id)) return "";
    return id;
}

// The library is named, never located. A path collapses to its last segment,
// but a display name keeps its slashes: "MSK / Rheumatology" is a name, while
// "/home/me/Cardio" or "Cardio/Heart failure" (no spaces around the slash) is a
// path.
function looksLikePath(text) {
    if (/^[A-Za-z]:[\\/]/.test(text) || /^[\\/]/.test(text)) return true;
    return /[^\s][\\/]|[\\/][^\s]/.test(text);
}

function libraryName(value) {
    const text = oneLineHtml(value);
    if (!text) return "";
    if (!looksLikePath(text)) return text;
    const parts = text.split(/[\\/]+/).filter(Boolean);
    return parts.length ? parts[parts.length - 1] : "";
}

function tocEntry(value) {
    if (isPlainObject(value)) return oneLineHtml(value.name ?? value.title ?? value.label);
    return oneLineHtml(value);
}

function tocText(value) {
    if (Array.isArray(value)) {
        return value.map(tocEntry).filter(Boolean).join(" > ");
    }
    return oneLineHtml(value);
}

// ---------------------------------------------------------------------------
// Context assembly
// ---------------------------------------------------------------------------

function resolveLimits(options) {
    const settings = isPlainObject(options) ? options : {};
    return {
        includeArticle: settings.includeArticle === undefined
            ? READER_CONTEXT_DEFAULTS.includeArticle
            : Boolean(settings.includeArticle),
        maxSelectionChars: positiveLimit(settings.maxSelectionChars, READER_CONTEXT_DEFAULTS.maxSelectionChars),
        maxSectionChars: positiveLimit(settings.maxSectionChars, READER_CONTEXT_DEFAULTS.maxSectionChars),
        maxTocChars: positiveLimit(settings.maxTocChars, READER_CONTEXT_DEFAULTS.maxTocChars),
        maxArticleChars: positiveLimit(settings.maxArticleChars, READER_CONTEXT_DEFAULTS.maxArticleChars),
        maxTotalChars: positiveLimit(settings.maxTotalChars, READER_CONTEXT_DEFAULTS.maxTotalChars),
    };
}

// Build the context that would be sent for the current reader position.
//
// input: { libraryName, articleTitle, articleDocId, sectionLabel, sectionText,
//          tocPath, selectedText, articleText }
// options: { includeArticle, maxSelectionChars, maxSectionChars, maxTocChars,
//            maxArticleChars, maxTotalChars }
export function buildReaderAiContext(input, options) {
    const source = isPlainObject(input) ? input : {};
    const limits = resolveLimits(options);

    const bodies = {
        library: libraryName(source.libraryName),
        title: oneLineHtml(source.articleTitle),
        docId: cleanDocId(source.articleDocId),
        toc: tocText(source.tocPath),
        sectionLabel: oneLineHtml(source.sectionLabel),
        selection: blockHtml(source.selectedText),
        sectionText: blockHtml(source.sectionText),
        article: blockHtml(source.articleText),
    };

    // Per-section caps first. A section shortened here is reported as truncated.
    const shortened = new Set();

    const selectionBody = truncateWithEllipsis(bodies.selection, limits.maxSelectionChars);
    if (selectionBody !== bodies.selection) shortened.add("selection");

    const sectionBody = truncateWithEllipsis(bodies.sectionText, limits.maxSectionChars);
    if (sectionBody !== bodies.sectionText) shortened.add("sectionText");

    const tocBody = truncateWithEllipsis(bodies.toc, limits.maxTocChars);
    if (tocBody !== bodies.toc) shortened.add("toc");

    const articleBody = truncateWithMarker(bodies.article, limits.maxArticleChars);
    if (articleBody !== bodies.article) shortened.add("article");

    const entries = new Map();
    const add = (key, body) => {
        if (!body) return;
        entries.set(key, { key, body, block: `## ${SECTION_LABELS[key]}\n${body}` });
    };
    add("library", bodies.library);
    add("title", bodies.title);
    add("docId", bodies.docId);
    add("toc", tocBody);
    add("sectionLabel", bodies.sectionLabel);
    add("selection", selectionBody);
    add("sectionText", sectionBody);
    if (limits.includeArticle) add("article", articleBody);

    const included = {};
    for (const key of READING_ORDER) included[key] = false;

    const blocks = new Map();
    const dropped = new Set();
    let used = 0;
    let count = 0;

    // Protected selection first: it always lands, shortened only if the total
    // cap itself cannot hold it.
    if (entries.has("selection")) {
        const block = entries.get("selection").block;
        let fitted = block;
        if (block.length > limits.maxTotalChars) {
            fitted = truncateWithEllipsis(block, limits.maxTotalChars);
            shortened.add("selection");
        }
        if (fitted) {
            blocks.set("selection", fitted);
            included.selection = true;
            used += fitted.length;
            count += 1;
        }
    }

    // Optional sections, all-or-nothing, in priority order.
    for (const key of BUDGET_PRIORITY) {
        const entry = entries.get(key);
        if (!entry || included[key]) continue;
        const cost = entry.block.length + (count > 0 ? SEPARATOR_LENGTH : 0);
        if (used + cost <= limits.maxTotalChars) {
            blocks.set(key, entry.block);
            included[key] = true;
            used += cost;
            count += 1;
        } else {
            dropped.add(key);
        }
    }

    const parts = [];
    for (const key of READING_ORDER) {
        if (included[key] && blocks.has(key)) parts.push(blocks.get(key));
    }
    const text = parts.join(SEPARATOR);

    const omitted = [];
    for (const key of READING_ORDER) {
        if (included[key]) continue;
        if (entries.has(key)) omitted.push(key);
        // The whole article was supplied but the caller did not ask for it.
        else if (key === "article" && bodies.article) omitted.push(key);
    }

    return {
        text,
        charCount: text.length,
        truncated: dropped.size > 0 || shortened.size > 0,
        included,
        omitted,
    };
}
