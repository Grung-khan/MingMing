// ai-tool-router.test.cjs - behaviour of the executor that composes the
// confined AI tool sessions.
//
// The module is pure: every source is a fake session that records what it was
// asked, so routing, deduplication and merging are observable without a
// renderer, a database or the network.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-tool-router.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

// A stand-in for a confined session: declarations, docs and a recorded
// execute. `withIndexedSources: false` models the online session, which has
// no quote-verification provider.
function fakeSession({ declarations = null, docs = [], calls = 0, chars = 0, withIndexedSources = true } = {}) {
    const session = {
        calls,
        chars,
        executed: [],
        execute: async (name, args) => {
            session.executed.push({ name, args });
            return { ok: true, data: { tool: name } };
        },
        getRetrievedDocs: () => docs.map(doc => ({ ...doc }))
    };
    if (Array.isArray(declarations)) session.declarations = () => declarations;
    if (withIndexedSources) {
        session.indexedCalls = [];
        session.getIndexedSources = (ids, options) => {
            session.indexedCalls.push({ ids: ids.slice(), options });
            return ids.map(id => ({ docId: String(id), text: `text-${id}` }));
        };
    }
    return session;
}

// ---- routing --------------------------------------------------------------

test('each tool routes to the source that declared it, never across', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ declarations: [ { name: 'search_library' }, { name: 'read_article' } ] });
    const online = fakeSession({ declarations: [ { name: 'search_pubmed' } ] });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: online }
        ]
    });

    assert.deepEqual(router.getSources(), [ 'local', 'online' ]);
    assert.equal(router.sourceOf('search_library'), 'local');
    assert.equal(router.sourceOf('read_article'), 'local');
    assert.equal(router.sourceOf('search_pubmed'), 'online');
    assert.equal(router.sourceOf('delete_everything'), null);

    const localOutcome = await router.execute('search_library', { query: 'heart' });
    assert.equal(localOutcome.ok, true);
    assert.equal(local.executed.length, 1);
    assert.equal(online.executed.length, 0, 'the online session never sees a local tool');

    const onlineOutcome = await router.execute('search_pubmed', { query: 'lung' });
    assert.equal(onlineOutcome.ok, true);
    assert.equal(online.executed.length, 1);
    assert.equal(local.executed.length, 1, 'the local session never sees an online tool');

    // The router forwards the model's values untouched: no db id is added.
    assert.deepEqual(local.executed[0], { name: 'search_library', args: { query: 'heart' } });
    assert.deepEqual(online.executed[0], { name: 'search_pubmed', args: { query: 'lung' } });
});

test('an unknown tool is refused without reaching any session', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ declarations: [ { name: 'search_library' } ] });
    const router = createAiToolRouter({ sources: [ { source: 'local', session: local } ] });

    const outcome = await router.execute('delete_everything', {});
    assert.deepEqual(outcome, { ok: false, code: 'unknown_tool' });
    assert.equal(local.executed.length, 0);
});

test('a null session is inactive and never replaced by another', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ declarations: [ { name: 'search_library' } ] });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: null }
        ]
    });

    assert.deepEqual(router.getSources(), [ 'local' ]);
    assert.deepEqual(router.declarations().map(item => item.name), [ 'search_library' ]);
    assert.equal(router.sourceOf('search_pubmed'), null);
});

// ---- declarations and duplicates -----------------------------------------

test('declarations come from the session method or the source array', async () => {
    const { createAiToolRouter } = await load();
    const method = fakeSession({ declarations: [ { name: 'from_method' } ] });
    const plain = fakeSession();

    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: method },
            { source: 'online', session: plain, declarations: [ { name: 'from_source' } ] }
        ]
    });

    assert.deepEqual(router.declarations().map(item => item.name), [ 'from_method', 'from_source' ]);
});

test('a session declaration method wins over the source array', async () => {
    const { createAiToolRouter } = await load();
    const session = fakeSession({ declarations: [ { name: 'from_method' } ] });
    const router = createAiToolRouter({
        sources: [ { source: 'local', session, declarations: [ { name: 'from_source' } ] } ]
    });
    assert.deepEqual(router.declarations().map(item => item.name), [ 'from_method' ]);
});

