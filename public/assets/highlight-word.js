// highlight-word.js — shared "highlight full words" helper.
//
// Used by the article reader (DatabaseReaderAdapter) and the qbank screens
// (qbank.js): when the user picks part of a word, the highlight spans the
// whole word instead of just the letters they touched.

import { LS_KEYS } from "./constants.js";

// One word definition for every consumer (highlight expansion, keyboard caret):
// Unicode letters and numbers plus underscore. No `g` flag, so `.test` is
// stateless and safe to call from a loop.
export const WORD_CHAR = /[\p{L}\p{N}_]/u;

export function isWordChar(ch) {
    return WORD_CHAR.test(ch || "");
}

/**
 * Expand [start, end) within `text` to the surrounding word.
 * Word = run of word characters; expansion clamps to the text bounds.
 * Returns {start, end} (start may equal end when there is no word).
 */
export function expandRangeToWord(text, start, end) {
    if (typeof text !== "string" || !(text.length > 0)) return { start: 0, end: 0 };
    let s = Math.max(0, Math.min(start, text.length));
    let e = Math.max(s, Math.min(end, text.length));
    // Only snap outward when a boundary actually sits *inside* a word. A
    // boundary already on a word edge — e.g. the keyboard caret rests just
    // before a word — must not pull that word into the selection.
    if (s > 0 && isWordChar(text[s - 1]) && isWordChar(text[s])) {
        while (s > 0 && isWordChar(text[s - 1])) s--;
    }
    if (e < text.length && isWordChar(text[e]) && isWordChar(text[e - 1])) {
        while (e < text.length && isWordChar(text[e])) e++;
    }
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

// ---- Global highlight toolbar layout preference (shared by readers + quiz screens) ----
// "slide" keeps the toolbar one row and scrolls the colour swatches horizontally;
// "wrap" puts them on multiple rows. Both keep the action buttons visible.
export const HIGHLIGHT_TOOLBAR_LAYOUT = {
    WRAP: "wrap",
    SLIDE: "slide"
};

export function readHighlightToolbarLayout() {
    try {
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (!raw) return HIGHLIGHT_TOOLBAR_LAYOUT.SLIDE;
        const parsed = JSON.parse(raw);
        return parsed && parsed.highlightToolbarLayout === HIGHLIGHT_TOOLBAR_LAYOUT.WRAP
            ? HIGHLIGHT_TOOLBAR_LAYOUT.WRAP
            : HIGHLIGHT_TOOLBAR_LAYOUT.SLIDE;
    } catch {
        return HIGHLIGHT_TOOLBAR_LAYOUT.SLIDE;
    }
}

// ---- Toolbar colours (user picks up to five) ----
// Shared palette: the toolbar renders it and Preferences lets the user pick
// which (max five) appear. Distinct hues only; text on every swatch is black.
export const HIGHLIGHT_COLORS = [
    { id: "yellow", color: "#fff59d", name: "Yellow" },
    { id: "green", color: "#a5d6a7", name: "Green" },
    { id: "blue", color: "#90caf9", name: "Blue" },
    { id: "cyan", color: "#80deea", name: "Cyan" },
    { id: "teal", color: "#80cbc4", name: "Teal" },
    { id: "lime", color: "#dce775", name: "Lime" },
    { id: "purple", color: "#ce93d8", name: "Purple" },
    { id: "pink", color: "#f8bbd0", name: "Pink" },
    { id: "red", color: "#ef9a9a", name: "Red" },
    { id: "brown", color: "#bcaaa4", name: "Brown" },
    { id: "gray", color: "#cfd8dc", name: "Gray" }
];
export const MAX_TOOLBAR_HIGHLIGHT_COLORS = 5;
export const DEFAULT_TOOLBAR_HIGHLIGHT_COLORS = [ "#fff59d", "#a5d6a7", "#90caf9", "#f8bbd0", "#ce93d8" ];
const HEX_COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

export function isHexColor(value) {
    return typeof value === "string" && HEX_COLOR.test(value.trim());
}

export function readHighlightToolbarColors() {
    try {
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (!raw) return DEFAULT_TOOLBAR_HIGHLIGHT_COLORS.slice();
        const parsed = JSON.parse(raw);
        const list = parsed && parsed.highlightToolbarColors;
        const valid = Array.isArray(list)
            ? list.filter(isHexColor).slice(0, MAX_TOOLBAR_HIGHLIGHT_COLORS)
            : [];
        return valid.length ? valid : DEFAULT_TOOLBAR_HIGHLIGHT_COLORS.slice();
    } catch {
        return DEFAULT_TOOLBAR_HIGHLIGHT_COLORS.slice();
    }
}

export function writeHighlightToolbarColors(colors) {
    try {
        const store = {};
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") Object.assign(store, parsed);
        }
        const list = (Array.isArray(colors) ? colors : [])
            .filter(isHexColor)
            .slice(0, MAX_TOOLBAR_HIGHLIGHT_COLORS);
        store.highlightToolbarColors = list;
        window.localStorage.setItem(HIGHLIGHT_FULL_WORDS_STORE_KEY, JSON.stringify(store));
        return list;
    } catch {
        return [];
    }
}

// ---- Recently used highlight colours (shared by readers + quiz screens) ----
// The toolbar shows the most recent five first so the common choices are
// reachable without sliding; the rest stay available in the row.
export const MAX_RECENT_HIGHLIGHT_COLORS = 5;

export function readHighlightRecentColors() {
    try {
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        const list = parsed && parsed.highlightRecentColors;
        return Array.isArray(list) ? list.filter(c => typeof c === "string" && c) : [];
    } catch {
        return [];
    }
}

export function recordHighlightColor(color) {
    if (typeof color !== "string" || !color) return;
    try {
        const store = {};
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed) Object.assign(store, parsed);
        }
        const key = color.toLowerCase();
        const list = (Array.isArray(store.highlightRecentColors) ? store.highlightRecentColors : [])
            .filter(c => typeof c === "string" && c.toLowerCase() !== key);
        list.unshift(color);
        store.highlightRecentColors = list.slice(0, MAX_RECENT_HIGHLIGHT_COLORS);
        window.localStorage.setItem(HIGHLIGHT_FULL_WORDS_STORE_KEY, JSON.stringify(store));
    } catch {}
}

export function writeHighlightToolbarLayout(value) {
    try {
        const store = {};
        const raw = window.localStorage.getItem(HIGHLIGHT_FULL_WORDS_STORE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed) Object.assign(store, parsed);
        }
        store.highlightToolbarLayout = value === HIGHLIGHT_TOOLBAR_LAYOUT.WRAP
            ? HIGHLIGHT_TOOLBAR_LAYOUT.WRAP
            : HIGHLIGHT_TOOLBAR_LAYOUT.SLIDE;
        window.localStorage.setItem(HIGHLIGHT_FULL_WORDS_STORE_KEY, JSON.stringify(store));
    } catch {}
}
