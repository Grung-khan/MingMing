// ai-diagnostics.js - pure, UI-free builders for the AI diagnostics rows.
//
// Both AI surfaces (the question-bank AI tab and the reader pane) show the same
// kind of snapshot: counts and state only, never a stem, an article body, a key
// or a path. This module owns that vocabulary so the two surfaces cannot drift.
//
// No DOM, no storage, no network, no AI calls. Every entry point is defensive:
// malformed input yields a safe default, never an exception.

export const QUESTION_REFERENCE_STATES = Object.freeze({
    IDLE: "idle",
    LOADING: "loading",
    READY: "ready",
    NONE: "none",
    UNAVAILABLE: "unavailable",
    ERROR: "error",
});

const ERROR_LABEL_MAX = 80;
const STATE_VALUES = new Set(Object.values(QUESTION_REFERENCE_STATES));

// A path-like token: a drive root, a UNC share, an absolute/relative path or a
// home shortcut. Errors can quote a database location, and diagnostics must
// never print one.
const PATH_TOKEN = /(?:[A-Za-z]:[\\/]|\\\\|\/|~\/|\.\.?\/)[^\s'"`,;:)\]}]*/g;

// ---------------------------------------------------------------------------
// Value helpers
// ---------------------------------------------------------------------------

function asObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function truncate(value, max, marker = "...") {
    if (value.length <= max) return value;
    if (max <= marker.length) return value.slice(0, max);
    return `${value.slice(0, max - marker.length).trimEnd()}${marker}`;
}

// A non-negative integer, or 0. Never throws, even for a symbol.
function countOf(value) {
    let number = 0;
    if (typeof value === "number") number = value;
    else if (typeof value === "string" && value.trim()) number = Number(value);
    else if (typeof value === "boolean") number = value ? 1 : 0;
    else if (typeof value === "bigint") number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return 0;
    return Math.floor(number);
}

function countText(value) {
    return String(countOf(value));
}

function text(value, fallback = "none") {
    if (typeof value === "string") {
        const trimmed = value.trim();
        return trimmed || fallback;
    }
    if (typeof value === "number" && Number.isFinite(value)) return String(value);
    if (typeof value === "boolean") return value ? "yes" : "no";
    if (typeof value === "bigint") return String(value);
    return fallback;
}

function onOff(value) {
    return value ? "on" : "off";
}

function yesNo(value) {
    return value ? "yes" : "no";
}

function joinParts(parts, fallback) {
    const kept = parts.map((part) => (typeof part === "string" ? part.trim() : "")).filter(Boolean);
    return kept.length > 0 ? kept.join(" · ") : fallback;
}

// One line, paths removed, at most 80 characters. `fallback` is returned when
// there is nothing to show.
function shortError(value, fallback = "unknown") {
    let raw = "";
    if (typeof value === "string") raw = value;
    else if (value instanceof Error) raw = value.message;
    else if (value !== null && value !== undefined) raw = String(value);
    const oneLine = raw.replace(/\s+/g, " ").trim();
    if (!oneLine) return fallback;
    const noPaths = oneLine.replace(PATH_TOKEN, "[path]").replace(/\s+/g, " ").trim();
    return truncate(noPaths, ERROR_LABEL_MAX);
}

// ---------------------------------------------------------------------------
// Question references
// ---------------------------------------------------------------------------

function normalizedState(value) {
    return typeof value === "string" && STATE_VALUES.has(value.toLowerCase())
        ? value.toLowerCase()
        : QUESTION_REFERENCE_STATES.IDLE;
}

// The label contract: state first, count only where the state makes it mean
// something. An error is shortened, never echoed whole.
export function questionReferencesLabel(input = {}) {
    const source = asObject(input);
    const state = normalizedState(source.state);
    const count = countOf(source.count);
    switch (state) {
        case QUESTION_REFERENCE_STATES.LOADING:
            return "loading";
        case QUESTION_REFERENCE_STATES.NONE:
            return "none in bank";
        case QUESTION_REFERENCE_STATES.READY:
            return count > 0 ? `${count} · loaded` : "none in bank";
        case QUESTION_REFERENCE_STATES.UNAVAILABLE:
            return "not loaded (bank not local)";
        case QUESTION_REFERENCE_STATES.ERROR:
            // Cap the whole label, so the short error is always within 80.
            return truncate(`error: ${shortError(source.error)}`, ERROR_LABEL_MAX);
        case QUESTION_REFERENCE_STATES.IDLE:
        default:
            return "not loaded";
    }
}

// Legacy callers report `{ count, ready, error }` instead of a state.
function referenceInput(value) {
    const references = asObject(value);
    let state = references.state;
    if (!(typeof state === "string" && STATE_VALUES.has(state.toLowerCase()))) {
        if (references.ready === true) state = QUESTION_REFERENCE_STATES.READY;
        else if (references.ready === false && countOf(references.count) > 0) state = QUESTION_REFERENCE_STATES.LOADING;
        else if (references.error) state = QUESTION_REFERENCE_STATES.ERROR;
        else state = QUESTION_REFERENCE_STATES.IDLE;
    }
    return { count: references.count, state, error: references.error };
}

// ---------------------------------------------------------------------------
// Ratio and tool-session guard
// ---------------------------------------------------------------------------

export function formatRatio(value, max) {
    return `${countOf(value)}/${countOf(max)}`;
}

// True only when the confined library session is bound to what the UI shows:
// the selection resolved to a database id, the key matches, no switch is in
// flight, and grounding is not explicitly off. `undefined` grounding passes.
export function toolSessionGuard(input = {}) {
    const source = asObject(input);
    const selected = asObject(source.selected);
    const hasDbId = Boolean(selected.dbId);
    const selectedKey = selected.key;
    const libraryKey = source.libraryKey;
    const keyMatches =
        selectedKey !== undefined &&
        selectedKey !== null &&
        libraryKey !== undefined &&
        libraryKey !== null &&
        String(selectedKey) === String(libraryKey);
    return hasDbId && keyMatches && !source.busy && source.grounding !== false;
}

// ---------------------------------------------------------------------------
// Shared row pieces
// ---------------------------------------------------------------------------

function libraryNameOf(library) {
    const selected = asObject(library.selected);
    return text(library.libraryName, "") || text(library.name, "") || text(selected.name, "");
}

function libraryKeyOf(library) {
    const selected = asObject(library.selected);
    return text(library.libraryKey, "") || text(library.key, "") || text(selected.key, "");
}

function roundsText(source) {
    return formatRatio(source.toolRounds, source.maxToolRounds);
}

function offeredText(value) {
    if (typeof value === "boolean") return yesNo(value);
    return countText(value);
}

function aiStatusText(source) {
    if (typeof source.aiStatus === "string" && source.aiStatus.trim()) return source.aiStatus.trim();
    const available = source.available !== undefined ? source.available : source.aiAvailable;
    if (available === true) return "available";
    return "off";
}

function explanationText(value) {
    if (typeof value === "string") return text(value, "idle");
    const explanation = asObject(value);
    const status = text(explanation.status, "idle");
    const error = shortError(explanation.error, "");
    return error ? `${status} · ${error}` : status;
}

function prefetchText(value) {
    if (value === true) return "on · idle";
    if (value === false) return "off";
    const prefetch = asObject(value);
    if (!prefetch.enabled) return "off";
    return `on · ${text(prefetch.status, "idle")}`;
}

// ---------------------------------------------------------------------------
// Question-bank groups
// ---------------------------------------------------------------------------

export function buildQbankDiagnosticGroups(input = {}) {
    const source = asObject(input);
    const library = asObject(source.library);
    const explanation = asObject(source.explanation);
    const toolStats = asObject(source.toolStats);
    const quote = asObject(source.quote !== undefined ? source.quote : explanation.quote);
    const independentReview = Boolean(source.independentReview);
    const officialContext =
        typeof source.officialContext === "boolean"
            ? source.officialContext
                ? "shown"
                : "hidden"
            : independentReview
              ? "hidden"
              : "shown";
    const sessionActive = toolSessionGuard({
        selected: library.selected,
        busy: library.busy,
        libraryKey: library.libraryKey,
        grounding: library.grounding !== undefined ? library.grounding : source.grounding,
    });
    const toolsOffered = source.toolsOffered !== undefined ? source.toolsOffered : source.toolsCount;
    const resolved = Boolean(asObject(library.selected).dbId || library.dbId);
    const libraryIdentity = joinParts([libraryNameOf(library), libraryKeyOf(library)], "");
    const libraryLabel = libraryIdentity
        ? `${libraryIdentity} · ${resolved ? "resolved" : "unresolved"}`
        : resolved
          ? "resolved"
          : "not selected";
    return [
        {
            title: "Status",
            rows: [
                ["AI status", aiStatusText(source)],
                ["AI explanation", explanationText(source.explanation)],
                ["Prefetch", prefetchText(source.prefetch)],
            ],
        },
        {
            title: "Question",
            rows: [
                ["Question references", questionReferencesLabel(referenceInput(source.references))],
                ["Independent review", onOff(independentReview)],
                ["Provided context", officialContext],
            ],
        },
        {
            title: "Library",
            rows: [
                [
                    "Library",
                    libraryLabel,
                ],
                ["Tools offered", offeredText(toolsOffered)],
                ["Tool session", sessionActive ? "active" : "inactive"],
                ["Tool rounds", roundsText(source)],
                ["Tool calls", countText(source.toolCalls !== undefined ? source.toolCalls : toolStats.calls)],
                ["Retrieved chars", countText(source.retrievedChars)],
                ["Library sources", countText(source.librarySources)],
            ],
        },
        {
            title: "Quotes",
            rows: [
                ["Quote sources", countText(quote.sources)],
                ["Quotes matched", countText(quote.matched)],
                ["Unverified quotes", countText(quote.unverified)],
            ],
        },
        {
            title: "Errors",
            rows: [["Last AI error", shortError(source.lastError, "none")]],
        },
    ];
}

// ---------------------------------------------------------------------------
// Reader groups
// ---------------------------------------------------------------------------

export function buildReaderDiagnosticGroups(input = {}) {
    const source = asObject(input);
    const library = asObject(source.library);
    const article = asObject(source.article);
    const section = asObject(source.section);
    const articleId = source.articleId !== undefined ? source.articleId : article.id;
    const articleTitle = source.articleTitle !== undefined ? source.articleTitle : article.title;
    const sectionLabel = source.sectionLabel !== undefined ? source.sectionLabel : section.label;
    const sectionChars = source.sectionChars !== undefined ? source.sectionChars : section.chars;
    const sectionSource = text(
        source.sectionSource !== undefined ? source.sectionSource : section.source,
        "none",
    );
    const toolsOffered = source.toolsOffered !== undefined ? source.toolsOffered : source.toolsDeclared;
    const libraryStatus =
        source.libraryStatus !== undefined ? source.libraryStatus : library.status;
    const lastError = source.lastAiError !== undefined ? source.lastAiError : source.lastError;
    return [
        {
            title: "Article",
            rows: [
                ["Article", joinParts([text(articleId, ""), text(articleTitle, "")], "none")],
                [
                    "Section",
                    `${text(sectionLabel, "none")} · ${countText(sectionChars)} chars · ${sectionSource}`,
                ],
            ],
        },
        {
            title: "Library",
            rows: [
                ["Library", joinParts([libraryNameOf(library), libraryKeyOf(library)], "none")],
                ["Library status", text(libraryStatus, "none")],
                ["Tools offered", offeredText(toolsOffered)],
                ["Tool rounds", roundsText(source)],
                ["Tool calls", countText(source.toolCalls)],
                ["Retrieved chars", countText(source.retrievedChars)],
                ["Library sources", countText(source.librarySources)],
            ],
        },
        {
            title: "AI",
            rows: [
                ["Grounding", onOff(Boolean(source.grounding))],
                ["Independent review", onOff(Boolean(source.independentReview))],
                ["Last AI error", shortError(lastError, "none")],
            ],
        },
        {
            title: "Technical",
            rows: [
                // An opaque id supplied by the caller is shown as-is; this
                // module never builds or resolves a path itself.
                ["DB id", text(source.dbId, "none")],
                ["Registered", yesNo(Boolean(source.registered))],
                ["Section source", sectionSource],
            ],
        },
    ];
}
