// ai-markdown.js - the small markdown renderer for AI output.
//
// Shared by the question-bank AI tab, the reader AI pane and the wrong-answer
// digest. Presentational only: no storage, no network, no library access.
// Model output is untrusted, so:
//   - a link keeps only a real http(s)/mailto scheme - anything else
//     (javascript:, data:, a relative path) degrades to plain text instead of
//     an href="#" that would jump the reader to the top of the page;
//   - <sup>/<sub> is the ONLY HTML tag recognized. Attributes are dropped,
//     nesting is capped, and it renders as a React element - never innerHTML.
//     Every other tag stays literal text;
//   - entities are decoded exactly once, and only when a text node is built -
//     after structural tokenization, never inside code or math. So
//     "&lt;sup&gt;2&lt;/sup&gt;" shows the literal tag and "&amp;lt;sup&amp;gt;"
//     becomes "&lt;sup&gt;" (one decode, never two);
//   - math ($...$, $$...$$, \(...\), \[...\], balanced ^{...}/_{...}) is an
//     atomic span: emphasis, code and link finders can never reach inside it,
//     so "10**-3" and "$x^*$" survive a medical answer intact.
// Library quote marks are an explicit option: the caller passes verified
// {start,end,docId,title} spans and only those render as marks - a <mark> the
// model wrote itself is plain text.
//
// Vendor aliases match qbank.js: s = jsx runtime, j = React namespace.

import { b as s, R as j } from "./vendor.js";

// Model output is untrusted and can be arbitrarily long. The parser is linear,
// but rendering 100 MB of markdown still freezes the pane, so the input is
// capped and the cut is visible.
export const MAX_MARKDOWN_CHARS = 50000;
const TRUNCATED_MARKER = "\n\n[truncated]";
// <sup>/<sub> may nest, but each level is another recursive render: cap it.
const MAX_SUP_SUB_DEPTH = 3;
// A ^{...}/_{...} span past this depth is treated as literal text.
const MAX_BRACE_DEPTH = 8;

function capMarkdown(value) {
    const text = String(value ?? "");
    if (text.length <= MAX_MARKDOWN_CHARS) return text;
    let cut = MAX_MARKDOWN_CHARS;
    // Never split a surrogate pair: a lone half renders as a replacement glyph.
    const last = text.charCodeAt(cut - 1);
    if (last >= 0xd800 && last <= 0xdbff) cut -= 1;
    return `${text.slice(0, cut)}${TRUNCATED_MARKER}`;
}

function textNode(value, key) {
    return s.jsx(j.Fragment, { children: value }, key);
}

// ---------------------------------------------------------------------------
// Entities - one fixed named map plus numeric references, decoded in one pass.
// ---------------------------------------------------------------------------

const NAMED_ENTITIES = Object.freeze({
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: "\u00a0",
    sup2: "\u00b2",
    sup3: "\u00b3",
    times: "\u00d7",
    mu: "\u00b5",
    micro: "\u00b5",
    Delta: "\u0394",
    delta: "\u03b4",
    alpha: "\u03b1",
    beta: "\u03b2",
    gamma: "\u03b3",
    lambda: "\u03bb",
    omega: "\u03c9",
    pi: "\u03c0",
    sigma: "\u03c3",
    le: "\u2264",
    ge: "\u2265",
    ne: "\u2260",
    asymp: "\u2248",
    rarr: "\u2192",
    larr: "\u2190",
    harr: "\u2194",
    hellip: "\u2026",
    mdash: "\u2014",
    ndash: "\u2013",
    deg: "\u00b0",
    plusmn: "\u00b1",
    infin: "\u221e",
    radic: "\u221a",
    frac12: "\u00bd",
    frac14: "\u00bc",
    frac34: "\u00be"
});

function decodeEntitiesOnce(text) {
    const value = String(text ?? "");
    if (!value.includes("&")) return value;
    // One pass. The replacement string is never rescanned, which is exactly
    // what makes &amp;lt; decode to &lt; and not to "<".
    return value.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z][a-zA-Z0-9]*);/g, (entity, body) => {
        if ("#" === body[0]) {
            const hex = "x" === body[1] || "X" === body[1];
            const code = parseInt(hex ? body.slice(2) : body.slice(1), hex ? 16 : 10);
            if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return entity;
            return String.fromCodePoint(code);
        }
        return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, body) ? NAMED_ENTITIES[body] : entity;
    });
}

