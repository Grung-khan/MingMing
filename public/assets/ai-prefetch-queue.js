// ai-prefetch-queue.js - bounded AI prefetch queue.
//
// UI-free scheduler for background AI prefetches (the explanation cache and
// the per-bank prefetch setting are wired to it elsewhere). It runs at most
// `maxConcurrent` tasks at a time, deduplicates by key, runs higher priority
// first (FIFO inside one priority) and can cancel queued or running work.
//
// enqueue() always resolves, it never rejects:
//   { ok: true, value }          the task resolved
//   { ok: false, error }        the task rejected with a non-abort error
//   { ok: false, aborted: true } the task was aborted
//
// A key that is queued or running is returned as the same promise, so the
// task runs once. A key that already completed is a fresh task.
//
// cancel(key) settles a queued task immediately as aborted; on a running task
// it aborts the signal and the promise settles as aborted when the task does.
// A task that rejects with an AbortError-style error (name === "AbortError")
// is aborted too, even without a cancel() call.
//
// onEvent receives { type, key, state } and its exceptions are swallowed.
// "cancelled" is the terminal event of a queued cancel; "aborted" is the
// terminal event of an abort (cancel() on a running task or an AbortError).
//
// Completed records are kept for the last COMPLETED_LIMIT keys so getState()
// can still report them; older ones are evicted.
//
// No imports, no DOM, no storage, and task payloads are never logged.

export const PREFETCH_STATES = Object.freeze({
    IDLE: "idle",
    QUEUED: "queued",
    RUNNING: "running",
    READY: "ready",
    ERROR: "error",
    ABORTED: "aborted"
});

const COMPLETED_LIMIT = 100;

function isNonEmptyString(value) {
    return typeof value === "string" && value.length > 0;
}

function isAbortError(error) {
    return Boolean(error) && error.name === "AbortError";
}

// A positive integer concurrency limit, or the fallback when the input is not
// a finite number.
function normaliseLimit(value, fallback) {
    const number = Math.floor(Number(value));
    return Number.isFinite(number) ? Math.max(1, number) : fallback;
}

export function createPrefetchQueue(options = {}) {
    const { maxConcurrent = 1, onEvent = null } = options || {};
    let limit = normaliseLimit(maxConcurrent, 1);
    const listener = typeof onEvent === "function" ? onEvent : null;

    const records = new Map(); // key -> record (active or recently completed)
    const completed = new Map(); // key -> record, completion order for eviction
    const queue = []; // queued records, priority desc then FIFO
    let running = 0;

    function emit(type, record, state) {
        if (!listener) return;
        try {
            listener({ type, key: record.key, state });
        } catch {
            // A broken listener must never break the queue.
        }
    }

    function rememberCompleted(record) {
        completed.delete(record.key);
        completed.set(record.key, record);
        while (completed.size > COMPLETED_LIMIT) {
            const oldestKey = completed.keys().next().value;
            const oldest = completed.get(oldestKey);
            completed.delete(oldestKey);
            // A re-enqueued key has a newer record in `records`: keep it.
            if (records.get(oldestKey) === oldest) records.delete(oldestKey);
        }
    }

    function finish(record, result, state, type) {
        record.state = state;
        if (state === PREFETCH_STATES.READY) record.value = result.value;
        if (state === PREFETCH_STATES.ERROR) record.error = result.error;
        running -= 1;
        record.resolve(result);
        rememberCompleted(record);
        emit(type, record, state);
        pump();
    }

    function start(record) {
        record.state = PREFETCH_STATES.RUNNING;
        running += 1;
        const controller = new AbortController();
        record.controller = controller;
        emit("started", record, PREFETCH_STATES.RUNNING);

        let pending;
        try {
            pending = record.task({ signal: controller.signal });
        } catch (error) {
            pending = Promise.reject(error);
        }

        Promise.resolve(pending).then(
            (value) => {
                if (record.cancelled) finish(record, { ok: false, aborted: true }, PREFETCH_STATES.ABORTED, "aborted");
                else finish(record, { ok: true, value }, PREFETCH_STATES.READY, "resolved");
            },
            (error) => {
                if (record.cancelled || isAbortError(error)) {
                    finish(record, { ok: false, aborted: true }, PREFETCH_STATES.ABORTED, "aborted");
                } else {
                    finish(record, { ok: false, error }, PREFETCH_STATES.ERROR, "rejected");
                }
            }
        );
    }

    function pump() {
        while (running < limit && queue.length > 0) {
            start(queue.shift());
        }
    }

    function cancelQueued(record) {
        const index = queue.indexOf(record);
        if (index !== -1) queue.splice(index, 1);
        record.state = PREFETCH_STATES.ABORTED;
        record.resolve({ ok: false, aborted: true });
        rememberCompleted(record);
        emit("cancelled", record, PREFETCH_STATES.ABORTED);
    }

    function enqueue(input = {}) {
        const { key, priority = 0, task } = input || {};
        if (!isNonEmptyString(key) || typeof task !== "function") {
            return Promise.resolve({ ok: false, error: new Error("invalid task") });
        }

        const existing = records.get(key);
        if (existing && (existing.state === PREFETCH_STATES.QUEUED || existing.state === PREFETCH_STATES.RUNNING)) {
            return existing.promise;
        }

        let resolve;
        const promise = new Promise((res) => {
            resolve = res;
        });
        const record = {
            key,
            priority: Number.isFinite(priority) ? priority : 0,
            task,
            state: PREFETCH_STATES.QUEUED,
            promise,
            resolve,
            controller: null,
            cancelled: false,
            value: undefined,
            error: undefined
        };

        records.set(key, record);
        completed.delete(key);

        const index = queue.findIndex((queued) => queued.priority < record.priority);
        if (index === -1) queue.push(record);
        else queue.splice(index, 0, record);

        emit("enqueued", record, PREFETCH_STATES.QUEUED);
        pump();
        return promise;
    }

    function cancel(key) {
        const record = records.get(key);
        if (!record) return false;
        if (record.state === PREFETCH_STATES.QUEUED) {
            cancelQueued(record);
            return true;
        }
        if (record.state === PREFETCH_STATES.RUNNING) {
            record.cancelled = true;
            if (record.controller) record.controller.abort();
            return true;
        }
        return false;
    }

    function cancelAll() {
        for (const record of [...queue]) cancelQueued(record);
        for (const record of records.values()) {
            if (record.state === PREFETCH_STATES.RUNNING && !record.cancelled) {
                record.cancelled = true;
                if (record.controller) record.controller.abort();
            }
        }
    }

    function getState(key) {
        const record = records.get(key);
        if (!record) return null;
        const state = { state: record.state };
        if (record.state === PREFETCH_STATES.READY) state.value = record.value;
        if (record.state === PREFETCH_STATES.ERROR) state.error = record.error;
        return state;
    }

    function size() {
        return { queued: queue.length, running };
    }

    function setMaxConcurrent(value) {
        limit = normaliseLimit(value, limit);
        pump();
    }

    return { enqueue, cancel, cancelAll, getState, size, setMaxConcurrent };
}
