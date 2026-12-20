// ai-markdown.js - the small markdown renderer for AI output.
//
// Extracted from qbank.js unchanged so the question-bank AI tab and a reader
// AI pane render model text the same way. Presentational only: no storage, no
// network, no library access. Model output is untrusted, so a link keeps only
// a real http(s)/mailto scheme - anything else (javascript:, data:, a relative
// path) degrades to plain text instead of an href="#" that would jump the
// reader to the top of the page.
//
// Vendor aliases match qbank.js: s = jsx runtime, j = React namespace.

import { b as s, R as j } from "./vendor.js";

// Model output is untrusted and can be arbitrarily long. The parser is linear,
// but rendering 100 MB of markdown still freezes the pane, so the input is
// capped and the cut is visible.
export const MAX_MARKDOWN_CHARS = 50000;
const TRUNCATED_MARKER = "\n\n[truncated]";

function capMarkdown(value) {
    const text = String(value ?? "");
    if (text.length <= MAX_MARKDOWN_CHARS) return text;
    return `${text.slice(0, MAX_MARKDOWN_CHARS)}${TRUNCATED_MARKER}`;
}

function textNode(value, key) {
    return s.jsx(j.Fragment, { children: value }, key);
}

// Each finder returns the first match at or after `from` (relative to the
// current remainder, so a lookbehind at `from` sees nothing) or null. They only
// move forward through the source, which keeps the whole render linear.
function findBold(source, from) {
    const open = source.indexOf("**", from);
    if (open < 0) return null;
    // Content is at least one character, so the closing pair starts at open+3.
    const close = source.indexOf("**", open + 3);
    if (close < 0) return null;
    return { index: open, length: close + 2 - open, content: source.slice(open + 2, close) };
}

function findItalic(source, from) {
    let open = source.indexOf("*", from);
    while (open >= 0) {
        const blockedOpen = (open > from && source[open - 1] === "*") || source[open + 1] === "*";
        if (blockedOpen) {
            open = source.indexOf("*", open + 1);
            continue;
        }
        let close = source.indexOf("*", open + 2);
        while (close >= 0) {
            if (source[close - 1] !== "*" && source[close + 1] !== "*") {
                return { index: open, length: close + 1 - open, content: source.slice(open + 1, close) };
            }
            close = source.indexOf("*", close + 1);
        }
        // No valid closing star after this opener means none for a later one.
        return null;
    }
    return null;
}

function findCode(source, from) {
    const open = source.indexOf("`", from);
    if (open < 0) return null;
    const close = source.indexOf("`", open + 2);
    if (close < 0) return null;
    return { index: open, length: close + 1 - open, content: source.slice(open + 1, close) };
}

function findLink(source, from) {
    let open = source.indexOf("[", from);
    while (open >= 0) {
        // The label is `[^\]]+`: an immediate "]" fails this opener.
        const labelEnd = source[open + 1] === "]" ? -1 : source.indexOf("]", open + 2);
        if (labelEnd < 0) {
            open = source.indexOf("[", open + 1);
            continue;
        }
        if (source[labelEnd + 1] === "(") {
            const targetStart = labelEnd + 2;
            const targetEnd = source.indexOf(")", targetStart);
            const target = targetEnd < 0 ? "" : source.slice(targetStart, targetEnd);
            if (target && !/\s/.test(target)) {
                return {
                    index: open,
                    length: targetEnd + 1 - open,
                    label: source.slice(open + 1, labelEnd),
                    href: target
                };
            }
        }
        // Every "[" before this "]" would find the same "]" and fail the same way.
        open = source.indexOf("[", Math.max(open + 1, labelEnd + 1));
    }
    return null;
}

const INLINE_FINDERS = [
    [ "bold", findBold ],
    [ "italic", findItalic ],
    [ "code", findCode ],
    [ "link", findLink ]
];

export function RenderInlineMarkdown(text) {
    const source = capMarkdown(text);
    const nodes = [];
    const cache = INLINE_FINDERS.map(() => ({ match: null }));
    let cursor = 0;
    let key = 0;

    while (cursor < source.length) {
        let hit = null;
        for (let index = 0; index < INLINE_FINDERS.length; index += 1) {
            const [ type, find ] = INLINE_FINDERS[index];
            const state = cache[index];
            // A cached match is reused while it is still ahead of the cursor;
            // once passed, the search restarts from the cursor and never
            // re-reads the part it already scanned. Italic is the one pattern
            // with a lookbehind: a match found at an older cursor may have been
            // blocked by a star that is now outside the remainder, so an opener
            // exactly at the cursor is re-evaluated.
            const stale = !state.match || state.match.index < cursor;
            const italicEdge = "italic" === type && cursor > 0 && source[cursor - 1] === "*";
            if (stale || italicEdge) state.match = find(source, cursor);
            const match = state.match;
            if (match && (!hit || match.index < hit.match.index)) hit = { type, match };
        }

        if (!hit) {
            nodes.push(textNode(source.slice(cursor), key++));
            break;
        }

        if (hit.match.index > cursor) nodes.push(textNode(source.slice(cursor, hit.match.index), key++));

        if ("bold" === hit.type) {
            nodes.push(s.jsx("strong", { children: hit.match.content }, key++));
        } else if ("italic" === hit.type) {
            nodes.push(s.jsx("em", { children: hit.match.content }, key++));
        } else if ("code" === hit.type) {
            nodes.push(s.jsx("code", { className: "mm-ai-inline-code", children: hit.match.content }, key++));
        } else {
            const href = /^(https?:|mailto:)/i.test(hit.match.href) ? hit.match.href : null;
            nodes.push(href ? s.jsx("a", {
                className: "mm-ai-link",
                href: href,
                target: "_blank",
                rel: "noreferrer noopener",
                children: hit.match.label
            }, key++) : textNode(hit.match.label, key++));
        }

        cursor = hit.match.index + hit.match.length;
    }

    return nodes;
}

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

