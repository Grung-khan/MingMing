// Pure qbank session helpers: no React, no DOM, no storage.
//
// These are the decisions the session screens used to make inline. Keeping
// them pure means the same rule can be unit-tested without a browser, and a
// screen cannot drift from the loader that builds its pool.
//
// The one rule every helper here protects: a linked question set is ONE unit.
// Its members are never split by a batch boundary, a filter, or a re-order.

import { extendSlicePastSet } from "./question-sets.js";

// The four progress states the status filter knows about. A filter that
// names fewer than all four narrows the pool; naming all four is a no-op.
const ANSWER_STATUSES = Object.freeze([
    "not-answered",
    "answered-incorrect",
    "answered-correct",
    "answered-hints",
]);

// Progress-storage families that hold qbank DATA (answers, sessions, caches,
// aggregates). A reset wipes these; a preference key is never in this list.
const QBANK_DATA_FAMILIES = Object.freeze([
    "qbank_session_cache",
    "qbank_answers_cache",
    "qbank_active_sessions",
    "qbank_progress_cache",
    "qbank_stats_cache",
    "qbank_pending_answers",
    "qbank_pending_progress",
    "qbank_session_qorder",
    "qbank_session_time",
    "usmle_exam_state",
    "qbank_progress",
    "qbank_scoped_migration_done",
    "qbank_session_epc_impact_cache",
    "qbank_subject_stats",
    "qbank_quiz_sid",
]);

const DEFAULT_DIFFICULTIES = Object.freeze([ 1, 2, 3, 4, 5 ]);
const DEFAULT_QUESTION_COUNT = 40;

function asArray(value) {
    return Array.isArray(value) ? value : [];
}

// Order rows by an explicit id order.
//
// Invariant: the requested order wins; a requested id with no row is simply
// skipped, and rows the request did not name keep their input order at the
// end. Ids are compared as strings so 7 and "7" are the same question.
export function orderRowsByIds(rows, ids) {
    const list = asArray(rows);
    const rank = new Map();
    asArray(ids).forEach((id, index) => {
        const key = String(id);
        if (!rank.has(key)) rank.set(key, index);
    });
    const ordered = [];
    const extra = [];
    list.forEach((row, index) => {
        const id = row && row.id !== undefined && row.id !== null ? String(row.id) : null;
        const position = id === null ? undefined : rank.get(id);
        if (position === undefined) extra.push(row);
        else ordered.push({ row, position, index });
    });
    ordered.sort((a, b) => a.position - b.position || a.index - b.index);
    return ordered.map(entry => entry.row).concat(extra);
}

// One batch of an explicitly requested order.
//
// Invariant: a batch never ends in the middle of a linked set. When `keyOf`
// returns a set key for neighbouring ids, the end grows until the set is whole
// (exactly what the session loader does with extendSlicePastSet).
export function batchIds(ids, offset, limit, keyOf) {
    const list = asArray(ids);
    const start = Math.max(0, Math.floor(Number(offset) || 0));
    const size = Math.max(0, Math.floor(Number(limit) || 0));
    if (size === 0 || start >= list.length) return [];
    const end = Math.min(list.length, start + size);
    return list.slice(start, extendSlicePastSet(list, end, keyOf));
}

// Append a batch to the order already requested.
//
// Invariant: no id appears twice, and the first appearance keeps its place.
// The original id value is kept (a numeric id stays numeric).
export function mergeRequestedOrder(previous, batch) {
    const merged = [];
    const seen = new Set();
    for (const source of [ previous, batch ]) {
        for (const id of asArray(source)) {
            if (id === undefined || id === null) continue;
            const key = String(id);
            if (seen.has(key)) continue;
            seen.add(key);
            merged.push(id);
        }
    }
    return merged;
}

// Client-side marked/status filter, identical to the copies in the session
// loader and the setup screen.
//
// Invariant: `markedOnly` keeps only marked questions; a status list keeps a
// question when ANY named status matches. A full status list (all four) is a
// no-op, because that is "everything". `progressFor(row)` returns
// { marked, attempts, correct, usedHint } for one row.
export function filterRowsByProgress(rows, opts, progressFor) {
    const list = asArray(rows);
    const options = opts && typeof opts === "object" ? opts : {};
    const readProgress = typeof progressFor === "function" ? progressFor : () => null;
    const markedOnly = options.markedOnly === true;
    const statuses = asArray(options.statuses);
    const statusFilterActive = statuses.length > 0 && statuses.length < ANSWER_STATUSES.length;
    if (!markedOnly && !statusFilterActive) return list.slice();
    return list.filter(row => {
        const progress = readProgress(row) || {};
        if (markedOnly && progress.marked !== true) return false;
        if (!statusFilterActive) return true;
        for (const status of statuses) {
            if (status === "not-answered" && (!progress.attempts || progress.attempts === 0)) return true;
            if (status === "answered-correct" && progress.correct === true) return true;
            if (status === "answered-incorrect" && progress.correct === false) return true;
            if (status === "answered-hints" && progress.correct === true && progress.usedHint === true) return true;
        }
        return false;
    });
}

