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
// separators and decodes entities. Inline <img> tags are captured off the raw
// block HTML (the stripper drops them) and paired with a nearby caption, so a
// later query can reach only the figures whose caption matches. Every entry
// point is defensive - bad input yields null or an empty result, never a throw.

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
// Figures
// ---------------------------------------------------------------------------

// A figure is one <img>: source, alt text, a resolved caption and where it
// lives in the article. The caps keep a pathological page from bloating the
// index; a data: URL is kept (the tool layer decides how to render it) but
// flagged so a caller can avoid sending it inline.
const MAX_FIGURES = 100;
const MAX_FIGURE_SRC = 500;
const MAX_FIGURE_CAPTION = 500;
const MAX_FIGURE_ALT = 200;
const FIGURE_SEARCH_DEFAULT_LIMIT = 3;
const FIGURE_SEARCH_MAX_LIMIT = 5;
const FIGURE_CAPTION_PARAGRAPH_WINDOW = 2;
// A caption paragraph opens with one of these words.
const CAPTION_LEAD_RE = /^\s*(?:figure|fig\.?|table|image|photograph)\b/i;
const FIGURE_FIELD_WEIGHTS = Object.freeze({ caption: 3, alt: 2, heading: 1 });

const IMG_TAG_RE = /<img\b(?:"[^"]*"|'[^']*'|[^>])*>/gi;
const IMG_ATTR_RE = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;

// Pull src/alt/title off every <img> in a chunk of raw HTML. Comments and
// script/style bodies are removed first so a quoted tag is never mistaken for
// a real image.
function extractImages(html) {
    const source = String(html ?? "");
    if (!/img\b/i.test(source)) return [];
    const cleaned = source
        .replace(/<!--[\s\S]*?-->/g, " ")
        .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ");

    const images = [];
    IMG_TAG_RE.lastIndex = 0;
    let match;
    while ((match = IMG_TAG_RE.exec(cleaned))) {
        const tag = match[0];
        const attributes = {};
        IMG_ATTR_RE.lastIndex = 0;
        let attribute;
        while ((attribute = IMG_ATTR_RE.exec(tag))) {
            const name = attribute[1].toLowerCase();
            const value = attribute[2] ?? attribute[3] ?? attribute[4] ?? "";
            if (name === "src" || name === "alt" || name === "title") attributes[name] = value;
        }
        images.push({
            src: attributes.src ?? "",
            alt: attributes.alt ?? "",
            title: attributes.title ?? "",
        });
    }
    return images;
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
    if (/^h[1-6]$/.test(tag)) return { type: "heading", level: Number(tag[1]), tag };
    if (tag === "li") return { type: "list", tag };
    if (tag === "tr") return { type: "table", tag };
    return { type: "paragraph", tag };
}

