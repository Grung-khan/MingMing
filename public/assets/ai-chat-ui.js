// ai-chat-ui.js - presentational AI chat pieces shared by the question-bank AI
// tab and the reader AI pane.
//
// Every component is a pure function of its props: no storage, no network and
// no library access. The caller owns the chat state (ai-chat-session) and the
// domain wiring. The one exception is AiMessageList's scroll-follow effect,
// which only reads and writes its own DOM refs. Styling reuses the existing
// mm-ai-* class contract and the --mm-exp-* explanation tokens, so no new CSS
// is required.
//
// Vendor aliases match qbank.js: s = jsx runtime, React = React (hooks).

import { b as s, r as React } from "./vendor.js";
import { RenderAIMessageMarkdown } from "./ai-markdown.js";
import { annotateLibraryQuotes } from "./ai-quote-highlight.js";
import { buildConsultedLines } from "./ai-answer-sources.js";

// ---- citations -----------------------------------------------------------

// Online citations come from the confined NCBI session: `source: "online"`
// plus a validated pmid or pmcid. Local citations keep their document shape.
function isOnlineCitation(citation) {
    return !!citation && typeof citation === "object" && citation.source === "online";
}

function onlineCitationLabel(citation) {
    const barePmcid = typeof citation?.docId === "string" && /^PMC\d{1,9}$/i.test(citation.docId)
        ? citation.docId.toUpperCase()
        : "";
    const pmcid = citation?.pmcid || barePmcid;
    if (citation?.kind === "pmc" || pmcid) {
        return pmcid ? `PMC · PMCID ${pmcid}` : "PMC";
    }
    const pmid = citation?.pmid || citation?.docId || "";
    return pmid ? `PubMed · PMID ${pmid}` : "PubMed";
}

// A citation chip names the document and, when retrieval recorded it, where
// it came from: the library plus the search query or the article read. The
// provenance is UI metadata only - it is never persisted with the chat.
function citationChipTitle(citation) {
    if (isOnlineCitation(citation)) return typeof citation.url === "string" ? citation.url : "";
    const docLabel = `Docs #${citation?.docId}`;
    const via = citation && typeof citation === "object" ? citation.via : null;
    if (!via || typeof via.tool !== "string") return docLabel;
    const libraryName = typeof citation.libraryName === "string" && citation.libraryName ? citation.libraryName : "Library";
    if (via.tool === "search_library") {
        const query = typeof via.query === "string" ? via.query.trim() : "";
        return query ? `${libraryName} · searched "${query}"` : `${libraryName} · searched the library`;
    }
    if (via.tool === "read_article") return `${libraryName} · article read`;
    return docLabel;
}

function citationChipLabel(citation) {
    if (isOnlineCitation(citation)) return onlineCitationLabel(citation);
    const docLabel = `Docs #${citation?.docId}`;
    const title = citation?.title ? String(citation.title).trim() : "";
    return title ? `${title} · ${docLabel}` : docLabel;
}

// The external-link mark on an online chip: the source opens NCBI, not an
// in-app article. Decorative - the label already names the source.
function externalLinkIcon() {
    return s.jsxs("svg", {
        className: "mm-ai-citation-external w-2.5 h-2.5 flex-shrink-0",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        "aria-hidden": "true",
        children: [
            s.jsx("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M14 4h6v6" }),
            s.jsx("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M20 4 10 14" }),
            s.jsx("path", { strokeLinecap: "round", strokeLinejoin: "round", d: "M19 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h6" })
        ]
    });
}

// One chip list for the chat thread and any AI explanation card. Without an
// onOpenCitation handler the chips stay visible but disabled: the source is
// still named, and nothing pretends to be clickable.
export function CitationChips({ citations, onOpenCitation }) {
    if (!Array.isArray(citations) || citations.length === 0) return null;
    return s.jsxs("div", {
        className: "mm-ai-citations mt-1.5",
        children: [
            s.jsx("div", {
                className: "text-[10px] font-semibold uppercase tracking-wide",
                style: { color: "var(--mm-exp-muted)" },
                children: "Sources"
            }),
            s.jsx("div", {
                className: "mt-1 flex flex-wrap gap-1",
                children: citations.map((citation, index) => {
                    const online = isOnlineCitation(citation);
                    return s.jsx("button", {
                        type: "button",
                        className: "rounded-full border px-1.5 py-0.5 text-[10px] leading-snug",
                        title: citationChipTitle(citation),
                        disabled: !onOpenCitation,
                        onClick: onOpenCitation ? () => onOpenCitation(citation) : void 0,
                        style: {
                            color: "var(--mm-exp-muted)",
                            borderColor: "var(--mm-exp-border)",
                            background: "var(--mm-exp-surface)",
                            cursor: onOpenCitation ? "pointer" : "default"
                        },
                        children: online
                            ? s.jsxs("span", {
                                className: "inline-flex items-center gap-1",
                                children: [ citationChipLabel(citation), externalLinkIcon() ]
                            })
                            : citationChipLabel(citation)
                    }, online ? `online-${citation?.docId || index}` : citation?.docId || `citation-${index}`);
                })
            })
        ]
    });
}

