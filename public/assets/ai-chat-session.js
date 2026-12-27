// ai-chat-session.js - the domain-neutral AI chat machine.
//
// The question-bank AI tab and the article reader both need the same request
// lifecycle: one abortable send at a time, a generation guard so a late reply
// cannot land under the next question or article, one confined library tool
// session per chat, citation chips, and optional saved-history plumbing. The
// machine lives here so a reader chat can reuse it without importing qbank.js
// (qbank imports the reader, so the reverse would be a cycle).
//
// The caller supplies its domain through `turnAdapter`:
//   isReady()                          - is the context ready to send?
//   readinessError()                   - message shown when it is not.
//   buildTurn({messages, latestUserMessage})
//                                      - { systemPrompt, images?, tools?,
//                                          maxToolRounds?, historyOptions? }.
//   suggestions()                      - empty-state prompt chips.
//   citationMeta()                     - { libraryKey, libraryName } snapshot.
//
// `history` is optional: { load(scopeId), save(scopeId, messages),
// clear(scopeId) }. Without it the thread lives in RAM only.
//
// This module must never import qbank.js or DatabaseReaderAdapter.js: it is the
// reader-facing half of the split and has to stay reachable from either side.

import { r as React } from "./vendor.js";
import { logger } from "./logger.js";
import { geminiClient } from "./geminiService.js";
import { dbInvoke } from "./db-invoke.js";
import { createAiToolRouter } from "./ai-tool-router.js";
import { createLibraryToolSession, buildLibraryToolDeclarations } from "./ai-library-tools.js";
import { buildOnlineToolDeclarations, extractOnlineCitedIds } from "./ai-online-tools.js";
import { wrapLibraryToolData, buildCitationChips, describeToolEvent } from "./ai-library-grounding.js";

const AI_UNAVAILABLE_MESSAGE = "AI features not configured. Please add your Gemini API key in Settings.";
const NOT_READY_MESSAGE = "AI is not ready yet.";

// Short id for a chat bubble. History stores ids as plain strings.
function makeMessageId() {
    return `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

// A figure's identity inside one tool session: doc id plus figure id.
function figureKeyOf(figure) {
    return `${figure?.docId ?? ""}:${figure?.figureId ?? ""}`;
}

// Figures are display decorations on a message (like citation provenance):
// the model already read their metadata through the tool result, so a saved
// thread keeps the plain role/content shape. Unchanged messages are returned
// as the same objects.
function stripTransientMessageFields(messages) {
    return (Array.isArray(messages) ? messages : []).map(message => {
        if (!message || typeof message !== "object" || !("figures" in message)) return message;
        const { figures, ...rest } = message;
        return rest;
    });
}

export function isAbortLikeError(error) {
    return !!error && ("AbortError" === error.name || "ABORT_ERR" === error.code);
}

// Honest per-send tool counters: how many tool calls ran and how many distinct
// documents they retrieved. Counts only - never article text.
export function emptyToolStats() {
    return { calls: 0, docs: 0 };
}

// Online-source counters for the diagnostics panel. Counts and one error code
// only: never a query, a URL or a result payload.
export function emptyOnlineStats() {
    return { calls: 0, records: 0, lastError: "" };
}

// The only error text the online diagnostics ever show is a tool code, and
// only when it is a plain identifier. Anything else collapses to "error".
function safeOnlineErrorCode(code) {
    const text = typeof code === "string" ? code.trim() : "";
    return /^[a-z][a-z0-9_]{0,40}$/i.test(text) ? text : "error";
}

// Online citation chips. An id is accepted only when the online session
// actually retrieved it in this conversation, and the URL is rebuilt here from
// the validated id - never read from model text or upstream HTML.
function onlineCitationChips(text, retrieved) {
    const docs = new Map();
    for (const doc of Array.isArray(retrieved) ? retrieved : []) {
        if (!doc || doc.source !== "online") continue;
        const id = String(doc.docId ?? "");
        if (!id || docs.has(id)) continue;
        docs.set(id, doc);
    }
    if (docs.size === 0) return [];
    const chips = [];
    for (const cited of extractOnlineCitedIds(text)) {
        const doc = docs.get(cited.id);
        if (!doc) continue;
        const title = typeof doc.title === "string" ? doc.title : "";
        if (cited.kind === "pmid" && /^\d{1,9}$/.test(cited.id)) {
            chips.push({
                source: "online",
                kind: "pubmed",
                docId: cited.id,
                pmid: cited.id,
                title,
                url: `https://pubmed.ncbi.nlm.nih.gov/${cited.id}/`
            });
        } else if (cited.kind === "pmcid" && /^PMC\d{1,9}$/.test(cited.id)) {
            chips.push({
                source: "online",
                kind: "pmc",
                docId: cited.id,
                pmcid: cited.id,
                title,
                url: `https://www.ncbi.nlm.nih.gov/pmc/articles/${cited.id}/`
            });
        }
    }
    return chips;
}

