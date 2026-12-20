// ai-chat-ui.js - presentational AI chat pieces shared by the question-bank AI
// tab and the reader AI pane.
//
// Every component is a pure function of its props: no storage, no network, no
// library access and no hooks. The caller owns the chat state (ai-chat-session)
// and the domain wiring. Styling reuses the existing mm-ai-* class contract and
// the --mm-exp-* explanation tokens, so no new CSS is required.
//
// Vendor aliases match qbank.js: s = jsx runtime.

import { b as s } from "./vendor.js";
import { RenderAIMessageMarkdown } from "./ai-markdown.js";

// ---- citations -----------------------------------------------------------

// A citation chip names the document and, when retrieval recorded it, where
// it came from: the library plus the search query or the article read. The
// provenance is UI metadata only - it is never persisted with the chat.
function citationChipTitle(citation) {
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
    const docLabel = `Docs #${citation?.docId}`;
    const title = citation?.title ? String(citation.title).trim() : "";
    return title ? `${title} · ${docLabel}` : docLabel;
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
                children: citations.map((citation, index) => s.jsx("button", {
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
                    children: citationChipLabel(citation)
                }, citation?.docId || `citation-${index}`))
            })
        ]
    });
}

// ---- activity line -------------------------------------------------------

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

// A persistent polite live region: the label changes in place, so screen
// readers announce tool progress without a remount. `activity` is the
// { label, tone } shape describeToolEvent returns.
export function ToolActivityLine({ activity }) {
    const label = activity && typeof activity.label === "string" ? activity.label : "";
    const tone = activity?.tone === "error"
        ? "var(--incorrect)"
        : activity?.tone === "success"
            ? "#22c55e"
            : "var(--mm-exp-muted)";
    return s.jsxs("div", {
        role: "status",
        "aria-live": "polite",
        "aria-atomic": "true",
        className: "mm-ai-tool-activity flex items-center gap-2 py-1 text-[10px] flex-shrink-0",
        style: { color: tone, minHeight: "18px" },
        children: [
            activity && activitySpinner(tone),
            label && s.jsx("div", { className: "truncate", children: label })
        ]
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

function userMessageBubble(message, index) {
    const timestamp = Number.isFinite(Number(message?.timestamp))
        ? new Date(message.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
        : "";
    return s.jsx("div", {
        className: "flex justify-end",
        children: s.jsxs("div", {
            className: "max-w-[85%] min-w-0 break-words",
            children: [
                s.jsx("div", {
                    className: "px-3 py-2 rounded-2xl rounded-br-md text-[13px] leading-relaxed whitespace-pre-wrap break-words",
                    style: {
                        background: "var(--mm-exp-accent)",
                        color: "var(--primary-foreground, #fff)"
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
    }, message?.id || `user-${index}`);
}

function assistantMessageBubble(message, index, onOpenCitation) {
    return s.jsxs("div", {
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
                        children: RenderAIMessageMarkdown(message?.content)
                    }),
                    s.jsx(CitationChips, {
                        citations: message?.citations,
                        onOpenCitation: onOpenCitation
                    })
                ]
            })
        ]
    }, message?.id || `ai-${index}`);
}

// The thread. `emptyState` is rendered only when there is nothing else to
// show, so the caller can pass its prompt chips unconditionally.
export function AiMessageList({ messages, isLoading, error, onRetry, onOpenCitation, emptyState }) {
    const list = Array.isArray(messages) ? messages : [];
    const errorText = error
        ? typeof error === "string"
            ? error
            : error.message || String(error)
        : "";
    const showEmpty = list.length === 0 && !isLoading && !errorText;
    return s.jsxs("div", {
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
                    if (message?.role === "user") return userMessageBubble(message, index);
                    if (message?.kind === "ai-explanation") return null;
                    return assistantMessageBubble(message, index, onOpenCitation);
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
                    color: "var(--incorrect)",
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
    const send = () => {
        if (canSend && typeof onSend === "function") onSend();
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
        className: "mm-ai-composer flex flex-col gap-1 py-1.5 border-t flex-shrink-0",
        style: {
            borderColor: "var(--mm-exp-border)",
            backgroundColor: "var(--mm-exp-surface)",
            paddingInline: "var(--mm-exp-pad)",
            paddingBottom: "calc(0.375rem + env(safe-area-inset-bottom, 0px))"
        },
        children: [
            s.jsxs("div", {
                className: "mm-ai-composer-row flex flex-wrap items-end gap-2 min-w-0",
                children: [
                    s.jsx("textarea", {
                        value: text,
                        onChange: event => {
                            if (typeof onChange === "function") onChange(event.target.value);
                        },
                        onKeyDown: handleKeyDown,
                        placeholder: label,
                        "aria-label": label,
                        rows: 1,
                        className: "mm-ai-composer-input flex-1 resize-none rounded-lg border px-2.5 py-1.5 text-[13px] outline-none transition-colors",
                        style: {
                            maxHeight: "96px",
                            minWidth: "120px",
                            borderColor: "var(--mm-exp-border)",
                            backgroundColor: "var(--mm-exp-surface)",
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
                            className: "flex items-center justify-center w-7 h-7 rounded-lg transition-all duration-200 flex-shrink-0",
                            style: {
                                background: "var(--mm-exp-accent)",
                                color: "var(--primary-foreground, #fff)",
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
                            className: "flex items-center justify-center w-7 h-7 rounded-lg transition-all duration-200 flex-shrink-0",
                            style: {
                                background: canSend ? "var(--mm-exp-accent)" : "var(--mm-exp-surface)",
                                color: canSend ? "var(--primary-foreground, #fff)" : "var(--mm-exp-muted)",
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
    });
}