// ---- figures -------------------------------------------------------------

// A figure is display metadata the AI read through read_figure - never image
// bytes. A caption is one bounded line of text; the source decides how the
// figure may be shown.
export const FIGURE_CAPTION_MAX = 200;

export function figureCaptionText(figure) {
    const text = String(figure?.caption ?? figure?.alt ?? "").replace(/\s+/g, " ").trim();
    if (text.length <= FIGURE_CAPTION_MAX) return text;
    return `${text.slice(0, FIGURE_CAPTION_MAX - 1).trimEnd()}…`;
}

// image    - a local path or a data: image, safe to render inline;
// remote   - http(s): a link only, never an <img> and never a fetch;
// fallback - empty/unknown source, or a local image that failed to load.
export function figureDisplayKind(src, failed = false) {
    const value = String(src ?? "").trim();
    if (!value) return "fallback";
    if (/^https?:\/\//i.test(value)) return "remote";
    if (/^data:/i.test(value)) return /^data:image\//i.test(value) && !failed ? "image" : "fallback";
    if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(value)) return "fallback";
    return failed ? "fallback" : "image";
}

function figureLabel(figure) {
    const figureId = String(figure?.figureId ?? "");
    const docId = figure?.docId === undefined || figure?.docId === null ? "" : String(figure.docId);
    if (!docId) return figureId;
    return figureId ? `Docs #${docId} · ${figureId}` : `Docs #${docId}`;
}

// One figure card. The image branch is the only one that renders an <img>, and
// its onError flips to the caption + "Open article" fallback. The remote branch
// is a plain link: the URL is shown, never loaded by this component.
function AiFigureCard({ figure, onOpenFigure }) {
    const [imageFailed, setImageFailed] = React.useState(false);
    const src = String(figure?.src ?? "").trim();
    const kind = figureDisplayKind(src, imageFailed);
    const caption = figureCaptionText(figure);
    const label = figureLabel(figure);
    const alt = String(figure?.alt ?? "").trim() || caption || label;
    const canOpen = typeof onOpenFigure === "function";
    const open = () => {
        if (canOpen) onOpenFigure(figure);
    };
    const muted = { color: "var(--mm-exp-muted)" };

    return s.jsxs("div", {
        className: "mm-ai-figure min-w-0 rounded-lg border p-1.5",
        style: {
            borderColor: "var(--mm-exp-border)",
            background: "var(--mm-exp-surface)",
            maxWidth: "260px"
        },
        children: [
            kind === "image" && s.jsx("button", {
                type: "button",
                className: "block w-full",
                onClick: open,
                disabled: !canOpen,
                title: caption || label,
                style: {
                    background: "none",
                    border: 0,
                    padding: 0,
                    cursor: canOpen ? "pointer" : "default"
                },
                children: s.jsx("img", {
                    src: src,
                    alt: alt,
                    loading: "lazy",
                    onError: () => setImageFailed(true),
                    style: {
                        display: "block",
                        maxWidth: "100%",
                        maxHeight: "160px",
                        objectFit: "contain",
                        margin: "0 auto"
                    }
                })
            }),
            s.jsx("div", {
                className: "mt-1 text-[10px] font-semibold uppercase tracking-wide truncate",
                style: muted,
                title: label,
                children: label
            }),
            kind === "remote"
                ? s.jsx("a", {
                    href: src,
                    target: "_blank",
                    rel: "noopener noreferrer",
                    className: "mt-0.5 block text-[11px] leading-snug break-words underline",
                    style: { color: "var(--content-link, var(--mm-exp-accent))" },
                    title: src,
                    children: caption || src
                })
                : caption && s.jsx("p", {
                    className: "mt-0.5 text-[11px] leading-snug break-words",
                    style: muted,
                    children: caption
                }),
            kind !== "image" && s.jsx("button", {
                type: "button",
                onClick: open,
                disabled: !canOpen,
                className: "mt-1 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold transition-colors",
                style: {
                    color: "var(--mm-exp-muted)",
                    borderColor: "var(--mm-exp-border)"
                },
                children: "Open article"
            })
        ]
    });
}