// The key progress is stored under for a bank.
//
// Invariant: a real bank name always wins; only an empty name falls back to
// the numeric bank id (as a string). The stored string never changes shape
// between a read and a write, or saved progress is orphaned.
export function progressBankKey({ questionBankName, bankId } = {}) {
    if (questionBankName) return String(questionBankName);
    return bankId === undefined || bankId === null ? "" : String(bankId);
}

// Parse a pasted QID list.
//
// Invariant: an id is a positive integer, appears once, and keeps the order
// the user typed. Commas, spaces, tabs and newlines are all separators; text
// that is not a whole positive integer is dropped.
export function parseQidList(text) {
    if (text === undefined || text === null) return [];
    const seen = new Set();
    const ids = [];
    for (const token of String(text).split(/[\s,]+/)) {
        if (!/^\d+$/.test(token)) continue;
        const id = Number(token);
        if (!Number.isSafeInteger(id) || id <= 0 || seen.has(id)) continue;
        seen.add(id);
        ids.push(id);
    }
    return ids;
}

// Keep only QIDs the bank actually has.
//
// Invariant: the caller's order and id type survive; bank ids may be numbers
// or strings and are compared as strings. A QID the bank does not have is
// silently dropped, never turned into an empty session.
export function validQidList(parsed, bankIds) {
    const list = asArray(parsed);
    const available = new Set();
    const source = bankIds instanceof Set ? bankIds : asArray(bankIds);
    for (const id of source) {
        if (id === undefined || id === null) continue;
        available.add(String(id));
    }
    return list.filter(id => id !== undefined && id !== null && available.has(String(id)));
}

// Normalize a saved filter preset.
//
// Invariant: this never throws and always returns the full shape. Arrays stay
// arrays, enums stay inside their known values, and every missing field falls
// back to the setup-screen default -- a half-written preset cannot crash the
// screen or silently enable a filter.
export function normalizeFilterPreset(raw) {
    const preset = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
    const list = value => asArray(value).filter(item => item !== undefined && item !== null);
    const unique = values => [ ...new Set(values) ];

    const difficulties = unique(list(preset.difficulties).map(Number)
        .filter(value => Number.isInteger(value) && value >= 1 && value <= 5))
        .sort((a, b) => a - b);
    const statuses = unique(list(preset.statuses).filter(status => ANSWER_STATUSES.includes(status)));
    const questionCount = Math.floor(Number(preset.questionCount));

    return {
        disciplines: list(preset.disciplines),
        systems: list(preset.systems),
        topics: list(preset.topics),
        difficulties: difficulties.length > 0 ? difficulties : [ ...DEFAULT_DIFFICULTIES ],
        statuses: statuses.length > 0 ? statuses : [ ...ANSWER_STATUSES ],
        markedOnly: preset.markedOnly === true,
        imagesOnly: preset.imagesOnly === true,
        mode: preset.mode === "usmle" ? "usmle" : "study",
        questionCount: Number.isFinite(questionCount) && questionCount > 0 ? questionCount : DEFAULT_QUESTION_COUNT,
        qids: typeof preset.qids === "string" ? preset.qids : "",
    };
}

// Which ordering dimension still has nothing selected.
//
// Invariant: ordering by Subject/System needs at least one selected value in
// that dimension. Topic is only demanded when the topic filter is enabled AND
// Topic is an active ordering key; when `orderPriorities` is not supplied, an
// enabled topic filter counts as active (the setup screen's legacy check).
export function orderingMissingKey(state) {
    const screen = state && typeof state === "object" ? state : {};
    if (!screen.orderActive) return null;
    const count = value => asArray(value).length;
    if (count(screen.selectedDisciplines) === 0) return "Subject";
    if (count(screen.selectedSystems) === 0) return "System";
    const priorities = Array.isArray(screen.orderPriorities) ? screen.orderPriorities : null;
    const topicIsOrderKey = screen.topicFilterEnabled === true && (priorities === null || priorities.includes("topic"));
    if (topicIsOrderKey && count(screen.selectedTopics) === 0) return "Topic";
    return null;
}

