const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// ai-explanation-cache.js - memory LRU + optional Tauri disk layer.
//
// Each test imports a fresh module instance (unique query string) so the
// module-level LRU starts empty. `globalThis.window` is stubbed per test and
// removed afterwards; the module reads the invoke bridge at call time.

const MODULE_PATH = path.join(process.cwd(), 'public', 'assets', 'ai-explanation-cache.js');
let importSeq = 0;

function freshModule() {
    importSeq += 1;
    return import(`${pathToFileURL(MODULE_PATH).href}?case=${importSeq}`);
}

function entry(qid = 'q1', text = 'explanation text', extra = {}) {
    return { qid, promptHash: `hash-${qid}`, model: 'model-x', text, createdAt: 1, ...extra };
}

function installTauri(handler) {
    const calls = [];
    globalThis.window = {
        __TAURI__: {
            core: {
                invoke: async (command, args) => {
                    calls.push({ command, args });
                    return handler(command, args);
                }
            }
        }
    };
    return calls;
}

function removeWindow() {
    delete globalThis.window;
}

test('unsupported outside Tauri: no-op results, never a throw', async () => {
    removeWindow();
    const cache = await freshModule();

    assert.equal(cache.isPersistenceSupported(), false);
    assert.deepEqual(await cache.loadBankCache('local:bank'), { loaded: 0, skipped: 0, supported: false });
    assert.deepEqual(await cache.persistExplanation('local:bank', 'bank::1::h::m::c', entry()), {
        written: false,
        reason: 'unsupported'
    });
    // The memory layer still works without Tauri.
    assert.equal(cache.getCachedExplanation('bank::1::h::m::c').text, 'explanation text');
    assert.deepEqual(await cache.clearBankCache('local:bank', 'bank'), { removed: false, supported: false });
    assert.equal(cache.getCachedExplanation('bank::1::h::m::c'), null, 'clear still empties the memory rows');
    assert.deepEqual(await cache.compactBankCache('local:bank'), { kept: 0, dropped: 0, supported: false });
});

test('exact invoke command names and req argument shapes', async () => {
    const calls = installTauri((command) => {
        if (command === 'db_ai_cache_read') return [];
        if (command === 'db_ai_cache_append') return { written: true, bytes: 12 };
        if (command === 'db_ai_cache_clear') return { removed: true };
        if (command === 'db_ai_cache_compact') return { kept: 2, dropped: 1 };
        throw new Error(`unexpected command ${command}`);
    });
    try {
        const cache = await freshModule();
        assert.equal(cache.isPersistenceSupported(), true);

        const key = 'bankA::42::h1::model-x::ctx1';
        assert.deepEqual(await cache.loadBankCache('local:bankA'), { loaded: 0, skipped: 0 });
        assert.deepEqual(await cache.persistExplanation('local:bankA', key, entry('42')), { written: true });
        assert.deepEqual(await cache.clearBankCache('local:bankA', 'bankA'), { removed: true, supported: true });
        assert.deepEqual(await cache.compactBankCache('local:bankA'), { kept: 2, dropped: 1 });

        assert.deepEqual(calls.map((call) => call.command), [
            'db_ai_cache_read',
            'db_ai_cache_append',
            'db_ai_cache_clear',
            'db_ai_cache_compact'
        ]);
        for (const call of calls) {
            assert.equal(call.args.req.db_id, 'local:bankA');
        }
        assert.deepEqual(Object.keys(calls[0].args), ['req']);
        assert.deepEqual(Object.keys(calls[0].args.req), ['db_id']);
        assert.deepEqual(Object.keys(calls[1].args.req).sort(), ['db_id', 'entry']);
        // The entry keeps the documented fields and carries its full key so a
        // later read can rebuild the memory key.
        const diskEntry = calls[1].args.req.entry;
        assert.equal(diskEntry.qid, '42');
        assert.equal(diskEntry.promptHash, 'hash-42');
        assert.equal(diskEntry.text, 'explanation text');
        assert.equal(diskEntry.cacheKey, key);
    } finally {
        removeWindow();
    }
});

