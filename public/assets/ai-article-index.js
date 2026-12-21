// ai-article-index.js - pure article indexing for long library documents.
//
// A real library article is tens of thousands of characters with a handful of
// headings. Reading it whole wastes the model's context, and a flat per-article
// cap can push the relevant part past the cut. This module turns one article's
// HTML into ordered blocks and overlapping passages, so the tools can outline,
// search and read a single passage instead of the whole document.
//
// Pure: no DOM, no network, no storage. HTML is split on block-level tags only
// and each block is cleaned by stripHtmlForAi, which keeps table cell
// separators and decodes entities. Every entry point is defensive - bad input
// yields null or an empty result, never a throw.

import { stripHtmlForAi } from "./ai-context.js";

export const INDEX_DEFAULTS = Object.freeze({
    passageChars: 1200,
    minPassageChars: 400,
    overlapBlocks: 1,
    maxBlocks: 20000,
    maxPassages: 2000,
});

// ---------------------------------------------------------------------------
// Settings
// ---------------------------------------------------------------------------

function resolveSettings(options) {
    const settings = { ...INDEX_DEFAULTS };
    if (!options || typeof options !== "object") return settings;
    for (const key of Object.keys(INDEX_DEFAULTS)) {
        const value = Number(options[key]);
        if (!Number.isFinite(value) || value < 0) continue;
        settings[key] = Math.floor(value);
    }
    // A passage needs a positive target width.
    if (settings.passageChars < 1) settings.passageChars = INDEX_DEFAULTS.passageChars;
    return settings;
}

// ---------------------------------------------------------------------------
// Blocks
// ---------------------------------------------------------------------------

// Block-level tags start a new block. Headings carry a level, list items are
// "list", table rows are "table" and every other container is a paragraph.
const BLOCK_TAGS =
    "h[1-6]|p|li|tr|div|section|article|blockquote|pre|figure|figcaption|header|footer|main|aside|nav|ul|ol|dl|dt|dd|table|thead|tbody|tfoot|caption|br|hr";
const BLOCK_RE = new RegExp(`<\\/?(${BLOCK_TAGS})\\b[^>]*>`, "gi");

function blockMeta(tag) {
    if (/^h[1-6]$/.test(tag)) return { type: "heading", level: Number(tag[1]) };
    if (tag === "li") return { type: "list" };
    if (tag === "tr") return { type: "table" };
    return { type: "paragraph" };
}

// Split HTML into ordered blocks at block-level tags. Text outside any block
// becomes a paragraph. Empty blocks (a container that only held other blocks)
// are dropped after stripping.
function parseBlocks(html) {
    const blocks = [];
    let raw = "";
    let current = null;

    function push(block) {
        if (block.text) blocks.push(block);
    }

    function flushRaw() {
        const text = stripHtmlForAi(raw);
        raw = "";
        if (text) push({ type: "paragraph", text });
    }

    function flushCurrent() {
        if (!current) return;
        const text = stripHtmlForAi(current.html);
        const block = { type: current.type, text };
        if (current.level) block.level = current.level;
        current = null;
        push(block);
    }

    let lastIndex = 0;
    BLOCK_RE.lastIndex = 0;
    let match;
    while ((match = BLOCK_RE.exec(html))) {
        const chunk = html.slice(lastIndex, match.index);
        if (current) current.html += chunk;
        else raw += chunk;
        lastIndex = BLOCK_RE.lastIndex;

        const tag = match[1].toLowerCase();
        const closing = match[0].startsWith("</");

        // A break closes whatever is open and starts nothing.
        if (tag === "br" || tag === "hr") {
            flushCurrent();
            flushRaw();
            continue;
        }

        if (closing) {
            flushCurrent();
            continue;
        }

        flushRaw();
        flushCurrent();
        const meta = blockMeta(tag);
        current = { type: meta.type, level: meta.level, html: "" };
    }

    const tail = html.slice(lastIndex);
    if (current) current.html += tail;
    else raw += tail;
    flushCurrent();
    flushRaw();
    return blocks;
}

