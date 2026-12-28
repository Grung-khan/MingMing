// ----------------------------------------------------------------
// user-data-repository.js — localStorage → Rust SQLite bridge (P2)
// ----------------------------------------------------------------
// Renderer half of the user-data migration (docs/USER_DATA_STORAGE.md
// §8 Phase P2). Each localStorage key family ("group") is migrated
// once into `data_dir()/MingMing/user-data/user-data.sqlite` via the
// ud_* Tauri commands, then served from an in-memory cache.
//
// Contract:
//   - get/put/remove/snapshot are synchronous (call sites stay sync).
//   - Writes land in the cache immediately and flush to Rust through
//     a serialized outbox; failures are logged, retried next flush.
//   - No Tauri (PWA build) or invoke failure → group stays on raw
//     localStorage forever.
//   - Migration: scan localStorage keys (one-time), ud_put_many, mark
//     migrated, delete legacy keys. SQLite is source of truth.
//
// Imports: logger.js only (must not import index.js — helpers.js
// imports this module, index.js loads helpers.js).
// Exports: userDataRepository, initUserDataRepository, repositoryReady.
// Used by: helpers.js (safeLocalStorage choke point), DatabaseReaderAdapter.js,
//          ui-components.js (export/reset), image-observers.js (via
//          window.__MM_USER_DATA__ bridge).
// ----------------------------------------------------------------

import { logger } from "./logger.js";

// Canonical prefix per group.
const GROUP_PREFIXES = {
    highlights: [ "highlight_v1_", "article_highlights_" ],
    progress: [
        "qbank_progress",
        "MM_user_progress",
        "mingming_question_attempts",
        "mingming_diagnosis_stats",
        "MM_game_state",
        "MM_analytics_",
        "articleProgress_"
    ],
    answers: [ "qbank_answers_cache", "qbank_pending_answers", "qbank_pending_progress" ],
    sessions: [
        "qbank_session_",
        "usmle_exam_state",
        "qbank_active_sessions",
        "qbank_stats_cache",
        "qbank_subject_stats",
        "qbank_quiz_sid",
        "MM_interrupted_sessions"
    ],
    flashcards: [ "flashcard", "MM_flashcard", "dbFlashcardMarks", "MM_db_card_marks" ],
    notebook: [ "mingming_notebook" ]
};

const caches = new Map();      // group -> Map(canonicalKey -> stringValue)
// ROADMAP §P2c item 4: a second boot-time cache of the same rows with the
// JSON already parsed in Rust (ud_get_all parse flag). Only groups whose
// consumers parse every row (progress) benefit; the text caches stay the
// single source for raw getItem, and a write parses just its own row.
const parsedCaches = new Map(); // group -> Map(canonicalKey -> parsed value)
const outbox = new Map();      // group -> [{op:"put"|"del", key, value?}]
const flushingQueues = new Set(); // outbox arrays with an IPC batch in flight
const lsFallback = new Set();  // groups staying on raw localStorage
let readyFlag = false;
let flushScheduled = false;
// ROADMAP — Reset Progress: bumped by clearGroupsForReset; a flush that
// started before the wipe checks this before every IPC segment, so no
// in-flight put can re-write rows under the wipe.
let resetEpoch = 0;
let repositoryReady;

function normalizeKey(key) {
    return typeof key === "string" ? key : key;
}

function scanPrefixesFor(group) {
    return [ ...(GROUP_PREFIXES[group] || []) ];
}

// localStorage origins differ per hosting mode (installed app vs vite
// dev server); namespace every Rust-side key by page origin so data and
// migration markers never cross between them.
function namespace() {
    return typeof location !== "undefined" && location.origin ? location.origin : "app";
}

function ns(group) {
    return `${namespace()}::${group}`;
}

function getInvoke() {
    const t = typeof window !== "undefined" ? window.__TAURI__ : null;
    return t && (t.core?.invoke || t.invoke) ? (t.core?.invoke || t.invoke).bind(t.core || t) : null;
}

function groupFor(key) {
    const normalized = normalizeKey(key);
    if (typeof normalized !== "string") return null;
    for (const [group, prefixes] of Object.entries(GROUP_PREFIXES)) {
        if (prefixes.some((p) => normalized.startsWith(p))) return group;
    }
    return null;
}

function lsScan(prefixes) {
    const entries = [];
    for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && prefixes.some((p) => k.startsWith(p))) {
            const v = localStorage.getItem(k);
            if (v !== null) entries.push([ k, v ]);
        }
    }
    return entries;
}

