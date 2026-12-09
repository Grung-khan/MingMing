// ----------------------------------------------------------------
// qbank-session-prefs.js — universal defaults for question-bank sessions
// ----------------------------------------------------------------
// Small, stored preferences that apply across every qbank (not per publisher).
// Today: the maximum number of questions allowed in one session.
//
// Imports: constants.js (LS_KEYS). Leaf module.
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";

// Optional Topic filter in the session builder. On by default; when off the
// Topic source is not rendered and no topic filter reaches the database query.
const TOPIC_FILTER_KEY = "topicFilterEnabled";

export function readTopicFilterEnabled() {
    try {
        const raw = localStorage.getItem(LS_KEYS.QBANK_QUIZ_SETTINGS);
        if (!raw) return true;
        const parsed = JSON.parse(raw);
        return !parsed || parsed[TOPIC_FILTER_KEY] !== false;
    } catch (_) {
        return true;
    }
}

export function writeTopicFilterEnabled(value) {
    try {
        const raw = localStorage.getItem(LS_KEYS.QBANK_QUIZ_SETTINGS);
        const store = raw ? (JSON.parse(raw) || {}) : {};
        store[TOPIC_FILTER_KEY] = !!value;
        localStorage.setItem(LS_KEYS.QBANK_QUIZ_SETTINGS, JSON.stringify(store));
    } catch (_) {}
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
        localStorage.setItem(LS_KEYS.QBANK_SESSION_MAX_QUESTIONS, String(n));
        return n;
    } catch (_) {
        return null;
    }
}
