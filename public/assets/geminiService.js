// ----------------------------------------------------------------
// geminiService.js — Gemini AI integration
// ----------------------------------------------------------------
// Provides Gemini-powered AI features including question generation,
// exam-specific prompt construction, and subject-aware completions
// for USMLE, PLAB, UKMLA, and other exam formats.
//
// Exports: U (subject categories), a, b, g (generateQuestion)
// Imports: index.js (logger, storage)
// Used by: DatabaseReaderAdapter.js, qbank.js, UserSettings.js
// ----------------------------------------------------------------

var e = Object.defineProperty, t = (t, n, i) => ((t, n, i) => n in t ? e(t, n, {
    enumerable: !0,
    configurable: !0,
    writable: !0,
    value: i
}) : t[n] = i)(t, "symbol" != typeof n ? n + "" : n, i);

import { LS_KEYS as n } from "./constants.js";
import { logger as i } from "./logger.js";
import { notifyStorageWriteFailure } from "./helpers.js";

function parseHtmlDocument(e) {
    const html = String(e ?? "");
    if ("undefined" != typeof DOMParser) return (new DOMParser).parseFromString(html, "text/html");
    const body = document.createElement("div");
    body.innerHTML = html;
    return { body: body, querySelectorAll: body.querySelectorAll.bind(body) };
}

function htmlToText(e) {
    const t = parseHtmlDocument(e).body;
    return t.textContent || t.innerText || "";
}

function stripHtmlToText(e) {
    const t = parseHtmlDocument(e).body;
    return t.textContent || t.innerText || "";
}

const DEFAULT_MAX_OUTPUT_TOKENS = 2048, TRUNCATING_FINISH_REASON = "MAX_TOKENS",
    NON_RETRYABLE_FINISH_REASONS = new Set([ "SAFETY", "RECITATION", "OTHER" ]);

// Chat history window: every turn resends the whole conversation, so a long
// chat eventually exceeds the model context and becomes a 400. Keep the newest
// turns under both a message and a character cap.
const MAX_CHAT_HISTORY_MESSAGES = 24, MAX_CHAT_HISTORY_CHARS = 24e3;

// A 400 whose body mentions one of these is the context window, not a bad key
// or a malformed request: retrying it on another model/key can only fail again.
const CONTEXT_LENGTH_MARKERS = [ "token count", "context length", "too long", "exceeds the maximum" ];

function isContextLengthError(e) {
    const t = String(e || "").toLowerCase();
    return CONTEXT_LENGTH_MARKERS.some(e => t.includes(e));
}

function createContextLengthError() {
    const e = new Error("This conversation is too long. Start a new chat or clear the history.");
    return e.contextLengthExceeded = !0, e;
}

function chatMessageTextLength(e) {
    if ("string" == typeof e?.content) return e.content.length;
    const t = Array.isArray(e?.parts) ? e.parts : [];
    let n = 0;
    for (const e of t) e && "string" == typeof e.text && (n += e.text.length);
    return n;
}

function hasToolCall(e) {
    return Array.isArray(e?.parts) && e.parts.some(e => e && e.functionCall);
}

function hasToolResponse(e) {
    return Array.isArray(e?.parts) && e.parts.some(e => e && e.functionResponse);
}

// Keeps the newest messages within the message and character caps, always
// keeps the latest message, never splits a tool functionCall/functionResponse
// pair, and drops leading non-user turns (Gemini expects a user-first
// conversation).
function trimChatHistory(e, t) {
    const n = Array.isArray(e) ? e : [];
    if (0 === n.length) return n;
    const i = Number.isInteger(t?.maxHistoryMessages) && t.maxHistoryMessages > 0 ? t.maxHistoryMessages : MAX_CHAT_HISTORY_MESSAGES,
        a = Number.isFinite(t?.maxHistoryChars) && t.maxHistoryChars > 0 ? t.maxHistoryChars : MAX_CHAT_HISTORY_CHARS,
        s = [];
    for (let e = 0; e < n.length; e += 1) hasToolCall(n[e]) && e + 1 < n.length && hasToolResponse(n[e + 1]) ? (s.push([ n[e], n[e + 1] ]), e += 1) : s.push([ n[e] ]);
    const o = e => e.reduce((e, t) => e + chatMessageTextLength(t), 0);
    let r = s.length - 1, l = s[r].length, c = o(s[r]);
    for (; r > 0 && l < i; ) {
        const e = s[r - 1], t = o(e);
        if (c + t > a || l + e.length > i) break;
        r -= 1, l += e.length, c += t;
    }
    // Keep at least the latest unit even when it is not a user turn.
    for (; r < s.length - 1 && "user" !== s[r][0].role; ) r += 1;
    return s.slice(r).flat();
}

// The known Gemini model chain, in fallback order. The user may prefer one of
// these or any other safe model id discovered from the API; an unusable
// preference simply falls back through the chain.
const GEMINI_MODEL_CHAIN = [ "gemini-3.1-flash-lite-preview", "gemini-2.5-flash", "gemini-2.5-flash-lite" ];

// A preferred model id is written into a URL and stored in localStorage, so it
// must be a short, plain id. Anything else means Auto.
const MODEL_ID_PATTERN = /^[A-Za-z0-9._-]{1,80}$/;

function sanitizePreferredModel(value) {
    return "string" == typeof value && MODEL_ID_PATTERN.test(value) ? value : "";
}

// The full shape of MM_ai_settings. Anything stored is merged over these, so a
// caller saving only { enabled, apiKey } can never erase the other fields.
const DEFAULT_AI_SETTINGS = Object.freeze({
    enabled: !1,
    apiKey: "",
    additionalApiKeys: Object.freeze([]),
    persistExplanations: !1,
    libraryGrounding: !0,
    sendImages: !0,
    independentReview: !1,
    conciseExplanations: !1,
    onlineSources: !1,
    preferredModel: ""
});

function isPlainObject(e) {
    if (!e || "object" != typeof e) return !1;
    const t = Object.getPrototypeOf(e);
    return t === Object.prototype || null === t;
}

// Stored settings are user-editable JSON: reading must never throw, unknown
// shapes fall back to the defaults, and each field keeps its default's type.
function sanitizeAiSettings(e) {
    const t = e && "object" == typeof e && !Array.isArray(e) ? e : {}, n = {};
    for (const i of Object.keys(DEFAULT_AI_SETTINGS)) {
        const a = DEFAULT_AI_SETTINGS[i], s = t[i];
        if ("boolean" == typeof a) n[i] = "boolean" == typeof s ? s : a;
        else if ("string" == typeof a) n[i] = "string" == typeof s ? s : a;
        else if (Array.isArray(a)) n[i] = Array.isArray(s) ? s.filter(e => "string" == typeof e) : a.slice();
        else n[i] = s;
    }
    // Only a safe model id is a valid preference; everything else means Auto.
    return n.preferredModel = sanitizePreferredModel(n.preferredModel), n;
}

function isAbortError(e) {
    return !!e && ("AbortError" === e.name || "ABORT_ERR" === e.code);
}

function createAbortError(e) {
    const t = new Error("The AI request was aborted.");
    return t.name = "AbortError", e && (t.cause = e), t;
}

// Retry pacing: a 429 or a 5xx waits before the next candidate instead of
// hammering the API. A server hint (Retry-After, then RetryInfo.retryDelay)
// wins over exponential backoff with jitter, and one attempt list is capped.
const RETRY_BASE_DELAY_MS = 250, RETRY_MAX_DELAY_MS = 2e3, RETRY_TOTAL_CAP_MS = 5e3;

// Retry-After is either a number of seconds or an HTTP date.
function parseRetryAfterMs(value, now = Date.now()) {
    if (null == value) return 0;
    const text = String(value).trim();
    if (!text) return 0;
    const seconds = Number(text);
    if (Number.isFinite(seconds)) return Math.max(0, Math.round(1e3 * seconds));
    const date = Date.parse(text);
    return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

// Gemini reports its own suggested wait as error.details[].retryDelay ("3.5s").
function parseRetryInfoDelayMs(raw) {
    if ("string" != typeof raw || !raw.includes("retryDelay")) return 0;
    try {
        const parsed = JSON.parse(raw), details = Array.isArray(parsed?.error?.details) ? parsed.error.details : Array.isArray(parsed?.details) ? parsed.details : [];
        for (const detail of details) {
            const type = String(detail?.["@type"] || "");
            if (type && !type.endsWith("RetryInfo")) continue;
            const delay = detail?.retryDelay;
            if ("number" == typeof delay && Number.isFinite(delay)) return Math.max(0, Math.round(delay));
            if ("string" == typeof delay) {
                const match = delay.trim().match(/^(\d+(?:\.\d+)?)s$/);
                if (match) return Math.round(1e3 * Number(match[1]));
            }
        }
    } catch {}
    return 0;
}

// Header first, then the body's RetryInfo.
function retryHintMs(response, raw) {
    return parseRetryAfterMs(response?.headers?.get?.("retry-after")) || parseRetryInfoDelayMs(raw);
}

// Exponential backoff with jitter: 250ms, 500ms, 1s, 2s, 2s… capped.
function exponentialBackoffMs(attempt) {
    const base = Math.min(RETRY_MAX_DELAY_MS, RETRY_BASE_DELAY_MS * 2 ** Math.max(0, (Number(attempt) || 1) - 1));
    return Math.round(base * (.5 + .5 * Math.random()));
}

// Sleeps, but an abort wakes it immediately instead of waiting out the delay.
function sleepAbortable(ms, signal) {
    if (signal?.aborted) return Promise.reject(createAbortError());
    if (!(ms > 0)) return Promise.resolve();
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
            signal?.removeEventListener?.("abort", onAbort), resolve();
        }, ms), onAbort = () => {
            clearTimeout(timer), reject(createAbortError());
        };
        signal?.addEventListener?.("abort", onAbort, { once: !0 });
    });
}

// The delay is computed when the failure happens and spent before the next
// attempt, so a final failure never sleeps. opts.retryDelayMs (tests) replaces
// the real sleep; opts.onRetryDelay observes the delay that would have been used.
function noteRetryableFailure(state, hintMs, attempt) {
    const hint = Number.isFinite(hintMs) && hintMs > 0 ? Math.round(hintMs) : 0;
    state.pendingDelayMs = hint || exponentialBackoffMs(attempt), state.pendingSource = hint ? "server" : "backoff";
}

async function waitBeforeRetry(state, opts) {
    const pending = state.pendingDelayMs, source = state.pendingSource;
    state.pendingDelayMs = 0, state.pendingSource = "";
    if (!(pending > 0)) return;
    const signal = opts?.signal;
    if (signal?.aborted) throw createAbortError();
    const remaining = RETRY_TOTAL_CAP_MS - state.waitedMs;
    if (!(remaining > 0)) return;
    const delay = Math.min(pending, remaining);
    state.waitedMs += delay;
    "function" == typeof opts?.onRetryDelay && opts.onRetryDelay(delay, {
        source: source
    });
    const sleepMs = "number" == typeof opts?.retryDelayMs && opts.retryDelayMs >= 0 ? opts.retryDelayMs : delay;
    await sleepAbortable(sleepMs, signal);
}

// Question HTML is untrusted input, so an <img> src may only point at inline
// data, the app's own custom scheme, or the app's own origin. Anything else is
// network egress the app never intended to make.
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;

function imageUrlOrigin(url) {
    try {
        return new URL(url, globalThis.location?.origin || "http://invalid.local").origin;
    } catch {
        return "invalid";
    }
}