// The compact strip under an assistant answer or an AI explanation. Nothing
// renders without figures, one card per doc id + figure id.
export function AiFigureStrip({ figures, onOpenFigure }) {
    const seen = new Set();
    const list = [];
    for (const figure of Array.isArray(figures) ? figures : []) {
        if (!figure || typeof figure !== "object") continue;
        const key = `${figure.docId ?? ""}:${figure.figureId ?? ""}`;
        if (seen.has(key)) continue;
        seen.add(key);
        list.push(figure);
    }
    if (list.length === 0) return null;
    return s.jsxs("div", {
        className: "mm-ai-figures mt-1.5",
        children: [
            s.jsx("div", {
                className: "text-[10px] font-semibold uppercase tracking-wide",
                style: { color: "var(--mm-exp-muted)" },
                children: "Figures"
            }),
            s.jsx("div", {
                className: "mt-1 flex flex-wrap gap-1.5",
                children: list.map((figure, index) => s.jsx(AiFigureCard, {
                    figure: figure,
                    onOpenFigure: onOpenFigure
                }, `${figure.docId ?? ""}:${figure.figureId ?? index}`))
            })
        ]
    });
}

// ---- status line ---------------------------------------------------------

// The tone palette is tokens only. `data-tone` is the contract the CSS keys
// on; this map exists so a legacy caller that reads the inline colour still
// gets the same token instead of a hardcoded hex. Success and error are the
// theme's semantic hues pulled toward the surface foreground: the raw hue is
// unreadable on a page palette that does not belong to the same theme family
// (a bright --correct on a light page colour), while the mix keeps the hue and
// the contrast.
const STATUS_TONES = {
    neutral: "var(--mm-exp-muted)",
    success: "var(--mm-exp-tone-success, var(--mm-exp-fg))",
    error: "var(--mm-exp-tone-error, var(--mm-exp-fg))"
};

function statusTone(activity) {
    const tone = activity && activity.tone;
    return tone === "success" || tone === "error" ? tone : "neutral";
}

const STATUS_TOOL_MAX_CHARS = 40;

// The tool tag shown beside the label: the tool identifier, flattened to one
// line and bounded. It is metadata - the label text is the announced content.
function statusToolTag(activity) {
    const value = activity && activity.tool;
    if (typeof value !== "string") return "";
    return value
        .replace(/[\u0000-\u001F\u007F-\u009F]/g, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, STATUS_TOOL_MAX_CHARS);
}

function activitySpinner(tone) {
    return s.jsx("span", {
        className: "w-3 h-3 rounded-full border-2 animate-spin flex-shrink-0",
        "aria-hidden": "true",
        style: {
            borderColor: "var(--mm-exp-border)",
            borderTopColor: tone
        }
    });
}

// One polite live region per AI surface. It stays mounted while idle so the
// label changes in place and a screen reader announces tool progress without
// a remount. `activity` is the { label, tone, running, detail } shape the tool
// event describer returns; a spinner means the work is running, not merely
// that some activity object exists. Without an activity the loading state
// falls back to a plain label, also with a spinner.
export function AiStatusLine({
    activity,
    isLoading,
    fallbackLabel = "Thinking...",
    source = "chat",
    compact = false,
    className
}) {
    const label = activity && typeof activity.label === "string" ? activity.label : "";
    const tone = statusTone(activity);
    const toolTag = statusToolTag(activity);
    const running = Boolean(activity && activity.running);
    const text = label || (isLoading ? fallbackLabel : "");
    const showSpinner = running || (isLoading && !label);
    const classes = [ "mm-ai-status-line", compact ? "mm-ai-status-line--compact" : "", className ]
        .filter(Boolean)
        .join(" ");
    return s.jsxs("div", {
        role: "status",
        "aria-live": "polite",
        "aria-atomic": "true",
        className: classes,
        "data-tone": tone,
        "data-source": source,
        style: { color: STATUS_TONES[tone] },
        children: [
            showSpinner && activitySpinner(STATUS_TONES[tone]),
            toolTag && s.jsx("span", {
                className: "mm-ai-status-tool",
                "aria-hidden": "true",
                style: {
                    fontSize: "10px",
                    fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
                    color: "var(--mm-exp-muted)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    maxWidth: `${STATUS_TOOL_MAX_CHARS}ch`,
                    flexShrink: 0
                },
                children: toolTag
            }),
            text && s.jsx("div", {
                className: "mm-ai-status-label",
                title: text,
                children: text
            })
        ]
    });
}

// Backward-compatible facade for callers that predate AiStatusLine (the
// question-bank tab and the reader pane pass only `activity`). It keeps the
// legacy contract: nothing when idle, a spinner for any activity, and the
// legacy tone colour. New surfaces render AiStatusLine directly.
export function ToolActivityLine({ activity }) {
    const label = activity && typeof activity.label === "string" ? activity.label : "";
    if (!label) return null;
    const running = activity.running !== undefined ? Boolean(activity.running) : true;
    return AiStatusLine({ activity: { ...activity, running }, isLoading: false });
}

// ---- diagnostics ---------------------------------------------------------

