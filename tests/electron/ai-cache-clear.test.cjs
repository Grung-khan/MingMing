const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// A6: scoped cache clear + diagnostics shape consistency.

const CACHE_MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-explanation-cache.js');
const DIAG_MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-diagnostics.js');
let seq = 0;
function freshCache() {
    seq += 1;
    return import(`${pathToFileURL(CACHE_MODULE).href}?case=${seq}`);
}
function diagModule() {
    return import(pathToFileURL(DIAG_MODULE).href);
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
function removeWindow() { delete globalThis.window; }

function entry(qid, text) {
    return { qid, promptHash: `h-${qid}`, model: 'm', text, createdAt: 1 };
}

test('clear is scoped by bank: clears bank A memory+sidecar, leaves bank B untouched', async () => {
    const calls = installTauri((command) => {
        if (command === 'db_ai_cache_clear') return { removed: true };
        return { written: true, bytes: 1 };
    });
    try {
        const cache = await freshCache();
        const keyA = cache.cacheKey({ bankKey: 'bankA', questionId: '1', promptHash: 'p', model: 'm', contextHash: 'c' });
        const keyB = cache.cacheKey({ bankKey: 'bankB', questionId: '2', promptHash: 'p', model: 'm', contextHash: 'c' });
        assert.ok(keyA && keyB);

        // Seed memory.
        assert.equal(cache.putCachedExplanation(keyA, entry('1', 'A-text')), true);
        assert.equal(cache.putCachedExplanation(keyB, entry('2', 'B-text')), true);
        assert.equal(cache.getCachedExplanation(keyA).text, 'A-text');
        assert.equal(cache.getCachedExplanation(keyB).text, 'B-text');

        // Clear bank A.
        const result = await cache.clearBankCache('bankA');
        assert.deepEqual(result, { removed: true, supported: true });

        // Disk clear targeted bank A only.
        const clearCalls = calls.filter(c => c.command === 'db_ai_cache_clear');
        assert.equal(clearCalls.length, 1);
        assert.equal(clearCalls[0].args.req.db_id, 'bankA');

        // A gone from memory, B untouched.
        assert.equal(cache.getCachedExplanation(keyA), null);
        assert.equal(cache.getCachedExplanation(keyB).text, 'B-text');
    } finally {
        removeWindow();
    }
});

test('clear requires a bank id (no unscoped wipe) and touches nothing when missing', async () => {
    const calls = installTauri((command) => {
        if (command === 'db_ai_cache_clear') return { removed: true };
        return { written: true, bytes: 1 };
    });
    try {
        const cache = await freshCache();
        const keyA = cache.cacheKey({ bankKey: 'bankA', questionId: '1', promptHash: 'p', model: 'm', contextHash: 'c' });
        cache.putCachedExplanation(keyA, entry('1', 'A-text'));

        for (const bad of [undefined, null, '', 0]) {
            const result = await cache.clearBankCache(bad);
            assert.equal(result.supported, true);
            assert.equal(result.error, 'no bank id');
            assert.equal(result.removed, false);
        }

        // No disk clear attempted, memory untouched.
        assert.equal(calls.filter(c => c.command === 'db_ai_cache_clear').length, 0);
        assert.equal(cache.getCachedExplanation(keyA).text, 'A-text');
    } finally {
        removeWindow();
    }
});

test('clear keeps memory when disk clear fails (consistent tiers)', async () => {
    installTauri((command) => {
        if (command === 'db_ai_cache_clear') throw new Error('disk broke');
        return { written: true, bytes: 1 };
    });
    try {
        const cache = await freshCache();
        const keyA = cache.cacheKey({ bankKey: 'bankA', questionId: '1', promptHash: 'p', model: 'm', contextHash: 'c' });
        cache.putCachedExplanation(keyA, entry('1', 'A-text'));

        const result = await cache.clearBankCache('bankA');
        assert.equal(result.supported, true);
        assert.equal(result.removed, false);
        assert.equal(result.error, 'disk broke');
        // Memory preserved because disk clear did not succeed.
        assert.equal(cache.getCachedExplanation(keyA).text, 'A-text');
    } finally {
        removeWindow();
    }
});

function assertDiagnosticShape(groups, label) {
    assert.ok(Array.isArray(groups), `${label}: groups array`);
    assert.ok(groups.length > 0, `${label}: non-empty`);
    for (const group of groups) {
        assert.equal(typeof group.title, 'string', `${label}: title string`);
        assert.ok(Array.isArray(group.rows), `${label}: rows array`);
        for (const row of group.rows) {
            assert.ok(Array.isArray(row), `${label}: row array`);
            assert.equal(row.length, 2, `${label}: row pair`);
            assert.equal(typeof row[0], 'string', `${label}: label string`);
            assert.equal(typeof row[1], 'string', `${label}: value string`);
        }
    }
}

test('diagnostics builders emit the same shape across qbank and reader surfaces', async () => {
    const diag = await diagModule();
    const qbank = diag.buildQbankDiagnosticGroups({
        available: true,
        explanation: { status: 'ready', runSource: 'prefetch' },
        prefetch: { enabled: true, status: 'ready' },
        references: { state: 'ready', count: 2 },
        independentReview: false,
        library: { selected: { key: 'lib', name: 'Lib', dbId: 'db' }, libraryKey: 'lib', busy: false },
        grounding: true,
        toolsOffered: 3,
        toolRounds: 1,
        maxToolRounds: 3,
        toolCalls: 2,
        retrievedChars: 120,
        librarySources: 1,
        quote: { sources: 1, matched: 1, unverified: 0 },
        lastError: null,
    });
    const reader = diag.buildReaderDiagnosticGroups({
        article: { id: 'a1', title: 'T' },
        section: { label: 'S', chars: 10, source: 'article' },
        library: { name: 'Lib', key: 'lib', status: 'ready' },
        toolsOffered: 3,
        toolRounds: 1,
        maxToolRounds: 3,
        toolCalls: 2,
        retrievedChars: 120,
        librarySources: 1,
        grounding: true,
        independentReview: false,
        lastError: null,
    });
    assertDiagnosticShape(qbank, 'qbank');
    assertDiagnosticShape(reader, 'reader');
    // Same structural contract: groups of string-pair rows.
    assert.ok(qbank.some(g => g.title === 'Library'));
    assert.ok(reader.some(g => g.title === 'Library'));
});