test('duplicate tool names are dropped deterministically, later source loses', async () => {
    const { createAiToolRouter } = await load();
    const first = fakeSession({ declarations: [ { name: 'shared' }, { name: 'only_first' } ] });
    const second = fakeSession({ declarations: [ { name: 'shared' }, { name: 'only_second' } ] });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: first },
            { source: 'online', session: second }
        ]
    });

    // The later source is dropped whole: its unique tool is not declared.
    assert.deepEqual(router.declarations().map(item => item.name), [ 'shared', 'only_first' ]);
    assert.deepEqual(router.getDuplicates(), [ { name: 'shared', owner: 'local', source: 'online' } ]);
    assert.equal(router.sourceOf('shared'), 'local');
    assert.equal(router.sourceOf('only_second'), null);

    // The drop changes routing: only the owner ever runs.
    await router.execute('shared', {});
    assert.equal(first.executed.length, 1);
    assert.equal(second.executed.length, 0);
    assert.equal((await router.execute('only_second', {})).code, 'unknown_tool');

    // Same input, same report - and the report is a copy.
    const report = router.getDuplicates();
    report[0].name = 'changed';
    assert.deepEqual(router.getDuplicates(), [ { name: 'shared', owner: 'local', source: 'online' } ]);
});

test('a duplicate inside one source keeps the first declaration', async () => {
    const { createAiToolRouter } = await load();
    const session = fakeSession({
        declarations: [ { name: 'search_library', description: 'first' }, { name: 'search_library', description: 'second' } ]
    });
    const router = createAiToolRouter({ sources: [ { source: 'local', session } ] });

    assert.deepEqual(router.declarations().map(item => item.description), [ 'first' ]);
    assert.deepEqual(router.getDuplicates(), [ { name: 'search_library', owner: 'local', source: 'local' } ]);
    assert.equal(router.sourceOf('search_library'), 'local');
});

test('declarations() returns a copy, not the router state', async () => {
    const { createAiToolRouter } = await load();
    const router = createAiToolRouter({
        sources: [ { source: 'local', session: fakeSession({ declarations: [ { name: 'search_library' } ] }) } ]
    });
    const declarations = router.declarations();
    declarations.push({ name: 'injected' });
    assert.deepEqual(router.declarations().map(item => item.name), [ 'search_library' ]);
});

// ---- merged provenance ---------------------------------------------------

test('merged docs carry their source, keep order and dedupe per source', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({
        docs: [
            { docId: '17', title: 'Local A' },
            { docId: '17', title: 'Local A again' },
            { docId: '18', title: 'Local B' }
        ]
    });
    const online = fakeSession({
        docs: [
            { docId: '111', title: 'PubMed', kind: 'pubmed' },
            { docId: '17', title: 'Online 17' }
        ]
    });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: online }
        ]
    });

    const docs = router.getRetrievedDocs();
    assert.deepEqual(docs.map(doc => `${doc.source}:${doc.docId}`), [
        'local:17',
        'local:18',
        'online:111',
        'online:17'
    ]);
    assert.equal(docs[0].title, 'Local A', 'the first retrieval wins');
    assert.equal(docs[3].title, 'Online 17', 'the same id in another source is another doc');
});

test('a session without getRetrievedDocs contributes nothing', async () => {
    const { createAiToolRouter } = await load();
    const bare = { execute: async () => ({ ok: true }) };
    const local = fakeSession({ docs: [ { docId: '1' } ] });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: bare }
        ]
    });
    assert.deepEqual(router.getRetrievedDocs().map(doc => `${doc.source}:${doc.docId}`), [ 'local:1' ]);
});

// ---- indexed sources ------------------------------------------------------

test('getIndexedSources dispatches each id to the source that retrieved it', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ docs: [ { docId: '17' }, { docId: '18' } ] });
    const online = fakeSession({ docs: [ { docId: 'PMC333' } ] });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: online }
        ]
    });

    const found = router.getIndexedSources([ '17', 'PMC333', '18' ]);
    assert.deepEqual(found.map(item => item.docId), [ '17', '18', 'PMC333' ]);
    assert.deepEqual(found.map(item => item.text), [ 'text-17', 'text-18', 'text-PMC333' ]);
});

test('getIndexedSources skips a source without the provider', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ docs: [ { docId: '17' } ] });
    const online = fakeSession({ docs: [ { docId: 'PMC333' } ], withIndexedSources: false });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: online }
        ]
    });

    assert.deepEqual(router.getIndexedSources([ '17', 'PMC333' ]).map(item => item.docId), [ '17' ]);
});