// ---------------------------------------------------------------------------
// Math spans - atomic ranges that nothing else may tokenize.
// ---------------------------------------------------------------------------

function braceClose(source, openIndex) {
    let depth = 0;
    for (let index = openIndex; index < source.length; index += 1) {
        const char = source[index];
        if ("\\" === char) {
            index += 1;
            continue;
        }
        if ("{" === char) {
            depth += 1;
            if (depth > MAX_BRACE_DEPTH) return -1;
        } else if ("}" === char) {
            depth -= 1;
            if (0 === depth) return index;
        }
    }
    return -1;
}

// A "$" that starts a price, not a formula: "$5", "$5 and $10", "$1.50".
function currencyDollar(source, open, close) {
    if (!/\d/.test(source[open + 1] || "")) return false;
    const content = source.slice(open + 1, close);
    return /^[\d.,\s]*$/.test(content) || /\d/.test(source[close + 1] || "");
}

// Positions that can close a formula: unescaped "$" right after non-space
// content. Precomputed so a hostile "$a $a $a..." run cannot make every
// opener rescan the whole tail.
function dollarCloseCandidates(source) {
    const positions = [];
    for (let index = 1; index < source.length; index += 1) {
        if ("$" !== source[index] || "\\" === source[index - 1]) continue;
        if (/\s/.test(source[index - 1])) continue;
        positions.push(index);
    }
    return positions;
}

function dollarClose(source, open, candidates) {
    // A formula starts immediately: "$ x$" is not math.
    if (/\s/.test(source[open + 1] || " ")) return -1;
    let low = 0;
    let high = candidates.length;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (candidates[mid] <= open + 1) low = mid + 1; else high = mid;
    }
    if (low >= candidates.length) return -1;
    // The first candidate close decides: if this is a price, the opener was
    // a price as well and is skipped whole.
    const close = candidates[low];
    return currencyDollar(source, open, close) ? -1 : close;
}

function computeMathSpans(source) {
    const spans = [];
    const dollarCloses = dollarCloseCandidates(source);
    let index = 0;
    while (index < source.length) {
        const char = source[index];
        if ("\\" === char) {
            const next = source[index + 1];
            if ("(" === next || "[" === next) {
                const closeToken = "(" === next ? "\\)" : "\\]";
                const close = source.indexOf(closeToken, index + 2);
                if (close >= 0) {
                    spans.push({ start: index, end: close + 2, kind: "math", delim: `\\${next}`, content: source.slice(index + 2, close) });
                    index = close + 2;
                    continue;
                }
            }
            index += 2;
            continue;
        }
        if ("$" === char) {
            if ("$" === source[index + 1]) {
                const close = source.indexOf("$$", index + 2);
                if (close >= 0) {
                    spans.push({ start: index, end: close + 2, kind: "math", delim: "$$", content: source.slice(index + 2, close) });
                    index = close + 2;
                    continue;
                }
            } else {
                const close = dollarClose(source, index, dollarCloses);
                if (close >= 0 && close > index + 1) {
                    spans.push({ start: index, end: close + 1, kind: "math", delim: "$", content: source.slice(index + 1, close) });
                    index = close + 1;
                    continue;
                }
            }
        }
        if (("^" === char || "_" === char) && "{" === source[index + 1]) {
            const close = braceClose(source, index + 1);
            if (close >= 0) {
                spans.push({ start: index, end: close + 1, kind: "^" === char ? "sup" : "sub", content: source.slice(index + 2, close) });
                index = close + 1;
                continue;
            }
        }
        index += 1;
    }
    return spans;
}

// Same-length mask: a protected range becomes NUL characters, so every index
// in the masked string still points at the same character of the source.
function maskRanges(source, ranges) {
    if (ranges.length === 0) return source;
    const chars = source.split("");
    for (const range of ranges) {
        for (let index = range.start; index < range.end; index += 1) chars[index] = "\u0000";
    }
    return chars.join("");
}