// The toggle is an icon: a small control in the actions bar, never a block of
// text competing with the thread. The accessible name is explicit because an
// svg-only summary would otherwise be unnamed.
function aiDiagnosticsIcon() {
    return s.jsxs("svg", {
        className: "mm-ai-diagnostics-icon",
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.8,
        "aria-hidden": "true",
        children: [
            s.jsx("path", { strokeLinecap: "round", d: "M4 6h16M4 12h16M4 18h16" }),
            s.jsx("circle", { cx: "9", cy: "6", r: "2", fill: "var(--mm-exp-surface)" }),
            s.jsx("circle", { cx: "15", cy: "12", r: "2", fill: "var(--mm-exp-surface)" }),
            s.jsx("circle", { cx: "8", cy: "18", r: "2", fill: "var(--mm-exp-surface)" })
        ]
    });
}

function errorTextOf(error) {
    if (!error) return "";
    if (typeof error === "string") return error;
    if (error instanceof Error) return error.message;
    return String(error);
}

// A compact, read-only snapshot. `groups` is
// [{ title, rows: [[label, value], ...] }]; every value is stringified and
// wraps, because a diagnostics value (an error, a title) is the content that
// must never be cut off. The panel is positioned by CSS under the actions bar;
// this component owns no placement, storage or AI access.
export function AiDiagnostics({
    groups,
    summary,
    busy = false,
    error = null,
    defaultOpen = false,
    className
}) {
    const list = Array.isArray(groups) ? groups.filter(group => group && Array.isArray(group.rows)) : [];
    const summaryText = typeof summary === "string" ? summary.trim() : "";
    const errorText = errorTextOf(error).trim();
    return s.jsxs("details", {
        className: [ "mm-ai-diagnostics", className ].filter(Boolean).join(" "),
        open: defaultOpen || undefined,
        children: [
            s.jsxs("summary", {
                className: "mm-ai-diagnostics-summary",
                "aria-label": "AI diagnostics",
                title: "AI diagnostics",
                children: [
                    aiDiagnosticsIcon(),
                    busy && activitySpinner("var(--mm-exp-muted)"),
                    summaryText && s.jsx("span", {
                        className: "mm-ai-diagnostics-summary-text",
                        children: summaryText
                    }),
                    errorText && s.jsx("span", {
                        className: "mm-ai-diagnostics-dot",
                        "aria-hidden": "true",
                        title: errorText
                    })
                ]
            }),
            s.jsx("div", {
                className: "mm-ai-diagnostics-panel",
                role: "group",
                "aria-label": "AI diagnostics details",
                children: list.map((group, groupIndex) => s.jsxs("section", {
                    className: "mm-ai-diagnostics-group",
                    children: [
                        s.jsx("h4", {
                            className: "mm-ai-diagnostics-group-title",
                            children: typeof group.title === "string" ? group.title : ""
                        }),
                        s.jsx("dl", {
                            className: "mm-ai-diagnostics-grid",
                            children: group.rows.flatMap((row, rowIndex) => {
                                const label = Array.isArray(row) ? row[0] : row;
                                const value = Array.isArray(row) ? row[1] : "";
                                const text = value === null || value === undefined || value === ""
                                    ? "none"
                                    : String(value);
                                return [
                                    s.jsx("dt", {
                                        className: "mm-ai-diagnostics-term",
                                        children: String(label ?? "")
                                    }, `dt-${groupIndex}-${rowIndex}`),
                                    s.jsx("dd", {
                                        className: "mm-ai-diagnostics-value",
                                        children: text
                                    }, `dd-${groupIndex}-${rowIndex}`)
                                ];
                            })
                        })
                    ]
                }, `group-${groupIndex}`))
            })
        ]
    });
}

// ---- quote verification --------------------------------------------------

// The same compact reference limits the question-bank model uses.
const QUOTE_LINE_MAX = 80;
const QUOTE_TITLE_MAX = 120;
const QUOTE_LINE_LIMIT = 2;

function oneLineQuote(value) {
    return String(value ?? "").replace(/\s+/g, " ").trim();
}

function truncateQuoteLine(value, max = QUOTE_LINE_MAX) {
    const flat = oneLineQuote(value);
    if (flat.length <= max) return flat;
    return `${flat.slice(0, Math.max(0, max - 3)).trimEnd()}...`;
}

// A blockquote span starts at its ">" marker, so it is never an inline quote.
function isBlockquoteQuote(text) {
    return /^\s*>/.test(String(text ?? ""));
}

function blockquoteQuoteText(text) {
    return oneLineQuote(String(text ?? "").replace(/^\s*>\s?/gm, ""));
}

// The words to show in a reference line, without the surrounding quote marks.
function quoteLineText(segment) {
    if (isBlockquoteQuote(segment?.text)) return blockquoteQuoteText(segment.text);
    return oneLineQuote(String(segment?.text ?? "").replace(/^["“]/, "").replace(/["”]$/, ""));
}

