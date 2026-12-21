// reader-ai-pane.js - the reusable AI chat pane for the article reader.
//
// Presentational shell only: it owns the draft text and nothing else. The
// caller supplies the chat machine (ai-chat-session), the citation target and
// every domain action through props. It imports the vendor runtime and the
// shared chat UI - never qbank.js or DatabaseReaderAdapter.js, so either side
// of the reader/question-bank split can mount it.
//
// The AI disclaimer is deliberately absent: it lives in Settings -> AI.
//
// Vendor aliases match qbank.js: s = jsx runtime, i = React (hooks).

import { b as s, r as i } from "./vendor.js";
import { AiMessageList, AiComposer, ToolActivityLine } from "./ai-chat-ui.js";

// Grounding status the adapter resolves for this article's library:
//   off         - the user turned library grounding off (no caption)
//   pending     - registration has not settled; sending could ask for tools
//                 the library pool cannot serve yet, so the composer waits
//   ready       - the registered library matches; the next send declares tools
//   unavailable - registration failed; the chat still answers, without tools
const LIBRARY_STATUSES = new Set([ "off", "pending", "ready", "unavailable" ]);

export function ReaderAiPane({
    title = "AI",
    libraryName = "",
    libraryGrounding = false,
    libraryStatus = "off",
    independentReviewActive = false,
    messages = [],
    isLoading = false,
    error = null,
    toolActivity = null,
    diagnostics = null,
    isAIAvailable = false,
    suggestedQuestions = [],
    onSendMessage,
    onStop,
    onRetry,
    onClearChat,
    onClose,
    onOpenSettings,
    onOpenCitation,
    onPromptChip,
    onRetryLibrary,
    width
}) {
    const [draft, setDraft] = i.useState("");
    const prompts = Array.isArray(suggestedQuestions) ? suggestedQuestions : [];
    const resolvedWidth = typeof width === "number" ? `${width}px` : width;
    const resolvedLibraryName = typeof libraryName === "string" ? libraryName.trim() : "";
    const resolvedLibraryStatus = LIBRARY_STATUSES.has(libraryStatus) ? libraryStatus : "off";
    const libraryPending = resolvedLibraryStatus === "pending";
    const libraryUnavailable = resolvedLibraryStatus === "unavailable";

    const sendDraft = () => {
        const text = draft.trim();
        if (!text || isLoading || libraryPending || typeof onSendMessage !== "function") return;
        // Keep the draft when the send did not start (refused: busy, not
        // ready, unavailable). A started send returns a truthy request.
        const started = onSendMessage(text);
        if (started) setDraft("");
    };

    // A prompt chip is a shortcut for the caller's own prompt handler when it
    // has one (it may prefill instead of sending); otherwise it sends.
    const usePrompt = question => {
        if (libraryPending) return;
        if (typeof onPromptChip === "function") {
            onPromptChip(question);
            return;
        }
        if (typeof onSendMessage === "function") onSendMessage(question);
    };

    // Always honest about what the chip means: the library is named even when
    // grounding is off (it is then only a label, not a source).
    const libraryChipLabel = libraryGrounding
        ? `Grounded in ${resolvedLibraryName || "library"}`
        : resolvedLibraryName
            ? `Library: ${resolvedLibraryName}`
            : "";

    // A collapsible snapshot of what the chat actually received. It renders
    // only when the caller supplies it, and it is closed by default so it
    // never competes with the thread. Same muted small-text style as the
    // header chips; no disclaimer (that lives in Settings -> AI).
    const diag = diagnostics && typeof diagnostics === "object" ? diagnostics : null;
    const yesNo = value => value ? "yes" : "no";
    const diagnosticRows = diag ? [
        [ "Article", [ diag.articleId, diag.articleTitle ].filter(Boolean).join(" · ") || "(none)" ],
        [ "Section", diag.sectionLabel || "(none)" ],
        [ "Section chars", `${diag.sectionChars || 0} · source ${diag.sectionSource || "none"}` ],
        [ "Library", [ diag.libraryName, diag.libraryKey ].filter(Boolean).join(" · ") || "(none)" ],
        [ "DB id", diag.dbId || "(none)" ],
        [ "Registered", yesNo(diag.registered) ],
        [ "Library status", diag.libraryStatus || "(none)" ],
        [ "Library registration error", diag.libraryRegistrationError || "none" ],
        [ "Grounding", diag.grounding ? "on" : "off" ],
        [ "Independent review", diag.independentReview ? "on" : "off" ],
        [ "Tools declared", yesNo(diag.toolsDeclared) ],
        [ "Tool calls", String(diag.toolCalls || 0) ],
        [ "Docs retrieved", String(diag.docsRetrieved || 0) ],
        [ "Last AI error", diag.lastAiError || "none" ]
    ] : [];

    const emptyState = s.jsxs("div", {
        className: "mm-reader-ai-empty flex flex-col items-center justify-center px-3 py-6 text-center",
        children: [
            s.jsx("p", {
                className: "text-sm font-medium mb-1",
                style: { color: "var(--mm-exp-muted)" },
                children: "Ask about this article"
            }),
            prompts.length > 0 && s.jsx("div", {
                className: "flex flex-wrap justify-center gap-2 mt-2",
                children: prompts.map((question, index) => s.jsx("button", {
                    type: "button",
                    onClick: () => usePrompt(question),
                    disabled: !!isLoading || libraryPending,
                    className: "mm-ai-suggestion px-2.5 py-1.5 rounded-full text-[11px] leading-snug text-left border transition-colors disabled:opacity-50",
                    style: {
                        color: "var(--mm-exp-muted)",
                        borderColor: "var(--mm-exp-border)"
                    },
                    children: question
                }, index))
            })
        ]
    });

    return s.jsxs("aside", {
        id: "reader-ai-chat",
        role: "complementary",
        "aria-label": `${title} assistant`,
        className: "mm-reader-ai-pane flex flex-col min-h-0",
        style: {
            width: resolvedWidth,
            minWidth: 0,
            borderLeft: "1px solid var(--mm-exp-border)",
            background: "var(--mm-exp-surface)"
        },
        children: [
            s.jsxs("div", {
                className: "mm-reader-ai-header flex items-center gap-1.5 border-b px-2 py-1.5",
                style: {
                    borderColor: "var(--mm-exp-border)",
                    minHeight: "36px"
                },
                children: [
                    s.jsx("span", {
                        className: "text-[11px] font-semibold uppercase tracking-wide flex-shrink-0",
                        style: { color: "var(--mm-exp-fg)" },
                        children: title
                    }),
                    libraryChipLabel && s.jsx("span", {
                        className: "mm-reader-ai-library-chip truncate rounded-full border px-1.5 py-0.5 text-[10px] leading-snug",
                        title: libraryChipLabel,
                        style: {
                            maxWidth: "140px",
                            color: "var(--mm-exp-muted)",
                            borderColor: "var(--mm-exp-border)",
                            background: "var(--mm-exp-surface)"
                        },
                        children: libraryChipLabel
                    }),
                    independentReviewActive && s.jsx("span", {
                        className: "mm-reader-ai-badge rounded-full px-1.5 py-0.5 text-[10px] font-semibold flex-shrink-0",
                        style: {
                            color: "var(--mm-exp-muted)",
                            background: "var(--mm-exp-surface)"
                        },
                        children: "Independent review"
                    }),
                    s.jsxs("div", {
                        className: "ml-auto flex items-center gap-1 flex-shrink-0",
                        children: [
                            typeof onClearChat === "function" && s.jsx("button", {
                                type: "button",
                                onClick: onClearChat,
                                className: "mm-ai-tab-action inline-flex items-center justify-center rounded-lg px-1.5 text-[10px] font-semibold transition-colors",
                                style: { color: "var(--mm-exp-muted)" },
                                title: "Clear chat",
                                "aria-label": "Clear chat",
                                children: "Clear"
                            }),
                            typeof onClose === "function" && s.jsx("button", {
                                type: "button",
                                onClick: onClose,
                                className: "mm-ai-tab-action inline-flex items-center justify-center w-8 h-8 rounded-lg text-base leading-none transition-colors",
                                style: { color: "var(--mm-exp-muted)" },
                                title: "Close AI chat",
                                "aria-label": "Close AI chat",
                                children: "×"
                            })
                        ]
                    })
                ]
            }),
            diagnosticRows.length > 0 && s.jsxs("details", {
                className: "mm-reader-ai-diagnostics border-b px-2 py-1 text-[10px] leading-snug",
                style: {
                    borderColor: "var(--mm-exp-border)",
                    color: "var(--mm-exp-muted)"
                },
                children: [
                    s.jsx("summary", {
                        className: "cursor-pointer select-none font-semibold uppercase tracking-wide",
                        children: "AI diagnostics"
                    }),
                    s.jsx("dl", {
                        className: "mt-1 grid grid-cols-[auto_1fr] gap-x-2 gap-y-0.5",
                        children: diagnosticRows.flatMap(([ label, value ]) => [
                            s.jsx("dt", {
                                className: "opacity-70",
                                children: label
                            }, `dt-${label}`),
                            s.jsx("dd", {
                                className: "truncate",
                                title: value,
                                children: value
                            }, `dd-${label}`)
                        ])
                    })
                ]
            }),
            !isAIAvailable
                ? s.jsxs("div", {
                    className: "mm-reader-ai-setup flex flex-1 flex-col items-center justify-center px-4 py-8 text-center",
                    children: [
                        s.jsx("p", {
                            className: "text-sm font-semibold mb-1",
                            style: { color: "var(--mm-exp-muted)" },
                            children: "AI Not Configured"
                        }),
                        s.jsx("p", {
                            className: "text-xs leading-relaxed mb-3",
                            style: { color: "var(--mm-exp-muted)" },
                            children: "Add your Gemini API key in Settings → AI"
                        }),
                        s.jsx("button", {
                            type: "button",
                            onClick: onOpenSettings,
                            disabled: typeof onOpenSettings !== "function",
                            className: "px-3 py-1.5 rounded-lg text-xs font-semibold",
                            style: {
                                background: "var(--mm-exp-accent)",
                                color: "var(--primary-foreground, #fff)"
                            },
                            children: "Open AI Settings"
                        })
                    ]
                })
                : s.jsxs(s.Fragment, {
                    children: [
                        s.jsx(AiMessageList, {
                            messages: messages,
                            isLoading: isLoading,
                            error: error,
                            onRetry: onRetry,
                            onOpenCitation: onOpenCitation,
                            emptyState: emptyState
                        }),
                        // What the AI is doing, in the qbank AI tab's visual
                        // language: a spinner + label while a tool runs, and a
                        // plain "Thinking..." line while the request is in
                        // flight without one.
                        (toolActivity || isLoading) && s.jsx(ToolActivityLine, {
                            activity: toolActivity || { label: "Thinking...", tone: "neutral" }
                        }),
                        // Honest grounding state, never a silent claim: waiting
                        // for registration blocks the send; a failed one lets
                        // the chat answer but says the library is unavailable.
                        (libraryPending || libraryUnavailable) && s.jsxs("div", {
                            className: "mm-reader-ai-library-status flex items-center gap-1.5 px-2 py-0.5 text-[10px] leading-snug",
                            role: "status",
                            "aria-live": "polite",
                            style: { color: "var(--mm-exp-muted)" },
                            children: [
                                s.jsx("span", {
                                    className: "truncate",
                                    children: libraryPending
                                        ? "Library connecting..."
                                        : "Library unavailable - answers without library tools."
                                }),
                                libraryUnavailable && typeof onRetryLibrary === "function" && s.jsx("button", {
                                    type: "button",
                                    onClick: onRetryLibrary,
                                    className: "mm-reader-ai-library-retry flex-shrink-0 rounded-full border px-1.5 py-0.5 font-semibold transition-colors",
                                    style: {
                                        color: "var(--mm-exp-muted)",
                                        borderColor: "var(--mm-exp-border)"
                                    },
                                    title: "Retry library connection",
                                    children: "Retry"
                                })
                            ]
                        }),
                        s.jsx(AiComposer, {
                            value: draft,
                            onChange: setDraft,
                            onSend: sendDraft,
                            onStop: onStop,
                            isLoading: isLoading,
                            disabled: typeof onSendMessage !== "function" || libraryPending,
                            placeholder: "Ask about this article..."
                        })
                    ]
                })
        ]
    });
}