function isAllowedImageUrl(url) {
    if ("string" != typeof url) return !1;
    const trimmed = url.trim();
    if (!trimmed) return !1;
    if (trimmed.startsWith("data:") || trimmed.startsWith("mingming-local:")) return !0;
    const loc = globalThis.location;
    let parsed;
    try {
        parsed = new URL(trimmed, loc?.href || loc?.origin || void 0);
    } catch {
        return !1;
    }
    // WebView2 rewrites the custom scheme to this host; it is always app content.
    if ("mingming-local.localhost" === parsed.hostname) return !0;
    // Any scheme is app content when it matches the document origin: http in the
    // dev server, tauri://localhost on WebKitGTK/WKWebView, custom-scheme webviews.
    return !!loc && parsed.protocol === loc.protocol && parsed.host === loc.host;
}

// Data URLs never touch the network: decode the payload in place, under the
// same mime and size rules as a fetched image.
function dataImageToInlineData(url) {
    const comma = url.indexOf(",");
    if (comma < 0) return null;
    const meta = url.slice(5, comma), payload = url.slice(comma + 1),
        mimeType = (meta.split(";")[0] || "").trim().toLowerCase();
    if (!mimeType.startsWith("image/") || "image/svg+xml" === mimeType) return null;
    if (/;\s*base64$/i.test(meta)) {
        const data = payload.replace(/\s+/g, "");
        return Math.floor(data.length * 3 / 4) > MAX_IMAGE_BYTES ? null : {
            mimeType: mimeType,
            data: data
        };
    }
    let decoded;
    try {
        decoded = decodeURIComponent(payload);
    } catch {
        return null;
    }
    return decoded.length > MAX_IMAGE_BYTES ? null : {
        mimeType: mimeType,
        data: btoa(decoded)
    };
}

// Chunked so a multi-megabyte image never hits the argument limit of apply().
function bytesToBase64(bytes) {
    let binary = "";
    for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
    return btoa(binary);
}

// functionResponse payloads go back into the prompt, so a failure is folded into
// one short human-readable reason (never a stack, never a serialized object).
function toolErrorReason(value) {
    let reason = "";
    if (value instanceof Error) reason = value.message;
    else if ("string" == typeof value) reason = value;
    else if (value && "string" == typeof value.error) reason = value.error;
    else value != null && (reason = String(value));
    return reason && "[object Object]" !== reason || (reason = "Tool execution failed."), reason.length > 300 ? `${reason.slice(0, 300)}…` : reason;
}

// A credential must never reach a surfaced error string. The key is only
// removed when it is long enough to be a real key, so a short fragment cannot
// mangle the message.
function redactSecret(text, secret) {
    const value = String(text ?? "");
    return "string" == typeof secret && secret.length >= 8 ? value.split(secret).join("[redacted]") : value;
}

// Reads a failed response body ONCE. `message` is the server's error.message
// when the body is JSON (fallback: a trimmed raw snippet), capped at 200 chars
// and with the API key redacted; `raw` keeps the full text for the legacy status
// checks (an API_KEY_INVALID reason can live in error.details, not
// error.message). It only ever contains the server's own response text, never
// the request content.
async function readApiError(response, secret) {
    let raw = "";
    try {
        raw = await response.text();
    } catch {
        raw = "";
    }
    const text = String(raw ?? ""), trimmedText = text.trim(),
        // An empty body or an empty JSON container carries no server reason.
        fallback = "" === trimmedText || "{}" === trimmedText || "[]" === trimmedText ? "" : trimmedText;
    let message = "";
    try {
        const parsed = JSON.parse(text), fromError = parsed?.error;
        if (fromError && "string" == typeof fromError.message) message = fromError.message;
        else if ("string" == typeof fromError) message = fromError;
        else if ("string" == typeof parsed?.message) message = parsed.message;
    } catch {}
    message = redactSecret(message || fallback, secret).replace(/\s+/g, " ").trim().slice(0, 200);
    return {
        message: message,
        raw: text
    };
}

// A rate-limited attempt carries a marker so the fallback loops can rank it
// above a later 5xx instead of letting the last failure win.
function rateLimitError(model, detail) {
    const error = new Error(detail ? `Rate limited on ${model}: ${detail}` : `Rate limited on ${model}`);
    return error.rateLimited = !0, error;
}

// 403 is authorization, not a quota: it never benches a key or a model.
function unauthorizedError(model, detail) {
    const error = new Error(`Not authorized for ${model}${detail ? `: ${detail}` : ""}`);
    return error.unauthorized = !0, error;
}

// The final error when nothing succeeded but at least one model was rate
// limited: name the models and keep the last server reason. The prefix stays
// "Rate limited on" so callers that match it keep working.
function allModelsRateLimitedError(models, lastMessage) {
    const tried = models.join(", ");
    return new Error(`Rate limited on all models${tried ? ` (tried ${tried})` : ""}${lastMessage ? `: ${lastMessage}` : ""}`);
}

// Zero attempts can only mean every model and key is cooling down. Say so and
// give the soonest expiry instead of a contentless generic error.
function rateLimitCooldownError(waitMs) {
    const seconds = Math.max(1, Math.ceil((Number.isFinite(waitMs) ? waitMs : 0) / 1000));
    return new Error(`All AI models are rate-limited right now. Try again in ${seconds} second${1 === seconds ? "" : "s"}.`);
}

// One log per fallback call. It keeps every attempt failure so the final error
// is chosen by priority, never by which failure happened last.
function createAttemptLog() {
    return {
        attempts: 0,
        rateLimitedModels: new Set(),
        lastRateLimitMessage: "",
        models429ByKey: new Map(),
        triedModels: new Set(),
        unauthorized: null,
        badRequest: null,
        lastError: null
    };
}

function recordAttemptFailure(log, error) {
    if (!error) return;
    if (error.unauthorized) log.unauthorized = error;
    else if (400 === error.status) log.badRequest = error;
    else log.lastError = error;
}

// Priority: context-length and invalid-key errors are thrown where they happen,
// then all-rate-limited (only when EVERY model that got an HTTP response was
// 429'd), then authorization, then other 400s, then 5xx/network, then a
// cooldown notice. A mixed outcome keeps the last real error and appends a
// short rate-limit note, so one 429 can never claim "all models" or hide a 500.
function finalAttemptError(log, models, cooldownMs) {
    const rateLimited = log.rateLimitedModels, tried = log.triedModels || new Set(),
        everyTriedRateLimited = rateLimited.size > 0 && [ ...tried ].every(model => rateLimited.has(model));
    if (everyTriedRateLimited) return allModelsRateLimitedError(models.length > 0 ? models : [ ...rateLimited ], log.lastRateLimitMessage);
    if (log.unauthorized) return log.unauthorized;
    if (log.badRequest) return log.badRequest;
    if (log.lastError) {
        if (rateLimited.size > 0) log.lastError.message = `${log.lastError.message} (Rate limited on ${[ ...rateLimited ].join(", ")})`;
        return log.lastError;
    }
    if (rateLimited.size > 0) return allModelsRateLimitedError([ ...rateLimited ], log.lastRateLimitMessage);
    return rateLimitCooldownError(cooldownMs);
}

// Parses an SSE body from :streamGenerateContent?alt=sse. Non-`data:` lines,
// `[DONE]`, empty payloads and malformed JSON are ignored on purpose.
async function readSseStream(body, onToken, state) {
    if (!body || "function" != typeof body.getReader) throw new Error("Streaming response body is not readable.");
    const reader = body.getReader(), decoder = new TextDecoder();
    let buffer = "";
    const handleLine = line => {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith("data:")) return;
        const payload = trimmed.slice(5).trim();
        if (!payload || "[DONE]" === payload) return;
        let event;
        try {
            event = JSON.parse(payload);
        } catch {
            return;
        }
        if (!event || "object" != typeof event) return;
        const candidate = event.candidates?.[0];
        if (candidate) {
            const parts = candidate.content?.parts;
            if (Array.isArray(parts)) for (const part of parts) if (part && "string" == typeof part.text && part.text) {
                state.text += part.text;
                state.emitted += 1;
                onToken(part.text);
            }
            candidate.finishReason && (state.finishReason = candidate.finishReason);
        }
        event.usageMetadata && (state.usage = event.usageMetadata);
    };
    try {
        for (;;) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: !0 });
            let newline;
            while ((newline = buffer.indexOf("\n")) >= 0) {
                let line = buffer.slice(0, newline);
                buffer = buffer.slice(newline + 1);
                line.endsWith("\r") && (line = line.slice(0, -1));
                handleLine(line);
            }
        }
        buffer += decoder.decode();
        for (const line of buffer.split("\n")) handleLine(line.endsWith("\r") ? line.slice(0, -1) : line);
    } finally {
        try {
            reader.releaseLock?.();
        } catch {}
    }
    return state;
}