// ---------------------------------------------------------------------------
// Oversized blocks
// ---------------------------------------------------------------------------

// A sentence and its trailing whitespace. Abbreviations are not special-cased:
// the goal is a readable cut, not perfect linguistics.
const SENTENCE_RE = /[^.!?]+(?:[.!?]+|$)\s*/g;

// A block wider than twice the passage target is pre-split at sentence
// boundaries, so passage building never has to split a block. A single
// sentence wider than the target is hard-split as a last resort.
function splitOversized(block, passageChars) {
    if (block.text.length <= passageChars * 2) return [block];

    const base = { type: block.type };
    if (block.level) base.level = block.level;

    const pieces = [];
    let buffer = "";
    function push() {
        const text = buffer.trim();
        buffer = "";
        if (text) pieces.push({ ...base, text });
    }

    const sentences = block.text.match(SENTENCE_RE) ?? [block.text];
    for (let sentence of sentences) {
        while (sentence.length > passageChars) {
            push();
            const head = sentence.slice(0, passageChars).trim();
            if (head) pieces.push({ ...base, text: head });
            sentence = sentence.slice(passageChars);
        }
        if (buffer && buffer.length + sentence.length > passageChars) push();
        buffer += sentence;
    }
    push();

    return pieces.length ? pieces : [block];
}

// ---------------------------------------------------------------------------
// Passages
// ---------------------------------------------------------------------------

// Nearest heading at or before each block, so a passage reports the section it
// belongs to even when the heading sits in an earlier passage.
function headingMap(blocks) {
    const map = new Array(blocks.length);
    let current = "";
    for (let index = 0; index < blocks.length; index += 1) {
        if (blocks[index].type === "heading") current = blocks[index].text;
        map[index] = current;
    }
    return map;
}

function joinBlocks(blocks, start, end) {
    return blocks.slice(start, end + 1).map((block) => block.text).join("\n");
}

// Accumulate whole blocks into passages of at most passageChars (the first
// block always fits), stepping back overlapBlocks blocks between passages. A
// short final passage is folded back into its predecessor rather than shipped
// as a scrap.
function buildPassages(blocks, settings) {
    const passages = [];
    let truncated = false;
    if (blocks.length === 0) return { passages, truncated };

    const headings = headingMap(blocks);
    let start = 0;

    while (start < blocks.length) {
        if (passages.length >= settings.maxPassages) {
            truncated = true;
            break;
        }

        let end = start;
        let length = 0;
        while (end < blocks.length) {
            const size = blocks[end].text.length + (end > start ? 1 : 0);
            if (end > start && length + size > settings.passageChars) break;
            length += size;
            end += 1;
        }

        const text = joinBlocks(blocks, start, end - 1);
        passages.push({
            id: `p${passages.length + 1}`,
            index: passages.length,
            startBlock: start,
            endBlock: end - 1,
            heading: headings[start] ?? "",
            text,
            chars: text.length,
        });

        if (end >= blocks.length) break;
        // Always advance by at least one block, even when overlap would not.
        start = Math.max(start + 1, end - settings.overlapBlocks);
    }

    // Fold a short tail into the previous passage, recomputed over the union so
    // the overlap blocks are not duplicated.
    if (passages.length > 1 && passages[passages.length - 1].chars < settings.minPassageChars) {
        const last = passages[passages.length - 1];
        const previous = passages[passages.length - 2];
        const text = joinBlocks(blocks, previous.startBlock, last.endBlock);
        previous.endBlock = last.endBlock;
        previous.text = text;
        previous.chars = text.length;
        passages.pop();
    }

    return { passages, truncated };
}

// ---------------------------------------------------------------------------
// Index
// ---------------------------------------------------------------------------

