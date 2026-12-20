// ai-prefetch-queue.test.cjs -- the bounded AI prefetch queue.
//
// The module is a plain ES module with no DOM or storage dependencies, so it
// loads directly in Node. Every test builds its own queue instance; there is
// no module-level state to reset.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const MODULE_PATH = path.join(process.cwd(), 'public', 'assets', 'ai-prefetch-queue.js');

let loaded = null;
function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE_PATH).href);
    return loaded;
}

function deferred() {
    let resolve;
    let reject;
    const promise = new Promise((res, rej) => {
        resolve = res;
        reject = rej;
    });
    return { promise, resolve, reject };
}

// Let pending promise callbacks run.
function tick() {
    return new Promise((resolve) => setImmediate(resolve));
}

test('PREFETCH_STATES has the fixed vocabulary and is frozen', async () => {
    const { PREFETCH_STATES } = await load();
    assert.deepEqual(
        { ...PREFETCH_STATES },
        { IDLE: 'idle', QUEUED: 'queued', RUNNING: 'running', READY: 'ready', ERROR: 'error', ABORTED: 'aborted' }
    );
    assert.equal(Object.isFrozen(PREFETCH_STATES), true);
    try {
        PREFETCH_STATES.IDLE = 'changed';
    } catch {
        // strict mode assignment throws; either way the value must not change
    }
    assert.equal(PREFETCH_STATES.IDLE, 'idle');
});

test('the same key returns one promise and runs once', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue({ maxConcurrent: 1 });
    const task = deferred();
    let calls = 0;

    const first = q.enqueue({ key: 'same', task: () => { calls += 1; return task.promise; } });
    const second = q.enqueue({ key: 'same', task: () => { calls += 1; return task.promise; } });
    assert.equal(first, second, 'the existing promise is returned');
    assert.equal(calls, 1, 'the task ran once');

    task.resolve('value');
    assert.deepEqual(await first, { ok: true, value: 'value' });
    assert.deepEqual(await second, { ok: true, value: 'value' });

    // A completed key is a fresh task, not a dedupe hit.
    const third = q.enqueue({ key: 'same', task: () => { calls += 1; return Promise.resolve('again'); } });
    assert.notEqual(third, first);
    assert.deepEqual(await third, { ok: true, value: 'again' });
    assert.equal(calls, 2);
});

test('higher priority runs first, FIFO within one priority', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue({ maxConcurrent: 1 });
    const started = [];
    const blocker = deferred();

    const blockerPromise = q.enqueue({
        key: 'blocker',
        task: () => {
            started.push('blocker');
            return blocker.promise;
        }
    });
    const make = (key) => () => {
        started.push(key);
        return Promise.resolve(key);
    };
    const low1 = q.enqueue({ key: 'low1', priority: 0, task: make('low1') });
    const low2 = q.enqueue({ key: 'low2', priority: 0, task: make('low2') });
    const high1 = q.enqueue({ key: 'high1', priority: 5, task: make('high1') });
    const high2 = q.enqueue({ key: 'high2', priority: 5, task: make('high2') });
    const top = q.enqueue({ key: 'top', priority: 10, task: make('top') });

    assert.deepEqual(started, ['blocker'], 'nothing else starts while the slot is busy');
    blocker.resolve();
    await Promise.all([blockerPromise, low1, low2, high1, high2, top]);

    assert.deepEqual(started, ['blocker', 'top', 'high1', 'high2', 'low1', 'low2']);
});

test('maxConcurrent caps running tasks; setMaxConcurrent drains the queue', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue({ maxConcurrent: 2 });
    const started = [];
    const tasks = new Map();
    const promises = ['a', 'b', 'c', 'd', 'e'].map((key) => {
        const task = deferred();
        tasks.set(key, task);
        return q.enqueue({
            key,
            task: () => {
                started.push(key);
                return task.promise;
            }
        });
    });

    assert.deepEqual(started, ['a', 'b']);
    assert.deepEqual(q.size(), { queued: 3, running: 2 });

    tasks.get('a').resolve(1);
    assert.deepEqual(await promises[0], { ok: true, value: 1 });
    assert.deepEqual(started, ['a', 'b', 'c'], 'a freed slot starts the next task');
    assert.deepEqual(q.size(), { queued: 2, running: 2 });

    q.setMaxConcurrent(4);
    assert.deepEqual(started, ['a', 'b', 'c', 'd', 'e'], 'raising the limit drains the queue');
    assert.deepEqual(q.size(), { queued: 0, running: 4 });

    tasks.get('b').resolve(2);
    tasks.get('c').resolve(3);
    tasks.get('d').resolve(4);
    tasks.get('e').resolve(5);
    const results = await Promise.all(promises);
    assert.deepEqual(results.map((result) => result.value), [1, 2, 3, 4, 5]);
    assert.deepEqual(q.size(), { queued: 0, running: 0 });
});

