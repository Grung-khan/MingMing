// reset-progress.test.cjs -- behavioural tests for the Reset Progress wipe.
//
// user-data-repository.js is a plain ES module whose only import is
// logger.js, so it boots in Node against a fake localStorage and a fake Rust
// user-data store. clearGroupsForReset is the awaited, verified counterpart of
// the old queue-and-forget clearGroups: a microtask flush could not be relied
// on across the alert+reload that follows, so every progress row survived.
//
// Everything below drives the real method. The single source assertion at the
// end covers the React callback that calls it, which needs the full app/DOM
// harness to boot.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MODULE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'user-data-repository.js')).href;
const ORIGIN = 'test://reset';

function makeLocalStorage(seed = {}) {
    const map = new Map(Object.entries(seed));
    return {
        get length() {
            return map.size;
        },
        key(i) {
            return [...map.keys()][i] ?? null;
        },
        getItem(k) {
            return map.has(k) ? map.get(k) : null;
        },
        setItem(k, v) {
            map.set(k, String(v));
        },
        removeItem(k) {
            map.delete(k);
        },
    };
}

// Fake Rust user-data store: a `kv` table keyed by `${group}\0${key}` plus a
// migration marker per group. Every command is recorded.
function makeStore({ clearIsNoop = false } = {}) {
    const kv = new Map();
    const migrated = new Set();
    const calls = [];
    const invoke = async (cmd, args = {}) => {
        calls.push({ cmd, args });
        switch (cmd) {
            case 'ud_migration_state':
                return migrated.has(args.group);
            case 'ud_mark_migrated':
                migrated.add(args.group);
                return;
            case 'ud_get_all': {
                const out = [];
                for (const [k, v] of kv) {
                    const [group, key] = k.split('\u0000');
                    if (group === args.group) out.push([key, v]);
                }
                return out;
            }
            case 'ud_put_many':
                for (const [k, v] of args.entries) kv.set(`${args.group}\u0000${k}`, v);
                return args.entries.length;
            case 'ud_delete_many':
                for (const k of args.keys) kv.delete(`${args.group}\u0000${k}`);
                return args.keys.length;
            case 'ud_clear_groups':
                if (clearIsNoop) return;
                for (const group of args.groups) {
                    for (const k of [...kv.keys()]) if (k.startsWith(`${group}\u0000`)) kv.delete(k);
                }
                return;
            default:
                throw new Error(`unexpected command: ${cmd}`);
        }
    };
    return { kv, calls, invoke };
}

async function boot(seed, storeOptions) {
    const ls = makeLocalStorage(seed);
    const store = makeStore(storeOptions);
    globalThis.localStorage = ls;
    globalThis.location = { origin: ORIGIN };
    globalThis.window = { __TAURI__: { core: { invoke: store.invoke } } };
    // A fresh module instance per boot: the repository keeps module-level caches.
    const mod = await import(`${MODULE_URL}?boot=${Math.random()}`);
    await mod.repositoryReady;
    return { ls, store, repo: mod.userDataRepository };
}

test('clearGroupsForReset filters groups, wipes local keys and verifies in Rust', async () => {
    const { ls, store, repo } = await boot({
        qbank_progress_1: 'p1',
        qbank_answers_cache_1: 'a1',
        qbank_session_1: 's1',
        highlight_v1_keep: 'h1',
        flashcard_keep: 'f1',
        mm_theme: 'dark',
    });

    // A write that bypassed the repository lands in localStorage under a
    // group prefix; the reset must remove it too.
    ls.setItem('qbank_progress_bypass', 'p2');
    ls.setItem('highlight_v1_bypass', 'h2');

    // A pending repository write must not survive the reset.
    repo.put('qbank_progress_pending', 'p3');

    store.calls.length = 0;
    const result = await repo.clearGroupsForReset([
        'progress',
        'answers',
        'sessions',
        'not-a-real-group',
        'highlight_v1_',
    ]);
    // Let the flush scheduled by the put above run: it must find no outbox.
    await new Promise(resolve => setTimeout(resolve, 0));

    const targets = [`${ORIGIN}::progress`, `${ORIGIN}::answers`, `${ORIGIN}::sessions`];
    assert.deepEqual(result, { wiped: targets }, 'invalid groups are filtered out');

    const clear = store.calls.find(c => c.cmd === 'ud_clear_groups');
    assert.ok(clear, 'the wipe must run through ud_clear_groups');
    assert.deepEqual(clear.args.groups, targets, 'groups are namespaced by origin');

    const verified = store.calls.filter(c => c.cmd === 'ud_get_all').map(c => c.args.group);
    for (const target of targets) assert.ok(verified.includes(target), `verification reads ${target}`);

    for (const key of ['qbank_progress_1', 'qbank_answers_cache_1', 'qbank_session_1', 'qbank_progress_bypass']) {
        assert.equal(ls.getItem(key), null, `wiped from localStorage: ${key}`);
        assert.equal(repo.get(key), null, `wiped from the cache: ${key}`);
    }
    assert.equal(store.kv.has(`${ORIGIN}::progress\u0000qbank_progress_pending`), false,
        'a pending write must not flush after the reset');
    assert.ok(!store.calls.some(c => c.cmd === 'ud_put_many' && c.args.entries.some(([k]) => k === 'qbank_progress_pending')),
        'no ud_put_many may replay the dropped outbox');

    // Boot migration moved the seeded group keys into the Rust store.
    assert.equal(store.kv.get(`${ORIGIN}::highlights\u0000highlight_v1_keep`), 'h1', 'other groups are untouched');
    assert.equal(store.kv.get(`${ORIGIN}::flashcards\u0000flashcard_keep`), 'f1');
    assert.equal(ls.getItem('highlight_v1_bypass'), 'h2', 'only the named groups are wiped');
    assert.equal(ls.getItem('mm_theme'), 'dark', 'non-group keys are untouched');
});

test('leftover rows after the wipe reject instead of reporting success', async () => {
    const { repo } = await boot({ qbank_progress_1: 'p1' }, { clearIsNoop: true });

    await assert.rejects(
        () => repo.clearGroupsForReset(['progress']),
        /Reset wipe verification failed/,
    );
});

test('without a Tauri invoke the wipe reports nothing wiped', async () => {
    const { repo } = await boot({ qbank_progress_1: 'p1' });
    globalThis.window = {};

    assert.deepEqual(await repo.clearGroupsForReset(['progress']), { wiped: [] });
});

// Source-only: resetProgress is a React callback inside useGameLogic, which
// needs the full app bundle and a DOM to boot -- there is no harness for it
// here. This one assertion is kept from reset-progress-wipe.test.cjs to prove
// the verified wipe is awaited before the alert+reload.
test('the reset callback awaits the verified group wipe', () => {
    const ui = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ui-components.js'), 'utf8');
    assert.match(ui, /await UdRepo\.clearGroupsForReset\(\[/,
        'the reset callback must await clearGroupsForReset');
});
