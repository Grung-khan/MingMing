// highlight-word.js — shared "highlight full words" helper.
//
// Used by the article reader (DatabaseReaderAdapter) and the qbank screens
// (qbank.js): when the user picks part of a word, the highlight spans the
// whole word instead of just the letters they touched.

import { LS_KEYS } from "./constants.js";

const WORD_CHAR = /[A-Za-z0-9_]/;

/**
 * Expand [start, end) within `text` to the surrounding word.
 * Word = run of word characters; expansion clamps to the text bounds.
 * Returns {start, end} (start may equal end when there is no word).
 */
export function expandRangeToWord(text, start, end) {
    if (typeof text !== "string" || !(text.length > 0)) return { start: 0, end: 0 };
    let s = Math.max(0, Math.min(start, text.length));
    let e = Math.max(s, Math.min(end, text.length));
    while (s > 0 && WORD_CHAR.test(text[s - 1])) s--;
    while (e < text.length && WORD_CHAR.test(text[e])) e++;
    return { start: s, end: e };
}

// ---- Global "Highlight full words" preference (shared by article reader + quiz screens) ----
const HIGHLIGHT_FULL_WORDS_STORE_KEY = LS_KEYS.QBANK_QUIZ_SETTINGS;

export function readHighlightFullWords() {
    try {
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (!raw) return false;
        const parsed = JSON.parse(raw);
        return parsed && parsed.highlightFullWords === true;
    } catch {
        return false;
    }
}

export function writeHighlightFullWords(value) {
    try {
        const store = {};
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed) Object.assign(store, parsed);
        }
        store.highlightFullWords = !!value;
        window.localStorage.setItem(HIGHLIGHT_FULL_WORDS_STORE_KEY, JSON.stringify(store));
    } catch {}
}