const GeminiClientClass = class e {
    constructor() {
        t(this, "cache", new Map), t(this, "rateLimitedUntil", new Map), t(this, "generatingPromises", new Map), 
        t(this, "rateLimitedKeys", new Map), t(this, "rateLimitedModelKeys", new Map);
    }
    static getInstance() {
        return e.instance || (e.instance = new e), e.instance;
    }
    loadPersistedMap() {
        return this.persistedMap || (this.persistedMap = {});
    }
    saveWalkthrough(t, i) {
        try {
            const a = this.loadPersistedMap();
            a[t] = i;
            const s = Object.entries(a);
            if (s.length > e.MAX_PERSISTED) {
                s.sort((e, t) => (e[1].generatedAt ?? 0) - (t[1].generatedAt ?? 0));
                const t = s.slice(s.length - e.MAX_PERSISTED), i = {};
                for (const [e, n] of t) i[e] = n;
                this.persistedMap = i;
            }
        } catch {}
    }
    getSavedWalkthrough(e) {
        const t = this.cache.get(e);
        return t || (this.loadPersistedMap()[e] ?? null);
    }
    hasSavedWalkthrough(e) {
        return !!this.cache.has(e) || e in this.loadPersistedMap();
    }
    isGeneratingWalkthrough(e) {
        return this.generatingPromises.has(e);
    }
    deleteSavedWalkthrough(e) {
        this.cache.delete(e);
        try {
            delete this.loadPersistedMap()[e];
        } catch {}
    }
    clearAllWalkthroughs() {
        this.cache.clear();
        this.persistedMap = {};
    }
    getAllWalkthroughs() {
        return this.loadPersistedMap();
    }
    importWalkthroughs(e) {
        try {
            Object.assign(this.loadPersistedMap(), e);
        } catch {}
    }
    getSettings() {
        let e = null;
        try {
            const t = localStorage.getItem(n.AI_SETTINGS);
            t && (e = JSON.parse(t));
        } catch {}
        return sanitizeAiSettings(e);
    }
    // SEC-8 (remaining half): the API key is still stored as plaintext in
    // MM_ai_settings. Moving it to the OS keychain/Keystore (Tauri) is the
    // outstanding work; the getters below stay synchronous until then.
    // A patch is merged over the current settings, so callers that only know
    // about { enabled, apiKey, additionalApiKeys } no longer erase other fields.
    saveSettings(patch) {
        if (!isPlainObject(patch)) return !1;
        const e = sanitizeAiSettings({ ...this.getSettings(), ...patch });
        try {
            return localStorage.setItem(n.AI_SETTINGS, JSON.stringify(e)), !0;
        } catch (t) {
            return i.error("Failed to save the AI settings", t, "GeminiService"), notifyStorageWriteFailure(n.AI_SETTINGS, t), !1;
        }
    }
    isAvailable() {
        const e = this.getSettings();
        return e.enabled && e.apiKey.length > 10;
    }
    getApiKey() {
        return this.getSettings().apiKey;
    }
    getAllApiKeys() {
        const e = this.getSettings(), t = [];
        if (e.apiKey && e.apiKey.length > 10 && t.push(e.apiKey), e.additionalApiKeys) for (const n of e.additionalApiKeys) n && n.trim().length > 10 && t.push(n.trim());
        return t;
    }
    getNextAvailableApiKey() {
        const e = this.getAllApiKeys();
        if (0 === e.length) return null;
        const t = Date.now();
        for (const n of e) {
            const e = this.rateLimitedKeys.get(n);
            if (!e || t >= e) return n;
        }
        return this.rateLimitedKeys.clear(), e[0];
    }
    markKeyRateLimited(e) {
        this.rateLimitedKeys.set(e, Date.now() + 6e4);
    }
    // A 429 limits the MODEL first: the same key may still work on another
    // model. The key is benched only once every candidate model has 429'd for
    // it in this call.
    noteRateLimited(log, candidateCount, key, model, message) {
        log.rateLimitedModels.add(model), log.triedModels.add(model), message && (log.lastRateLimitMessage = message);
        const hit = log.models429ByKey.get(key) || new Set();
        hit.add(model), log.models429ByKey.set(key, hit), this.markModelKeyRateLimited(model, key),
        hit.size >= candidateCount && this.markKeyRateLimited(key);
    }
    // The soonest moment any model or key cooldown expires, in ms.
    getRateLimitCooldownMs() {
        const now = Date.now();
        let soonest = Infinity;
        for (const until of this.rateLimitedUntil.values()) until > now && until < soonest && (soonest = until);
        for (const until of this.rateLimitedModelKeys.values()) until > now && until < soonest && (soonest = until);
        for (const until of this.rateLimitedKeys.values()) until > now && until < soonest && (soonest = until);
        return Number.isFinite(soonest) ? soonest - now : 0;
    }
    // The known model chain in fallback order. A copy, so callers cannot
    // mutate the module constant.
    getModelOptions() {
        return [ ...GEMINI_MODEL_CHAIN ];
    }
    // The model list discovered from the API in this session, or [] when it has
    // never been refreshed. Session-only: nothing is persisted.
    getDiscoveredModels() {
        return Array.isArray(this.discoveredModels) ? this.discoveredModels.map(e => ({ ...e })) : [];
    }
    // Asks the Gemini API which models this key can use. Cached in memory for the
    // session unless `force` is set. Errors are short and never contain the key.
    async listRemoteModels(force) {
        if (!force && Array.isArray(this.discoveredModels)) return this.getDiscoveredModels();
        const key = this.getApiKey();
        if (!key || key.length <= 10) throw new Error("No Gemini API key configured. Please add your API key in Settings → AI Features.");
        const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 1e4),
            collected = new Map();
        try {
            let pageToken = "";
            for (let page = 0; page < 3 && collected.size < 200; page += 1) {
                const url = `https://generativelanguage.googleapis.com/v1beta/models${pageToken ? `?pageToken=${encodeURIComponent(pageToken)}` : ""}`,
                    response = await fetch(url, { signal: controller.signal, headers: { "x-goog-api-key": key } });
                if (401 === response.status || 403 === response.status) throw new Error("Invalid or unauthorized Gemini API key.");
                if (!response.ok) throw new Error(`Could not load Gemini models (HTTP ${response.status}).`);
                const payload = await response.json(),
                    models = Array.isArray(payload?.models) ? payload.models : [];
                for (const model of models) {
                    const id = String(model?.name || "").replace(/^models\//, "");
                    if (!id.startsWith("gemini")) continue;
                    if (!Array.isArray(model?.supportedGenerationMethods) || !model.supportedGenerationMethods.includes("generateContent")) continue;
                    if (/embedding|aqa|imagen|veo/.test(id)) continue;
                    collected.has(id) || collected.set(id, {
                        id: id,
                        displayName: "string" == typeof model?.displayName && model.displayName ? model.displayName : id
                    });
                    if (collected.size >= 200) break;
                }
                pageToken = "string" == typeof payload?.nextPageToken ? payload.nextPageToken : "";
                if (!pageToken) break;
            }
            return this.discoveredModels = [ ...collected.values() ].sort((e, t) => e.id.localeCompare(t.id)), this.getDiscoveredModels();
        } catch (error) {
            if (isAbortError(error)) throw new Error("Loading Gemini models timed out.");
            if (error instanceof Error && /^(Invalid or unauthorized Gemini API key|Could not load Gemini models)/.test(error.message)) throw error;
            throw new Error("Could not load Gemini models. Check your connection.");
        } finally {
            clearTimeout(timer);
        }
    }
    // A valid preferred model goes first (unless it is rate-limited), then the
    // rest of the chain in order, with no duplicates. A preference outside the
    // chain is still tried first: a 404 on it falls back to the chain.
    getAvailableModels() {
        const e = Date.now(), t = this.getSettings().preferredModel,
            n = t ? [ t, ...GEMINI_MODEL_CHAIN ] : [ ...GEMINI_MODEL_CHAIN ];
        return [ ...new Set(n) ].filter(t => {
            const n = this.rateLimitedUntil.get(t);
            return !n || e >= n;
        });
    }
    markRateLimited(e) {
        this.rateLimitedUntil.set(e, Date.now() + 6e4);
    }
    // A 429 is a per-key quota, so its cooldown is keyed by model AND key: a
    // second key can still use the same model. Only a 404 benches the model
    // itself (markRateLimited / rateLimitedUntil above).
    modelKeyCooldownId(model, key) {
        return `${model}\u0000${key}`;
    }
    markModelKeyRateLimited(model, key) {
        this.rateLimitedModelKeys.set(this.modelKeyCooldownId(model, key), Date.now() + 6e4);
    }
    isModelKeyRateLimited(model, key) {
        const until = this.rateLimitedModelKeys.get(this.modelKeyCooldownId(model, key));
        return !!until && Date.now() < until;
    }
    isKeyRateLimited(key) {
        const until = this.rateLimitedKeys.get(key);
        return !!until && Date.now() < until;
    }
    // Never throws: an image that is not allowed, not an image, or too large is
    // skipped (null) and the request continues without it.
    async fetchImageAsBase64(e, signal) {
        try {
            if ("string" != typeof e) return null;
            const url = e.trim();
            if (!url) return null;
            if (url.startsWith("data:")) return dataImageToInlineData(url);
            if (!isAllowedImageUrl(url)) return i.warn("Skipped an image from a disallowed origin", {
                origin: imageUrlOrigin(url)
            }, "GeminiService"), null;
            const t = await fetch(url, signal ? {
                signal: signal
            } : {});
            if (!t.ok) return null;
            const contentType = (t.headers?.get?.("content-type") || "").split(";")[0].trim().toLowerCase();
            if (!contentType.startsWith("image/") || "image/svg+xml" === contentType) return null;
            const declaredLength = Number(t.headers?.get?.("content-length"));
            if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) return null;
            const buffer = "function" == typeof t.arrayBuffer ? await t.arrayBuffer() : await (await t.blob()).arrayBuffer();
            if (!buffer || buffer.byteLength > MAX_IMAGE_BYTES) return null;
            return {
                mimeType: contentType,
                data: bytesToBase64(new Uint8Array(buffer))
            };
        } catch {
            return null;
        }
    }
    extractImageUrls(e) {
        const t = parseHtmlDocument(e);
        const n = t.querySelectorAll("img"), i = [];
        return n.forEach(e => {
            const t = e.getAttribute("src");
            if (t && !t.startsWith("data:")) try {
                const e = new URL(t, window.location.origin).href;
                i.push(e);
            } catch {
                i.push(t);
            }
        }), i;
    }
    async callModel(e, t, n, a) {
        const s = [ {
            text: t
        } ];
        if (a && a.length > 0) for (const i of a) s.push({
            inlineData: {
                mimeType: i.mimeType,
                data: i.data
            }
        });
        const o = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${e}:generateContent`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": n
            },
            body: JSON.stringify({
                contents: [ {
                    parts: s
                } ],
                generationConfig: {
                    temperature: .7,
                    topP: .95,
                    maxOutputTokens: 2048,
                    responseMimeType: "application/json"
                }
            })
        });
        if (429 === o.status) {
            const e = await readApiError(o, n);
            return {
                ok: !1,
                status: 429,
                rateLimited: !0,
                message: e.message,
                retryAfterMs: retryHintMs(o, e.raw)
            };
        }
        if (!o.ok) {
            const e = await readApiError(o, n);
            if (400 === o.status && e.raw.includes("API_KEY_INVALID")) throw new Error("Invalid Gemini API key. Please check your key in Settings → AI Features.");
            if (404 === o.status) return {
                ok: !1,
                status: 404,
                rateLimited: !1,
                modelNotFound: !0
            };
            if (403 === o.status) return {
                ok: !1,
                status: 403,
                unauthorized: !0,
                message: e.message
            };
            i.error("Gemini API error", {
                status: o.status,
                body: e.message
            }, "GeminiService");
            if (400 === o.status) {
                const error = new Error(`AI request failed: ${e.message || "Unknown error"}`);
                error.status = 400;
                throw error;
            }
            const error = o.status >= 500 && e.message ? new Error(`AI service error (${o.status}): ${e.message}`) : new Error("AI service temporarily unavailable. Please try again later.");
            error.status = o.status, error.retryAfterMs = retryHintMs(o, e.raw);
            throw error;
        }
        const r = await o.json(), l = r?.candidates?.[0]?.content?.parts?.[0]?.text;
        return {
            ok: !0,
            status: 200,
            text: l || void 0
        };
    }
    async generateWalkthrough(e, opts) {
        const t = this.cache.get(e.questionId);
        if (t) return t;
        const n = this.getSavedWalkthrough(e.questionId);
        if (n) return this.cache.set(e.questionId, n), n;
        const i = this.generatingPromises.get(e.questionId);
        if (i) return i;
        const a = this._executeWalkthroughGeneration(e, opts);
        this.generatingPromises.set(e.questionId, a);
        try {
            return await a;
        } finally {
            this.generatingPromises.delete(e.questionId);
        }
    }
    async _executeWalkthroughGeneration(e, opts) {
        const t = this.getAllApiKeys();
        if (0 === t.length) throw new Error("No Gemini API key configured. Please add your API key in Settings → AI Features.");
        const n = function(e) {
            const t = stripHtmlToText(e.questionText), n = e.explanation ? stripHtmlToText(e.explanation) : "", i = e.choices.map(e => `${e.label}. ${stripHtmlToText(e.text)}${e.isCorrect ? " (CORRECT)" : ""}`).join("\n"), a = function(e) {
                if (!e.includes("<table")) return null;
                const t = parseHtmlDocument(e);
                const n = t.querySelectorAll("table");
                if (0 === n.length) return null;
                const i = [];
                return n.forEach((e, t) => {
                    const a = e.querySelectorAll("tr"), s = [];
                    a.forEach(e => {
                        const t = e.querySelectorAll("td, th"), n = [];
                        t.forEach(e => {
                            n.push((e.textContent || "").trim());
                        }), s.push(n.join(" | "));
                    }), i.push(`Table ${n.length > 1 ? t + 1 : ""}:\n${s.join("\n")}`);
                }), i.join("\n\n");
            }(e.questionText), s = (o = e.questionText, /<img\b/i.test(o) || !!e.hasImage);
            var o;
            const r = function(e) {
                const t = parseHtmlDocument(e);
                const n = t.querySelectorAll("img"), i = [];
                return n.forEach(e => {
                    const t = e.getAttribute("alt"), n = e.getAttribute("title"), a = e.closest("figure")?.querySelector("figcaption")?.textContent, s = a || t || n;
                    s && s.trim() && i.push(s.trim());
                }), i;
            }(e.questionText), l = !!e.labData, c = [];
            return c.push('- Start with 2-3 steps of type "clinical_reasoning" that progressively break down the clinical vignette. Each step MUST focus on and explain the specific sentence/phrase it highlights. The "content" should directly analyze what the highlighted text tells us clinically.'), 
            a && c.push('- Include 1-2 steps of type "clinical_reasoning" specifically analyzing the TABLE DATA provided below. Explain what the table values mean clinically, which values are abnormal, and how they help reach the diagnosis. Set highlightText to the sentence in the question that introduces or references the table.'), 
            l && c.push('- Include 1 step of type "lab_analysis" analyzing the laboratory data and its diagnostic significance.'), 
            s && c.push('- Include 1 step of type "image_analysis" describing the findings in the clinical image. The actual image(s) are attached to this request — analyze them directly. Describe the specific visible findings (e.g., gross specimen features, histological patterns, radiographic findings, skin lesions). Explain how the image findings connect to the diagnosis. Be specific and confident about what you see.' + (r.length > 0 ? ` Image description hints: ${r.join("; ")}` : "")), 
            c.push('- Include 1-2 "clinical_reasoning" steps that synthesize ALL findings (clinical stem, image findings, table data if present) and explain why the correct answer is right and the user\'s answer (if wrong) is incorrect.'), 
            c.push('- ALWAYS end with exactly 1 step of type "high_yield" titled "High-Yield Pointers". This step must contain 3-5 bullet points (using • character) of the most important, never-to-forget clinical pearls related to this question\'s topic. Focus on facts that are commonly tested on USMLE Step 1/2 and easy to confuse or forget. Each bullet should be a concise, memorable fact. Do NOT repeat what was already explained — instead give broader high-yield associations, buzzwords, distinguishing features from similar conditions, or classic board-style facts.'), 
            `You are a medical education tutor creating a step-by-step Clinical Reasoning Walkthrough for a USMLE-style question. Your goal is to teach the student how to approach and solve this question systematically.\n\nQUESTION:\n${t}\n\nANSWER CHOICES:\n${i}\n\nCORRECT ANSWER: ${e.correctAnswer}\nUSER'S ANSWER: ${e.userAnswer}\n${e.discipline ? `DISCIPLINE: ${e.discipline}` : ""}\n${e.system ? `SYSTEM: ${e.system}` : ""}\n${e.topic ? `TOPIC: ${e.topic}` : ""}\n${n ? `\nEXISTING EXPLANATION:\n${n}` : ""}\n${e.labData ? `\nLABORATORY DATA:\n${stripHtmlToText(e.labData)}` : ""}\n${a ? `\nTABLE DATA FROM QUESTION:\n${a}` : ""}\n${s ? '\nNOTE: This question contains a clinical image (pathology specimen, radiology, histology, or clinical photo) which is attached to this request. You MUST include an "image_analysis" step that directly describes what you see in the attached image. Be specific and definitive — do not hedge with "likely" or "possibly" when describing visible findings.' : ""}\n\nINSTRUCTIONS:\nCreate a walkthrough with 5-9 steps total. Each step guides the student through the clinical reasoning process. The LAST step must ALWAYS be a "high_yield" step.\n\nStep type requirements:\n${c.join("\n")}\n\nFor each step:\n1. "title" — A descriptive title for the card:\n   - For "clinical_reasoning": use "Clinical Reasoning Walkthrough"\n   - For "lab_analysis": use "Laboratory Data Analysis"\n   - For "image_analysis": use "Image Analysis"\n   - For "high_yield": use "High-Yield Pointers"\n2. "content" — 1-3 concise sentences explaining the reasoning for this step. IMPORTANT: The content MUST directly reference and explain the highlighted text. Don't just mention general concepts — explicitly connect your explanation to the specific words you're highlighting. For "high_yield" steps, list 3-5 bullet points using the • character, one per line.\n3. "highlightText" — Copy the EXACT sentence or phrase from the QUESTION text above that this step analyzes. Must be a verbatim substring of the question. Use COMPLETE sentences (start from the capital letter at the beginning of the sentence through to the period/question mark at the end). If the step is about an image or table not referenced by a specific sentence, or is a "high_yield" step, set this to null.\n\nCRITICAL RULES FOR HIGHLIGHTING:\n- "highlightText" MUST be an EXACT verbatim copy of a COMPLETE sentence from the QUESTION text.\n- Always include the full sentence — from the first word to the ending punctuation (period, question mark).\n- Do NOT start or end in the middle of a sentence.\n- Do NOT add or remove any characters.\n- Do NOT combine multiple sentences into one highlightText.\n- Each clinical_reasoning step should highlight a DIFFERENT sentence.\n\nCONTENT RULES:\n- Each step's "content" MUST directly explain the clinical significance of the highlighted text.\n- For example, if highlighting "The pain is persistent and present both day and night", explain what persistent day-and-night pain suggests diagnostically.\n- Be concise — each content field should be 1-3 sentences max.\n- Use clinical reasoning language: "This suggests...", "The key finding here is...", "This narrows the differential to..."\n- If the user got it wrong, gently explain why their choice was incorrect in the final step.\n\nRespond ONLY with a valid JSON array of step objects. No markdown, no code fences, no explanation outside the JSON.\n\nExample format:\n[\n  {\n    "type": "clinical_reasoning",\n    "title": "Clinical Reasoning Walkthrough",\n    "content": "The highlight tells us that the pain is not activity-related, suggesting a pathologic process rather than overuse injury. Persistent day-and-night bone pain in a young patient is a red flag for osseous malignancy.",\n    "highlightText": "The pain is persistent and present both day and night."\n  },\n  {\n    "type": "image_analysis",\n    "title": "Image Analysis",\n    "content": "The gross specimen shows a large, destructive lesion in the distal femur with characteristic sunburst periosteal reaction, consistent with osteosarcoma.",\n    "highlightText": null\n  },\n  {\n    "type": "high_yield",\n    "title": "High-Yield Pointers",\n    "content": "• Osteosarcoma is the most common primary malignant bone tumor in adolescents, classically at the distal femur/proximal tibia metaphysis\\n• Sunburst periosteal reaction and Codman triangle are classic radiographic findings\\n• Elevated alkaline phosphatase is common due to osteoblastic activity\\n• Ewing sarcoma is the important differential — presents with onion-skin periosteal reaction and t(11;22) translocation\\n• Osteosarcoma is associated with Paget disease of bone and retinoblastoma (RB1 mutations)",\n    "highlightText": null\n  }\n]`;
        }(e);
        let i = [];
        const a = e.imageUrls ?? this.extractImageUrls(e.questionText);
        a.length > 0 && (i = (await Promise.all(a.slice(0, 3).map(e => this.fetchImageAsBase64(e)))).filter(e => null !== e));
        const s = this.getAvailableModels(), log = createAttemptLog(),
            retryState = { pendingDelayMs: 0, pendingSource: "", waitedMs: 0 };
        for (const l of s) for (const a of t) {
            if (this.isKeyRateLimited(a) || this.isModelKeyRateLimited(l, a)) continue;
            try {
                await waitBeforeRetry(retryState, opts);
                log.attempts += 1;
                const t = await this.callModel(l, n, a, i.length > 0 ? i : void 0);
                if (t.modelNotFound) {
                    this.markRateLimited(l), log.lastError = new Error(`Model ${l} not available`);
                    break;
                }
                if (t.unauthorized) {
                    log.unauthorized = unauthorizedError(l, t.message);
                    break;
                }
                if (t.rateLimited) {
                    this.noteRateLimited(log, s.length, a, l, t.message), noteRetryableFailure(retryState, t.retryAfterMs, log.attempts);
                    continue;
                }
                if (!t.text) throw new Error("Empty response from Gemini API. Please try again.");
                const s = {
                    steps: this.parseSteps(t.text),
                    questionId: e.questionId,
                    generatedAt: Date.now()
                };
                return this.cache.set(e.questionId, s), this.saveWalkthrough(e.questionId, s), s;
            } catch (r) {
                const o = r instanceof Error ? r : new Error(String(r));
                if (isAbortError(o) || opts?.signal?.aborted) throw createAbortError(o);
                if (o.message.includes("API key")) throw o;
                if (400 === o.status) throw o;
                "number" == typeof o.status && (log.triedModels.add(l), o.status >= 500 && noteRetryableFailure(retryState, o.retryAfterMs, log.attempts));
                recordAttemptFailure(log, o);
                continue;
            }
        }
        throw finalAttemptError(log, s, this.getRateLimitCooldownMs());
    }
    async generateFlashcard(e, opts) {
        const t = this.getAllApiKeys();
        if (0 === t.length) throw new Error("No Gemini API key configured. Please add your API key in Settings → AI Features.");
        const n = function(e) {
            const t = e.cardType || "auto", n = /<img\b/i.test(e.questionText), i = t.startsWith("cloze_"), a = i ? "You are an expert medical educator creating a HIGH-YIELD Anki-style CLOZE (fill-in-the-blank) flashcard from a USMLE question. Your goal is to extract the CORE testable fact and create a card with 1-2 strategic blanks that force active recall of the most important term(s)." : "You are an expert medical educator creating a HIGH-YIELD Anki-style flashcard from a USMLE question. Your goal is NOT to restate the question — instead, extract the CORE medical concept and create a flashcard that a student would want to review 100 times.", s = "\n=== QUALITY RULES (CRITICAL) ===\n- The card must test exactly ONE concept. No kitchen-sink cards.\n- Front: Maximum 1-3 sentences. Punchy. Memorable. No fluff.\n- Back: Maximum 5-6 bullet points. Every bullet must be a discrete, testable fact.\n- DO NOT copy or paraphrase the question stem. Create an ORIGINAL card.\n- DO NOT include random trivia not emphasized in the explanation.\n- Use <b>bold</b> for all key terms, buzzwords, and pathognomonic findings.\n" + (i ? "- CLOZE RULES: Use exactly 1-2 blanks shown as <b>______</b>. Never blank entire sentences. Never use more than 2 blanks. Blank only the hardest-to-remember KEY terms." : ""), o = function(e, t) {
                switch (e) {
                  case "diagnosis":
                    return `\n=== CARD TYPE: DIAGNOSIS PATTERN RECOGNITION ===\nYour goal: Train the brain to recognize classic clinical presentations instantly.\n\n=== FRONT SIDE RULES ===\n- Write a SHORT clinical vignette (2-3 key findings only) that is PATHOGNOMONIC for the diagnosis.\n- Include age, gender if classic, plus the 2-3 most distinctive findings.\n- End with "Most likely diagnosis?" or "→ ?"\n- Use <b>bold</b> for the pathognomonic buzzwords.\n- Do NOT copy the original question stem — distill it to its essence.\n${t ? '- If the image is central, start with "Based on the image shown..." or reference the visual finding.' : ""}\n\n=== BACK SIDE RULES ===\n- Lead with the diagnosis in bold: <b>Diagnosis Name</b>\n- Bullet points for:\n  • Etiology/Cause (1 line)\n  • Key pathognomonic features that clinch it\n  • First-line treatment\n  • One key differential to distinguish from\n\nExample:\n{\n  "front": "<b>5-year-old</b> with <b>barking cough</b>, <b>inspiratory stridor</b>, worse at night. Most likely diagnosis?",\n  "back": "<b>Croup (Laryngotracheobronchitis)</b><br><br><ul><li><b>Cause:</b> Parainfluenza virus (most common)</li><li><b>Classic triad:</b> Barking cough + inspiratory stridor + hoarseness</li><li><b>X-ray:</b> Steeple sign (subglottic narrowing)</li><li><b>Treatment:</b> Dexamethasone ± racemic epinephrine if severe</li><li><b>vs. Epiglottitis:</b> Drooling, toxic appearance, thumbprint sign (H. influenzae)</li></ul>"\n}`;

                  case "why_wrong":
                    return '\n=== CARD TYPE: WHY WRONG ANSWERS ARE WRONG ===\nYour goal: Prevent repeat mistakes by teaching exactly WHY each wrong answer fails.\n\n=== FRONT SIDE RULES ===\n- Pick the MOST TEMPTING wrong answer from the choices — the one students most commonly fall for.\n- Write: "Why is [WRONG ANSWER] NOT the diagnosis/answer in a patient with [key features]?"\n- Use <b>bold</b> for the wrong answer and key clinical features.\n\n=== BACK SIDE RULES ===\n- Explain in 2-3 bullet points exactly why that answer is wrong.\n- Focus on the KEY distinguishing feature that rules it out.\n- Then mention what the correct answer IS and why it\'s better.\n\nExample:\n{\n  "front": "Why is <b>asthma</b> NOT the diagnosis in a child with <b>stridor</b> and <b>barking cough</b>?",\n  "back": "<b>Asthma causes expiratory wheezing (lower airway), NOT inspiratory stridor (upper airway obstruction)</b><br><br><ul><li><b>Stridor = upper airway</b> (larynx/trachea) → think croup, epiglottitis, foreign body</li><li><b>Wheezing = lower airway</b> (bronchi/bronchioles) → think asthma, bronchiolitis</li><li><b>Correct answer:</b> Croup — barking cough + stridor + worse at night = parainfluenza</li></ul>"\n}';

                  case "mechanism":
                    return '\n=== CARD TYPE: PATHOPHYSIOLOGY MECHANISM ===\nYour goal: Explain the WHY behind a clinical finding or disease process.\n\n=== FRONT SIDE RULES ===\n- Ask a "Why does X cause Y?" or "What is the mechanism of X?" question.\n- Focus on the core pathophysiological link being tested.\n- Use <b>bold</b> for the disease and the clinical effect.\n\n=== BACK SIDE RULES ===\n- Lead with the mechanism in bold (1 sentence).\n- Follow with 2-4 bullet points explaining the pathway step by step.\n- End with a clinical pearl or exam tip if applicable.\n\nExample:\n{\n  "front": "Why does <b>nephrotic syndrome</b> cause <b>hypercoagulability</b>?",\n  "back": "<b>Loss of antithrombin III in urine → increased thrombin activity → clot risk</b><br><br><ul><li>Nephrotic syndrome = massive proteinuria (>3.5 g/day)</li><li><b>Antithrombin III</b> is a small protein lost in urine alongside albumin</li><li>Decreased ATIII → unopposed thrombin → hypercoagulable state</li><li><b>Clinical pearl:</b> Membranous nephropathy has HIGHEST thrombosis risk among nephrotic syndromes → renal vein thrombosis</li></ul>"\n}';

                  case "trigger":
                    return '\n=== CARD TYPE: "IF YOU SEE X → THINK Y" TRIGGER CARD ===\nYour goal: Create instant pattern recognition — see a buzzword, know the answer.\n\n=== FRONT SIDE RULES ===\n- Write ONLY the buzzword/finding/trigger on the front.\n- Use format: "[Buzzword or clinical finding] → ?"\n- Use <b>bold</b> for the trigger finding. Maximum 1 sentence.\n- Think: What is the ONE pathognomonic clue in this question?\n\n=== BACK SIDE RULES ===\n- Lead with the answer in bold.\n- 2-3 bullet points with key supporting associations.\n- Keep it extremely concise — these are speed cards.\n\nExample:\n{\n  "front": "<b>Honey-colored crusted lesions</b> around the mouth → ?",\n  "back": "<b>Impetigo</b><br><br><ul><li><b>Cause:</b> Staph aureus (most common) or Strep pyogenes</li><li><b>Treatment:</b> Topical mupirocin (localized) or oral antibiotics (widespread)</li><li><b>Complication:</b> Post-streptococcal glomerulonephritis (if Strep)</li></ul>"\n}';

                  case "lab_interpretation":
                    return '\n=== CARD TYPE: LAB INTERPRETATION ===\nYour goal: Given lab findings, identify the diagnosis or condition.\n\n=== FRONT SIDE RULES ===\n- Present the KEY lab values or findings as the prompt.\n- Use arrows (↑↓) for values. Bold the most important values.\n- End with "→ cause?" or "→ diagnosis?" or "→ interpretation?"\n\n=== BACK SIDE RULES ===\n- Lead with the diagnosis/interpretation in bold.\n- Bullet points explaining why each lab value fits.\n- Include one key differential to rule out.\n\nExample:\n{\n  "front": "<b>Elevated PT and PTT</b> that <b>correct with mixing study</b> → cause?",\n  "back": "<b>Factor Deficiency</b> (not an inhibitor)<br><br><ul><li><b>Mixing study corrects</b> → the patient\'s plasma is missing a factor, and adding normal plasma provides it</li><li><b>If mixing study does NOT correct</b> → inhibitor present (e.g., lupus anticoagulant, factor VIII inhibitor)</li><li><b>Common causes:</b> Liver disease, DIC, warfarin, vitamin K deficiency</li></ul>"\n}';

                  case "treatment":
                    return '\n=== CARD TYPE: TREATMENT ALGORITHM ===\nYour goal: Teach the step-by-step management pathway.\n\n=== FRONT SIDE RULES ===\n- Ask: "First-line treatment for [condition]?" or "Next step in management of [scenario]?"\n- Include just enough clinical context to set the stage.\n- Use <b>bold</b> for the condition or key clinical scenario.\n\n=== BACK SIDE RULES ===\n- Present treatment as a stepped algorithm using → arrows.\n- Bold the first-line treatment.\n- Include 2-3 bullet points for important caveats, contraindications, or alternatives.\n\nExample:\n{\n  "front": "First-line treatment for <b>stable supraventricular tachycardia</b>?",\n  "back": "<b>Vagal maneuvers → Adenosine</b> if unsuccessful<br><br><ul><li><b>Step 1:</b> Vagal maneuvers (Valsalva, carotid massage, cold water to face)</li><li><b>Step 2:</b> IV Adenosine (6mg rapid push → 12mg if needed)</li><li><b>Step 3:</b> If refractory → IV diltiazem, beta-blocker, or synchronized cardioversion</li><li><b>If unstable:</b> Skip to synchronized cardioversion immediately</li></ul>"\n}';

                  case "comparison":
                    return '\n=== CARD TYPE: COMPARISON (A vs B) ===\nYour goal: Highlight the KEY distinguishing features between two commonly confused conditions.\n\n=== FRONT SIDE RULES ===\n- Name the two conditions being compared.\n- Ask: "[Condition A] vs [Condition B] — key difference?" or "How to distinguish A from B?"\n- Use <b>bold</b> for both condition names.\n\n=== BACK SIDE RULES ===\n- Use a structured comparison format.\n- Bold each condition name, then list 2-3 distinguishing features for each.\n- Focus on the features tested on exams, not exhaustive lists.\n\nExample:\n{\n  "front": "<b>Minimal Change Disease</b> vs <b>FSGS</b> — key differences?",\n  "back": "<b>Minimal Change Disease (MCD)</b><br><ul><li>Most common nephrotic syndrome in <b>children</b></li><li><b>Steroid responsive</b> (excellent prognosis)</li><li>LM: Normal | EM: Podocyte foot process effacement</li></ul><br><b>Focal Segmental Glomerulosclerosis (FSGS)</b><br><ul><li>Most common nephrotic syndrome in <b>adults</b> & <b>HIV/African Americans</b></li><li><b>Steroid resistant</b> (poor prognosis, can → ESRD)</li><li>LM: Segmental sclerosis | EM: Foot process effacement + sclerosis</li></ul>"\n}';

                  case "next_step":
                    return '\n=== CARD TYPE: MOST IMPORTANT NEXT STEP ===\nYour goal: Teach the critical "next best step" — the #1 tested format on USMLE-style exams.\n\n=== FRONT SIDE RULES ===\n- Present a brief clinical scenario (2-3 key findings).\n- Ask: "Next best step?" or "Most important next step in management?"\n- Use <b>bold</b> for the critical findings that drive the decision.\n\n=== BACK SIDE RULES ===\n- Lead with the next step in bold.\n- Explain WHY this is the answer (not another option).\n- Include 1-2 bullet points on what NOT to do and why.\n\nExample:\n{\n  "front": "Patient with suspected <b>PE</b> and <b>unstable vitals</b> (hypotensive, tachycardic). Next best step?",\n  "back": "<b>Immediate anticoagulation ± thrombolysis</b><br><br><ul><li><b>Do NOT wait for CT</b> — unstable PE is a clinical diagnosis requiring emergent treatment</li><li><b>Heparin</b> first, then consider <b>tPA (alteplase)</b> for massive PE with hemodynamic instability</li><li>CT pulmonary angiography is for <b>stable</b> patients only</li><li>If cardiac arrest imminent → consider surgical embolectomy or catheter-directed therapy</li></ul>"\n}';

                  case "cloze_mechanism":
                    return '\n=== CARD TYPE: CLOZE — MECHANISM ===\nYour goal: Create a fill-in-the-blank card testing the KEY mechanism word(s).\n\n=== FRONT SIDE RULES ===\n- Write a 1-sentence statement about the core mechanism.\n- Replace 1-2 KEY mechanism words with blanks: <b>______</b>\n- Maximum 2 blanks. The blanked words should be the hardest-to-remember mechanism terms.\n- Use format: "Disease causes X due to loss/gain of <b>______</b>."\n\n=== BACK SIDE RULES ===\n- Show the COMPLETE sentence with answers in bold.\n- Then 1-2 bullet points with additional context.\n\nExample:\n{\n  "front": "Nephrotic syndrome causes hypercoagulability due to urinary loss of <b>______</b>.",\n  "back": "Nephrotic syndrome causes hypercoagulability due to urinary loss of <b>antithrombin III</b>.<br><br><ul><li>ATIII is a small protein lost alongside albumin in massive proteinuria</li><li>Membranous nephropathy has the highest thrombosis risk</li></ul>"\n}';

                  case "cloze_lab":
                    return '\n=== CARD TYPE: CLOZE — LAB VALUES ===\nYour goal: Create a fill-in-the-blank card testing key lab value patterns.\n\n=== FRONT SIDE RULES ===\n- Write the disease/condition followed by its lab pattern with 1-2 values blanked.\n- Use arrows (↑↓) for trends. Blank the values students forget most.\n- Maximum 2 blanks.\n\n=== BACK SIDE RULES ===\n- Show the complete lab pattern with answers in bold.\n- 1-2 bullet points explaining why these values change.\n\nExample:\n{\n  "front": "Primary hyperparathyroidism → ↑ calcium, ↓ <b>______</b>, ↑ <b>______</b>.",\n  "back": "Primary hyperparathyroidism → ↑ calcium, ↓ <b>phosphate</b>, ↑ <b>PTH</b>.<br><br><ul><li>PTH increases calcium reabsorption and phosphate excretion in the kidney</li><li>Distinguish from malignancy: PTH is LOW in malignancy-related hypercalcemia (PTHrP-mediated)</li></ul>"\n}';

                  case "cloze_treatment":
                    return '\n=== CARD TYPE: CLOZE — TREATMENT ===\nYour goal: Create a fill-in-the-blank card testing the key treatment/drug.\n\n=== FRONT SIDE RULES ===\n- Write a 1-sentence treatment statement with the drug/intervention blanked.\n- Maximum 1-2 blanks. Blank only the treatment, not the condition.\n\n=== BACK SIDE RULES ===\n- Show the complete sentence with the treatment in bold.\n- 1-2 bullet points on mechanism of action or key caveat.\n\nExample:\n{\n  "front": "First-line treatment for anaphylaxis is IM <b>______</b>.",\n  "back": "First-line treatment for anaphylaxis is IM <b>epinephrine</b>.<br><br><ul><li>α1: Vasoconstriction → reverses hypotension and airway edema</li><li>β2: Bronchodilation → reverses bronchospasm</li><li>Give in lateral thigh; repeat every 5-15 min if needed</li></ul>"\n}';

                  case "cloze_buzzword":
                    return '\n=== CARD TYPE: CLOZE — BUZZWORD ASSOCIATION ===\nYour goal: Create a fill-in-the-blank card linking a buzzword to its diagnosis.\n\n=== FRONT SIDE RULES ===\n- Write the clinical buzzword/finding, then blank the diagnosis.\n- Format: "[Buzzword finding] → <b>______</b>."\n- Maximum 1 blank (the diagnosis/answer).\n\n=== BACK SIDE RULES ===\n- Show the complete association with the answer in bold.\n- 1-2 bullet points with supporting info.\n\nExample:\n{\n  "front": "Honey-colored crusted lesions → <b>______</b>.",\n  "back": "Honey-colored crusted lesions → <b>Impetigo</b>.<br><br><ul><li>Most common cause: Staph aureus > Strep pyogenes</li><li>Treatment: Topical mupirocin (localized) or systemic antibiotics</li></ul>"\n}';

                  case "cloze_genetics":
                    return '\n=== CARD TYPE: CLOZE — GENETICS / PATHWAY ===\nYour goal: Create a fill-in-the-blank card testing genetic loci, enzyme deficiencies, or pathway steps.\n\n=== FRONT SIDE RULES ===\n- Write a statement about the genetic cause or pathway, with the key gene/enzyme/chromosome blanked.\n- Maximum 1-2 blanks.\n\n=== BACK SIDE RULES ===\n- Show the complete statement with answers in bold.\n- 1-2 bullet points with clinical features or associations.\n\nExample:\n{\n  "front": "DiGeorge syndrome is caused by deletion of chromosome <b>______</b>.",\n  "back": "DiGeorge syndrome is caused by deletion of chromosome <b>22q11</b>.<br><br><ul><li><b>CATCH-22:</b> Cardiac defects, Abnormal facies, Thymic aplasia, Cleft palate, Hypocalcemia</li><li>3rd and 4th pharyngeal pouch fail to develop → absent thymus + parathyroids</li></ul>"\n}';

                  case "cloze_algorithm":
                    return '\n=== CARD TYPE: CLOZE — ALGORITHM STEP ===\nYour goal: Create a fill-in-the-blank card testing the next step in a clinical algorithm.\n\n=== FRONT SIDE RULES ===\n- Write a clinical scenario → "next step is <b>______</b>" with 1-2 blanks for the key intervention(s).\n- Maximum 2 blanks.\n\n=== BACK SIDE RULES ===\n- Show the complete algorithm step with answers in bold.\n- 1-2 bullet points explaining why and what follows.\n\nExample:\n{\n  "front": "Hemodynamically unstable PE → immediate <b>______</b> ± <b>______</b>.",\n  "back": "Hemodynamically unstable PE → immediate <b>anticoagulation</b> ± <b>thrombolysis</b>.<br><br><ul><li>Do NOT delay for CT — treat empirically if clinical suspicion is high</li><li>Heparin bolus → alteplase (tPA) for massive PE with shock</li></ul>"\n}';

                  default:
                    return `\n=== CARD TYPE: AUTO (BEST FIT) ===\nAnalyze the question and choose the BEST card style from these options:\n1. Diagnosis Pattern Recognition — if the question tests identifying a condition from a clinical presentation\n2. Why Wrong Answers Are Wrong — if there's a commonly confused wrong answer worth addressing\n3. Pathophysiology Mechanism — if the question tests understanding a mechanism or pathway\n4. "If X → Think Y" Trigger — if there's a pathognomonic buzzword or finding\n5. Lab Interpretation — if the question focuses on lab values\n6. Treatment Algorithm — if the question tests treatment steps\n7. Comparison (A vs B) — if the question requires distinguishing between similar conditions\n8. Most Important Next Step — if the question asks about next best step in management\n9. Cloze (fill-in-the-blank) — if a single key fact is best tested by blanking 1-2 words\n\nPick whichever style creates the HIGHEST YIELD card for this specific question.\n\n=== FRONT SIDE RULES ===\n- DO NOT copy or paraphrase the question stem. Create an ORIGINAL question/prompt.\n- Think: "What is the ONE key fact being tested?" Then write a clean, memorable card testing that fact.\n- Good front styles:\n  • Direct concept question: "What deposits are seen on biopsy in cardiac amyloidosis?"\n  • Buzz-word trigger: "Amorphous, acellular, eosinophilic material on biopsy →"\n  • Pattern recognition: "Elderly patient + HFpEF + LVH + low-voltage ECG → diagnosis?"\n  • Mechanism question: "Why does amyloidosis cause restrictive cardiomyopathy?"\n  • Cloze: "Nephrotic syndrome causes hypercoagulability due to loss of <b>______</b>."\n  • Comparison: "[Disease A] vs [Disease B] — key difference?"\n  • Next step: "[Brief scenario]. Next best step?"\n- Use <b>bold</b> for buzz-words or key clinical clues.\n- Maximum 1-3 sentences. Be punchy and memorable.\n${t ? '- If the image is central to the diagnosis, start with "Based on the image shown..." or "What diagnosis does this image show?"' : ""}\n\n=== BACK SIDE RULES ===\n- Lead with the answer in bold: <b>Answer</b>\n- Then provide 3-5 rapid-fire HIGH-YIELD bullet points.\n- Focus on:\n  • Pathognomonic findings / buzz-words\n  • Key mechanisms (1 sentence each)\n  • Classic associations and distinguishing features\n  • Important differentials and how to rule them out\n- If it's a cloze card: show the complete filled-in sentence first, then 1-2 supporting bullets.`;
                }
            }(t, n);
            return `${a}\n\n${function(e) {
                const t = htmlToText(e.questionText), n = e.explanation ? htmlToText(e.explanation) : "", i = e.choices.map(e => `${e.label}. ${htmlToText(e.text)}${e.isCorrect ? " (CORRECT)" : ""}`).join("\n"), a = /<img\b/i.test(e.questionText), s = function(e) {
                    const t = parseHtmlDocument(e);
                    const n = t.querySelectorAll("img"), i = [];
                    return n.forEach(e => {
                        const t = e.getAttribute("alt"), n = e.getAttribute("title"), a = e.closest("figure")?.querySelector("figcaption")?.textContent, s = a || t || n;
                        s && s.trim() && i.push(s.trim());
                    }), i;
                }(e.questionText);
                return `QUESTION:\n${t}\n\nANSWER CHOICES:\n${i}\n\nCORRECT ANSWER: ${e.correctAnswer}\n${e.discipline ? `DISCIPLINE: ${e.discipline}` : ""}\n${e.system ? `SYSTEM: ${e.system}` : ""}\n${e.topic ? `TOPIC: ${e.topic}` : ""}\n${n ? `\nEXPLANATION:\n${n}` : ""}\n${a ? `\nNOTE: This question contains a clinical image.${s.length > 0 ? ` Image descriptions: ${s.join("; ")}` : ""} The image will be attached to the flashcard separately — do NOT describe the image in detail on the front. Instead, reference it briefly (e.g., "Based on the biopsy shown...").` : ""}`;
            }(e)}\n\nINSTRUCTIONS:\nCreate a flashcard with a "front" (question/prompt side) and "back" (answer side).\n${s}\n${o}\n\n=== FORMAT RULES ===\n- Return ONLY valid JSON with exactly two keys: "front" and "back".\n- Both values must be strings containing HTML content.\n- No markdown code fences. No text outside the JSON.\n- Use HTML: <b>bold</b> for key terms, <ul><li> for bullet points, <br> for spacing.\n- Do NOT write paragraphs on the back. Every line should be a discrete, testable fact.\n- Front side: Maximum 1-3 sentences. Be punchy and memorable.\n- Back side: Maximum 5-6 bullet points. Quality over quantity.`;
        }(e);
        let i = [];
        const a = e.imageUrls ?? this.extractImageUrls(e.questionText);
        a.length > 0 && (i = (await Promise.all(a.slice(0, 3).map(e => this.fetchImageAsBase64(e)))).filter(e => null !== e));
        const s = this.getAvailableModels(), log = createAttemptLog(),
            retryState = { pendingDelayMs: 0, pendingSource: "", waitedMs: 0 };
        for (const l of s) for (const e of t) {
            if (this.isKeyRateLimited(e) || this.isModelKeyRateLimited(l, e)) continue;
            try {
                await waitBeforeRetry(retryState, opts);
                log.attempts += 1;
                const t = await this.callModel(l, n, e, i.length > 0 ? i : void 0);
                if (t.modelNotFound) {
                    this.markRateLimited(l), log.lastError = new Error(`Model ${l} not available`);
                    break;
                }
                if (t.unauthorized) {
                    log.unauthorized = unauthorizedError(l, t.message);
                    break;
                }
                if (t.rateLimited) {
                    this.noteRateLimited(log, s.length, e, l, t.message), noteRetryableFailure(retryState, t.retryAfterMs, log.attempts);
                    continue;
                }
                if (!t.text) throw new Error("Empty response from Gemini API. Please try again.");
                return this.parseFlashcardResponse(t.text);
            } catch (r) {
                const o = r instanceof Error ? r : new Error(String(r));
                if (isAbortError(o) || opts?.signal?.aborted) throw createAbortError(o);
                if (o.message.includes("API key")) throw o;
                if (400 === o.status) throw o;
                "number" == typeof o.status && (log.triedModels.add(l), o.status >= 500 && noteRetryableFailure(retryState, o.retryAfterMs, log.attempts));
                recordAttemptFailure(log, o);
                continue;
            }
        }
        throw finalAttemptError(log, s, this.getRateLimitCooldownMs());
    }
    parseFlashcardResponse(e) {
        let t, n = e.trim();
        n.startsWith("```") && (n = n.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, ""));
        try {
            t = JSON.parse(n);
        } catch {
            throw new Error("Failed to parse AI flashcard response. The model returned invalid JSON.");
        }
        if (!t || "object" != typeof t) throw new Error("AI returned an invalid flashcard response.");
        const i = t, a = "string" == typeof i.front ? i.front.trim() : "", s = "string" == typeof i.back ? i.back.trim() : "";
        if (!a || !s) throw new Error("AI response missing front or back content.");
        return {
            front: a,
            back: s
        };
    }
    loadChatHistoryMap() {
        return this.chatMap || (this.chatMap = {});
    }
    saveChatHistory(t, i) {
        if (0 !== i.length) try {
            const a = this.loadChatHistoryMap();
            a[t] = {
                questionId: t,
                messages: i,
                updatedAt: Date.now()
            };
            const s = Object.entries(a);
            if (s.length > e.MAX_CHAT_HISTORIES) {
                s.sort((e, t) => (e[1].updatedAt ?? 0) - (t[1].updatedAt ?? 0));
                const t = s.slice(s.length - e.MAX_CHAT_HISTORIES), i = {};
                for (const [e, n] of t) i[e] = n;
                this.chatMap = i;
            }
        } catch {}
    }
    loadChatHistory(e) {
        const t = this.loadChatHistoryMap();
        return t[e]?.messages ?? [];
    }
    hasChatHistory(e) {
        return e in this.loadChatHistoryMap();
    }
    deleteChatHistory(e) {
        try {
            delete this.loadChatHistoryMap()[e];
        } catch {}
    }
    async callModelChat(e, t, n, a, s, o = {}) {
        const history = trimChatHistory(n, o), contents = history.map((e, t) => {
            const n = [ {
                text: e.content
            } ];
            if (0 === t && "user" === e.role && s && s.length > 0) for (const i of s) n.push({
                inlineData: {
                    mimeType: i.mimeType,
                    data: i.data
                }
            });
            return {
                role: "assistant" === e.role ? "model" : "user",
                parts: n
            };
        });
        // Gemini rejects an empty contents array (400 INVALID_ARGUMENT). A
        // system-only request still needs one user turn.
        if (0 === contents.length) contents.push({
            role: "user",
            parts: [ { text: "Follow the instructions in the system prompt." } ]
        });
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${e}:generateContent`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": a
            },
            signal: o.signal,
            body: JSON.stringify({
                systemInstruction: {
                    parts: [ {
                        text: t
                    } ]
                },
                contents: contents,
                generationConfig: {
                    temperature: .4,
                    topP: .95,
                    maxOutputTokens: o.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS
                }
            })
        });
        if (429 === r.status) {
            const apiError = await readApiError(r, a);
            return {
                ok: !1,
                status: 429,
                rateLimited: !0,
                message: apiError.message,
                retryAfterMs: retryHintMs(r, apiError.raw)
            };
        }
        if (!r.ok) {
            const apiError = await readApiError(r, a);
            if (400 === r.status && apiError.raw.includes("API_KEY_INVALID")) throw new Error("Invalid Gemini API key. Please check your key in Settings → AI Features.");
            if (400 === r.status && isContextLengthError(apiError.raw)) throw createContextLengthError();
            if (404 === r.status) return {
                ok: !1,
                status: 404,
                rateLimited: !1,
                modelNotFound: !0
            };
            if (403 === r.status) return {
                ok: !1,
                status: 403,
                unauthorized: !0,
                message: apiError.message
            };
            i.error("Gemini API error", {
                status: r.status,
                body: apiError.message
            }, "GeminiService");
            if (400 === r.status) {
                const error = new Error(`AI request failed: ${apiError.message || "Unknown error"}`);
                error.status = 400;
                throw error;
            }
            const error = r.status >= 500 && apiError.message ? new Error(`AI service error (${r.status}): ${apiError.message}`) : new Error("AI service temporarily unavailable. Please try again later.");
            error.status = r.status, error.retryAfterMs = retryHintMs(r, apiError.raw), error.model = e;
            throw error;
        }
        const l = await r.json(), c = l?.candidates?.[0]?.content?.parts?.[0]?.text;
        return {
            ok: !0,
            status: 200,
            text: c || void 0,
            model: e
        };
    }
    // Detailed chat transport: same request/fallback rules as callModelChat, plus
    // streaming, usage metadata, finishReason and a configurable output cap.
    // opts.tools (Gemini function declarations) turns the call into a function-calling
    // round; opts.extraContents appends the tool turns built by the caller so far.
    // Tool rounds always run non-streamed: a functionCall part can be split across
    // SSE events, so parsing tools out of a stream is unsafe in v1.
    async callModelChatDetailed(e, t, n, a, s, o = {}) {
        const history = trimChatHistory(n, o), contents = history.map((e, t) => {
            const parts = [ {
                text: e.content
            } ];
            if (0 === t && "user" === e.role && s && s.length > 0) for (const image of s) parts.push({
                inlineData: {
                    mimeType: image.mimeType,
                    data: image.data
                }
            });
            return {
                role: "assistant" === e.role ? "model" : "user",
                parts: parts
            };
        });
        // Gemini requires a user-first conversation and a function-call turn
        // must follow a user turn or a function response. The tool loop can
        // append a model functionCall turn on the second round, when the
        // original history was empty (the AI explanation has no chat history),
        // so the placeholder user turn has to come BEFORE the tool turns.
        if (0 === contents.length) contents.push({
            role: "user",
            parts: [ { text: "Follow the instructions in the system prompt." } ]
        });
        Array.isArray(o.extraContents) && contents.push(...o.extraContents);
        const tools = Array.isArray(o.tools) && o.tools.length > 0 ? o.tools : null,
            stream = !!o.stream && !tools,
            url = stream ? `https://generativelanguage.googleapis.com/v1beta/models/${e}:streamGenerateContent?alt=sse` : `https://generativelanguage.googleapis.com/v1beta/models/${e}:generateContent`;
        i.info("AI request", {
            model: e,
            tools: tools ? tools.length : 0,
            historyMessages: history.length,
            historyChars: history.reduce((total, message) => total + chatMessageTextLength(message), 0),
            stream: stream
        }, "AI");
        const response = await fetch(url, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "x-goog-api-key": a
            },
            body: JSON.stringify({
                systemInstruction: {
                    parts: [ {
                        text: t
                    } ]
                },
                contents: contents,
                ...(tools ? { tools: [ { functionDeclarations: tools } ] } : {}),
                // Tool mode for this request:
                // - forced first call (opts.forceFirstToolCall on round 0): ANY
                //   makes the model call a tool before it may answer, so the
                //   explanation gathers evidence instead of skipping it. Only
                //   the first round; later rounds fall back to AUTO.
                // - forced-text round: tools stay declared so the history stays
                //   valid, but the model may not call them again. It always
                //   wins over the first-call force.
                ...(tools && o.forceFirstToolCall && 0 === o.toolRound && !o.forceText
                    ? { toolConfig: { functionCallingConfig: { mode: "ANY" } } }
                    : o.forceText
                        ? { toolConfig: { functionCallingConfig: { mode: "NONE" } } }
                        : {}),
                generationConfig: {
                    temperature: .4,
                    topP: .95,
                    maxOutputTokens: o.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS
                }
            }),
            signal: o.signal
        });
        if (429 === response.status) {
            const apiError = await readApiError(response, a);
            return {
                ok: !1,
                status: 429,
                rateLimited: !0,
                message: apiError.message,
                retryAfterMs: retryHintMs(response, apiError.raw)
            };
        }
        if (!response.ok) {
            const apiError = await readApiError(response, a);
            i.warn("AI request error", {
                model: e,
                status: response.status,
                message: apiError.message
            }, "AI");
            if (400 === response.status && apiError.raw.includes("API_KEY_INVALID")) throw new Error("Invalid Gemini API key. Please check your key in Settings → AI Features.");
            if (400 === response.status && isContextLengthError(apiError.raw)) throw createContextLengthError();
            if (404 === response.status) return {
                ok: !1,
                status: 404,
                rateLimited: !1,
                modelNotFound: !0
            };
            if (403 === response.status) return {
                ok: !1,
                status: 403,
                unauthorized: !0,
                message: apiError.message
            };
            i.error("Gemini API error", {
                status: response.status,
                body: apiError.message
            }, "GeminiService");
            if (400 === response.status) {
                const error = new Error(`AI request failed: ${apiError.message || "Unknown error"}`);
                error.status = 400;
                throw error;
            }
            const error = response.status >= 500 && apiError.message ? new Error(`AI service error (${response.status}): ${apiError.message}`) : new Error("AI service temporarily unavailable. Please try again later.");
            error.status = response.status, error.retryAfterMs = retryHintMs(response, apiError.raw), error.model = e;
            throw error;
        }
        if (stream) {
            const state = {
                text: "",
                usage: null,
                finishReason: null,
                emitted: 0
            };
            try {
                await readSseStream(response.body, o.onToken || (() => {}), state);
            } catch (error) {
                if (isAbortError(error) || o.signal?.aborted) throw createAbortError(error);
                const wrapped = error instanceof Error ? error : new Error(String(error));
                throw wrapped.emittedTokens = state.emitted, wrapped;
            }
            if (o.signal?.aborted) throw createAbortError();
            return {
                ok: !0,
                status: 200,
                text: state.text || void 0,
                usage: state.usage,
                finishReason: state.finishReason,
                model: e
            };
        }
        const payload = await response.json(), candidate = payload?.candidates?.[0], parts = candidate?.content?.parts,
            text = Array.isArray(parts) ? parts.map(e => "string" == typeof e?.text ? e.text : "").join("") : "",
            functionCalls = Array.isArray(parts) ? parts.filter(part => part && part.functionCall && "string" == typeof part.functionCall.name).map(part => ({
                name: part.functionCall.name,
                args: part.functionCall.args ?? {}
            })) : [];
        return {
            ok: !0,
            status: 200,
            text: text || void 0,
            usage: payload?.usageMetadata ?? null,
            finishReason: candidate?.finishReason ?? null,
            model: e,
            contentParts: Array.isArray(parts) ? parts : [],
            functionCalls: functionCalls
        };
    }
    async generateChatResponse(e, t, n) {
        const opts = n || {}, i = this.getAllApiKeys(), maxOutputTokens = opts.maxOutputTokens,
            maxHistoryMessages = opts.maxHistoryMessages, maxHistoryChars = opts.maxHistoryChars;
        if (0 === i.length) throw new Error("No Gemini API key configured. Please add your API key in Settings → AI Features.");
        let a = [];
        if (opts.questionHtml || opts.imageUrls?.length) {
            const e = opts.imageUrls?.length ? opts.imageUrls : this.extractImageUrls(opts.questionHtml || "");
            e.length > 0 && (a = (await Promise.all(e.slice(0, 3).map(e => this.fetchImageAsBase64(e, opts.signal)))).filter(e => null !== e));
        }
        const s = this.getAvailableModels(), log = createAttemptLog(),
            retryState = { pendingDelayMs: 0, pendingSource: "", waitedMs: 0 };
        for (const l of s) for (const key of i) {
            if (this.isKeyRateLimited(key) || this.isModelKeyRateLimited(l, key)) continue;
            try {
                await waitBeforeRetry(retryState, opts);
                log.attempts += 1;
                const attempt = await this.callModelChat(l, e, t, key, a.length > 0 ? a : void 0, { maxOutputTokens: maxOutputTokens, maxHistoryMessages: maxHistoryMessages, maxHistoryChars: maxHistoryChars, signal: opts.signal });
                if (attempt.modelNotFound) {
                    this.markRateLimited(l), log.lastError = new Error(`Model ${l} not available`);
                    break;
                }
                if (attempt.unauthorized) {
                    log.unauthorized = unauthorizedError(l, attempt.message);
                    break;
                }
                if (attempt.rateLimited) {
                    this.noteRateLimited(log, s.length, key, l, attempt.message), noteRetryableFailure(retryState, attempt.retryAfterMs, log.attempts);
                    continue;
                }
                if (!attempt.text) throw new Error("Empty response from AI. Please try again.");
                return attempt.text;
            } catch (r) {
                const o = r instanceof Error ? r : new Error(String(r));
                if (isAbortError(o) || opts.signal?.aborted) throw createAbortError(o);
                if (o.contextLengthExceeded) throw o;
                if (o.message.includes("API key")) throw o;
                "number" == typeof o.status && (log.triedModels.add(l), o.status >= 500 && noteRetryableFailure(retryState, o.retryAfterMs, log.attempts));
                recordAttemptFailure(log, o);
                continue;
            }
        }
        throw finalAttemptError(log, s, this.getRateLimitCooldownMs());
    }
    async generateChatResponseDetailed(e, t, n) {
        const opts = n || {}, keys = this.getAllApiKeys();
        if (0 === keys.length) throw new Error("No Gemini API key configured. Please add your API key in Settings → AI Features.");
        let images = [];
        if (opts.questionHtml || opts.imageUrls?.length) {
            const urls = opts.imageUrls?.length ? opts.imageUrls : this.extractImageUrls(opts.questionHtml || "");
            urls.length > 0 && (images = (await Promise.all(urls.slice(0, 3).map(e => this.fetchImageAsBase64(e, opts.signal)))).filter(e => null !== e));
        }
        const tools = Array.isArray(opts.tools) && opts.tools.length > 0 ? opts.tools : null,
            maxToolRounds = Number.isInteger(opts.maxToolRounds) && opts.maxToolRounds >= 0 ? opts.maxToolRounds : 3,
            // Force a tool call on the very first model request only (the
            // explanation sets it when any source is available). Ignored
            // without tools, and never combined with the forced-text round.
            forceFirstToolCall = opts.forceFirstToolCall === true,
            models = this.getAvailableModels(), log = createAttemptLog(),
            retryState = { pendingDelayMs: 0, pendingSource: "", waitedMs: 0 };
        let streamMode = !!opts.stream && !tools;
        for (const model of models) keyLoop: for (const key of keys) {
            if (this.isKeyRateLimited(key) || this.isModelKeyRateLimited(model, key)) continue;
            // Tool rounds have real side effects (library queries, retrieved
            // documents, the session budget), so once one has run this attempt
            // is terminal: a retry would re-execute the same tools from the
            // reset history and could exhaust the budget.
            let toolRounds = 0, toolsDropped = false, forceText = false;
            try {
                // Tool turns are per attempt: a retry on another model/key starts
                // again from the original history, never from a half-finished loop.
                let extraContents = [], activeTools = tools;
                for (;;) {
                    let result;
                    try {
                        await waitBeforeRetry(retryState, opts);
                        log.attempts += 1;
                        result = await this.callModelChatDetailed(model, e, t, key, images.length > 0 ? images : void 0, {
                            stream: streamMode,
                            signal: opts.signal,
                            onToken: opts.onToken,
                            maxOutputTokens: opts.maxOutputTokens,
                            maxHistoryMessages: opts.maxHistoryMessages,
                            maxHistoryChars: opts.maxHistoryChars,
                            tools: activeTools,
                            forceText: forceText,
                            forceFirstToolCall: forceFirstToolCall,
                            toolRound: toolRounds,
                            extraContents: extraContents
                        });
                    } catch (streamError) {
                        if (isAbortError(streamError) || opts.signal?.aborted) throw createAbortError(streamError);
                        // A 400 on a tools request means the model rejected the tool
                        // declarations (bad schema, unsupported combination). Tools are
                        // an enhancement, not the point of the request: retry ONCE on
                        // the same model/key without them, from the original history.
                        // Never after a tool round: its side effects already happened.
                        if (!toolsDropped && 0 === toolRounds && activeTools && 400 === streamError?.status) {
                            toolsDropped = !0, activeTools = null, extraContents = [];
                            i.info("AI tools dropped", { reason: "400" }, "AI");
                            continue;
                        }
                        // Mid-stream failure policy: tokens already handed to onToken cannot
                        // be recalled, so replaying a retry would silently duplicate them.
                        // If anything was emitted the failure is fatal; if the stream died
                        // before the first token, retry ONCE non-streamed on the next
                        // candidate (streamMode stays off for the rest of the call).
                        if (streamMode && "number" == typeof streamError.emittedTokens) {
                            if (streamError.emittedTokens > 0) throw streamError;
                            streamMode = !1, recordAttemptFailure(log, streamError);
                            "number" == typeof streamError.status && (log.triedModels.add(model), streamError.status >= 500 && noteRetryableFailure(retryState, streamError.retryAfterMs, log.attempts));
                            continue keyLoop;
                        }
                        throw streamError;
                    }
                    if (result.modelNotFound) {
                        const notFound = new Error(`Model ${model} not available`);
                        this.markRateLimited(model), log.lastError = notFound;
                        if (toolRounds > 0) throw notFound;
                        break keyLoop;
                    }
                    if (result.unauthorized) {
                        const forbidden = unauthorizedError(model, result.message);
                        log.unauthorized = forbidden;
                        if (toolRounds > 0) throw forbidden;
                        break keyLoop;
                    }
                    if (result.rateLimited) {
                        this.noteRateLimited(log, models.length, key, model, result.message);
                        const limited = rateLimitError(model, result.message);
                        if (toolRounds > 0) throw limited;
                        noteRetryableFailure(retryState, result.retryAfterMs, log.attempts);
                        continue keyLoop;
                    }
                    const finishReason = result.finishReason ?? null, truncated = finishReason === TRUNCATING_FINISH_REASON,
                        terminal = truncated || NON_RETRYABLE_FINISH_REASONS.has(finishReason),
                        functionCalls = result.functionCalls || [];
                    if (!result.text && 0 === functionCalls.length && !terminal) throw new Error("Empty response from AI. Please try again.");
                    if (0 === functionCalls.length) {
                        i.info("AI response", {
                            model: model,
                            chars: (result.text || "").length,
                            finishReason: finishReason,
                            truncated: truncated,
                            toolRounds: toolRounds,
                            toolsDropped: toolsDropped
                        }, "AI");
                        return {
                            text: result.text || "",
                            usage: result.usage ?? null,
                            finishReason: finishReason,
                            truncated: truncated,
                            model: model,
                            toolRounds: toolRounds,
                            toolsDropped: toolsDropped
                        };
                    }
                    if (toolRounds >= maxToolRounds) {
                        if (result.text) {
                            i.info("AI response", {
                                model: model,
                                chars: result.text.length,
                                finishReason: finishReason,
                                truncated: truncated,
                                toolRounds: toolRounds,
                                toolsDropped: toolsDropped
                            }, "AI");
                            return {
                                text: result.text,
                                usage: result.usage ?? null,
                                finishReason: finishReason,
                                truncated: truncated,
                                model: model,
                                toolRounds: toolRounds
                            };
                        }
                        // The model wants another tool but the cap is reached.
                        // Drop tools for the rest of this attempt and let it
                        // answer from the results already gathered instead of
                        // failing the whole request. Tools stay declared (the
                        // history is valid) but mode NONE forbids another call,
                        // and the explicit nudge is stronger than the mode alone.
                        if (!forceText) {
                            i.info("AI forced answer", { round: toolRounds }, "AI");
                            forceText = true;
                            const nudge = {
                                text: "Tool budget exhausted. Answer the question now using the results above. Do not call more tools."
                            };
                            const last = extraContents[extraContents.length - 1];
                            if (last && last.role === "user") {
                                last.parts = [ ...(last.parts || []), nudge ];
                            } else {
                                extraContents.push({ role: "user", parts: [ nudge ] });
                            }
                            continue;
                        }
                        const exhausted = new Error("AI did not produce an answer after tool use.");
                        // Deliberately terminal: replaying the loop on every model/key
                        // would repeat the tool calls (and their cost) with no new input.
                        exhausted.toolLoopExhausted = !0;
                        throw exhausted;
                    }
                    i.info("AI tool round", {
                        round: toolRounds + 1,
                        calls: functionCalls.map(call => call.name),
                        toolRounds: toolRounds
                    }, "AI");
                    toolRounds += 1;
                    const responseParts = [];
                    for (const call of functionCalls) {
                        "function" == typeof opts.onToolCall && opts.onToolCall(call.name, call.args);
                        let outcome, response;
                        try {
                            outcome = "function" == typeof opts.executeTool ? await opts.executeTool(call.name, call.args) : {
                                ok: !1,
                                error: "No tool executor configured."
                            };
                            response = outcome && !1 === outcome.ok ? {
                                error: toolErrorReason(outcome)
                            } : {
                                result: outcome
                            };
                        } catch (toolError) {
                            outcome = toolError, response = {
                                error: toolErrorReason(toolError)
                            };
                        }
                        "function" == typeof opts.onToolResult && opts.onToolResult(call.name, outcome);
                        responseParts.push({
                            functionResponse: {
                                name: call.name,
                                response: response
                            }
                        });
                    }
                    // The model turn goes back exactly as returned (functionCall parts
                    // included), followed by one user turn with every functionResponse.
                    extraContents.push({
                        role: "model",
                        parts: result.contentParts
                    }), extraContents.push({
                        role: "user",
                        parts: responseParts
                    });
                }
            } catch (error) {
                if (isAbortError(error) || opts.signal?.aborted) throw createAbortError(error);
                // The no-tools retry already ran and failed: surface its error
                // instead of replaying it on another model/key.
                if (toolsDropped) throw error;
                // A tool already ran: never replay the loop on another model/key.
                if (toolRounds > 0) throw error;
                if ("number" == typeof error.emittedTokens && error.emittedTokens > 0) throw error;
                if (error?.toolLoopExhausted) throw error;
                const normalized = error instanceof Error ? error : new Error(String(error));
                if (normalized.contextLengthExceeded) throw normalized;
                if (normalized.message.includes("API key")) throw normalized;
                // A malformed request fails the same way on every model/key.
                // After the one optional no-tools retry (above), stop the chain.
                if (400 === normalized.status) throw normalized;
                "number" == typeof normalized.status && (log.triedModels.add(model), normalized.status >= 500 && noteRetryableFailure(retryState, normalized.retryAfterMs, log.attempts));
                recordAttemptFailure(log, normalized);
                continue;
            }
        }
        throw finalAttemptError(log, models, this.getRateLimitCooldownMs());
    }
    async testApiKey(e) {
        try {
            const t = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL_CHAIN[0]}:generateContent`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "x-goog-api-key": e
                },
                body: JSON.stringify({
                    contents: [ {
                        parts: [ {
                            text: 'Respond with only the word "ok"'
                        } ]
                    } ],
                    generationConfig: {
                        maxOutputTokens: 10
                    }
                })
            });
            if (!t.ok) {
                const e = await t.text().catch(() => "");
                return 400 === t.status || 403 === t.status ? {
                    valid: !1,
                    error: "Invalid API key"
                } : {
                    valid: !1,
                    error: `API error ${t.status}: ${e.slice(0, 100)}`
                };
            }
            return {
                valid: !0
            };
        } catch (t) {
            return {
                valid: !1,
                error: t instanceof Error ? t.message : "Network error"
            };
        }
    }
    parseSteps(e) {
        let t, n = e.trim();
        n.startsWith("```") && (n = n.replace(/^```(?:json)?\s*\n?/, "").replace(/\n?```\s*$/, ""));
        try {
            t = JSON.parse(n);
        } catch {
            throw new Error("Failed to parse AI response. The model returned invalid JSON.");
        }
        if (!Array.isArray(t) || 0 === t.length) throw new Error("AI returned an empty or invalid walkthrough.");
        const i = new Set([ "clinical_reasoning", "lab_analysis", "image_analysis", "high_yield" ]), a = t.filter(e => e && "string" == typeof e.type && i.has(e.type) && "string" == typeof e.content && e.content.length > 0).map(e => ({
            type: e.type,
            title: "string" == typeof e.title ? e.title : "Clinical Reasoning Walkthrough",
            content: e.content,
            highlightText: "string" == typeof e.highlightText && e.highlightText.length > 5 ? e.highlightText : void 0
        }));
        if (0 === a.length) throw new Error("AI response did not contain valid walkthrough steps.");
        return a;
    }
    clearCache() {
        this.cache.clear();
    }
};

t(GeminiClientClass, "instance"), t(GeminiClientClass, "MAX_PERSISTED", 100), t(GeminiClientClass, "MAX_CHAT_HISTORIES", 200);

const geminiClient = GeminiClientClass.getInstance();

// AI chat + walkthroughs are session-only (RAM). Purge any legacy persisted copies.
try {
    localStorage.removeItem(n.AI_WALKTHROUGHS), localStorage.removeItem(n.AI_CHAT_HISTORY); // best-effort cleanup
} catch {}

export { geminiClient };