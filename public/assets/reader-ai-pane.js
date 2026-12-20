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

export function ReaderAiPane({
    title = "AI",
    libraryName = "",
    libraryGrounding = false,
    independentReviewActive = false,
    messages = [],
    isLoading = false,
    error = null,
    toolActivity = null,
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
    width
}) {
    const [draft, setDraft] = i.useState("");
    const prompts = Array.isArray(suggestedQuestions) ? suggestedQuestions : [];
    const resolvedWidth = typeof width === "number" ? `${width}px` : width;
    const resolvedLibraryName = typeof libraryName === "string" ? libraryName.trim() : "";

    const sendDraft = () => {
        const text = draft.trim();
        if (!text || isLoading || typeof onSendMessage !== "function") return;
        // Keep the draft when the send did not start (refused: busy, not
        // ready, unavailable). A started send returns a truthy request.
        const started = onSendMessage(text);
        if (started) setDraft("");
    };

    // A prompt chip is a shortcut for the caller's own prompt handler when it
    // has one (it may prefill instead of sending); otherwise it sends.
    const usePrompt = question => {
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
                    disabled: !!isLoading,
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
                        s.jsx(ToolActivityLine, { activity: toolActivity }),
                        s.jsx(AiComposer, {
                            value: draft,
                            onChange: setDraft,
                            onSend: sendDraft,
                            onStop: onStop,
                            isLoading: isLoading,
                            disabled: typeof onSendMessage !== "function",
                            placeholder: "Ask about this article..."
                        })
                    ]
                })
        ]
    });
}