// Model-facing reason for a failed library tool call. Codes map to a fixed
// sentence; the raw reason is never forwarded because it can carry a file path
// or a database id. An unrecognized code is echoed only when it is a plain
// identifier - never a path-like or free-form string.
const TOOL_FAILURE_TEXT = Object.freeze({
    invalid_doc_id: "Invalid document id.",
    invalid_passage_id: "Unknown passage id.",
    unknown_passage: "Unknown passage id.",
    budget_exhausted: "Library lookup budget reached.",
    search_unavailable: "Search index unavailable; try the table of contents.",
    no_session: "Library session unavailable.",
    invoke_failed: "Could not read the library."
});

export function safeToolReason(code, reason) {
    const key = typeof code === "string" ? code.trim() : "";
    if (Object.prototype.hasOwnProperty.call(TOOL_FAILURE_TEXT, key)) return TOOL_FAILURE_TEXT[key];
    if (/^[a-z_]{1,40}$/i.test(key)) return `Tool failed: ${key}.`;
    return "Tool failed.";
}

// Short text for the chat bubble: the full reason is logged, never shown.
function chatErrorText(error) {
    if (!error) return "Failed to get AI response";
    if (error.toolLoopExhausted) return "The AI couldn't finish after using the library. Try a narrower question.";
    const code = typeof error.code === "string" ? error.code : "";
    const message = error instanceof Error ? error.message : String(error);
    if (code === "search_unavailable" || /search_unavailable/.test(message)) return "Search index unavailable for this library; you can still browse its table of contents.";
    if (code === "budget_exhausted" || /budget|tool limit|too many tool/i.test(message)) return "Library lookup limit reached.";
    if (code === "invoke_failed" || /invoke_failed/.test(message)) return "Couldn't read the library.";
    return message || "Failed to get AI response";
}