test('cacheKey is stable and empty when a part is missing', async () => {
    const cache = await freshModule();
    const parts = { bankKey: 'bankA', questionId: 42, promptHash: 'h1', model: 'model-x', contextHash: 'ctx1' };

    assert.equal(cache.cacheKey(parts), 'bankA::42::h1::model-x::ctx1');
    assert.equal(cache.cacheKey({ ...parts }), cache.cacheKey(parts), 'same input, same key');
    assert.equal(cache.cacheKey({ ...parts, questionId: '43' }), 'bankA::43::h1::model-x::ctx1');

    for (const missing of ['bankKey', 'questionId', 'promptHash', 'model', 'contextHash']) {
        const incomplete = { ...parts };
        delete incomplete[missing];
        assert.equal(cache.cacheKey(incomplete), '', `${missing} is required`);
        assert.equal(cache.cacheKey({ ...parts, [missing]: '' }), '', `${missing} must not be empty`);
    }
    assert.equal(cache.cacheKey(), '');
});

test('memory LRU caps at 300 and a get refreshes recency', async () => {
    const cache = await freshModule();
    const keyFor = (i) => `bank::${i}::h::m::c`;

    for (let i = 1; i <= 300; i += 1) {
        assert.equal(cache.putCachedExplanation(keyFor(i), entry(String(i))), true);
    }
    assert.ok(cache.getCachedExplanation(keyFor(1)), '1 is still present at the cap');

    // Refresh 1, then overflow: the least recently used entry (2) goes.
    cache.getCachedExplanation(keyFor(1));
    cache.putCachedExplanation(keyFor(301), entry('301'));
    assert.equal(cache.getCachedExplanation(keyFor(2)), null, '2 was evicted');
    assert.ok(cache.getCachedExplanation(keyFor(1)), '1 survived because it was refreshed');
    assert.ok(cache.getCachedExplanation(keyFor(301)));

    // Refresh 1 again, overflow again: 3 (not 1) is now the oldest.
    cache.getCachedExplanation(keyFor(1));
    cache.putCachedExplanation(keyFor(302), entry('302'));
    assert.equal(cache.getCachedExplanation(keyFor(3)), null, '3 was evicted');
    assert.ok(cache.getCachedExplanation(keyFor(1)));

    // Updating an existing key moves it to the end instead of duplicating it.
    cache.putCachedExplanation(keyFor(1), entry('1', 'updated'));
    cache.putCachedExplanation(keyFor(303), entry('303'));
    assert.equal(cache.getCachedExplanation(keyFor(4)), null, '4 was evicted');
    assert.equal(cache.getCachedExplanation(keyFor(1)).text, 'updated');
});

test('invalid entries are rejected, never stored', async () => {
    const cache = await freshModule();
    const key = 'bank::1::h::m::c';
    const bad = [
        null,
        undefined,
        'text',
        [],
        {},
        { qid: '', promptHash: 'h', text: 't' },
        { qid: 'q1', promptHash: '', text: 't' },
        { qid: 'q1', promptHash: 'h' },
        { qid: 'q1', promptHash: 'h', text: '' },
        { qid: 'q1', promptHash: 'h', text: 7 },
        { qid: 1, promptHash: 'h', text: 't' }
    ];
    for (const value of bad) {
        assert.equal(cache.putCachedExplanation(key, value), false, `${JSON.stringify(value)} must be rejected`);
        assert.equal(cache.getCachedExplanation(key), null, 'nothing was stored');
    }
    assert.equal(cache.putCachedExplanation('', entry()), false, 'an empty key is rejected');
});