test('setMaxConcurrent never goes below one', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue({ maxConcurrent: 1 });
    const first = deferred();
    const started = [];
    const one = q.enqueue({ key: 'one', task: () => { started.push('one'); return first.promise; } });
    const two = q.enqueue({ key: 'two', task: () => { started.push('two'); return Promise.resolve(2); } });

    q.setMaxConcurrent(0);
    assert.deepEqual(started, ['one'], 'a zero limit is clamped to one');

    first.resolve(1);
    await Promise.all([one, two]);
    assert.deepEqual(started, ['one', 'two']);
});

test('cancel removes a queued task and aborts a running one', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue({ maxConcurrent: 1 });
    const blocker = deferred();
    let signal = null;

    const running = q.enqueue({
        key: 'running',
        task: ({ signal: taskSignal }) => {
            signal = taskSignal;
            return blocker.promise;
        }
    });
    const queued = q.enqueue({ key: 'queued', task: () => Promise.resolve('never') });

    assert.equal(q.cancel('queued'), true);
    assert.deepEqual(await queued, { ok: false, aborted: true });
    assert.equal(q.getState('queued').state, 'aborted');
    assert.deepEqual(q.size(), { queued: 0, running: 1 });
    assert.equal(q.cancel('queued'), false, 'a settled key is not cancellable');
    assert.equal(q.cancel('missing'), false);

    assert.equal(q.cancel('running'), true);
    assert.equal(signal.aborted, true, 'the running signal is aborted');

    let settled = false;
    running.then(() => {
        settled = true;
    });
    await tick();
    assert.equal(settled, false, 'a cancelled running task settles only when the task does');

    blocker.resolve('ignored');
    assert.deepEqual(await running, { ok: false, aborted: true });
    assert.equal(q.getState('running').state, 'aborted');
    assert.deepEqual(q.size(), { queued: 0, running: 0 });
});

test('cancelAll cancels every queued and running task', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue({ maxConcurrent: 1 });
    const blocker = deferred();
    const running = q.enqueue({ key: 'r', task: () => blocker.promise });
    const queuedA = q.enqueue({ key: 'qa', task: () => Promise.resolve('a') });
    const queuedB = q.enqueue({ key: 'qb', task: () => Promise.resolve('b') });

    assert.equal(q.cancelAll(), undefined);
    assert.deepEqual(await queuedA, { ok: false, aborted: true });
    assert.deepEqual(await queuedB, { ok: false, aborted: true });
    assert.deepEqual(q.size(), { queued: 0, running: 1 });

    blocker.resolve('late');
    assert.deepEqual(await running, { ok: false, aborted: true });
    assert.deepEqual(q.size(), { queued: 0, running: 0 });
});

test('an AbortError rejection maps to aborted, other errors to error', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue();

    const abortError = new Error('aborted');
    abortError.name = 'AbortError';
    assert.deepEqual(await q.enqueue({ key: 'abort', task: () => Promise.reject(abortError) }), {
        ok: false,
        aborted: true
    });
    assert.equal(q.getState('abort').state, 'aborted');

    const boom = new Error('boom');
    assert.deepEqual(await q.enqueue({ key: 'boom', task: () => Promise.reject(boom) }), { ok: false, error: boom });
    assert.equal(q.getState('boom').state, 'error');
});

test('tasks resolve with their value and reject with their error', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue();

    assert.deepEqual(await q.enqueue({ key: 'one', task: () => Promise.resolve(42) }), { ok: true, value: 42 });
    assert.deepEqual(await q.enqueue({ key: 'sync', task: () => 'plain' }), { ok: true, value: 'plain' });

    const error = new Error('thrown');
    assert.deepEqual(await q.enqueue({ key: 'async-throw', task: () => Promise.reject(error) }), { ok: false, error });
    assert.deepEqual(await q.enqueue({ key: 'sync-throw', task: () => { throw error; } }), { ok: false, error });

    assert.equal(q.getState('one').state, 'ready');
    assert.equal(q.getState('sync').state, 'ready');
    assert.equal(q.getState('async-throw').state, 'error');
    assert.equal(q.getState('sync-throw').state, 'error');
});