// `onlineSession` is optional: a confined online tool session that joins the
// local library session inside the router. Without one the behavior is exactly
// the library-only chat.
export function useAiChatSession({ scopeId, library, turnAdapter, history = null, limits, client = geminiClient, onlineSession = null } = {}) {
    const [messages, setMessages] = React.useState([]);
    const [isLoading, setIsLoading] = React.useState(false);
    const [error, setError] = React.useState(null);
    const [isAIAvailable, setIsAIAvailable] = React.useState(() => client.isAvailable());
    const [hasSavedChat, setHasSavedChat] = React.useState(false);
    const [toolActivity, setToolActivity] = React.useState(null);
    const [toolStats, setToolStats] = React.useState(emptyToolStats);
    const [onlineStats, setOnlineStats] = React.useState(emptyOnlineStats);

    const messagesRef = React.useRef([]);
    const libraryRef = React.useRef(null);
    const routerRef = React.useRef(null);
    // The local library session behind the router: it holds the figures the
    // model read this chat, which the router does not expose. Paired with the
    // cached router so a reuse never reads a stale session.
    const localSessionRef = React.useRef(null);
    const routerLocalSessionRef = React.useRef(null);
    const onlineSessionRef = React.useRef(null);
    const retrievedDocsRef = React.useRef([]);
    const abortRef = React.useRef(null);
    const requestIdRef = React.useRef(0);
    const scopeIdRef = React.useRef(null);
    const activeScopeRef = React.useRef("");
    const turnAdapterRef = React.useRef(turnAdapter);
    const limitsRef = React.useRef(limits);

    libraryRef.current = library || null;
    onlineSessionRef.current = onlineSession || null;
    turnAdapterRef.current = turnAdapter || null;
    limitsRef.current = limits;
    // Mirrored during render: a reply that lands after the next question (or
    // article) has rendered is already stale, even before a reset effect runs.
    scopeIdRef.current = null == scopeId ? "" : String(scopeId);

    React.useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

    React.useEffect(() => {
        setIsAIAvailable(client.isAvailable());
        const timer = setInterval(() => {
            setIsAIAvailable(client.isAvailable());
        }, 3e3);
        return () => clearInterval(timer);
    }, [client]);

    // Suggestions are derived, not stored: the adapter reads its own context
    // and the wrapper re-renders when that context changes.
    const suggestedQuestions = turnAdapter?.suggestions?.() ?? [];

    // One confined tool session per chat, bound to the user-selected library.
    // The session closes over its db id; no other library is ever reachable.
    // Aborting also bumps the request generation, so a late reply from the old
    // request is discarded instead of landing under the next question.
    const abortInFlight = React.useCallback(() => {
        requestIdRef.current += 1;
        const controller = abortRef.current;
        abortRef.current = null;
        controller && controller.abort();
    }, []);

    const dropToolRouter = React.useCallback(() => {
        abortInFlight();
        setIsLoading(false);
        routerRef.current = null;
        localSessionRef.current = null;
        routerLocalSessionRef.current = null;
        retrievedDocsRef.current = [];
        setToolActivity(null);
        setToolStats(emptyToolStats());
        setOnlineStats(emptyOnlineStats());
    }, [abortInFlight]);

    // One router per chat over the confined sessions: the local library
    // session (bound to the user-selected library) and, when the caller
    // supplies one, the online session. Every session closes over its own
    // confinement; the router never carries a db id, a path or a budget.
    const openToolRouter = React.useCallback(() => {
        // The resolved library must be the one the select shows. While a switch
        // registers the new library, `selected` still holds the previous one;
        // opening tools then would ground the answer in the wrong library.
        // Checked before the cached router: a just-changed key must not reuse it.
        const selection = libraryRef.current;
        const dbId = selection?.selected?.dbId;
        // The online source is independent of any local library, so the
        // library gate below decides only when no online session exists.
        if (!onlineSessionRef.current) {
            if (!dbId || selection?.busy || !selection?.libraryKey || selection.selected.key !== selection.libraryKey) {
                localSessionRef.current = null;
                routerLocalSessionRef.current = null;
                return null;
            }
        }
        if (routerRef.current) {
            // A5a: reuse keeps the paired local session ref in sync (defensive).
            localSessionRef.current = routerLocalSessionRef.current;
            return routerRef.current;
        }
        // A session that is present but mid-switch is still never read: it only
        // contributes when the shown key is the registered one.
        const localReady = !!dbId && !selection?.busy && !!selection?.libraryKey && selection.selected.key === selection.libraryKey;
        const sources = [];
        let localSession = null;
        if (localReady) {
            const activeLimits = limitsRef.current;
            localSession = createLibraryToolSession({
                dbId: String(dbId),
                invoke: (cmd, args) => dbInvoke(cmd, args?.req ?? args),
                ...(activeLimits ? { limits: activeLimits } : {})
            });
            sources.push({ source: "local", session: localSession, declarations: buildLibraryToolDeclarations() });
        }
        localSessionRef.current = localSession;
        routerLocalSessionRef.current = localSession;
        const online = onlineSessionRef.current;
        if (online) {
            sources.push({ source: "online", session: online, declarations: buildOnlineToolDeclarations() });
        }
        // No router-level signal here: this router is reused across sends, so
        // the abort guard is the send-time controller captured by runTurn.
        const router = createAiToolRouter({ sources });
        return (routerRef.current = router), router;
    }, []);

    const libraryDbId = library?.selected?.dbId ? String(library.selected.dbId) : "";
    const librarySelectionKey = library?.libraryKey || "";
    const librarySelectedKey = library?.selected?.key || "";
    // Only the presence of an online session reopens the router. The session
    // object itself is read from a ref, so a caller cannot loop the effect by
    // passing a fresh object each render; a session is bound for the chat.
    const hasOnlineSession = !!onlineSession;
    React.useEffect(() => {
        dropToolRouter();
        openToolRouter();
        return () => dropToolRouter();
    }, [libraryDbId, librarySelectionKey, librarySelectedKey, hasOnlineSession, dropToolRouter, openToolRouter]);

    const runTurn = React.useCallback(async ({ text, baseMessages }) => {
        setMessages(baseMessages);
        messagesRef.current = baseMessages;
        setIsLoading(true);
        setError(null);
        abortInFlight();
        const controller = new AbortController();
        abortRef.current = controller;
        // A5b: propagate abort to the online session so in-flight requests can stop.
        onlineSessionRef.current?.setSignal?.(controller.signal);
        const myRequestId = requestIdRef.current;
        const myScopeId = scopeIdRef.current;
        const isStaleRequest = () => controller.signal.aborted || requestIdRef.current !== myRequestId || scopeIdRef.current !== myScopeId;
        const router = openToolRouter();
        // Audit metadata only: a db id is logged for a tool the local source
        // owns, and the router itself never carries one.
        const localDbId = router ? String(libraryRef.current?.selected?.dbId ?? "") : "";
        // Per-send tool counters. The router is reused across sends, so ids it
        // already held are not counted again. The values are kept after the
        // send settles for inspection and zeroed by clear/reset.
        const toolCounters = { calls: 0, docIds: new Set() };
        let responseChars = 0;
        // The same doc id in two sources is two different documents.
        const docKey = doc => `${doc?.source || ""}:${doc?.docId ?? ""}`;
        const knownDocIds = new Set((router?.getRetrievedDocs() || []).map(docKey));
        // Figures already read in this chat before the send: the session is
        // reused, so only the new ones belong to this answer.
        const knownFigureKeys = new Set((localSessionRef.current?.getFigures?.() || []).map(figureKeyOf));
        const publishToolStats = () => {
            if (isStaleRequest()) return;
            setToolStats({
                calls: toolCounters.calls,
                docs: toolCounters.docIds.size
            });
        };
        setToolStats(emptyToolStats());
        try {
            const adapter = turnAdapterRef.current;
            const turn = adapter?.buildTurn?.({ messages: baseMessages, latestUserMessage: text }) || {};
            const tools = router && turn.tools !== false ? router.declarations() : undefined;
            logger.info("AI chat send", {
                scopeId: myScopeId,
                library: !!router,
                tools: !!tools,
                historyMessages: baseMessages.length
            }, "AI");
            const historyOptions = turn.historyOptions || {};
            // Attribution is fixed when the request starts. Reading the live
            // adapter when the reply lands would relabel old-session doc ids
            // with the key and name of a library switched in meanwhile.
            const citationMeta = adapter?.citationMeta?.() || {};
            // Audit metadata only: tool, selected db id, query prefix, doc id.
            // Results and article text never reach the log.
            // Bound to the session captured at send time: a library switch or
            // an abort fails the tool closed instead of redirecting the request.
            const executeTool = async (name, args) => {
                const active = router;
                if (!active || routerRef.current !== active || controller.signal.aborted) return {
                    ok: false,
                    code: "no_session",
                    error: safeToolReason("no_session")
                };
                const owner = active.sourceOf(name);
                // A db id is named only for a tool the local source owns; the
                // online source has no database at all. The value is undefined
                // (and so dropped by the logger) for an online tool.
                logger.info("AI library tool call", {
                    tool: name,
                    dbId: owner === "local" ? localDbId : void 0,
                    query: "string" == typeof args?.query ? args.query.slice(0, 200) : void 0,
                    docId: args?.doc_id
                }, "AiTutorChat");
                logger.info("AI tool call", {
                    tool: name,
                    dbId: owner === "local" ? localDbId : void 0,
                    query: "string" == typeof args?.query ? args.query.slice(0, 120) : void 0,
                    docId: args?.doc_id
                }, "AI");
                // Bound at call time: a library switch during the request must
                // not relabel this call's counters onto the next session.
                const onlineAtCall = owner === "online" ? onlineSessionRef.current : null;
                const outcome = await active.execute(name, args);
                toolCounters.calls += 1;
                if (onlineAtCall && !isStaleRequest()) {
                    const records = typeof onlineAtCall.getRetrievedDocs === "function"
                        ? onlineAtCall.getRetrievedDocs().length
                        : 0;
                    const calls = typeof onlineAtCall.calls === "number" ? onlineAtCall.calls : null;
                    setOnlineStats(previous => ({
                        calls: calls === null ? previous.calls + 1 : calls,
                        records,
                        // Code only, and only for a failure: never the reason text.
                        lastError: outcome?.ok ? previous.lastError : safeOnlineErrorCode(outcome?.code)
                    }));
                }
                if (outcome?.ok) {
                    retrievedDocsRef.current = active.getRetrievedDocs();
                    for (const doc of retrievedDocsRef.current) {
                        const docId = docKey(doc);
                        if (docId !== ":" && !knownDocIds.has(docId)) toolCounters.docIds.add(docId);
                    }
                }
                publishToolStats();
                let resultChars = 0;
                if (outcome?.ok) try {
                    resultChars = (typeof outcome.data === "string" ? outcome.data : JSON.stringify(outcome.data ?? "")).length;
                } catch (_) {
                    resultChars = 0;
                }
                logger.info("AI tool result", {
                    tool: name,
                    ok: !!outcome?.ok,
                    code: outcome?.code,
                    chars: resultChars
                }, "AI");
                if (outcome?.ok) {
                    return wrapLibraryToolData(name, outcome.data);
                }
                // Keep the legacy code/reason fields for existing UI consumers;
                // `error` is the only field the model ever reads, and it is a
                // fixed sentence that cannot carry a path or a database id.
                return {
                    ok: false,
                    code: outcome?.code || "tool_failed",
                    reason: outcome?.reason || "tool failed",
                    error: safeToolReason(outcome?.code, outcome?.reason)
                };
            };
            const onToolCall = name => {
                if (isStaleRequest()) return;
                setToolActivity(describeToolEvent(name, "call"));
            };
            const onToolResult = (name, outcome) => {
                if (isStaleRequest()) return;
                setToolActivity(describeToolEvent(name, "result", outcome));
            };
            const result = await client.generateChatResponseDetailed(turn.systemPrompt, baseMessages, {
                ...(turn.images || {}),
                signal: controller.signal,
                tools: tools,
                maxToolRounds: Number.isInteger(turn.maxToolRounds) ? turn.maxToolRounds : 3,
                maxHistoryMessages: historyOptions.maxHistoryMessages,
                maxHistoryChars: historyOptions.maxHistoryChars,
                executeTool: executeTool,
                onToolCall: onToolCall,
                onToolResult: onToolResult
            });
            if (isStaleRequest()) return;
            responseChars = (result?.text || "").length;
            const toolsDropped = result?.toolsDropped === true;
            const localCitations = buildCitationChips(result.text, router?.getRetrievedDocs() || [], citationMeta).valid;
            const citations = [
                ...localCitations,
                // Online docs are named by their own branch, never as a
                // library document.
                ...onlineCitationChips(result.text, router?.getRetrievedDocs() || [])
            ];
            // Figures the model actually read during THIS send, in read order.
            // The library attribution is fixed here, like the citations': a
            // later library switch must not relabel them.
            const figures = (localSessionRef.current?.getFigures?.() || [])
                .filter(figure => !knownFigureKeys.has(figureKeyOf(figure)))
                .map(figure => ({
                    ...figure,
                    ...(citationMeta.libraryKey ? { libraryKey: citationMeta.libraryKey } : {}),
                    ...(citationMeta.libraryName ? { libraryName: citationMeta.libraryName } : {})
                }));
            const assistantMessage = {
                id: makeMessageId(),
                role: "assistant",
                content: result.text,
                citations: citations,
                figures: figures,
                timestamp: Date.now()
            };
            const next = [ ...baseMessages, assistantMessage ];
            setMessages(next);
            messagesRef.current = next;
            setHasSavedChat(true);
            if (activeScopeRef.current) try {
                history?.save?.(activeScopeRef.current, stripTransientMessageFields(next));
            } catch (_) {}
            return { toolsDropped: toolsDropped, figures: figures };
        } catch (err) {
            if (isStaleRequest() || isAbortLikeError(err)) return;
            logger.warn("AI chat failed", {
                message: err instanceof Error ? err.message : String(err),
                code: err?.code,
                toolLoopExhausted: !!err?.toolLoopExhausted
            }, "AiTutorChat");
            logger.warn("AI chat error", {
                scopeId: myScopeId,
                code: err?.code,
                message: chatErrorText(err)
            }, "AI");
            setError(chatErrorText(err));
        } finally {
            logger.info("AI chat settled", {
                scopeId: myScopeId,
                chars: responseChars,
                toolCalls: toolCounters.calls,
                docs: toolCounters.docIds.size,
                aborted: controller.signal.aborted || isStaleRequest()
            }, "AI");
            abortRef.current === controller && requestIdRef.current === myRequestId && scopeIdRef.current === myScopeId && (abortRef.current = null, setToolActivity(null), setIsLoading(false));
        }
    }, [ abortInFlight, openToolRouter, client, history ]);

    // Not async on purpose: a refused send returns undefined so a caller can
    // tell "nothing started" from "a request is in flight" and keep its draft.
    const sendMessage = React.useCallback(e => {
        // A library switch in progress means the selection no longer matches
        // what is registered; sending then could ground in the previous one.
        if (!e.trim() || isLoading || libraryRef.current?.busy) return;
        if (!client.isAvailable()) return void setError(AI_UNAVAILABLE_MESSAGE);
        if (!turnAdapterRef.current?.isReady?.()) return void setError(turnAdapterRef.current?.readinessError?.() || NOT_READY_MESSAGE);
        const userMessage = {
            id: makeMessageId(),
            role: "user",
            content: e.trim(),
            timestamp: Date.now()
        };
        return runTurn({ text: e.trim(), baseMessages: [ ...messagesRef.current, userMessage ] });
    }, [ isLoading, client, runTurn ]);

    const retry = React.useCallback(() => {
        if (isLoading) return;
        const thread = messagesRef.current;
        let lastUserIndex = -1;
        for (let index = thread.length - 1; index >= 0; index -= 1) {
            if ("user" === thread[index]?.role) {
                lastUserIndex = index;
                break;
            }
        }
        if (lastUserIndex < 0) return;
        setError(null);
        return runTurn({ text: thread[lastUserIndex].content, baseMessages: thread.slice(0, lastUserIndex + 1) });
    }, [ isLoading, runTurn ]);

    const stop = React.useCallback(() => {
        abortInFlight();
        setIsLoading(false);
        setToolActivity(null);
    }, [ abortInFlight ]);

    const clearChat = React.useCallback(() => {
        dropToolRouter();
        if (activeScopeRef.current) try {
            history?.clear?.(activeScopeRef.current);
        } catch (_) {}
        setMessages([]);
        messagesRef.current = [];
        setError(null);
        setHasSavedChat(false);
    }, [ dropToolRouter, history ]);

    // Save the current thread, drop the tool router, then load the thread
    // for `scope` (or go empty when it is absent). The caller owns its own
    // context: this only moves the chat.
    const resetThread = React.useCallback(scope => {
        if (activeScopeRef.current && messagesRef.current.length > 0) try {
            history?.save?.(activeScopeRef.current, stripTransientMessageFields(messagesRef.current));
        } catch (_) {}
        dropToolRouter();
        setMessages([]);
        messagesRef.current = [];
        setIsLoading(false);
        setError(null);
        const nextScope = null == scope ? "" : String(scope);
        activeScopeRef.current = nextScope;
        if (!nextScope) {
            setHasSavedChat(false);
            return;
        }
        const saved = history?.load?.(nextScope) || [];
        if (saved.length > 0) {
            setMessages(saved);
            messagesRef.current = saved;
            setHasSavedChat(true);
        } else setHasSavedChat(false);
    }, [ dropToolRouter, history ]);

    // Imperative thread update for callers that seed a message (an AI
    // explanation, for example) from the latest history, not a render snapshot.
    const updateThread = React.useCallback(updater => {
        const current = messagesRef.current;
        const next = "function" == typeof updater ? updater(current) : updater;
        if (!Array.isArray(next) || next === current) return current;
        messagesRef.current = next;
        setMessages(next);
        return next;
    }, []);

    // Read-only handles on what the chat already owns. They read refs, so a
    // caller can inspect the tool router, its confined sessions and the
    // documents this conversation retrieved without re-rendering the chat or
    // opening anything new. Quote verification uses them to read indexes the
    // sessions already built - no extra library call.
    const getToolRouter = React.useCallback(() => routerRef.current, []);
    const getLocalSession = React.useCallback(() => localSessionRef.current, []);
    const getOnlineSession = React.useCallback(() => onlineSessionRef.current, []);
    const getRetrievedDocs = React.useCallback(() => retrievedDocsRef.current, []);

    return {
        messages: messages,
        isLoading: isLoading,
        error: error,
        isAIAvailable: isAIAvailable,
        hasSavedChat: hasSavedChat,
        suggestedQuestions: suggestedQuestions,
        toolActivity: toolActivity,
        toolStats: toolStats,
        // `enabled` is the presence of a confined online session for this chat;
        // the rest are what it has done so far. Counts and one code only.
        onlineStats: { enabled: hasOnlineSession, ...onlineStats },
        sendMessage: sendMessage,
        stop: stop,
        retry: retry,
        clearChat: clearChat,
        resetThread: resetThread,
        updateThread: updateThread,
        // Additive: what the session already owns, read without new state.
        getToolRouter: getToolRouter,
        getLocalSession: getLocalSession,
        getOnlineSession: getOnlineSession,
        getRetrievedDocs: getRetrievedDocs
    };
}