function buildOutline(blocks, passages, textLength, truncated) {
    const headings = [];
    for (let position = 0; position < blocks.length; position += 1) {
        const block = blocks[position];
        if (block.type !== "heading") continue;
        const passage = passages.find((item) => item.startBlock <= position && position <= item.endBlock);
        headings.push({
            level: block.level ?? 1,
            text: block.text,
            passageId: passage ? passage.id : "",
        });
    }
    return {
        chars: textLength,
        blocks: blocks.length,
        passages: passages.length,
        headings,
        truncated: Boolean(truncated),
    };
}

// Index one article. Returns null for anything that is not readable HTML text.
// options: any INDEX_DEFAULTS key plus `docId` to echo back.
export function indexArticle(html, options) {
    try {
        if (typeof html !== "string") return null;
        if (!html.trim()) return null;

        const settings = resolveSettings(options);
        const docId = options && typeof options === "object" ? (options.docId ?? null) : null;

        let blocks = parseBlocks(html);
        if (blocks.length === 0) return null;

        let truncated = false;
        if (blocks.length > settings.maxBlocks) {
            blocks = blocks.slice(0, settings.maxBlocks);
            truncated = true;
        }

        let expanded = [];
        for (const block of blocks) {
            for (const piece of splitOversized(block, settings.passageChars)) expanded.push(piece);
        }
        if (expanded.length > settings.maxBlocks) {
            expanded = expanded.slice(0, settings.maxBlocks);
            truncated = true;
        }

        const built = buildPassages(expanded, settings);
        if (built.truncated) truncated = true;

        const textLength = expanded.reduce((total, block) => total + block.text.length, 0)
            + Math.max(0, expanded.length - 1);

        return {
            docId,
            textLength,
            blocks: expanded,
            passages: built.passages,
            outline: buildOutline(expanded, built.passages, textLength, truncated),
        };
    } catch (_) {
        return null;
    }
}

// ---------------------------------------------------------------------------
// Query terms
// ---------------------------------------------------------------------------

// General English filler. Short tokens are dropped separately.
const STOPWORDS = new Set([
    "a", "about", "after", "again", "against", "all", "also", "an", "and", "any",
    "are", "as", "at", "be", "because", "been", "before", "being", "below", "best",
    "between", "both", "but", "by", "can", "could", "did", "do", "does", "doing",
    "done", "down", "during", "each", "even", "ever", "every", "few", "following",
    "for", "from", "further", "had", "has", "have", "having", "he", "her", "here",
    "hers", "him", "his", "how", "if", "in", "into", "is", "it", "its", "just",
    "least", "less", "like", "made", "make", "many", "may", "might", "more",
    "most", "much", "must", "need", "next", "no", "nor", "not", "now", "of",
    "off", "on", "once", "one", "only", "or", "other", "our", "out", "over",
    "own", "patient", "same", "she", "should", "since", "so", "some", "such", "than",
    "that", "the", "their", "them", "then", "there", "these", "they", "this",
    "those", "through", "to", "too", "under", "until", "up", "very", "was",
    "we", "were", "what", "when", "where", "which", "while", "who", "whom",
    "why", "will", "with", "would", "you", "your",
]);

const MAX_QUERY_TERMS = 8;

function tokenize(text) {
    return String(text ?? "")
        .toLowerCase()
        .split(/[^\p{L}\p{N}]+/u)
        .filter(Boolean);
}