test('events describe each transition', async () => {
    const { createPrefetchQueue } = await load();
    const events = [];
    const q = createPrefetchQueue({ onEvent: (event) => events.push(event) });

    await q.enqueue({ key: 'a', task: async () => 1 });
    assert.deepEqual(events, [
        { type: 'enqueued', key: 'a', state: 'queued' },
        { type: 'started', key: 'a', state: 'running' },
        { type: 'resolved', key: 'a', state: 'ready' }
    ]);

    events.length = 0;
    await q.enqueue({ key: 'b', task: async () => { throw new Error('x'); } });
    assert.deepEqual(events.map((event) => event.type), ['enqueued', 'started', 'rejected']);
    assert.deepEqual(events.map((event) => event.state), ['queued', 'running', 'error']);
});

test('getState follows the lifecycle and old completed keys are evicted', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue({ maxConcurrent: 1 });
    assert.equal(q.getState('missing'), null);

    const blocker = deferred();
    const running = q.enqueue({ key: 'now', task: () => blocker.promise });
    const later = q.enqueue({ key: 'later', task: () => Promise.resolve('v') });
    assert.equal(q.getState('now').state, 'running');
    assert.equal(q.getState('later').state, 'queued');

    blocker.resolve('done');
    assert.deepEqual(await running, { ok: true, value: 'done' });
    assert.deepEqual(await later, { ok: true, value: 'v' });
    assert.deepEqual(q.getState('now'), { state: 'ready', value: 'done' });
    assert.deepEqual(q.getState('later'), { state: 'ready', value: 'v' });

    // The last 100 completed keys survive; the oldest is evicted.
    const evicting = createPrefetchQueue({ maxConcurrent: 1 });
    for (let i = 0; i <= 100; i += 1) {
        await evicting.enqueue({ key: `k${i}`, task: async () => i });
    }
    assert.equal(evicting.getState('k0'), null, 'the 101st completion evicted the oldest record');
    assert.deepEqual(evicting.getState('k1'), { state: 'ready', value: 1 });
    assert.deepEqual(evicting.getState('k100'), { state: 'ready', value: 100 });

    // An evicted (or completed) key can run again and reports the new result.
    let calls = 0;
    await evicting.enqueue({ key: 'k100', task: async () => { calls += 1; return 'again'; } });
    assert.equal(calls, 1);
    assert.deepEqual(evicting.getState('k100'), { state: 'ready', value: 'again' });
});

test('invalid enqueue resolves an error instead of throwing', async () => {
    const { createPrefetchQueue } = await load();
    const q = createPrefetchQueue();
    let called = 0;
    const task = () => {
        called += 1;
        return Promise.resolve();
    };

    const cases = [undefined, null, {}, { key: '', task }, { key: 7, task }, { key: 'k' }, { key: 'k', task: 5 }];
    for (const input of cases) {
        const result = await q.enqueue(input);
        assert.equal(result.ok, false);
        assert.ok(result.error instanceof Error);
        assert.equal(result.error.message, 'invalid task');
    }
    assert.equal(called, 0, 'no invalid task ever ran');
});

test('a throwing onEvent never breaks execution', async () => {
    const { createPrefetchQueue } = await load();
    let events = 0;
    const q = createPrefetchQueue({
        onEvent: () => {
            events += 1;
            throw new Error('listener boom');
        }
    });

    assert.deepEqual(await q.enqueue({ key: 'ok', task: async () => 7 }), { ok: true, value: 7 });
    assert.equal(q.getState('ok').state, 'ready');

    const error = new Error('task boom');
    const failed = await q.enqueue({ key: 'bad', task: async () => { throw error; } });
    assert.equal(failed.ok, false);
    assert.equal(failed.error, error);
    assert.equal(q.getState('bad').state, 'error');
    assert.equal(events, 6, 'every transition was delivered despite the throws');

    // A non-function listener is ignored rather than crashing the queue.
    const quiet = createPrefetchQueue({ onEvent: 'not a function' });
    assert.deepEqual(await quiet.enqueue({ key: 'q', task: async () => 1 }), { ok: true, value: 1 });
});