// Build the render model for one AI answer: `marks` holds the verified inline
// quotes as {start,end,docId,title} spans over the untouched answer text and
// `lines` holds the compact references under it. Nothing is ever injected into
// the model's text. Without a source provider the message renders unchanged
// (null). An answer that cited nothing and produced no quote line still lists
// the documents it consulted.
export function buildMessageQuoteAnnotation(message, quoteSources, retrievedDocs) {
    if (typeof quoteSources !== "function" || !message || message.role !== "assistant") return null;
    const content = typeof message.content === "string" ? message.content : "";
    if (!content) return null;
    const citationDocIds = Array.isArray(message.citations)
        ? message.citations.map(citation => citation?.docId).filter(Boolean)
        : [];
    const sources = quoteSources(citationDocIds);
    const sourceList = (Array.isArray(sources) ? sources : []).filter(source => source && typeof source === "object");

    // The annotator runs even with no sources so an answer is never rewritten:
    // with no sources every quote stays unverified, so no line is added.
    const annotation = annotateLibraryQuotes(content, sourceList);

    const marks = [];
    const lines = [];
    let quotedLines = 0;
    let offset = 0;
    for (const segment of annotation.segments) {
        const start = offset;
        offset += segment.text.length;
        if (segment.type !== "quote") continue;
        const blockquote = isBlockquoteQuote(segment.text);
        // A mark must sit on one rendered line: a quote that spans lines is
        // listed instead of marked.
        if (segment.verified && !blockquote && !segment.text.includes("\n")) {
            marks.push({
                start: start,
                end: offset,
                docId: oneLineQuote(segment.docId),
                title: oneLineQuote(segment.title)
            });
            continue;
        }
        if (segment.verified && quotedLines < QUOTE_LINE_LIMIT) {
            quotedLines += 1;
            const title = truncateQuoteLine(segment.title, QUOTE_TITLE_MAX) || "Library";
            const docId = oneLineQuote(segment.docId);
            const suffix = docId ? ` (Docs #${docId})` : "";
            lines.push(`Quoted from library: "${truncateQuoteLine(quoteLineText(segment))}" - ${title}${suffix}`);
        }
    }
    let unverifiedLines = 0;
    if (sourceList.length > 0) for (const entry of annotation.unmatched) {
        if (unverifiedLines >= QUOTE_LINE_LIMIT) break;
        unverifiedLines += 1;
        lines.push(`Unverified quote: "${truncateQuoteLine(entry.quote)}"`);
    }
    if (citationDocIds.length === 0 && lines.length === 0) {
        lines.push(...buildConsultedLines(retrievedDocs));
    }
    return { marks, lines };
}

// The compact reference lines under an answer. Nothing renders when empty.
export function QuoteReferenceLines({ lines }) {
    if (!Array.isArray(lines) || lines.length === 0) return null;
    return s.jsx("div", {
        className: "mm-ai-quote-lines",
        children: lines.map((line, index) => s.jsx("p", {
            className: "mm-ai-quote-line",
            children: line
        }, index))
    });
}

// ---- message list --------------------------------------------------------

function aiSparkleIcon(className) {
    return s.jsxs("svg", {
        className: className,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.8,
        "aria-hidden": "true",
        style: { color: "var(--mm-exp-accent)" },
        children: [
            s.jsx("path", {
                strokeLinecap: "round",
                strokeLinejoin: "round",
                d: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"
            }),
            s.jsx("path", {
                strokeLinecap: "round",
                d: "M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"
            })
        ]
    });
}

// Stable row identity: the stored message id when there is one, otherwise a
// role+index fallback, so a row can always be found again for scrolling.
function messageRowId(message, index) {
    const id = message?.id;
    if (id !== undefined && id !== null && String(id) !== "") return String(id);
    return `${message?.role || "message"}-${index}`;
}

function userMessageBubble(message, index, rowRef) {
    const rowId = messageRowId(message, index);
    const timestamp = Number.isFinite(Number(message?.timestamp))
        ? new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : "";
    return s.jsx("div", {
        "data-message-id": rowId,
        ref: rowRef,
        className: "flex justify-end",
        children: s.jsxs("div", {
            className: "max-w-[85%] min-w-0 break-words",
            children: [
                s.jsx("div", {
                    className: "px-3 py-2 rounded-2xl rounded-br-md text-[13px] leading-relaxed whitespace-pre-wrap break-words",
                    style: {
                        background: "var(--mm-exp-accent)",
                        // The accent fill's own ink, never --primary-foreground:
                        // a page colour re-points that to the page background,
                        // which can land on the same near-white as a light accent.
                        color: "var(--mm-exp-accent-ink, var(--mm-accent-ink, #fff))"
                    },
                    children: message?.content
                }),
                timestamp && s.jsx("p", {
                    className: "text-[10px] mt-1 text-right pr-1",
                    style: { color: "var(--mm-exp-muted)" },
                    children: timestamp
                })
            ]
        })
    }, rowId);
}