function overlapsAny(start, end, ranges) {
    return ranges.some(range => start < range.end && end > range.start);
}

// ---------------------------------------------------------------------------
// Inline tokens
// ---------------------------------------------------------------------------

function isWhitespace(char) {
    return char === undefined || /\s/.test(char);
}

function isPunctuation(char) {
    return char !== undefined && /[!-/:-@[-`{-~]/.test(char);
}

function isAlphanumeric(char) {
    return char !== undefined && /[0-9A-Za-z]/.test(char);
}

// CommonMark-style flanking, plus one domain rule: a run between two word
// characters is math notation (3**2), never emphasis.
function canOpen(source, start, length) {
    const before = source[start - 1];
    const after = source[start + length];
    if (isAlphanumeric(before) && isAlphanumeric(after)) return false;
    if (isWhitespace(after)) return false;
    if (!isPunctuation(after)) return true;
    return isWhitespace(before) || isPunctuation(before);
}

function canClose(source, start, length) {
    const before = source[start - 1];
    const after = source[start + length];
    if (isAlphanumeric(before) && isAlphanumeric(after)) return false;
    if (isWhitespace(before)) return false;
    if (!isPunctuation(before)) return true;
    return isWhitespace(after) || isPunctuation(after);
}

// Each finder returns the first match at or after `from` or null. They only
// move forward through the source, which keeps the whole render linear.
// `masked` is only for searching (protected ranges are NUL); `raw` supplies
// every returned content slice, so a bold span around math keeps the formula.
function findBold(masked, raw, from, blocked) {
    let open = masked.indexOf("**", from);
    while (open >= 0) {
        if (!canOpen(masked, open, 2)) {
            open = masked.indexOf("**", open + 1);
            continue;
        }
        let close = masked.indexOf("**", open + 3);
        while (close >= 0) {
            if (canClose(masked, close, 2) && !overlapsAny(open, close + 2, blocked)) {
                return { index: open, length: close + 2 - open, content: raw.slice(open + 2, close) };
            }
            close = masked.indexOf("**", close + 1);
        }
        // No valid closing run after this opener means none for a later one.
        return null;
    }
    return null;
}

function findItalic(masked, raw, from, blocked) {
    let open = masked.indexOf("*", from);
    while (open >= 0) {
        const blockedOpen = (open > from && "*" === masked[open - 1]) || "*" === masked[open + 1] || !canOpen(masked, open, 1);
        if (blockedOpen) {
            open = masked.indexOf("*", open + 1);
            continue;
        }
        let close = masked.indexOf("*", open + 2);
        while (close >= 0) {
            if ("*" !== masked[close - 1] && "*" !== masked[close + 1] && canClose(masked, close, 1) && !overlapsAny(open, close + 1, blocked)) {
                return { index: open, length: close + 1 - open, content: raw.slice(open + 1, close) };
            }
            close = masked.indexOf("*", close + 1);
        }
        return null;
    }
    return null;
}

function findCode(masked, raw, from, blocked) {
    let open = masked.indexOf("`", from);
    while (open >= 0) {
        const close = masked.indexOf("`", open + 2);
        if (close < 0) return null;
        if (overlapsAny(open, close + 1, blocked)) {
            open = masked.indexOf("`", close + 1);
            continue;
        }
        return { index: open, length: close + 1 - open, content: raw.slice(open + 1, close) };
    }
    return null;
}

function findLink(masked, raw, from, blocked) {
    let open = masked.indexOf("[", from);
    while (open >= 0) {
        // The label is `[^\]]+`: an immediate "]" fails this opener.
        const labelEnd = masked[open + 1] === "]" ? -1 : masked.indexOf("]", open + 2);
        if (labelEnd < 0) {
            open = masked.indexOf("[", open + 1);
            continue;
        }
        if (masked[labelEnd + 1] === "(") {
            const targetStart = labelEnd + 2;
            const targetEnd = masked.indexOf(")", targetStart);
            const target = targetEnd < 0 ? "" : raw.slice(targetStart, targetEnd);
            if (target && !/\s/.test(target) && !overlapsAny(open, targetEnd + 1, blocked)) {
                return {
                    index: open,
                    length: targetEnd + 1 - open,
                    label: raw.slice(open + 1, labelEnd),
                    href: target
                };
            }
        }
        // Every "[" before this "]" would find the same "]" and fail the same way.
        open = masked.indexOf("[", Math.max(open + 1, labelEnd + 1));
    }
    return null;
}

// Only <sup>/<sub> is recognized. Attributes are matched but never read, and
// the element is built by React with children alone - no innerHTML anywhere.
// One stack pass indexes every matched pair, so unclosed tags cost O(n) total
// instead of one rescan per opener.
function computeSupSubPairs(source) {
    const pairs = [];
    const stack = [];
    const pattern = /<(\/?)(sup|sub)(?:\s[^<>]*)?>/gi;
    let match;
    while ((match = pattern.exec(source)) !== null) {
        const tag = match[2].toLowerCase();
        if (!match[1]) {
            stack.push({ tag, start: match.index, contentStart: pattern.lastIndex });
            continue;
        }
        let found = -1;
        for (let index = stack.length - 1; index >= 0; index -= 1) {
            if (stack[index].tag === tag) {
                found = index;
                break;
            }
        }
        if (found < 0) continue;
        const open = stack[found];
        // Anything opened inside this pair and never closed is dropped with it.
        stack.length = found;
        pairs.push({
            start: open.start,
            end: pattern.lastIndex,
            tag: open.tag,
            contentStart: open.contentStart,
            content: source.slice(open.contentStart, match.index)
        });
    }
    return pairs.sort((a, b) => a.start - b.start);
}

// ---------------------------------------------------------------------------
// Math rendering
// ---------------------------------------------------------------------------

function plainTextNode(value, key) {
    return s.jsx(j.Fragment, { children: value }, key);
}

function isPlainBraceContent(content) {
    return content.length > 0 && /^[^{}\\^_]*$/.test(content);
}

// Split "$10^{-3}$" into text + sup/sub when every ^{...}/_{...} is simple.
// Returns null for anything with real LaTeX left over.
function renderSimpleMath(content) {
    const nodes = [];
    const pattern = /([\^_])\{([^{}\\]*)\}/g;
    let last = 0;
    let match;
    while ((match = pattern.exec(content)) !== null) {
        if (match.index > last) nodes.push(plainTextNode(content.slice(last, match.index), nodes.length));
        nodes.push(s.jsx("^" === match[1] ? "sup" : "sub", { children: match[2] }, nodes.length));
        last = match.index + match[0].length;
    }
    const rest = content.slice(last);
    if (/[{}\\]/.test(rest) || /[\^_]/.test(rest)) return null;
    if (rest) nodes.push(plainTextNode(rest, nodes.length));
    return nodes.length > 0 ? nodes : null;
}

function renderMathSpan(source, span, key) {
    if ("sup" === span.kind || "sub" === span.kind) {
        if (isPlainBraceContent(span.content)) {
            // Entities are not decoded inside math; the brace content is shown
            // exactly as written.
            return s.jsx(span.kind, { children: span.content }, key);
        }
        return s.jsx("code", { className: "mm-ai-math", children: source.slice(span.start, span.end) }, key);
    }
    // Display math and \(...\)/\[...\] are always verbatim LaTeX.
    if ("$" !== span.delim) return s.jsx("code", { className: "mm-ai-math", children: span.content }, key);
    const simple = renderSimpleMath(span.content);
    return simple
        ? s.jsx("span", { className: "mm-ai-math-inline", children: simple }, key)
        : s.jsx("code", { className: "mm-ai-math", children: span.content }, key);
}

// ---------------------------------------------------------------------------
// Quote marks - explicit spans only
// ---------------------------------------------------------------------------

function normalizeQuoteMarks(value) {
    const list = Array.isArray(value) ? value : [];
    return list
        .filter(mark => mark && Number.isInteger(mark.start) && Number.isInteger(mark.end) && mark.end > mark.start)
        .map(mark => ({ start: mark.start, end: mark.end, docId: mark.docId, title: mark.title }))
        .sort((a, b) => a.start - b.start);
}

function marksWithin(marks, start, length) {
    const end = start + length;
    return marks
        .filter(mark => mark.start >= start && mark.end <= end)
        .map(mark => ({ ...mark, start: mark.start - start, end: mark.end - start }));
}

function quoteTitle(mark) {
    const docId = String(mark.docId ?? "").trim();
    const title = String(mark.title ?? "").trim();
    if (title) return docId ? `${title} · Docs #${docId}` : title;
    return docId ? `Docs #${docId}` : undefined;
}

// ---------------------------------------------------------------------------
// Inline renderer
// ---------------------------------------------------------------------------

export function RenderInlineMarkdown(text, options = {}) {
    const source = capMarkdown(text);
    const quoteMarks = normalizeQuoteMarks(options.quoteMarks);
    const depth = Number.isInteger(options.depth) ? options.depth : 0;
    const mathSpans = computeMathSpans(source);
    // Math and verified quotes are atomic: emphasis/code/link can neither start
    // inside them nor stretch across them.
    const masked = maskRanges(source, mathSpans.concat(quoteMarks));
    // A token may not stretch across protected math or a verified quote either,
    // even when it starts before them: "**$x$**" is not bold.
    const emphasisBlocked = quoteMarks.concat(mathSpans);
    const nodes = [];
    let cursor = 0;
    let key = 0;

    // The cursor only moves forward, so each range list is walked with one
    // monotonic pointer instead of a fresh scan per token.
    const ranges = {
        math: mathSpans,
        quote: quoteMarks,
        sup: depth < MAX_SUP_SUB_DEPTH ? computeSupSubPairs(source) : []
    };
    const pointers = { math: 0, quote: 0, sup: 0 };
    const nextRange = (name, from) => {
        const list = ranges[name];
        let index = pointers[name];
        while (index < list.length && list[index].start < from) index += 1;
        pointers[name] = index;
        return index < list.length ? list[index] : null;
    };
    const rangeFinder = (name, extra) => from => {
        const range = nextRange(name, from);
        if (!range) return null;
        return { index: range.start, length: range.end - range.start, range, ...(extra ? extra(range) : null) };
    };
    const finders = [
        [ "math", rangeFinder("math") ],
        [ "quote", rangeFinder("quote") ],
        [ "code", from => findCode(masked, source, from, quoteMarks) ],
        [ "sup", rangeFinder("sup", range => ({ tag: range.tag, contentStart: range.contentStart, content: range.content })) ],
        [ "link", from => findLink(masked, source, from, emphasisBlocked) ],
        [ "bold", from => findBold(masked, source, from, emphasisBlocked) ],
        [ "italic", from => findItalic(masked, source, from, emphasisBlocked) ]
    ];
    const cache = finders.map(() => null);

    while (cursor < source.length) {
        let hit = null;
        for (let index = 0; index < finders.length; index += 1) {
            const [ type, find ] = finders[index];
            let match = cache[index];
            // A cached match is reused while it is still ahead of the cursor;
            // once passed, the search restarts from the cursor. Italic is the
            // one pattern with a lookbehind, so an opener exactly at the cursor
            // is re-evaluated.
            const italicEdge = "italic" === type && cursor > 0 && "*" === source[cursor - 1];
            if (!match || match.index < cursor || italicEdge) {
                match = find(cursor);
                cache[index] = match;
            }
            if (match && (!hit || match.index < hit.match.index)) hit = { type, match };
        }

        if (!hit) {
            nodes.push(textNode(decodeEntitiesOnce(source.slice(cursor)), key++));
            break;
        }

        if (hit.match.index > cursor) nodes.push(textNode(decodeEntitiesOnce(source.slice(cursor, hit.match.index)), key++));

        if ("math" === hit.type) {
            nodes.push(renderMathSpan(source, hit.match.range, key++));
        } else if ("quote" === hit.type) {
            const mark = hit.match.range;
            nodes.push(s.jsx("mark", {
                className: "mm-ai-library-quote",
                "data-mm-quote": mark.docId ? String(mark.docId) : void 0,
                title: quoteTitle(mark),
                children: decodeEntitiesOnce(source.slice(mark.start, mark.end))
            }, key++));
        } else if ("code" === hit.type) {
            nodes.push(s.jsx("code", { className: "mm-ai-inline-code", children: hit.match.content }, key++));
        } else if ("sup" === hit.type) {
            const match = hit.match;
            nodes.push(s.jsx(match.tag, {
                children: RenderInlineMarkdown(match.content, {
                    depth: depth + 1,
                    quoteMarks: marksWithin(quoteMarks, match.contentStart, match.content.length)
                })
            }, key++));
        } else if ("bold" === hit.type) {
            nodes.push(s.jsx("strong", { children: decodeEntitiesOnce(hit.match.content) }, key++));
        } else if ("italic" === hit.type) {
            nodes.push(s.jsx("em", { children: decodeEntitiesOnce(hit.match.content) }, key++));
        } else {
            const href = /^(https?:|mailto:)/i.test(hit.match.href) ? hit.match.href : null;
            nodes.push(href ? s.jsx("a", {
                className: "mm-ai-link",
                href: href,
                target: "_blank",
                rel: "noreferrer noopener",
                children: decodeEntitiesOnce(hit.match.label)
            }, key++) : textNode(decodeEntitiesOnce(hit.match.label), key++));
        }

        cursor = hit.match.index + hit.match.length;
    }

    return nodes;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------

function IsBulletLine(line) {
    return /^\s*[-•]\s/.test(line) || /^\s*\*(?!\*)\s/.test(line);
}

function IsNumberedLine(line) {
    return /^\s*\d+[.)]\s+/.test(line);
}

function HeadingLevel(line) {
    const match = line.match(/^\s*(#{1,6})\s+/);
    return match ? match[1].length : 0;
}

function IsTableRowLine(line) {
    const trimmed = line.trim();
    return trimmed.startsWith("|") && trimmed.endsWith("|") && trimmed.includes("|");
}

// Split one table row into cells. A separator is skipped when it is escaped
// (\|), inside a code span, or inside a math span. Each cell keeps its offset
// in the original line so quote marks can be mapped onto it.
function tableCellRanges(line) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return [];
    const leading = line.length - line.trimStart().length;
    const math = computeMathSpans(trimmed);
    const inMath = index => math.some(span => index >= span.start && index < span.end);
    const raw = [];
    let rawStart = 1;
    let inCode = false;
    for (let index = 1; index < trimmed.length - 1; index += 1) {
        const char = trimmed[index];
        if ("\\" === char) {
            index += 1;
            continue;
        }
        if ("`" === char) {
            inCode = !inCode;
            continue;
        }
        if (inCode || inMath(index) || "|" !== char) continue;
        raw.push({ text: trimmed.slice(rawStart, index), offset: leading + rawStart });
        rawStart = index + 1;
    }
    raw.push({ text: trimmed.slice(rawStart, trimmed.length - 1), offset: leading + rawStart });
    return raw.map(cell => {
        const leadingSpace = cell.text.length - cell.text.trimStart().length;
        return { text: cell.text.replace(/\\\|/g, "|").trim(), start: cell.offset + leadingSpace };
    });
}

function IsTableSeparatorLine(line) {
    if (!IsTableRowLine(line)) return false;
    const cells = tableCellRanges(line);
    return cells.length > 0 && cells.every(cell => /^:?-{3,}:?$/.test(cell.text));
}

export function RenderMarkdownTable(lines, key, options = {}) {
    const quoteMarks = normalizeQuoteMarks(options.quoteMarks);
    const lineStarts = Array.isArray(options.lineStarts) ? options.lineStarts : [];
    const rows = lines.map(tableCellRanges);
    const hasHeader = rows.length > 1 && IsTableSeparatorLine(lines[1]);
    const header = rows[0] || [];
    const body = hasHeader ? rows.slice(2) : rows.slice(1);

    // A body row wider than the header cannot be aligned against it. Render
    // the block as literal text instead of shifting every column.
    if (hasHeader && body.some(row => row.length > header.length)) {
        const joined = lines.join(" ");
        const segments = [];
        let joinedStart = 0;
        for (let index = 0; index < lines.length; index += 1) {
            if (index > 0) joinedStart += 1;
            segments.push({ joinedStart, absoluteStart: lineStarts[index] ?? 0, length: lines[index].length });
            joinedStart += lines[index].length;
        }
        return s.jsx("p", {
            className: "mm-ai-table-fallback",
            children: RenderInlineMarkdown(joined, { quoteMarks: marksForSegments(quoteMarks, segments) })
        }, key);
    }

    const columnCount = Math.max(header.length, ...body.map(row => row.length), 0);
    const headerCells = Array.from({ length: columnCount }, (_, index) => header[index] || { text: "", start: 0 });
    const bodyRows = body.map(row => Array.from({ length: columnCount }, (_, index) => row[index] || { text: "", start: 0 }));
    const cellAt = (entry, lineIndex) => RenderInlineMarkdown(entry.text, {
        quoteMarks: marksWithin(quoteMarks, (lineStarts[lineIndex] ?? 0) + entry.start, entry.text.length)
    });

    // The wrapper owns the border and the horizontal scroll; cell borders and
    // zebra striping live in mm-ui-legacy.css.
    return s.jsx("div", {
        className: "mm-ai-table-wrap",
        children: s.jsxs("table", {
            className: "mm-ai-table",
            children: [
                s.jsx("thead", {
                    children: s.jsx("tr", {
                        children: headerCells.map((entry, index) => s.jsx("th", { children: cellAt(entry, 0) }, index))
                    })
                }),
                s.jsx("tbody", {
                    children: bodyRows.map((row, rowIndex) => s.jsx("tr", {
                        children: row.map((entry, cellIndex) => s.jsx("td", {
                            children: cellAt(entry, hasHeader ? rowIndex + 2 : rowIndex + 1)
                        }, cellIndex))
                    }, rowIndex))
                })
            ]
        })
    }, key);
}

// ---------------------------------------------------------------------------
// Message blocks
// ---------------------------------------------------------------------------

function marksForSegments(marks, segments) {
    const out = [];
    for (const mark of marks) {
        for (const segment of segments) {
            if (mark.start >= segment.absoluteStart && mark.end <= segment.absoluteStart + segment.length) {
                out.push({
                    ...mark,
                    start: mark.start - segment.absoluteStart + segment.joinedStart,
                    end: mark.end - segment.absoluteStart + segment.joinedStart
                });
                break;
            }
        }
    }
    return out;
}

export function RenderAIMessageMarkdown(markdown, options = {}) {
    const capped = capMarkdown(markdown);
    const lines = capped.split("\n");
    const lineStarts = [];
    let offset = 0;
    for (const line of lines) {
        lineStarts.push(offset);
        offset += line.length + 1;
    }
    const quoteMarks = normalizeQuoteMarks(options.quoteMarks);
    const nodes = [];
    let nodeId = 0;
    let pendingList = null;

    const inline = (text, start) => RenderInlineMarkdown(text, { quoteMarks: marksWithin(quoteMarks, start, text.length) });

    const flushPendingList = () => {
        if (!pendingList || 0 === pendingList.items.length) {
            pendingList = null;
            return;
        }
        const ListTag = "ul" === pendingList.type ? "ul" : "ol";
        nodes.push(s.jsx(ListTag, {
            className: "mm-ai-list",
            children: pendingList.items.map((item, index) => s.jsx("li", {
                children: item.node
            }, index))
        }, nodeId++));
        pendingList = null;
    };

    const isBlockStart = line =>
        "" === line.trim() ||
        IsBulletLine(line) ||
        IsNumberedLine(line) ||
        HeadingLevel(line) > 0 ||
        IsTableRowLine(line) ||
        /^\s*(```|~~~)/.test(line) ||
        /^\s*>/.test(line);

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const trimmed = line.trim();

        if ("" === trimmed) {
            flushPendingList();
            continue;
        }

        // Fenced code: everything up to the closing fence is literal.
        const fence = line.match(/^\s*(```|~~~)(.*)$/);
        if (fence) {
            flushPendingList();
            const marker = fence[1];
            const language = fence[2].trim();
            const codeLines = [];
            let next = i + 1;
            for (; next < lines.length && !lines[next].trim().startsWith(marker); next++) codeLines.push(lines[next]);
            nodes.push(s.jsx("pre", {
                className: "mm-ai-code-block",
                children: s.jsx("code", {
                    className: language ? `language-${language}` : void 0,
                    children: codeLines.join("\n")
                })
            }, nodeId++));
            i = next;
            continue;
        }

        if (IsBulletLine(line)) {
            if (!pendingList || "ul" !== pendingList.type) {
                flushPendingList();
                pendingList = { type: "ul", items: [] };
            }
            const item = line.replace(/^\s*[-•*]\s*/, "");
            pendingList.items.push({ node: inline(item, lineStarts[i] + line.length - item.length) });
            continue;
        }

        if (IsNumberedLine(line)) {
            if (!pendingList || "ol" !== pendingList.type) {
                flushPendingList();
                pendingList = { type: "ol", items: [] };
            }
            const item = line.replace(/^\s*\d+[.)]\s+/, "");
            pendingList.items.push({ node: inline(item, lineStarts[i] + line.length - item.length) });
            continue;
        }

        flushPendingList();

        const headingLevel = HeadingLevel(line);
        if (headingLevel > 0) {
            // Real heading elements: the CSS makes them inherit size/colour
            // from the markdown root and only adds weight and spacing.
            const HeadingTag = `h${Math.min(headingLevel, 6)}`;
            const headingText = trimmed.replace(/^#{1,6}\s+/, "");
            const headingStart = lineStarts[i] + line.indexOf(trimmed) + trimmed.length - headingText.length;
            nodes.push(s.jsx(HeadingTag, {
                className: "mm-ai-heading",
                children: inline(headingText, headingStart)
            }, nodeId++));
            continue;
        }

        if (IsTableRowLine(line)) {
            const tableLines = [ line ];
            const tableStarts = [ lineStarts[i] ];
            let next = i + 1;
            for (; next < lines.length && IsTableRowLine(lines[next]); next++) {
                tableLines.push(lines[next]);
                tableStarts.push(lineStarts[next]);
            }
            if (tableLines.length >= 2 && IsTableSeparatorLine(tableLines[1])) {
                nodes.push(RenderMarkdownTable(tableLines, nodeId++, { quoteMarks, lineStarts: tableStarts }));
                i = next - 1;
                continue;
            }
        }

        if (/^\s*>/.test(line)) {
            const quoteLines = [];
            let next = i;
            for (; next < lines.length && /^\s*>/.test(lines[next]); next++) {
                const quoteLine = lines[next].replace(/^\s*>\s?/, "");
                quoteLines.push(s.jsx("p", {
                    children: inline(quoteLine, lineStarts[next] + lines[next].length - quoteLine.length)
                }, next - i));
            }
            nodes.push(s.jsx("blockquote", { children: quoteLines }, nodeId++));
            i = next - 1;
            continue;
        }

        // Plain text: consecutive lines are one paragraph (markdown soft
        // breaks), so a wrapped answer does not become one <p> per line.
        const paragraphLines = [ trimmed ];
        const paragraphSegments = [{
            joinedStart: 0,
            absoluteStart: lineStarts[i] + line.indexOf(trimmed),
            length: trimmed.length
        }];
        let joinedLength = trimmed.length;
        let next = i + 1;
        for (; next < lines.length && !isBlockStart(lines[next]); next++) {
            const paragraphLine = lines[next].trim();
            joinedLength += 1;
            paragraphSegments.push({
                joinedStart: joinedLength,
                absoluteStart: lineStarts[next] + lines[next].indexOf(paragraphLine),
                length: paragraphLine.length
            });
            paragraphLines.push(paragraphLine);
            joinedLength += paragraphLine.length;
        }
        nodes.push(s.jsx("p", {
            children: RenderInlineMarkdown(paragraphLines.join(" "), {
                quoteMarks: marksForSegments(quoteMarks, paragraphSegments)
            })
        }, nodeId++));
        i = next - 1;
    }

    flushPendingList();

    return s.jsx(s.Fragment, { children: nodes });
}