// Lowercase content terms in first-appearance order, deduped, at most eight.
// `phrase` is the surviving terms joined in order: the query's meaningful
// phrase, used for the exact-phrase bonus.
export function extractQueryTerms(query) {
    try {
        const seen = new Set();
        const terms = [];
        for (const token of tokenize(query)) {
            if (token.length < 3 || STOPWORDS.has(token) || seen.has(token)) continue;
            seen.add(token);
            terms.push(token);
            if (terms.length >= MAX_QUERY_TERMS) break;
        }
        return { terms, phrase: terms.join(" ") };
    } catch (_) {
        return { terms: [], phrase: "" };
    }
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

const BM25_K1 = 1.2;
const BM25_B = 0.75;
const PHRASE_BONUS = 4;
const HEADING_BONUS = 2;
const SEARCH_DEFAULT_LIMIT = 5;
const SEARCH_MAX_LIMIT = 5;
const SEARCH_DEFAULT_CHARS = 800;
const ELLIPSIS = "\u2026";
// When more passages match than the limit can return, a passage scoring below
// this fraction of the best one is too weak to be worth a slot.
const SEARCH_SCORE_BAND = 0.6;

function resolveSearchOptions(options) {
    const source = options && typeof options === "object" ? options : {};
    const limitNumber = Number(source.limit);
    const limit = Number.isFinite(limitNumber) && limitNumber > 0
        ? Math.min(SEARCH_MAX_LIMIT, Math.max(1, Math.floor(limitNumber)))
        : SEARCH_DEFAULT_LIMIT;
    const charsNumber = Number(source.maxChars);
    const maxChars = Number.isFinite(charsNumber) && charsNumber > 0
        ? Math.floor(charsNumber)
        : SEARCH_DEFAULT_CHARS;
    return { limit, maxChars };
}

function firstMatchIndex(text, terms, phrase) {
    const lower = text.toLowerCase();
    let best = -1;
    for (const term of terms) {
        const at = lower.indexOf(term);
        if (at >= 0 && (best < 0 || at < best)) best = at;
    }
    if (phrase) {
        const at = lower.indexOf(phrase);
        if (at >= 0 && (best < 0 || at < best)) best = at;
    }
    return best < 0 ? 0 : best;
}

// A window of at most maxChars centered on the first match, snapped to word
// edges and marked with an ellipsis on every cut side.
function makeExcerpt(text, matchIndex, maxChars) {
    const source = String(text ?? "");
    const cap = Math.floor(Number(maxChars));
    if (!Number.isFinite(cap) || cap <= 0) return "";
    if (source.length <= cap) return source;
    if (cap <= 2) return source.slice(0, cap);

    const at = Math.min(Math.max(0, matchIndex), source.length - 1);

    let start = Math.max(0, at - Math.floor(cap / 2));
    let end = Math.min(source.length, start + cap);
    if (end - start < cap) start = Math.max(0, end - cap);

    let prefix = start > 0;
    let suffix = end < source.length;
    const room = cap - (prefix ? 1 : 0) - (suffix ? 1 : 0);
    if (room < 1) return source.slice(0, cap);

    start = Math.max(0, at - Math.floor(room / 2));
    end = Math.min(source.length, start + room);
    if (end - start < room) start = Math.max(0, end - room);
    prefix = start > 0;
    suffix = end < source.length;

    // Snap to word edges, only ever shrinking the window.
    while (start > 0 && start < end && !/\s/.test(source[start - 1]) && !/\s/.test(source[start])) start += 1;
    while (end > start && end < source.length && !/\s/.test(source[end]) && !/\s/.test(source[end - 1])) end -= 1;
    if (end <= start) return source.slice(0, cap);

    return `${prefix ? ELLIPSIS : ""}${source.slice(start, end)}${suffix ? ELLIPSIS : ""}`;
}

// Rank passages against a query with BM25 (k1 1.2, b 0.75), an exact-phrase
// bonus and a per-term heading bonus. Returns [] when nothing matches.
export function searchPassages(index, query, options) {
    try {
        if (!index || !Array.isArray(index.passages) || index.passages.length === 0) return [];

        const { terms, phrase } = extractQueryTerms(query);
        if (terms.length === 0) return [];

        const { limit, maxChars } = resolveSearchOptions(options);
        const passages = index.passages;
        const total = passages.length;

        const documents = passages.map((passage) => tokenize(passage.text));
        const lengths = documents.map((tokens) => tokens.length);
        const averageLength = lengths.reduce((sum, value) => sum + value, 0) / total || 0;

        const frequencies = new Map();
        for (const term of terms) {
            let count = 0;
            for (const tokens of documents) if (tokens.includes(term)) count += 1;
            frequencies.set(term, count);
        }

        const scored = [];
        for (let position = 0; position < total; position += 1) {
            const tokens = documents[position];
            const length = lengths[position] || 0;

            const counts = new Map();
            for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);

            let score = 0;
            const matchedTerms = [];
            for (const term of terms) {
                const tf = counts.get(term) ?? 0;
                if (!tf) continue;
                matchedTerms.push(term);
                const frequency = frequencies.get(term) ?? 0;
                const idf = Math.log(1 + (total - frequency + 0.5) / (frequency + 0.5));
                const norm = 1 - BM25_B + BM25_B * (length / (averageLength || 1));
                score += idf * ((tf * (BM25_K1 + 1)) / (tf + BM25_K1 * norm));
            }
            if (matchedTerms.length === 0) continue;

            const headingTokens = tokenize(passages[position].heading);
            for (const term of terms) {
                if (headingTokens.includes(term)) score += HEADING_BONUS;
            }
            if (phrase && ` ${tokens.join(" ")} `.includes(` ${phrase} `)) score += PHRASE_BONUS;

            scored.push({ passage: passages[position], score, matchedTerms });
        }

        scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return a.passage.index - b.passage.index;
        });

        // Only trim the tail when the pool is wider than the limit: with a
        // short pool every match is worth returning, and the band must never
        // hide the best one.
        let ranked = scored;
        if (scored.length > limit) {
            const cutoff = scored[0].score * SEARCH_SCORE_BAND;
            ranked = scored.filter((entry, position) => position === 0 || entry.score >= cutoff);
        }

        return ranked.slice(0, limit).map((entry) => ({
            id: entry.passage.id,
            score: entry.score,
            matchedTerms: entry.matchedTerms,
            heading: entry.passage.heading,
            text: makeExcerpt(
                entry.passage.text,
                firstMatchIndex(entry.passage.text, terms, phrase),
                maxChars,
            ),
        }));
    } catch (_) {
        return [];
    }
}