function assistantMessageBubble(message, index, onOpenCitation, rowRef, quoteSources, retrievedDocs) {
    const rowId = messageRowId(message, index);
    const quote = buildMessageQuoteAnnotation(message, quoteSources, retrievedDocs);
    return s.jsxs("div", {
        "data-message-id": rowId,
        ref: rowRef,
        className: "mm-ai-msg w-full max-w-none min-w-0 break-words",
        children: [
            s.jsxs("div", {
                className: "flex items-center gap-1.5 mb-1",
                children: [
                    aiSparkleIcon("w-3 h-3"),
                    s.jsx("span", {
                        className: "text-[10px] font-semibold uppercase tracking-wide",
                        style: { color: "var(--mm-exp-muted)" },
                        children: "AI-generated"
                    })
                ]
            }),
            s.jsxs("div", {
                className: "mm-ai-assistant-message",
                style: { color: "var(--mm-exp-fg)" },
                children: [
                    s.jsx("div", {
                        className: "mm-ai-markdown",
                        // The marks are spans over the untouched text, so the
                        // renderer only draws what was verified.
                        children: RenderAIMessageMarkdown(message?.content, quote && quote.marks.length > 0 ? { quoteMarks: quote.marks } : undefined)
                    }),
                    s.jsx(QuoteReferenceLines, {
                        lines: quote?.lines
                    }),
                    s.jsx(CitationChips, {
                        citations: message?.citations,
                        onOpenCitation: onOpenCitation
                    }),
                    s.jsx(AiFigureStrip, {
                        figures: message?.figures,
                        onOpenFigure: onOpenCitation
                    })
                ]
            })
        ]
    }, rowId);
}

// ---- scroll follow -------------------------------------------------------

// A reader within this many pixels of the bottom is still "following" a
// streaming answer; further away they are reading and must not be moved.
export const CHAT_NEAR_BOTTOM_PX = 80;

// Distance in pixels between the bottom of the viewport and the bottom of the
// content. Infinity when the element cannot report geometry.
export function distanceFromBottom(element) {
    if (!element) return Infinity;
    const scrollHeight = Number(element.scrollHeight);
    const scrollTop = Number(element.scrollTop);
    const clientHeight = Number(element.clientHeight);
    if (![ scrollHeight, scrollTop, clientHeight ].every(Number.isFinite)) return Infinity;
    return scrollHeight - scrollTop - clientHeight;
}

export function isNearBottom(element, threshold = CHAT_NEAR_BOTTOM_PX) {
    return distanceFromBottom(element) < threshold;
}

// Smooth by default, instant when the user asked for reduced motion. A missing
// or throwing matchMedia (older webviews, tests) falls back to smooth.
export function resolveScrollBehavior(matchMediaFn) {
    try {
        if (typeof matchMediaFn === "function" && matchMediaFn("(prefers-reduced-motion: reduce)")?.matches) return "auto";
    } catch {
        // Never let a media-query failure block the scroll.
    }
    return "smooth";
}

function currentMatchMedia() {
    return typeof globalThis !== "undefined" && typeof globalThis.matchMedia === "function"
        ? globalThis.matchMedia.bind(globalThis)
        : null;
}

// Both helpers only move the viewport: focus stays where it is, so the
// composer keeps the caret while the thread follows.
function scrollThreadToBottom(container, behavior) {
    if (!container) return;
    const top = Number(container.scrollHeight) || 0;
    if (typeof container.scrollTo === "function") container.scrollTo({ top, behavior });
    else container.scrollTop = top;
}

function scrollRowIntoView(container, row, block, behavior) {
    if (row && typeof row.scrollIntoView === "function") {
        row.scrollIntoView({ block, inline: "nearest", behavior });
        return;
    }
    scrollThreadToBottom(container, behavior);
}

