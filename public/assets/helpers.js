// ----------------------------------------------------------------
// helpers.js — General-purpose helper functions
// ----------------------------------------------------------------
// Provides safeAsyncTuple (try/catch wrapper returning [result, error]),
// logError (structured error logging), retryAsync (exponential backoff
// retry), createDebouncedErrorHandler, safeLocalStorage (window-safe
// localStorage access), notifyStorageWriteFailure (persistent warning
// banner when writes fail, e.g. WebKit 5 MiB localStorage quota), and
// runStorageCanary (boot probe that surfaces a dead store immediately).
//
// Exports: safeAsyncTuple, logError, retryAsync,
//          createDebouncedErrorHandler, safeLocalStorage,
//          notifyStorageWriteFailure, runStorageCanary, base64ToBytes,
//          sanitizeSqlIdentifier, helpersModule
// Imports: logger.js (logger), user-data-repository.js (userDataRepository)
// Used by: platform.js, unified-resource-manager.js, many services
// ----------------------------------------------------------------

import { logger as Xe } from "./logger.js";
import { userDataRepository } from "./user-data-repository.js";

async function safeAsyncTuple(e) {
    try {
        return [ await e(), null ];
    } catch (t) {
        return [ null, t ];
    }
}

function logError(e, t, r) {
    const s = t ? ` [${t}]` : "", a = {
        message: e instanceof Error ? e.message : "Unknown error"
    };
    r && Object.keys(r).length > 0 && (a.metadata = r), e instanceof Error && e.stack && (a.stack = e.stack), 
    Xe.error(`Error${s}`, a, t);
}

async function retryAsync(e, t = 3, r = 1e3) {
    let s;
    for (let n = 1; n <= t; n++) try {
        return await e();
    } catch (a) {
        s = a, n < t && (Xe.warn(`Retry ${n}/${t} failed, retrying...`, void 0, "retryAsync"), 
        await new Promise(e => setTimeout(e, r * n)));
    }
    throw logError(s, `All ${t} retries failed`), s;
}

function createDebouncedErrorHandler(e, t = 1e3) {
    let r = null;
    return s => {
        r && clearTimeout(r), r = setTimeout(() => {
            e(s), r = null;
        }, t);
    };
}

const STORAGE_WARNING_ID = "mm-storage-write-warning";
let storageWarningState = null;

function notifyStorageWriteFailure(e, t) {
    try {
        if (!storageWarningState) storageWarningState = {
            failures: 0,
            lastKey: null,
            lastShownAt: 0
        };
        if (storageWarningState.failures++, storageWarningState.lastKey = e, "undefined" == typeof document || !document.body) return;
        const r = Date.now(), s = document.getElementById(STORAGE_WARNING_ID);
        if (s) {
            const e = document.getElementById("mm-storage-warning-count");
            e && (e.textContent = String(storageWarningState.failures));
            const t = document.getElementById("mm-storage-warning-key");
            return t && (t.textContent = String(storageWarningState.lastKey || "?").slice(0, 60)), void (storageWarningState.lastShownAt = r);
        }
        if (r - storageWarningState.lastShownAt < 5e3) return;
        const a = document.createElement("div");
        a.id = STORAGE_WARNING_ID, a.setAttribute("role", "alert"), a.style.cssText = "position:fixed;bottom:12px;left:12px;right:12px;z-index:2147483647;background:#7f1d1d;color:#fff;padding:10px 14px;border-radius:8px;font:13px/1.4 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.4);display:flex;gap:10px;align-items:flex-start;",
        a.innerHTML = '<div style="flex:1"><strong>Progress is not being saved.</strong> Local storage is full or read-only (WebKit localStorage limit). Export a backup, then free space or restart the app. <span style="opacity:.85">(failures: <span id="mm-storage-warning-count">' + storageWarningState.failures + "</span>, last key: <code id=\"mm-storage-warning-key\"></code>)</span></div>", 
        document.body.appendChild(a);
        const n = document.getElementById("mm-storage-warning-key");
        n && (n.textContent = String(storageWarningState.lastKey || "?").slice(0, 60)), storageWarningState.lastShownAt = r;
        const o = document.createElement("button");
        o.type = "button", o.setAttribute("aria-label", "Dismiss storage warning"), o.textContent = "\u00d7", 
        o.style.cssText = "background:none;border:none;color:#fff;font-size:16px;cursor:pointer;padding:0 4px;line-height:1;",
        o.addEventListener("click", () => {
            a.remove(), storageWarningState = null;
        }), a.appendChild(o);
    } catch {}
}

function runStorageCanary() {
    try {
        const e = "__mm_storage_canary__";
        return localStorage.setItem(e, "1"), localStorage.removeItem(e), !0; // failure is logged by the canary catch
    } catch (e) {
        return notifyStorageWriteFailure("storage-canary", e), !1;
    }
}

