// Shared Tauri invoke helper for the Rust content-DB commands.
//
// Tauri 2.x passes command arguments as a single object. Rust commands that
// take a struct parameter (named `req`) must receive `{ req: {...} }`, and
// struct fields are snake_case. Commands that take bare parameters
// (db_close → `db_id`; db_list → none) are sent
// flat. Keeping every caller on this one helper prevents the arg-shape drift
// that silently broke db_query/db_register in settings-config.js and
// ArticleMode.js.
//
// Perf: in-memory counters per command (count/totalMs/maxMs/lastMs/errors),
// sampled debug summaries via logger ("DbInvoke"). No per-call logs, no SQL/
// params/content in logs. Timing never changes return/throw behavior.

import { logger } from "./logger.js";

const REQ_COMMANDS = new Set(["db_query", "db_register", "db_search", "db_search_questions", "db_toc_search", "db_toc_index", "db_ai_search", "db_ai_toc_search", "db_ai_toc_children", "db_ai_read_document", "qbank_question_meta", "qbank_questions", "qbank_systems", "qbank_category_counts", "qbank_category_map", "qbank_answer_choices", "qbank_question_sets"]);

function toSnakeArgs(args) {
    const out = {};
    for (const [key, value] of Object.entries(args || {})) {
        out[key.replace(/[A-Z]/g, letter => "_" + letter.toLowerCase())] = value;
    }
    return out;
}

let wasmFallback = null;

async function getWasmFallback() {
    if (!wasmFallback) {
        const mod = await import("./wasm-runtime.js");
        wasmFallback = mod.wasmInvoke;
    }
    return wasmFallback;
}

const DB_PERF = new Map();
const DB_PERF_META = { callsSinceFlush: 0, lastFlushMs: 0, totalCalls: 0, totalErrors: 0 };
const DB_PERF_FLUSH_EVERY_CALLS = 50;
const DB_PERF_FLUSH_EVERY_MS = 10000;

function perfNow() {
    try {
        if (typeof performance !== "undefined" && performance && typeof performance.now === "function") {
            return performance.now();
        }
    } catch {}
    return Date.now();
}

function safeResultCount(result) {
    try {
        if (Array.isArray(result)) return result.length;
        if (typeof result === "number" && Number.isFinite(result)) return result;
        if (result && typeof result === "object" && typeof result.count === "number" && Number.isFinite(result.count)) return result.count;
    } catch {}
    return null;
}

function recordDbPerf(cmd, durMs, ok, result) {
    try {
        const name = typeof cmd === "string" && cmd ? cmd : "unknown";
        const ms = typeof durMs === "number" && Number.isFinite(durMs) && durMs >= 0 ? durMs : 0;
        let bucket = DB_PERF.get(name);
        if (!bucket) {
            bucket = { count: 0, errors: 0, totalMs: 0, maxMs: 0, lastMs: 0, lastResultCount: null };
            DB_PERF.set(name, bucket);
        }
        bucket.count += 1;
        bucket.totalMs += ms;
        bucket.lastMs = ms;
        if (ms > bucket.maxMs) bucket.maxMs = ms;
        if (!ok) bucket.errors += 1;
        bucket.lastResultCount = safeResultCount(result);
        DB_PERF_META.totalCalls += 1;
        DB_PERF_META.callsSinceFlush += 1;
        if (!ok) DB_PERF_META.totalErrors += 1;
        maybeFlushDbPerf(false);
    } catch {}
}

function maybeFlushDbPerf(force) {
    try {
        const now = perfNow();
        if (!DB_PERF_META.lastFlushMs) DB_PERF_META.lastFlushMs = now;
        const dueByCount = DB_PERF_META.callsSinceFlush >= DB_PERF_FLUSH_EVERY_CALLS;
        const dueByTime = (now - DB_PERF_META.lastFlushMs) >= DB_PERF_FLUSH_EVERY_MS;
        if (!force && !dueByCount && !dueByTime) return;
        if (DB_PERF_META.callsSinceFlush === 0 && !force) return;
        const commands = {};
        for (const [name, bucket] of DB_PERF.entries()) {
            commands[name] = {
                count: bucket.count,
                errors: bucket.errors,
                totalMs: Math.round(bucket.totalMs),
                maxMs: Math.round(bucket.maxMs),
                lastMs: Math.round(bucket.lastMs),
                lastResultCount: bucket.lastResultCount
            };
        }
        logger.debug("dbInvoke perf summary", {
            totalCalls: DB_PERF_META.totalCalls,
            totalErrors: DB_PERF_META.totalErrors,
            sinceFlush: DB_PERF_META.callsSinceFlush,
            commands
        }, "DbInvoke");
        DB_PERF_META.callsSinceFlush = 0;
        DB_PERF_META.lastFlushMs = now;
    } catch {}
}

export function getDbInvokePerfSnapshot() {
    try {
        const commands = {};
        for (const [name, bucket] of DB_PERF.entries()) {
            commands[name] = { ...bucket };
        }
        return {
            totalCalls: DB_PERF_META.totalCalls,
            totalErrors: DB_PERF_META.totalErrors,
            callsSinceFlush: DB_PERF_META.callsSinceFlush,
            commands
        };
    } catch {
        return { totalCalls: 0, totalErrors: 0, callsSinceFlush: 0, commands: {} };
    }
}

export function resetDbInvokePerfStats() {
    try {
        DB_PERF.clear();
        DB_PERF_META.callsSinceFlush = 0;
        DB_PERF_META.lastFlushMs = 0;
        DB_PERF_META.totalCalls = 0;
        DB_PERF_META.totalErrors = 0;
    } catch {}
}

export function flushDbInvokePerf() {
    maybeFlushDbPerf(true);
}

export async function dbInvoke(cmd, args = {}) {
    const started = perfNow();
    try {
        const w = typeof window !== "undefined" ? window.__TAURI__ : null;
        const invoke = w && (w.core?.invoke || w.invoke) ? (w.core?.invoke || w.invoke).bind(w.core || w) : null;
        const snakeArgs = toSnakeArgs(args);
        // Browser/PWA (including `npm run dev`): route through the WASM DB worker.
        // Native Tauri keeps the exact same command names and argument shapes.
        let resultPromise;
        if (!invoke) resultPromise = getWasmFallback().then(fallback => fallback(cmd, args));
        else resultPromise = invoke(cmd, REQ_COMMANDS.has(cmd) ? { req: snakeArgs } : snakeArgs);
        const result = await resultPromise;
        recordDbPerf(cmd, perfNow() - started, true, result);
        return result;
    } catch (err) {
        recordDbPerf(cmd, perfNow() - started, false, null);
        throw err;
    }
}