// The thread. `emptyState` is rendered only when there is nothing else to
// show, so the caller can pass its prompt chips unconditionally.
// `quoteSources` is optional: (docIds) => sources for quote verification, and
// `retrievedDocs` feeds the consulted-reference fallback. Without the provider
// every message renders exactly as stored.
export function AiMessageList({ messages, isLoading, error, onRetry, onOpenCitation, emptyState, quoteSources = null, retrievedDocs = [] }) {
    const list = Array.isArray(messages) ? messages : [];
    const errorText = error
        ? typeof error === "string"
            ? error
            : error.message || String(error)
        : "";
    const showEmpty = list.length === 0 && !isLoading && !errorText;

    const scrollRef = React.useRef(null);
    const rowRefs = React.useRef(null);
    if (rowRefs.current === null) rowRefs.current = new Map();
    const previousRef = React.useRef({ count: 0, lastId: null, lastContentLength: 0 });

    const lastMessage = list.length > 0 ? list[list.length - 1] : null;
    const lastId = lastMessage ? messageRowId(lastMessage, list.length - 1) : null;
    const lastContentLength = typeof lastMessage?.content === "string" ? lastMessage.content.length : 0;

    const setRowRef = id => node => {
        const rows = rowRefs.current;
        if (!rows) return;
        if (node) rows.set(id, node);
        else rows.delete(id);
    };

    React.useEffect(() => {
        const previous = previousRef.current;
        const countGrew = list.length > previous.count;
        // Same row, longer text: the answer is streaming.
        const contentGrew = !countGrew
            && list.length > 0
            && list.length === previous.count
            && lastId === previous.lastId
            && lastContentLength > previous.lastContentLength;
        previousRef.current = { count: list.length, lastId, lastContentLength };

        const container = scrollRef.current;
        // A hidden panel has no viewport; scrolling now would jump the thread
        // when it is opened later.
        if (!container || container.clientHeight === 0) return;
        if (!countGrew && !contentGrew) return;

        const behavior = resolveScrollBehavior(currentMatchMedia());
        const row = lastId && rowRefs.current ? rowRefs.current.get(lastId) : null;

        if (countGrew) {
            // A new answer is brought to its start; a new question jumps to the
            // bottom, where its answer will appear.
            const newestIsAssistant = lastMessage?.role === "assistant" && lastMessage?.kind !== "ai-explanation";
            if (newestIsAssistant) scrollRowIntoView(container, row, "start", behavior);
            else scrollThreadToBottom(container, behavior);
            return;
        }

        // Streaming growth follows only a reader who is already at the bottom.
        if (lastMessage?.role === "assistant" && isNearBottom(container)) {
            scrollRowIntoView(container, row, "end", behavior);
        }
    }, [ list.length, lastId, lastContentLength ]);

    return s.jsxs("div", {
        ref: scrollRef,
        className: "mm-ai-thread mm-ai-message-list min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain",
        // The thread never scrolls sideways: only a table or a code block
        // inside a message may, through its own wrapper.
        style: { overflowX: "hidden" },
        role: "log",
        "aria-label": "AI conversation",
        "aria-busy": !!isLoading,
        children: [
            showEmpty && emptyState
                ? emptyState
                : list.map((message, index) => {
                    if (message?.role === "user") return userMessageBubble(message, index, setRowRef(messageRowId(message, index)));
                    if (message?.kind === "ai-explanation") return null;
                    return assistantMessageBubble(message, index, onOpenCitation, setRowRef(messageRowId(message, index)), quoteSources, retrievedDocs);
                }),
            isLoading && s.jsxs("div", {
                className: "mm-ai-loading flex items-center gap-2 text-xs",
                style: { color: "var(--mm-exp-muted)" },
                children: [
                    activitySpinner("var(--mm-exp-muted)"),
                    s.jsx("span", { children: "Thinking..." })
                ]
            }),
            error && s.jsxs("div", {
                className: "mm-ai-error rounded-xl border px-3 py-2 text-xs",
                role: "alert",
                style: {
                    color: "var(--mm-exp-tone-error, var(--incorrect))",
                    background: "color-mix(in srgb, var(--incorrect) 10%, transparent)",
                    borderColor: "color-mix(in srgb, var(--incorrect) 35%, transparent)"
                },
                children: [
                    s.jsx("p", { children: errorText }),
                    typeof onRetry === "function" && s.jsx("button", {
                        type: "button",
                        onClick: onRetry,
                        className: "mt-1 font-semibold underline",
                        children: "Retry"
                    })
                ]
            })
        ]
    });
}

// ---- composer ------------------------------------------------------------