function IsTableSeparatorLine(line) {
    const trimmed = line.trim();
    return !!IsTableRowLine(trimmed) && trimmed.split("|").slice(1, -1).every(cell => /^:?-{3,}:?$/.test(cell.trim()));
}

function SplitTableCells(line) {
    return line.trim().split("|").slice(1, -1).map(cell => cell.trim());
}

export function RenderMarkdownTable(lines, key) {
    const rows = lines.map(SplitTableCells);
    const hasHeader = rows.length > 1 && IsTableSeparatorLine(lines[1]);
    const header = rows[0] || [];
    const body = hasHeader ? rows.slice(2) : rows.slice(1);
    const columnCount = Math.max(header.length, ...body.map(row => row.length), 0);
    const headerCells = Array.from({ length: columnCount }, (_, index) => header[index] || "");
    const bodyRows = body.map(row => Array.from({ length: columnCount }, (_, index) => row[index] || ""));

    // The wrapper owns the border and the horizontal scroll; cell borders and
    // zebra striping live in mm-ui-legacy.css.
    return s.jsx("div", {
        className: "mm-ai-table-wrap",
        children: s.jsxs("table", {
            className: "mm-ai-table",
            children: [
                s.jsx("thead", {
                    children: s.jsx("tr", {
                        children: headerCells.map((cell, index) => s.jsx("th", {
                            children: RenderInlineMarkdown(cell)
                        }, index))
                    })
                }),
                s.jsx("tbody", {
                    children: bodyRows.map((row, rowIndex) => s.jsx("tr", {
                        children: row.map((cell, cellIndex) => s.jsx("td", {
                            children: RenderInlineMarkdown(cell)
                        }, cellIndex))
                    }, rowIndex))
                })
            ]
        })
    }, key);
}

export function RenderAIMessageMarkdown(markdown) {
    const lines = capMarkdown(markdown).split("\n");
    const nodes = [];
    let nodeId = 0;
    let pendingList = null;

    const flushPendingList = () => {
        if (!pendingList || 0 === pendingList.items.length) {
            pendingList = null;
            return;
        }
        const ListTag = "ul" === pendingList.type ? "ul" : "ol";
        nodes.push(s.jsx(ListTag, {
            className: "mm-ai-list",
            children: pendingList.items.map((item, index) => s.jsx("li", {
                children: RenderInlineMarkdown(item)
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
            pendingList.items.push(line.replace(/^\s*[-•*]\s*/, ""));
            continue;
        }

        if (IsNumberedLine(line)) {
            if (!pendingList || "ol" !== pendingList.type) {
                flushPendingList();
                pendingList = { type: "ol", items: [] };
            }
            pendingList.items.push(line.replace(/^\s*\d+[.)]\s+/, ""));
            continue;
        }

        flushPendingList();

        const headingLevel = HeadingLevel(line);
        if (headingLevel > 0) {
            // Real heading elements: the CSS makes them inherit size/colour
            // from the markdown root and only adds weight and spacing.
            const HeadingTag = `h${Math.min(headingLevel, 6)}`;
            nodes.push(s.jsx(HeadingTag, {
                className: "mm-ai-heading",
                children: RenderInlineMarkdown(trimmed.replace(/^#{1,6}\s+/, ""))
            }, nodeId++));
            continue;
        }

        if (IsTableRowLine(line)) {
            const tableLines = [ line ];
            let next = i + 1;
            for (; next < lines.length && IsTableRowLine(lines[next]); next++) tableLines.push(lines[next]);
            if (tableLines.length >= 2 && IsTableSeparatorLine(tableLines[1])) {
                nodes.push(RenderMarkdownTable(tableLines, nodeId++));
                i = next - 1;
                continue;
            }
        }

        if (/^\s*>/.test(line)) {
            const quoteLines = [];
            let next = i;
            for (; next < lines.length && /^\s*>/.test(lines[next]); next++) quoteLines.push(lines[next].replace(/^\s*>\s?/, ""));
            nodes.push(s.jsx("blockquote", {
                children: quoteLines.map((quoteLine, index) => s.jsx("p", {
                    children: RenderInlineMarkdown(quoteLine)
                }, index))
            }, nodeId++));
            i = next - 1;
            continue;
        }

        // Plain text: consecutive lines are one paragraph (markdown soft
        // breaks), so a wrapped answer does not become one <p> per line.
        const paragraphLines = [ line ];
        let next = i + 1;
        for (; next < lines.length && !isBlockStart(lines[next]); next++) paragraphLines.push(lines[next]);
        nodes.push(s.jsx("p", {
            children: RenderInlineMarkdown(paragraphLines.map(paragraphLine => paragraphLine.trim()).join(" "))
        }, nodeId++));
        i = next - 1;
    }

    flushPendingList();

    return s.jsx(s.Fragment, { children: nodes });
}
