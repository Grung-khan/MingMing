// ----------------------------------------------------------------
// qbank-session-prefs.js — universal defaults for question-bank sessions
// ----------------------------------------------------------------
// Small, stored preferences that apply across every qbank (not per publisher).
// Today: the maximum number of questions allowed in one session.
//
// Imports: constants.js (LS_KEYS). Leaf module.
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";

// ---- MM_qbank_quiz_settings: the one read-modify-write path ----
// Several modules keep a small preference in this shared JSON blob. A write
// that replaces the blob drops every other module's key, so all reads and
// writes go through these two helpers. Unknown keys survive; a corrupt blob
// reads as empty instead of throwing.

export function readQuizSettings() {
    const store = {};
    try {
        const raw = localStorage.getItem(LS_KEYS.QBANK_QUIZ_SETTINGS);
        if (!raw) return store;
        const parsed = JSON.parse(raw);
        if (parsed) Object.assign(store, parsed);
    } catch (_) {
        return {};
    }
    return store;
}

/** Merge `patch` into the stored settings. Returns the merged store, or null when the write failed. */
export function updateQuizSettings(patch) {
    const store = readQuizSettings();
    if (patch && typeof patch === "object") Object.assign(store, patch);
    try {
        localStorage.setItem(LS_KEYS.QBANK_QUIZ_SETTINGS, JSON.stringify(store)); // failure is reported to the caller
    } catch (_) {
        return null; // failure is reported to the caller
    }
    return store;
}

// Optional Topic filter in the session builder. On by default; when off the
// Topic source is not rendered and no topic filter reaches the database query.
const TOPIC_FILTER_KEY = "topicFilterEnabled";

export function readTopicFilterEnabled() {
    return readQuizSettings()[TOPIC_FILTER_KEY] !== false;
}

export function writeTopicFilterEnabled(value) {
    updateQuizSettings({ [TOPIC_FILTER_KEY]: !!value });
}

export const DEFAULT_QBANK_SESSION_MAX_QUESTIONS = 100;
export const QBANK_SESSION_MAX_QUESTIONS_LIMIT = 2000;

function clampMax(value) {
    const n = Number.parseInt(value, 10);
    if (!Number.isFinite(n) || n < 1) return DEFAULT_QBANK_SESSION_MAX_QUESTIONS;
    return Math.min(n, QBANK_SESSION_MAX_QUESTIONS_LIMIT);
}

/** The configured upper bound for questions in one session (1..2000, default 100). */
export function getQbankSessionMaxQuestions() {
    try {
        const raw = localStorage.getItem(LS_KEYS.QBANK_SESSION_MAX_QUESTIONS);
        if (raw == null || raw === "") return DEFAULT_QBANK_SESSION_MAX_QUESTIONS;
        return clampMax(raw);
    } catch (_) {
        return DEFAULT_QBANK_SESSION_MAX_QUESTIONS;
    }
}

/** Persist the upper bound. Returns the stored (clamped) value, or null on failure. */
export function setQbankSessionMaxQuestions(value) {
    const n = clampMax(value);
    try {
        localStorage.setItem(LS_KEYS.QBANK_SESSION_MAX_QUESTIONS, String(n)); // failure is reported to the caller
        return n;
    } catch (_) {
        return null; // failure is reported to the caller
    }
}