// Controlled composer. Enter sends, Shift+Enter inserts a newline, and while a
// response is running the send button becomes a Stop button. The textarea
// grows with its content up to 96px.
export function AiComposer({ value, onChange, onSend, onStop, isLoading, disabled, placeholder }) {
    const text = typeof value === "string" ? value : "";
    const canSend = text.trim().length > 0 && !isLoading && !disabled;
    const inputRef = React.useRef(null);
    // The textarea grows from onInput, but a controlled clear (send) never
    // fires it: reset the inline height when the value comes back empty.
    React.useEffect(() => {
        if (text.length > 0) return;
        const element = inputRef.current;
        if (element && element.style) element.style.height = "auto";
    }, [ text ]);
    const send = () => {
        if (canSend && typeof onSend === "function") onSend();
    };
    // outline-none hides the focus ring; this restores a token-based one. The
    // ring is the pane foreground: the accent is only 2.7:1 on the light
    // surface, and a focus indicator needs its own 3:1.
    const handleFocus = event => {
        const element = event?.target;
        if (!element || !element.style) return;
        element.style.outline = "2px solid var(--mm-exp-fg, currentColor)";
        element.style.outlineOffset = "-1px";
    };
    const handleBlur = event => {
        const element = event?.target;
        if (!element || !element.style) return;
        element.style.outline = "";
        element.style.outlineOffset = "";
    };
    const handleKeyDown = event => {
        if (event.key !== "Enter" || event.shiftKey) return;
        // An IME (Japanese, Chinese, Korean, …) uses Enter to commit the
        // composition: that Enter must neither send nor be prevented.
        if (event.nativeEvent?.isComposing || event.keyCode === 229) return;
        if (!canSend) return;
        event.preventDefault();
        send();
    };
    const label = placeholder || "Ask a question...";

    return s.jsxs("div", {
        className: "mm-ai-composer flex flex-col gap-1 py-1.5 flex-shrink-0",
        style: {
            // The strip inherits the pane background; the field below is the
            // one elevated surface, so the composer never paints an
            // app-background band against the page.
            paddingInline: "var(--mm-exp-pad)",
            paddingBottom: "calc(0.375rem + env(safe-area-inset-bottom, 0px))"
        },
        children: [
            s.jsxs("div", {
                className: "mm-ai-composer-row flex flex-wrap items-end gap-2 min-w-0",
                children: [
                    s.jsxs("div", {
                        className: "mm-ai-composer-field relative flex flex-1 items-center min-w-[120px] rounded-lg border",
                        style: {
                            minHeight: "38px",
                            borderColor: "color-mix(in srgb, var(--mm-exp-border) 55%, var(--mm-exp-fg) 45%)",
                            backgroundColor: "var(--mm-exp-surface)"
                        },
                        children: [
                            s.jsx("textarea", {
                                ref: inputRef,
                                value: text,
                                onChange: event => {
                                    if (typeof onChange === "function") onChange(event.target.value);
                                },
                                onKeyDown: handleKeyDown,
                                onFocus: handleFocus,
                                onBlur: handleBlur,
                                placeholder: label,
                                "aria-label": label,
                                rows: 1,
                                className: "mm-ai-composer-input flex-1 resize-none rounded-lg border px-2.5 py-1.5 text-[13px] outline-none transition-colors",
                                style: {
                                    maxHeight: "96px",
                                    minWidth: "120px",
                                    // The field owns the border and the surface;
                                    // the textarea is edge-to-edge and clears the
                                    // in-field send/stop button.
                                    paddingBlock: 0,
                                    paddingRight: "40px",
                                    overflowX: "hidden",
                                    whiteSpace: "pre-wrap",
                                    overflowWrap: "anywhere",
                                    borderWidth: 0,
                                    backgroundColor: "transparent",
                                    color: "var(--mm-exp-fg)"
                                },
                                onInput: event => {
                                    const element = event.target;
                                    element.style.height = "0";
                                    element.style.height = `${Math.min(element.scrollHeight, 96)}px`;
                                },
                                disabled: !!disabled
                            }),
                            isLoading
                                ? s.jsx("button", {
                                    type: "button",
                                    onClick: onStop,
                                    disabled: typeof onStop !== "function",
                                    className: "mm-ai-composer-action absolute flex items-center justify-center w-7 h-7 rounded-lg transition-all duration-200 flex-shrink-0",
                                    style: {
                                        right: "4px",
                                        top: "50%",
                                        transform: "translateY(-50%)",
                                        width: "32px",
                                        height: "32px",
                                        background: "var(--mm-exp-accent)",
                                        color: "var(--mm-exp-accent-ink, var(--mm-accent-ink, #fff))",
                                        cursor: typeof onStop === "function" ? "pointer" : "default",
                                        opacity: typeof onStop === "function" ? 1 : 0.5
                                    },
                                    title: "Stop response",
                                    "aria-label": "Stop response",
                                    children: s.jsx("svg", {
                                        className: "w-3.5 h-3.5",
                                        viewBox: "0 0 24 24",
                                        fill: "currentColor",
                                        "aria-hidden": "true",
                                        children: s.jsx("rect", { x: "6", y: "6", width: "12", height: "12", rx: "1.5" })
                                    })
                                })
                                : s.jsx("button", {
                                    type: "button",
                                    onClick: send,
                                    disabled: !canSend,
                                    className: "mm-ai-composer-action absolute flex items-center justify-center w-7 h-7 rounded-lg transition-all duration-200 flex-shrink-0",
                                    style: {
                                        right: "4px",
                                        top: "50%",
                                        transform: "translateY(-50%)",
                                        width: "32px",
                                        height: "32px",
                                        background: canSend ? "var(--mm-exp-accent)" : "color-mix(in srgb, var(--mm-exp-fg) 10%, var(--mm-exp-surface))",
                                        color: canSend ? "var(--mm-exp-accent-ink, var(--mm-accent-ink, #fff))" : "var(--mm-exp-muted)",
                                        cursor: canSend ? "pointer" : "default"
                                    },
                                    title: "Send message",
                                    "aria-label": "Send message",
                                    children: s.jsx("svg", {
                                        className: "w-4 h-4",
                                        fill: "none",
                                        viewBox: "0 0 24 24",
                                        stroke: "currentColor",
                                        strokeWidth: 2,
                                        "aria-hidden": "true",
                                        children: s.jsx("path", {
                                            strokeLinecap: "round",
                                            strokeLinejoin: "round",
                                            d: "M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5"
                                        })
                                    })
                                })
                        ]
                    })
                ]
            })
        ]
    });
}