test('load merges the newest entry per key and skips malformed rows', async () => {
    const rows = [
        { qid: '1', promptHash: 'h', model: 'm', text: 'old', createdAt: 1, cacheKey: 'bank::1::h::m::c' },
        { qid: '1', promptHash: 'h', model: 'm', text: 'new', createdAt: 5, cacheKey: 'bank::1::h::m::c' },
        { qid: '2', promptHash: 'h', model: 'm', text: 'two', createdAt: 2, cacheKey: 'bank::2::h::m::c' },
        { qid: '3', promptHash: 'h', model: 'm', text: '', createdAt: 3, cacheKey: 'bank::3::h::m::c' },
        { qid: '4', promptHash: 'h', model: 'm', text: 'no key', createdAt: 4 },
        null
    ];
    installTauri((command) => {
        assert.equal(command, 'db_ai_cache_read');
        return rows;
    });
    try {
        const cache = await freshModule();
        assert.deepEqual(await cache.loadBankCache('local:bank'), { loaded: 2, skipped: 3 });
        assert.equal(cache.getCachedExplanation('bank::1::h::m::c').text, 'new');
        assert.equal(cache.getCachedExplanation('bank::2::h::m::c').text, 'two');
        assert.equal(cache.getCachedExplanation('bank::3::h::m::c'), null);
        assert.equal(cache.getCachedExplanation('bank::4::h::m::c'), null);
    } finally {
        removeWindow();
    }
});

test('load never replaces a newer memory entry with an older disk row', async () => {
    const rows = [
        // Memory is newer than disk: memory wins.
        { qid: '1', promptHash: 'h', model: 'm', text: 'disk old', createdAt: 5, cacheKey: 'bank::1::h::m::c' },
        // Disk is newer than memory: disk wins.
        { qid: '2', promptHash: 'h', model: 'm', text: 'disk new', createdAt: 9, cacheKey: 'bank::2::h::m::c' },
        // Equal timestamps: memory stays (only a strictly older memory entry is replaced).
        { qid: '3', promptHash: 'h', model: 'm', text: 'disk tie', createdAt: 4, cacheKey: 'bank::3::h::m::c' },
    ];
    installTauri((command) => {
        assert.equal(command, 'db_ai_cache_read');
        return rows;
    });
    try {
        const cache = await freshModule();
        cache.putCachedExplanation('bank::1::h::m::c', entry('1', 'memory new', { createdAt: 8 }));
        cache.putCachedExplanation('bank::2::h::m::c', entry('2', 'memory old', { createdAt: 3 }));
        cache.putCachedExplanation('bank::3::h::m::c', entry('3', 'memory tie', { createdAt: 4 }));

        assert.deepEqual(await cache.loadBankCache('local:bank'), { loaded: 1, skipped: 0 });
        assert.equal(cache.getCachedExplanation('bank::1::h::m::c').text, 'memory new');
        assert.equal(cache.getCachedExplanation('bank::2::h::m::c').text, 'disk new');
        assert.equal(cache.getCachedExplanation('bank::3::h::m::c').text, 'memory tie');
    } finally {
        removeWindow();
    }
});

test('append failure reason is propagated; memory keeps the entry', async () => {
    installTauri(() => ({ written: false, bytes: 0, reason: 'cache full' }));
    try {
        const cache = await freshModule();
        const key = 'bank::1::h::m::c';
        assert.deepEqual(await cache.persistExplanation('local:bank', key, entry()), {
            written: false,
            reason: 'cache full'
        });
        assert.equal(cache.getCachedExplanation(key).text, 'explanation text');
    } finally {
        removeWindow();
    }
});

test('invoke rejection becomes a reason, never a throw or entry text', async () => {
    installTauri(() => {
        throw new Error('AI cache: bank folder is read-only');
    });
    try {
        const cache = await freshModule();
        const result = await cache.persistExplanation('local:bank', 'bank::1::h::m::c', entry('1', 'secret text'));
        assert.equal(result.written, false);
        assert.equal(result.reason, 'AI cache: bank folder is read-only');
        assert.equal(result.reason.includes('secret text'), false);
    } finally {
        removeWindow();
    }
});