function scheduleFlush() {
    if (flushScheduled || !readyFlag) return;
    flushScheduled = true;
    queueMicrotask(() => {
        flushScheduled = false;
        flushAll().catch((err) => logger?.error?.("[user-data] flush failed", err, "UserDataRepository"));
    });
}

async function flushGroup(group) {
    const invoke = getInvoke();
    if (!invoke || lsFallback.has(group)) return;
    const queue = outbox.get(group);
    if (!queue || !queue.length || flushingQueues.has(queue)) return;
    const epoch = resetEpoch;
    const target = ns(group);
    flushingQueues.add(queue);
    try {
        while (queue.length) {
            if (epoch !== resetEpoch || outbox.get(group) !== queue) return; // the reset wiped/replaced this group
            // Coalesce the head run of one op, but splice it off only after the
            // IPC resolves. A rejected flush leaves the entries at the head, so
            // the next flush retries them (ud_put_many upserts, ud_delete_many
            // deletes -- replays are idempotent).
            const op = queue[0].op;
            let count = 0;
            while (count < queue.length && queue[count].op === op) count++;
            const batch = queue.slice(0, count);
            if (op === "put") {
                await invoke("ud_put_many", { group: target, entries: batch.map((e) => [ e.key, e.value ]) });
            } else {
                await invoke("ud_delete_many", { group: target, keys: batch.map((e) => e.key) });
            }
            if (epoch !== resetEpoch || outbox.get(group) !== queue) return;
            queue.splice(0, count);
        }
    } finally {
        flushingQueues.delete(queue);
    }
}

async function flushAll() {
    for (const group of caches.keys()) {
        try {
            await flushGroup(group);
        } catch (err) {
            logger?.error?.(`[user-data] flush ${group} failed`, err, "UserDataRepository");
            break; // stop the chain; next write retries
        }
    }
}

async function migrateGroup(group, invoke) {
    try {
        const target = ns(group);
        const migrated = await invoke("ud_migration_state", { group: target });
        const scanned = lsScan(scanPrefixesFor(group));
        const uploads = scanned.map(([ k, v ]) => [ normalizeKey(k), v ]);
        const rows = await invoke("ud_get_all", { group: target });
        const known = new Map(rows);

        // Every localStorage key that is still present AFTER a completed
        // migration is a write that bypassed this repository (a raw
        // localStorage.setItem) or a group whose earlier migration failed.
        // SQLite is authoritative only for the keys it already holds; a
        // divergent localStorage value is the newer write and must win.
        // Deleting it without merging it is silent data loss.
        const divergent = uploads.filter(([ k, v ]) => known.get(k) !== v);

        if (!migrated) {
            if (uploads.length) await invoke("ud_put_many", { group: target, entries: uploads });
            await invoke("ud_mark_migrated", { group: target });
        } else if (divergent.length) {
            await invoke("ud_put_many", { group: target, entries: divergent });
            logger?.info?.(`[user-data] merged ${divergent.length} divergent ${group} key(s) from localStorage`, null, "UserDataRepository");
        }
        // Safe now: every scanned key is in SQLite (identical or merged).
        for (const [ k ] of scanned) localStorage.removeItem(k); // best-effort cleanup
        if (!migrated && uploads.length) {
            logger?.info?.(`[user-data] migrated ${uploads.length} ${group} keys to SQLite`, null, "UserDataRepository");
        }
        const merged = new Map(known);
        for (const [ k, v ] of divergent) merged.set(k, v);
        caches.set(group, merged);
        // ROADMAP §P2c item 4: the same rows, JSON parsed in Rust, once, at
        // boot. A failure here leaves parsedCaches empty and the consumers
        // fall back to parsing the text snapshot themselves.
        try {
            const parsedRows = await invoke("ud_get_all", { group: target, parse: true });
            const parsedMap = new Map();
            for (const [ k, v ] of parsedRows) {
                if (typeof v === "string") {
                    try { parsedMap.set(normalizeKey(k), JSON.parse(v)); } catch { parsedMap.set(normalizeKey(k), v); }
                } else parsedMap.set(normalizeKey(k), v);
            }
            parsedCaches.set(group, parsedMap);
        } catch (err) {
            logger?.warn?.(`[user-data] parsed snapshot for ${group} unavailable`, err, "UserDataRepository");
        }
    } catch (err) {
        logger?.error?.(`[user-data] group ${group} unavailable, staying on localStorage`, err, "UserDataRepository");
        lsFallback.add(group);
        caches.set(group, new Map());
    }
}