/**
 * base64 → bytes. The per-char `atob` copy used to live inline in six
 * modules (imageInterceptor, DatabaseReaderAdapter, ImageViewer,
 * FlashcardModeWrapper, LexiDrugsDatabaseAdapter, local-resource-resolver,
 * settings-config) — one loop, one place. Throws like `atob` on invalid
 * input; callers keep their own catch policy (null-returning wrappers stay).
 */
function base64ToBytes(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

// SQL identifiers can only be bound as values, never as parameters, so any
// manifest-supplied table/column name that reaches a query must be a plain
// identifier. Anything else falls back to the caller's default.
const SQL_IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function sanitizeSqlIdentifier(value, fallback) {
    const text = value == null ? "" : String(value).trim();
    return SQL_IDENTIFIER_RE.test(text) ? text : fallback;
}

const safeLocalStorage = {
    getItem(e, t = null) {
        try {
            if (userDataRepository.matchGroup(e)) {
                const r = userDataRepository.get(e);
                return null !== r ? r : t;
            }
            const r = localStorage.getItem(e);
            return null !== r ? r : t;
        } catch (r) {
            return logError(r, `localStorage.getItem(${e})`), t;
        }
    },
    setItem(e, t) {
        try {
            if (userDataRepository.matchGroup(e)) return userDataRepository.put(e, t);
            return localStorage.setItem(e, t), !0;
        } catch (r) {
            return logError(r, `localStorage.setItem(${e})`), notifyStorageWriteFailure(e, r), !1;
        }
    },
    removeItem(e) {
        try {
            if (userDataRepository.matchGroup(e)) return userDataRepository.remove(e);
            return localStorage.removeItem(e), !0;
        } catch (t) {
            return logError(t, `localStorage.removeItem(${e})`), notifyStorageWriteFailure(e, t), !1;
        }
    },
    getJSON(e, t) {
        try {
            const r = userDataRepository.matchGroup(e) ? userDataRepository.get(e) : localStorage.getItem(e);
            return r ? JSON.parse(r) : t;
        } catch (r) {
            return logError(r, `localStorage.getJSON(${e})`), t;
        }
    },
    /**
     * Every stored key that starts with `prefix`, as { suffix: rawValue }.
     * The suffix is the key minus the prefix, so a caller asking for
     * "qbank_progress_alice_" gets { "uworld-step2-2025": "<json>" }.
     *
     * The prefix is matched against canonical key names.
     */
    entriesWithPrefix(e) {
        try {
            const t = userDataRepository.matchGroup(e);
            if (!t) return {};
            const r = userDataRepository.normalizeKey(e), n = {};
            for (const [s, o] of Object.entries(userDataRepository.snapshot(t, r))) n[s.slice(r.length)] = o;
            return n;
        } catch (r) {
            return logError(r, `localStorage.entriesWithPrefix(${e})`), {};
        }
    },
    /**
     * Same shape as entriesWithPrefix, but with every value already parsed
     * (ROADMAP §P2c item 4): the JSON is parsed in Rust at boot, once per
     * row, instead of being re-parsed in JS on every load of a
     * fully-answered bank. Returns null when the parsed snapshot is not
     * available (web/PWA, a group still on raw localStorage, a boot that has
     * not finished) — the caller falls back to entriesWithPrefix + parse.
     * Unparseable rows keep their raw text, so skip logic stays identical.
     */
    entriesWithPrefixParsed(e) {
        try {
            const t = userDataRepository.matchGroup(e);
            if (!t) return null;
            const r = userDataRepository.normalizeKey(e), n = userDataRepository.snapshotParsed(t, r);
            if (!n) return null;
            const o = {};
            for (const [s, a] of Object.entries(n)) o[s.slice(r.length)] = a;
            return o;
        } catch (r) {
            return logError(r, `localStorage.entriesWithPrefixParsed(${e})`), null;
        }
    },
    setJSON(e, t) {
        try {
            const r = JSON.stringify(t);
            if (userDataRepository.matchGroup(e)) return userDataRepository.put(e, r);
            return localStorage.setItem(e, r), !0;
        } catch (r) {
            return logError(r, `localStorage.setJSON(${e})`), notifyStorageWriteFailure(e, r), !1;
        }
    }
}, helpersModule = Object.freeze(Object.defineProperty({
    __proto__: null,
    createDebouncedErrorHandler,
    logError,
    notifyStorageWriteFailure,
    retryAsync,
    runStorageCanary,
    safeAsyncTuple,
    safeLocalStorage,
    sanitizeSqlIdentifier
}, Symbol.toStringTag, {
    value: "Module"
}));

export { safeAsyncTuple, logError, retryAsync, createDebouncedErrorHandler, safeLocalStorage, notifyStorageWriteFailure, runStorageCanary, base64ToBytes, sanitizeSqlIdentifier, helpersModule };