test('clear drops the bank memory rows and passes the disk result through', async () => {
    installTauri(() => ({ removed: true }));
    try {
        const cache = await freshModule();
        cache.putCachedExplanation('bankA::1::h::m::c', entry('1'));
        cache.putCachedExplanation('bankA::2::h::m::c', entry('2'));
        cache.putCachedExplanation('bankB::1::h::m::c', entry('1'));

        assert.deepEqual(await cache.clearBankCache('local:bankA', 'bankA'), { removed: true, supported: true });
        assert.equal(cache.getCachedExplanation('bankA::1::h::m::c'), null);
        assert.equal(cache.getCachedExplanation('bankA::2::h::m::c'), null);
        assert.ok(cache.getCachedExplanation('bankB::1::h::m::c'), 'other banks are untouched');
    } finally {
        removeWindow();
    }
});

test('clear keeps memory rows and reports the reason when the disk clear fails', async () => {
    installTauri(() => {
        throw new Error('AI cache: bank folder is read-only');
    });
    try {
        const cache = await freshModule();
        cache.putCachedExplanation('bankA::1::h::m::c', entry('1'));
        cache.putCachedExplanation('bankA::2::h::m::c', entry('2'));

        assert.deepEqual(await cache.clearBankCache('local:bankA', 'bankA'), {
            removed: false,
            supported: true,
            error: 'AI cache: bank folder is read-only'
        });
        assert.ok(cache.getCachedExplanation('bankA::1::h::m::c'), 'memory is not dropped on a failed clear');
        assert.ok(cache.getCachedExplanation('bankA::2::h::m::c'));
    } finally {
        removeWindow();
    }
});

test('clear is idempotent: a missing disk file still clears memory', async () => {
    installTauri(() => ({ removed: false }));
    try {
        const cache = await freshModule();
        cache.putCachedExplanation('bankA::1::h::m::c', entry('1'));

        assert.deepEqual(await cache.clearBankCache('local:bankA', 'bankA'), { removed: false, supported: true });
        assert.equal(cache.getCachedExplanation('bankA::1::h::m::c'), null);
    } finally {
        removeWindow();
    }
});

test('compact passes the Rust counts through', async () => {
    installTauri(() => ({ kept: 7, dropped: 3 }));
    try {
        const cache = await freshModule();
        assert.deepEqual(await cache.compactBankCache('local:bank'), { kept: 7, dropped: 3 });
    } finally {
        removeWindow();
    }
});

test('cacheKey encodes separators so a bank key cannot collide with another', async () => {
    removeWindow();
    const cache = await freshModule();
    const rest = { questionId: 1, promptHash: 'h', model: 'm', contextHash: 'c' };

    const short = cache.cacheKey({ ...rest, bankKey: 'a' });
    const middle = cache.cacheKey({ ...rest, bankKey: 'a::b' });
    const long = cache.cacheKey({ ...rest, bankKey: 'a::b::c' });

    assert.notEqual(short, middle);
    assert.notEqual(middle, long);
    assert.notEqual(short, long);
    // An old, unencoded cached key is simply a miss for the encoded key.
    assert.notEqual(middle, 'a::b::1::h::m::c');

    cache.putCachedExplanation(short, entry('1'));
    cache.putCachedExplanation(middle, entry('2'));
    cache.putCachedExplanation(long, entry('3'));

    assert.deepEqual(await cache.clearBankCache('local:bank', 'a::b'), { removed: false, supported: false });
    assert.equal(cache.getCachedExplanation(middle), null, 'the cleared bank is gone');
    assert.ok(cache.getCachedExplanation(short), 'a is untouched');
    assert.ok(cache.getCachedExplanation(long), 'a::b::c is untouched');
});

test('a normal bank key still round-trips through cacheKey and clear', async () => {
    removeWindow();
    const cache = await freshModule();
    const key = cache.cacheKey({
        bankKey: 'uworld-step2-2025',
        questionId: 7,
        promptHash: 'h',
        model: 'm',
        contextHash: 'c'
    });

    assert.equal(key, 'uworld-step2-2025::7::h::m::c');
    cache.putCachedExplanation(key, entry('7'));
    assert.ok(cache.getCachedExplanation(key));

    await cache.clearBankCache('local:bank', 'uworld-step2-2025');
    assert.equal(cache.getCachedExplanation(key), null);
});