test('getIndexedSources with a source dispatches only to that source', async () => {
    const { createAiToolRouter } = await load();
    // The same numeric id in both sources: a local doc id and a PMID can be
    // the same string.
    const local = fakeSession({ docs: [ { docId: '17' } ] });
    const online = fakeSession({ docs: [ { docId: '17' } ] });
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: online }
        ]
    });

    const all = router.getIndexedSources([ '17' ]);
    assert.deepEqual(all.map(item => `${item.source}:${item.docId}`), [ 'local:17', 'online:17' ]);

    const onlineBefore = online.indexedCalls.length;
    const localOnly = router.getIndexedSources([ '17' ], 'local');
    assert.deepEqual(localOnly.map(item => `${item.source}:${item.docId}`), [ 'local:17' ]);
    assert.equal(online.indexedCalls.length, onlineBefore, 'the other source is never asked');

    const localBefore = local.indexedCalls.length;
    const onlineOnly = router.getIndexedSources([ '17' ], 'online');
    assert.deepEqual(onlineOnly.map(item => `${item.source}:${item.docId}`), [ 'online:17' ]);
    assert.equal(local.indexedCalls.length, localBefore, 'the other source is never asked');

    assert.deepEqual(router.getIndexedSources([ '17' ], 'unknown'), []);
});

test('getIndexedSources still forwards an options object in the second position', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ docs: [ { docId: '17' } ] });
    const router = createAiToolRouter({ sources: [ { source: 'local', session: local } ] });

    router.getIndexedSources([ '17' ], { maxDocChars: 5 });
    assert.deepEqual(local.indexedCalls.at(-1).options, { maxDocChars: 5 });

    router.getIndexedSources([ '17' ], 'local', { maxTotalChars: 9 });
    assert.deepEqual(local.indexedCalls.at(-1).options, { maxTotalChars: 9 });
});

// ---- abort ----------------------------------------------------------------

test('an aborted router refuses a known tool without reaching its session', async () => {
    const { createAiToolRouter } = await load();
    const controller = new AbortController();
    const local = fakeSession({ declarations: [ { name: 'search_library' } ] });
    const router = createAiToolRouter({
        sources: [ { source: 'local', session: local } ],
        signal: controller.signal
    });

    controller.abort();
    const outcome = await router.execute('search_library', { query: 'x' });
    assert.deepEqual(outcome, { ok: false, code: 'no_session' });
    assert.equal(local.executed.length, 0);

    // An unknown name is still an unknown tool: the owner lookup runs first.
    assert.deepEqual(await router.execute('delete_everything', {}), { ok: false, code: 'unknown_tool' });
});

test('a plain { aborted } signal is accepted too', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ declarations: [ { name: 'search_library' } ] });
    const signal = { aborted: true };
    const router = createAiToolRouter({ sources: [ { source: 'local', session: local } ], signal });
    assert.deepEqual(await router.execute('search_library', {}), { ok: false, code: 'no_session' });
    signal.aborted = false;
    assert.equal((await router.execute('search_library', {})).ok, true);
});

// ---- stats ----------------------------------------------------------------

test('getStats reports only what each session exposes', async () => {
    const { createAiToolRouter } = await load();
    const local = fakeSession({ docs: [ { docId: '1' }, { docId: '2' } ], calls: 3, chars: 120 });
    const bare = { execute: async () => ({ ok: true }) };
    const router = createAiToolRouter({
        sources: [
            { source: 'local', session: local },
            { source: 'online', session: bare }
        ]
    });

    assert.deepEqual(router.getStats(), {
        local: { calls: 3, chars: 120, docs: 2 },
        online: {}
    });
});

test('an empty router has no sources and no declarations', async () => {
    const { createAiToolRouter } = await load();
    const router = createAiToolRouter();
    assert.deepEqual(router.getSources(), []);
    assert.deepEqual(router.declarations(), []);
    assert.deepEqual(router.getRetrievedDocs(), []);
    assert.deepEqual(router.getIndexedSources([ '1' ]), []);
    assert.deepEqual(router.getStats(), {});
    assert.deepEqual(router.getDuplicates(), []);
    assert.equal(router.sourceOf('search_library'), null);
});