// ---------------------------------------------------------------------------
// Passage lookup and outline
// ---------------------------------------------------------------------------

function normalizePassageId(value) {
    if (typeof value === "number") {
        return Number.isInteger(value) && value > 0 ? `p${value}` : null;
    }
    if (typeof value !== "string") return null;
    const id = value.trim().toLowerCase();
    return /^p\d+$/.test(id) ? id : null;
}

// One passage with its neighbours. `context` 0 drops the neighbours; they are
// always one passage each and always capped.
export function getPassage(index, id, options) {
    try {
        if (!index || !Array.isArray(index.passages)) return null;
        const key = normalizePassageId(id);
        if (!key) return null;
        const position = index.passages.findIndex((passage) => passage.id === key);
        if (position < 0) return null;

        const passage = index.passages[position];
        const contextNumber = Number(options && options.context);
        const context = Number.isFinite(contextNumber) ? Math.min(1, Math.max(0, Math.floor(contextNumber))) : 1;

        const before = context > 0 && position > 0
            ? index.passages[position - 1].text.slice(0, 500)
            : "";
        const after = context > 0 && position < index.passages.length - 1
            ? index.passages[position + 1].text.slice(0, 500)
            : "";

        return {
            id: passage.id,
            heading: passage.heading,
            text: passage.text.slice(0, 2000),
            before,
            after,
        };
    } catch (_) {
        return null;
    }
}

// A safe copy of the outline.
export function getOutline(index) {
    try {
        if (!index || !index.outline || typeof index.outline !== "object") return null;
        const outline = index.outline;
        return {
            chars: Number(outline.chars) || 0,
            blocks: Number(outline.blocks) || 0,
            passages: Number(outline.passages) || 0,
            headings: Array.isArray(outline.headings)
                ? outline.headings.map((heading) => ({
                    level: Number(heading.level) || 1,
                    text: String(heading.text ?? ""),
                    passageId: String(heading.passageId ?? ""),
                }))
                : [],
            truncated: Boolean(outline.truncated),
        };
    } catch (_) {
        return null;
    }
}
