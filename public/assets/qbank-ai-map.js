// ----------------------------------------------------------------
// qbank-ai-map.js — per-bank AI preferences
// ----------------------------------------------------------------
// A question bank can carry AI preferences that belong to the bank, not to
// the global AI settings: whether to prefetch AI content for a session
// (`prefetch`) and which library the bank's AI context should read from
// (`libraryKey`). The map is keyed by the bank key the caller already uses
// (resource id / folder name); this module only normalizes and stores it.
//
// Storage is one JSON object under LS_KEYS.QBANK_AI_MAP:
//   { "<bankKey>": { "prefetch": true, "libraryKey": "some-library" } }
//
// Entries equal to AI_BANK_DEFAULTS are never stored, so a bank that has no
// explicit preference costs no space. Reads are defensive: corrupt JSON,
// arrays, foreign shapes and bad fields are dropped instead of throwing.
//
// Imports: constants.js (LS_KEYS), helpers.js (safeLocalStorage,
//          notifyStorageWriteFailure). Both leaf modules; no qbank session
//          module is imported, so this can be used from settings and session
//          code without a cycle.
// ----------------------------------------------------------------

import { LS_KEYS } from "./constants.js";
import { safeLocalStorage, notifyStorageWriteFailure } from "./helpers.js";

const STORAGE_KEY = LS_KEYS.QBANK_AI_MAP;

/** The neutral preference for a bank with nothing stored. Frozen on purpose. */
export const AI_BANK_DEFAULTS = Object.freeze({ prefetch: false, libraryKey: null });

/** Trim a caller-supplied bank key; anything that is not a string is empty. */
function normalizeBankKey(bankKey) {
    return typeof bankKey === "string" ? bankKey.trim() : "";
}

/** A library key is a non-empty trimmed string, or null (no library chosen). */
function normalizeLibraryKey(value) {
    if (typeof value !== "string") return null;
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
}

/** One stored entry → the public shape, or null when the entry is unusable. */
function sanitizeEntry(entry) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
    return {
        prefetch: entry.prefetch === true,
        libraryKey: normalizeLibraryKey(entry.libraryKey),
    };
}

function isDefaultEntry(entry) {
    return entry.prefetch === AI_BANK_DEFAULTS.prefetch
        && entry.libraryKey === AI_BANK_DEFAULTS.libraryKey;
}

/** Whole map → sanitized map with empty keys and default entries dropped. */
function sanitizeMap(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const out = {};
    for (const [rawKey, rawEntry] of Object.entries(value)) {
        const key = normalizeBankKey(rawKey);
        const entry = sanitizeEntry(rawEntry);
        if (!key || !entry || isDefaultEntry(entry)) continue;
        out[key] = entry;
    }
    return out;
}

/**
 * Read the stored map. Malformed or foreign data reads as empty, never throws.
 * @returns {Object<string, {prefetch: boolean, libraryKey: string|null}>}
 */
export function readAiMap() {
    const raw = safeLocalStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    try {
        return sanitizeMap(JSON.parse(raw));
    } catch (_) {
        return {};
    }
}

/**
 * Persist the map (sanitized first). Returns true when it was written.
 * `safeLocalStorage` reports a failed write; the catch keeps an unexpected
 * throw from escaping and reports it against this key.
 */
export function writeAiMap(map) {
    const payload = JSON.stringify(sanitizeMap(map));
    try {
        return safeLocalStorage.setItem(STORAGE_KEY, payload) !== false;
    } catch (err) {
        notifyStorageWriteFailure(STORAGE_KEY, err);
        return false;
    }
}

/**
 * One bank's preferences merged over the defaults. An unknown bank (or an
 * empty/invalid key) reads as the defaults.
 */
export function getBankAiSettings(bankKey) {
    const key = normalizeBankKey(bankKey);
    if (!key) return { ...AI_BANK_DEFAULTS };
    const entry = readAiMap()[key];
    return { ...AI_BANK_DEFAULTS, ...(entry || {}) };
}

/**
 * Attach the write outcome as a NON-enumerable `persisted` boolean. The public
 * shape stays `{prefetch, libraryKey}`, and `{...settings}` never stores the
 * flag, but a caller can still read `settings.persisted` to surface a failure.
 */
function withPersisted(settings, persisted) {
    Object.defineProperty(settings, "persisted", {
        value: persisted,
        enumerable: false,
        configurable: true,
        writable: true,
    });
    return settings;
}

/**
 * Merge `patch` into one bank's preferences, store the result and return it.
 * Only `prefetch` and `libraryKey` are honored; a resulting default entry is
 * removed from storage. An empty/invalid key changes nothing.
 *
 * A failed write does not change the return shape: the merged settings are
 * still returned, with a non-enumerable `persisted: false` flag.
 */
export function setBankAiSettings(bankKey, patch) {
    const key = normalizeBankKey(bankKey);
    if (!key) return withPersisted({ ...AI_BANK_DEFAULTS }, false);
    const current = getBankAiSettings(key);
    const changes = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
    const next = {
        prefetch: "prefetch" in changes ? changes.prefetch === true : current.prefetch,
        libraryKey: "libraryKey" in changes
            ? normalizeLibraryKey(changes.libraryKey)
            : current.libraryKey,
    };
    const map = readAiMap();
    if (isDefaultEntry(next)) delete map[key];
    else map[key] = next;
    return withPersisted(next, writeAiMap(map));
}

/** Drop one bank's stored preferences. Returns true when something was written. */
export function clearBankAi(bankKey) {
    const key = normalizeBankKey(bankKey);
    if (!key) return false;
    const map = readAiMap();
    if (!(key in map)) return false;
    delete map[key];
    return writeAiMap(map);
}

/** Whether AI prefetch is enabled for a bank (false for unknown banks). */
export function isBankPrefetchEnabled(bankKey) {
    return getBankAiSettings(bankKey).prefetch === true;
}

/** The library chosen for a bank's AI context, or null when none is chosen. */
export function getBankLibraryKey(bankKey) {
    return getBankAiSettings(bankKey).libraryKey;
}