// Whether a storage key belongs to qbank DATA and must be wiped on reset.
//
// Invariant: only the data families above match -- a family name itself or
// anything under it. Preferences (MM_qbank_*), highlights, article progress and
// unrelated keys are preserved.
export function shouldWipeQbankKey(key) {
    if (typeof key !== "string" || key.length === 0) return false;
    for (const family of QBANK_DATA_FAMILIES) {
        if (key === family || key.startsWith(`${family}_`)) return true;
    }
    return false;
}

// Reset Progress must not wipe qbank PREFERENCES (appearance/library maps,
// quiz settings, filter presets, session limits) -- only the DATA families
// shouldWipeQbankKey knows. The old broad "key contains qbank" loop took the
// preferences with it; the explicit family list keeps them.
export function wipeQbankDataKeys(storage) {
    if (!storage || typeof storage.removeItem !== "function") return 0;
    let removed = 0;
    for (const key of Object.keys(storage)) {
        if (!shouldWipeQbankKey(key)) continue;
        try {
            storage.removeItem(key);
            removed += 1;
        } catch {}
    }
    return removed;
}

// Group answer rows by session in one pass.
//
// Invariant: a row key is `<sessionId>__<questionId>`; every parseable answer
// object lands in its session's bucket in input order, and one bad row never
// aborts the pass. `entries` is an iterable of [key, rawValue] pairs (or a
// plain object of them); `parse(raw, key)` defaults to JSON.parse for strings.
// Canonical identity of each answer option: the option id in one direction,
// the answer key (falling back to the display label) in the other.
//
// Invariant: the maps only ever hold stringified values, and the first option
// that claims a key keeps it, so a duplicated label cannot shadow an earlier
// answer. The Amboss skin stores option ids while NBME and MingMing store
// answer keys, so this is the common vocabulary between them.
export function answerKeys(options) {
    const byId = new Map();
    const byKey = new Map();
    for (const option of asArray(options)) {
        if (!option) continue;
        const key = option.answer_key !== undefined && option.answer_key !== null
            ? option.answer_key
            : option.label;
        if (key === undefined || key === null) continue;
        const keyText = String(key);
        const id = option.id === undefined || option.id === null ? null : String(option.id);
        if (id !== null && !byId.has(id)) byId.set(id, keyText);
        if (!byKey.has(keyText)) byKey.set(keyText, id);
    }
    return { byId, byKey };
}

// Whether a finished session has anything to record.
//
// Invariant: an omitted answer is still an answer - a session where every
// question was skipped must record a 0% result, not vanish from history.
export function hasScorableAnswers(correct, incorrect, omitted) {
    return correct > 0 || incorrect > 0 || omitted > 0;
}

// Translate a stored answer into the canonical answer key.
//
// Invariant: a value that is an option id becomes that option's answer key; a
// value that is already a key (or anything unrecognised) passes through
// unchanged, so a half-loaded question never loses the user's answer.
export function resolveStoredAnswer(options, stored) {
    if (stored === undefined || stored === null || stored === "") return stored;
    const { byId } = answerKeys(options);
    const text = String(stored);
    return byId.get(text) ?? text;
}

export function groupAnswerRows(entries, parse) {
    const rows = entries && typeof entries[Symbol.iterator] === "function"
        ? entries
        : entries && typeof entries === "object" ? Object.entries(entries) : [];
    const read = typeof parse === "function"
        ? parse
        : value => typeof value === "string" ? JSON.parse(value) : value;
    const grouped = new Map();
    for (const entry of rows) {
        if (!entry) continue;
        const key = Array.isArray(entry) ? entry[0] : entry.key;
        const raw = Array.isArray(entry) ? entry[1] : entry.value;
        if (key === undefined || key === null) continue;
        const text = String(key);
        const separator = text.indexOf("__");
        if (separator <= 0) continue;
        const sessionId = text.slice(0, separator);
        let answer;
        try {
            answer = read(raw, text);
        } catch {
            continue;
        }
        if (!answer || typeof answer !== "object" || Array.isArray(answer)) continue;
        const bucket = grouped.get(sessionId);
        if (bucket) bucket.push(answer);
        else grouped.set(sessionId, [ answer ]);
    }
    return grouped;
}