async function init() {
    const invoke = getInvoke();
    if (!invoke) {
        readyFlag = true;
        return; // Web/PWA: raw localStorage forever (rename applied lazily)
    }
    for (const group of Object.keys(GROUP_PREFIXES)) {
        await migrateGroup(group, invoke);
    }
    readyFlag = true;
    await flushAll();
}

function enqueue(group, op) {
    let queue = outbox.get(group);
    if (!queue) outbox.set(group, queue = []);
    queue.push(op);
    scheduleFlush();
}

const userDataRepository = {
    matchGroup: groupFor,
    ready: () => readyFlag,
    normalizeKey,

    /** Synchronous string read. Cache-first, localStorage fallback pre-migration. */
    get(key) {
        const group = groupFor(key);
        if (!group) return null;
        const normalized = normalizeKey(key);
        if (lsFallback.has(group) || !caches.has(group)) {
            try { return localStorage.getItem(normalized); } catch { return null; }
        }
        const cached = caches.get(group).get(normalized);
        if (cached !== undefined) return cached;
        if (!readyFlag) {
            try { return localStorage.getItem(normalized); } catch { return null; }
        }
        return null;
    },

    /** Synchronous write. Updates cache + queues Rust flush. */
    put(key, value) {
        const group = groupFor(key);
        if (!group) return false;
        const normalized = normalizeKey(key);
        if (lsFallback.has(group) || !caches.has(group)) {
            try { localStorage.setItem(normalized, value); return true; } catch { return false; } // failure is reported to the caller
        }
        caches.get(group).set(normalized, value);
        enqueue(group, { op: "put", key: normalized, value });
        const parsedGroup = parsedCaches.get(group);
        if (parsedGroup) {
            parsedGroup.set(normalized, typeof value === "string"
                ? (() => { try { return JSON.parse(value); } catch { return value; } })()
                : value);
        }
        return true;
    },

    /** Synchronous delete. */
    remove(key) {
        const group = groupFor(key);
        if (!group) return false;
        const normalized = normalizeKey(key);
        if (lsFallback.has(group) || !caches.has(group)) {
            try { localStorage.removeItem(normalized); return true; } catch { return false; } // failure is reported to the caller
        }
        caches.get(group).delete(normalized);
        enqueue(group, { op: "del", key: normalized });
        return true;
    },

    /**
     * Synchronous snapshot of the parsed rows for one group
     * (ROADMAP §P2c item 4): {canonicalKey: parsedValue}, or null when the
     * group never got a parsed boot-time cache — the consumer falls back to
     * parsing the text snapshot itself. Unparseable rows keep their raw
     * text, mirroring what the try/JSON.parse/continue loops skip.
     */
    snapshotParsed(group, prefix = "") {
        const src = parsedCaches.get(group);
        if (!src) return null;
        const out = {};
        for (const [ k, v ] of src) {
            if (!prefix || k.startsWith(prefix)) out[k] = v;
        }
        return out;
    },

    /**
     * Synchronous snapshot for backup export: {canonicalKey: rawValue}
     * for one group, optionally filtered by canonical prefix.
     */
    snapshot(group, prefix = "") {
        const out = {};
        if (lsFallback.has(group) || !readyFlag || !caches.has(group)) {
            for (const [ k, v ] of lsScan(scanPrefixesFor(group))) {
                const nk = normalizeKey(k);
                if (!prefix || nk.startsWith(prefix)) out[nk] = v;
            }
            return out;
        }
        for (const [ k, v ] of caches.get(group)) {
            if (!prefix || k.startsWith(prefix)) out[k] = v;
        }
        return out;
    },

    /**
     * Parsed-first snapshot across every group (§P2c follow-up: backup
     * export). Groups whose rows were parsed in Rust at boot contribute
     * parsed values — no JS JSON.parse loop in the export getters; groups
     * without a parsed cache (web/PWA, boot not finished) fall back to the
     * raw text snapshot, so the caller still parses those rows itself.
     */
    snapshotAllParsed(prefix = "") {
        const out = {};
        for (const group of Object.keys(GROUP_PREFIXES)) {
            const parsed = this.snapshotParsed(group, prefix);
            if (parsed) Object.assign(out, parsed);
            else Object.assign(out, this.snapshot(group, prefix));
        }
        return out;
    },

    /**
     * (ROADMAP §P2c item 7) Can the SQLite-side backup import take over
     * this group's keys? True when the group migrated (a Rust-writable
     * cache exists) and did not fall back to raw localStorage.
     */
    batchable(group) {
        return readyFlag && caches.has(group) && !lsFallback.has(group);
    },

    /** The ud_* group identifier for a canonical group name. */
    groupTarget(group) {
        return ns(group);
    },

    /** The page-origin namespace every group target is built from. */
    namespace,

    /**
     * Groups currently served by SQLite — i.e. the ones a batched backup
     * read/write may take (ROADMAP §P2c item 7). A group that fell back to
     * raw localStorage stays out, so the backup keeps using the renderer's
     * per-key path for it.
     */
    batchableGroups() {
        return Object.keys(GROUP_PREFIXES).filter((group) => this.batchable(group));
    },

    /**
     * Adopt rows written by ud_backup_import: rows = [[groupTarget(ns),
     * key, mergedString]]. The command merged against SQLite and wrote
     * everything in one transaction; this only levels the JS caches so no
     * consumer reads a stale row afterwards.
     */
    applyImportedRows(rows) {
        for (const [target, key, value] of rows) {
            const group = target.startsWith(location.origin + "::")
                ? target.slice(location.origin.length + 2)
                : target;
            const cache = caches.get(group);
            if (!cache) continue;
            cache.set(key, value);
            const parsed = parsedCaches.get(group);
            if (parsed) {
                let v;
                try { v = JSON.parse(value); } catch { v = value; }
                parsed.set(key, v);
            }
        }
    },

    /**
     * Wipe whole groups (reset-data flows). Queues deletes for every
     * cached key, drops pending writes, clears legacy LS leftovers.
     */
    clearGroups(groups) {
        for (const group of groups) {
            if (!(group in GROUP_PREFIXES)) continue;
            const cache = caches.get(group);
            if (lsFallback.has(group) || !cache) {
                try {
                    for (const [ k ] of lsScan(scanPrefixesFor(group))) localStorage.removeItem(k); // failure is logged in the catch
                } catch (error) {
                    logger?.error?.("[user-data] legacy keys could not be removed after reset", error, "UserDataRepository");
                }
                continue;
            }
            const queue = [];
            for (const k of cache.keys()) queue.push({ op: "del", key: k });
            outbox.set(group, queue);
            cache.clear();
            try {
                for (const [ k ] of lsScan(scanPrefixesFor(group))) localStorage.removeItem(k); // failure is logged in the catch
            } catch (error) {
                logger?.error?.("[user-data] legacy keys could not be removed after reset", error, "UserDataRepository");
            }
            scheduleFlush();
        }
    },

    /**
     * ROADMAP — Reset Progress: the awaited, verified counterpart of
     * clearGroups. The queued-delete variant loses its flush to the
     * alert+reload that reset flows perform right after (a microtask
     * IPC cannot be relied on across a navigation), so this instead
     * drops every pending write up front, wipes the groups in one
     * awaited Rust transaction (no dependence on what this side has
     * cached) and re-reads the store to prove it is empty. Throws if
     * the verification finds survivors, so the caller can decide not
     * to reload into resurrected data.
     */
    async clearGroupsForReset(groups) {
        const valid = groups.filter((g) => g in GROUP_PREFIXES);
        const targets = valid.map((g) => ns(g));
        resetEpoch += 1;
        for (const group of valid) {
            outbox.delete(group);
            caches.get(group)?.clear();
            parsedCaches.get(group)?.clear();
            try {
                for (const [ k ] of lsScan(scanPrefixesFor(group))) localStorage.removeItem(k); // failure is logged in the catch
            } catch (error) {
                logger?.error?.("[user-data] legacy keys could not be removed after reset", error, "UserDataRepository");
            }
        }
        const invoke = getInvoke();
        if (!invoke || !valid.length) return { wiped: [] };
        try {
            await invoke("ud_clear_groups", { groups: targets });
        } catch (err) {
            logger?.error?.("[user-data] ud_clear_groups failed", err, "UserDataRepository");
            throw err;
        }
        const remaining = {};
        for (let i = 0; i < valid.length; i++) {
            const rows = await invoke("ud_get_all", { group: targets[i] });
            if (Array.isArray(rows) && rows.length) {
                remaining[valid[i]] = rows.length;
            }
        }
        if (Object.keys(remaining).length) {
            throw new Error(`Reset wipe verification failed, rows remain: ${JSON.stringify(remaining)}`);
        }
        return { wiped: targets };
    }
};

function initUserDataRepository() {
    if (!repositoryReady) repositoryReady = init();
    return repositoryReady;
}
initUserDataRepository();

// Bridge for classic (non-module) scripts such as image-observers.js.
if (typeof window !== "undefined") {
    window.__MM_USER_DATA__ = {
        get: (key) => userDataRepository.get(key),
        ready: () => repositoryReady
    };
}

export { userDataRepository, initUserDataRepository, repositoryReady };
