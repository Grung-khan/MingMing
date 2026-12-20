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

export function RenderInlineMarkdown(text) {
    const nodes = [];
    let rest = text;
    let key = 0;

    while (rest.length > 0) {
        const matches = [
            [ "bold", rest.match(/\*\*(.+?)\*\*/) ],
            [ "italic", rest.match(/(?<!\*)\*(?!\*)(.+?)(?<!\*)\*(?!\*)/) ],
            [ "code", rest.match(/`(.+?)`/) ],
            [ "link", rest.match(/\[([^\]]+)\]\(([^)\s]+)\)/) ]
        ];

        let hit = null;
        for (const [ type, match ] of matches) {
            if (void 0 !== match?.index && (!hit || match.index < hit.index)) {
                hit = { type: type, index: match.index, match: match };
            }
        }

        if (!hit) {
            nodes.push(s.jsx(j.Fragment, { children: rest }, key++));
            break;
        }

        if (hit.index > 0) {
            nodes.push(s.jsx(j.Fragment, { children: rest.slice(0, hit.index) }, key++));
        }

        if ("bold" === hit.type) {
            nodes.push(s.jsx("strong", { children: hit.match[1] }, key++));
        } else if ("italic" === hit.type) {
            nodes.push(s.jsx("em", { children: hit.match[1] }, key++));
        } else if ("code" === hit.type) {
            nodes.push(s.jsx("code", { className: "mm-ai-inline-code", children: hit.match[1] }, key++));
        } else {
            const href = /^(https?:|mailto:)/i.test(hit.match[2]) ? hit.match[2] : null;
            nodes.push(href ? s.jsx("a", {
                className: "mm-ai-link",
                href: href,
                target: "_blank",
                rel: "noreferrer noopener",
                children: hit.match[1]
            }, key++) : s.jsx(j.Fragment, { children: hit.match[1] }, key++));
        }

        rest = rest.slice(hit.index + hit.match[0].length);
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
    const lines = String(markdown ?? "").split("\n");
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