// Split HTML into ordered blocks at block-level tags. Text outside any block
// becomes a paragraph. Empty blocks (a container that only held other blocks)
// are dropped after stripping - unless they held an image, which carries no
// text but still has to reach the figure index.
function parseBlocks(html) {
    const blocks = [];
    let raw = "";
    let current = null;
    // Blocks that belong to the same <figure>/<table> share a group id, so a
    // caption is only ever paired with an image from its own figure or table.
    let group = 0;
    let groupCount = 0;

    function push(block) {
        if (block.text || (Array.isArray(block.images) && block.images.length)) blocks.push(block);
    }

    function flushRaw() {
        const source = raw;
        raw = "";
        const text = stripHtmlForAi(source);
        const images = extractImages(source);
        if (!text && images.length === 0) return;
        const block = { type: "paragraph", text };
        if (group) block.group = group;
        if (images.length) block.images = images;
        push(block);
    }

    function flushCurrent() {
        if (!current) return;
        const source = current.html;
        const text = stripHtmlForAi(source);
        const block = { type: current.type, text };
        if (current.level) block.level = current.level;
        if (current.tag) block.tag = current.tag;
        if (current.group) block.group = current.group;
        const images = extractImages(source);
        if (images.length) block.images = images;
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
            if (tag === "figure" || tag === "table") group = 0;
            continue;
        }

        flushRaw();
        flushCurrent();
        if (tag === "figure" || tag === "table") {
            groupCount += 1;
            group = groupCount;
        }
        const meta = blockMeta(tag);
        current = { type: meta.type, level: meta.level, tag: meta.tag, group, html: "" };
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
    if (block.tag) base.tag = block.tag;
    if (block.group) base.group = block.group;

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

    // A split block keeps its images on the first piece only, so one <img> is
    // never counted twice.
    if (pieces.length && Array.isArray(block.images) && block.images.length) {
        pieces[0].images = block.images;
    }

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

function passageIdAt(passages, position) {
    const passage = passages.find((item) => item.startBlock <= position && position <= item.endBlock);
    return passage ? passage.id : "";
}

// The caption of the image in `position`, if one can be pinned to it:
//  1. the <figcaption>/<caption> of its own figure or table (the parse groups
//     the blocks, so a neighbouring figure's caption can never leak in);
//  2. else the next paragraph within two blocks that opens with Figure/Fig./
//     Table/Image/Photograph;
//  3. else nothing (the caller falls back to the alt text).
function captionFor(blocks, position, groupCaptions) {
    const group = Number(blocks[position].group) || 0;
    if (group && groupCaptions && groupCaptions.has(group)) return groupCaptions.get(group);

    for (let offset = 1; offset <= FIGURE_CAPTION_PARAGRAPH_WINDOW; offset += 1) {
        const candidate = blocks[position + offset];
        if (!candidate) break;
        if (candidate.type !== "paragraph") continue;
        const text = String(candidate.text ?? "").trim();
        if (CAPTION_LEAD_RE.test(text)) return text;
    }
    return "";
}

// Turn the captured images into figures, in document order. Every field is
// capped, an empty src is dropped, and a data: URL is kept but flagged.
function buildFigures(blocks, passages, headings) {
    const figures = [];

    // One caption per figure/table group, first one wins.
    const groupCaptions = new Map();
    for (const block of blocks) {
        const group = Number(block.group) || 0;
        if (!group) continue;
        if (block.tag !== "figcaption" && block.tag !== "caption") continue;
        const text = String(block.text ?? "").trim();
        if (text && !groupCaptions.has(group)) groupCaptions.set(group, text);
    }

    for (let position = 0; position < blocks.length && figures.length < MAX_FIGURES; position += 1) {
        const images = blocks[position].images;
        if (!Array.isArray(images) || images.length === 0) continue;
        for (const image of images) {
            if (figures.length >= MAX_FIGURES) break;
            const src = String(image.src ?? "").trim().slice(0, MAX_FIGURE_SRC);
            if (!src) continue;
            const alt = String(image.alt ?? "").trim().slice(0, MAX_FIGURE_ALT);
            const caption = (captionFor(blocks, position, groupCaptions) || alt)
                .slice(0, MAX_FIGURE_CAPTION);
            figures.push({
                id: `f${figures.length + 1}`,
                src,
                alt,
                caption,
                blockIndex: position,
                passageId: passageIdAt(passages, position),
                heading: headings[position] ?? "",
                isDataUrl: /^data:/i.test(src),
            });
        }
    }
    return figures;
}

function buildOutline(blocks, passages, textLength, truncated, figureCount) {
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
        figures: figureCount,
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

        const headings = headingMap(expanded);
        const figures = buildFigures(expanded, built.passages, headings);
        const outline = buildOutline(expanded, built.passages, textLength, truncated, figures.length);

        // Parsing metadata has served its purpose; keep the public block shape.
        for (const block of expanded) {
            delete block.tag;
            delete block.group;
            delete block.images;
        }

        return {
            docId,
            textLength,
            blocks: expanded,
            passages: built.passages,
            figures,
            outline,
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
            figures: Number(outline.figures) || 0,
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

// ---------------------------------------------------------------------------
// Figure lookup and search
// ---------------------------------------------------------------------------

function copyFigure(figure) {
    return {
        id: String(figure.id ?? ""),
        src: String(figure.src ?? ""),
        alt: String(figure.alt ?? ""),
        caption: String(figure.caption ?? ""),
        blockIndex: Number(figure.blockIndex) || 0,
        passageId: String(figure.passageId ?? ""),
        heading: String(figure.heading ?? ""),
        isDataUrl: Boolean(figure.isDataUrl),
    };
}

function normalizeFigureId(value) {
    if (typeof value === "number") {
        return Number.isInteger(value) && value > 0 ? `f${value}` : null;
    }
    if (typeof value !== "string") return null;
    const id = value.trim().toLowerCase();
    return /^f\d+$/.test(id) ? id : null;
}

// A safe copy of every indexed figure.
export function getFigures(index) {
    try {
        if (!index || !Array.isArray(index.figures)) return [];
        return index.figures.map(copyFigure);
    } catch (_) {
        return [];
    }
}

// One figure by id ("f1", or the number 1), or null.
export function getFigure(index, id) {
    try {
        if (!index || !Array.isArray(index.figures)) return null;
        const key = normalizeFigureId(id);
        if (!key) return null;
        const figure = index.figures.find((item) => item.id === key);
        return figure ? copyFigure(figure) : null;
    } catch (_) {
        return null;
    }
}

// Rank figures against a query. A term in the caption is worth 3, in the alt
// text 2 and in the heading 1; ties keep document order. The limit is 1-5,
// default 3. Returns [] when nothing matches.
export function searchFigures(index, query, options) {
    try {
        if (!index || !Array.isArray(index.figures) || index.figures.length === 0) return [];

        const { terms } = extractQueryTerms(query);
        if (terms.length === 0) return [];

        const source = options && typeof options === "object" ? options : {};
        const limitNumber = Number(source.limit);
        const limit = Number.isFinite(limitNumber) && limitNumber > 0
            ? Math.min(FIGURE_SEARCH_MAX_LIMIT, Math.max(1, Math.floor(limitNumber)))
            : FIGURE_SEARCH_DEFAULT_LIMIT;

        const scored = [];
        for (let position = 0; position < index.figures.length; position += 1) {
            const figure = index.figures[position];
            const caption = new Set(tokenize(figure.caption));
            const alt = new Set(tokenize(figure.alt));
            const heading = new Set(tokenize(figure.heading));

            let score = 0;
            const matchedTerms = [];
            for (const term of terms) {
                let matched = false;
                if (caption.has(term)) {
                    score += FIGURE_FIELD_WEIGHTS.caption;
                    matched = true;
                }
                if (alt.has(term)) {
                    score += FIGURE_FIELD_WEIGHTS.alt;
                    matched = true;
                }
                if (heading.has(term)) {
                    score += FIGURE_FIELD_WEIGHTS.heading;
                    matched = true;
                }
                if (matched) matchedTerms.push(term);
            }
            if (matchedTerms.length === 0) continue;
            scored.push({ figure, position, score, matchedTerms });
        }

        scored.sort((a, b) => {
            if (b.score !== a.score) return b.score - a.score;
            return a.position - b.position;
        });

        return scored.slice(0, limit).map((entry) => ({
            id: entry.figure.id,
            src: entry.figure.src,
            alt: entry.figure.alt,
            caption: entry.figure.caption,
            heading: entry.figure.heading,
            score: entry.score,
            matchedTerms: entry.matchedTerms,
        }));
    } catch (_) {
        return [];
    }
}
