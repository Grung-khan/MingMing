// ai-chat-session.test.cjs - behaviour of the domain-neutral AI chat machine.
//
// The module is a React hook that imports the vendor runtime and the transport.
// Load a copy with its imports stripped, inject a minimal hooks runtime (state,
// refs, memoized callbacks, effects) and stub the transport, so the request
// lifecycle can be driven from Node without a renderer.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-chat-session.js');

// ---- minimal hooks runtime ------------------------------------------------

function sameDeps(previous, next) {
    if (!previous || !next || previous.length !== next.length) return false;
    return previous.every((value, index) => value === next[index]);
}

function createHooks() {
    const slots = [];
    let cursor = 0;
    let pendingEffects = [];

    const runtime = {
        useState(initial) {
            const index = cursor++;
            if (!(index in slots)) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
            const slot = slots[index];
            return [slot.value, next => { slot.value = typeof next === 'function' ? next(slot.value) : next; }];
        },
        useRef(initial) {
            const index = cursor++;
            if (!(index in slots)) slots[index] = { current: initial };
            return slots[index];
        },
        useCallback(fn, deps) {
            const index = cursor++;
            const previous = slots[index];
            if (previous && sameDeps(previous.deps, deps)) return previous.fn;
            slots[index] = { fn, deps };
            return fn;
        },
        useEffect(fn, deps) {
            const index = cursor++;
            const previous = slots[index];
            if (!previous || !sameDeps(previous.deps, deps)) pendingEffects.push(fn);
            slots[index] = { deps };
        }
    };

    function render(hookFn, props) {
        cursor = 0;
        pendingEffects = [];
        const api = hookFn(props);
        for (const effect of pendingEffects) effect();
        return api;
    }

    return { runtime, render };
}

// ---- stubbed dependencies ------------------------------------------------

function createDeps() {
    const sessions = [];
    const configs = [];
    const routers = [];
    const logs = [];
    const deps = {
        React: null,
        logger: {
            info: (event, data, tag) => logs.push({ level: 'info', event, data, tag }),
            warn: (event, data, tag) => logs.push({ level: 'warn', event, data, tag }),
            error() {},
            action() {},
            debug() {}
        },
        geminiClient: { isAvailable: () => true },
        dbInvoke: async () => ({}),
        createLibraryToolSession: config => {
            configs.push(config);
            const session = {
                dbId: config.dbId,
                executed: [],
                execute: async (name, args) => {
                    session.executed.push({ name, args });
                    return { ok: true, data: { echo: name } };
                },
                getRetrievedDocs: () => []
            };
            sessions.push(session);
            return session;
        },
        // A stand-in for the real router: same public shape, sources in order,
        // first source owns a duplicated name.
        createAiToolRouter: ({ sources, signal } = {}) => {
            const list = (Array.isArray(sources) ? sources : []).filter(source => source && source.session);
            const owners = new Map();
            const declarations = [];
            for (const source of list) {
                for (const declaration of Array.isArray(source.declarations) ? source.declarations : []) {
                    if (owners.has(declaration.name)) continue;
                    owners.set(declaration.name, source.source);
                    declarations.push(declaration);
                }
            }
            const router = {
                sources: list,
                signal,
                declarations: () => declarations,
                sourceOf: name => owners.get(name) || null,
                execute: async (name, args) => {
                    const owner = owners.get(name);
                    if (!owner) return { ok: false, code: 'unknown_tool' };
                    if (signal && signal.aborted) return { ok: false, code: 'no_session' };
                    return list.find(source => source.source === owner).session.execute(name, args);
                },
                getRetrievedDocs: () => list.flatMap(source =>
                    (source.session.getRetrievedDocs?.() || []).map(doc => ({ ...doc, source: source.source }))
                ),
                getIndexedSources: ids => list.flatMap(source => source.session.getIndexedSources?.(ids) || []),
                getSources: () => list.map(source => source.source),
                getStats: () => ({})
            };
            routers.push(router);
            return router;
        },
        buildLibraryToolDeclarations: () => [ { name: 'search_library' } ],
        buildOnlineToolDeclarations: () => [ { name: 'search_pubmed' } ],
        wrapLibraryToolData: (name, data) => ({ ok: true, data }),
        buildCitationChips: () => ({ valid: [] }),
        describeToolEvent: (name, phase) => ({ label: `${name}:${phase}`, tone: 'neutral' })
    };
    return { deps, sessions, configs, routers, logs };
}

function loadSessionModule(deps) {
    let source = fs.readFileSync(MODULE, 'utf8');
    source = source.replace(/^import .*;\s*$/gm, '');
    source = source.replace(/^export\s+/gm, '');
    const factory = new Function(
        'React',
        'logger',
        'geminiClient',
        'dbInvoke',
        'createAiToolRouter',
        'createLibraryToolSession',
        'buildLibraryToolDeclarations',
        'buildOnlineToolDeclarations',
        'wrapLibraryToolData',
        'buildCitationChips',
        'describeToolEvent',
        'setInterval',
        'clearInterval',
        `${source}\nreturn { useAiChatSession, safeToolReason };`
    );
    return factory(
        deps.React,
        deps.logger,
        deps.geminiClient,
        deps.dbInvoke,
        deps.createAiToolRouter,
        deps.createLibraryToolSession,
        deps.buildLibraryToolDeclarations,
        deps.buildOnlineToolDeclarations,
        deps.wrapLibraryToolData,
        deps.buildCitationChips,
        deps.describeToolEvent,
        () => 0,
        () => {}
    );
}

function deferredClient() {
    const calls = [];
    const client = {
        isAvailable: () => true,
        generateChatResponseDetailed: (systemPrompt, messages, options) => {
            let resolve;
            let reject;
            const promise = new Promise((onDone, onFail) => {
                resolve = onDone;
                reject = onFail;
            });
            calls.push({ systemPrompt, messages, options, resolve, reject });
            return promise;
        }
    };
    return { client, calls };
}

function makeLibrary(key, dbId, name = key) {
    return { libraryKey: key, selected: { key, name, dbId }, busy: false };
}

function makeHistory(initial = {}) {
    const threads = { ...initial };
    return {
        saved: [],
        load(scope) {
            return threads[scope] ? threads[scope].map(message => ({ ...message })) : [];
        },
        save(scope, messages) {
            this.saved.push({ scope, messages });
            threads[scope] = messages;
        },
        clear(scope) {
            delete threads[scope];
        }
    };
}

const flush = () => new Promise(resolve => setImmediate(resolve));

function setup({ library = makeLibrary('lib-a', '1', 'Library A'), scope = 'lib-a::1', onlineSession = null } = {}) {
    const hooks = createHooks();
    const { deps, sessions, configs, routers, logs } = createDeps();
    deps.React = hooks.runtime;
    const { client, calls } = deferredClient();
    const history = makeHistory();
    const turnAdapter = {
        isReady: () => true,
        readinessError: () => 'not ready',
        buildTurn: () => ({ systemPrompt: 'SYS', tools: true }),
        suggestions: () => [],
        citationMeta: () => ({ libraryKey: 'lib-a', libraryName: 'Library A' })
    };
    const { useAiChatSession } = loadSessionModule(deps);
    const props = { scopeId: scope, library, turnAdapter, history, client, onlineSession };
    const render = overrides => hooks.render(useAiChatSession, { ...props, ...overrides });
    return { render, sessions, configs, routers, logs, calls, history, client };
}

// ---- late replies ---------------------------------------------------------

test('a late reply never lands in the next scope', async () => {
    const { render, calls, history } = setup();
    const first = render();
    const pending = first.sendMessage('hello');
    await flush();
    assert.equal(calls.length, 1, 'the request reached the transport');

    render().resetThread('lib-a::2');
    calls[0].resolve({ text: 'late reply' });
    await pending;
    await flush();

    const next = render();
    assert.ok(!next.messages.some(message => message.content === 'late reply'));
    assert.deepEqual(next.messages, []);
    assert.ok(!history.saved.some(entry => entry.scope === 'lib-a::2'), 'nothing is saved under the next scope');
});

test('a normal reply is saved under the scope it was asked in', async () => {
    const { render, calls, history } = setup();
    const api = render();
    api.resetThread('lib-a::1');
    const pending = api.sendMessage('hello');
    await flush();
    calls[0].resolve({ text: 'answer' });
    await pending;
    await flush();

    assert.deepEqual(history.saved.map(entry => entry.scope), [ 'lib-a::1' ]);
    assert.equal(history.saved[0].messages.at(-1).content, 'answer');
});

// ---- tool calls fail closed ----------------------------------------------

test('a tool call fails closed after a library switch', async () => {
    const { render, calls, sessions } = setup();
    const api = render();
    const pending = api.sendMessage('question');
    await flush();
    const executeTool = calls[0].options.executeTool;
    const previousSession = sessions.at(-1);

    render({ library: makeLibrary('lib-b', '2', 'Library B') });
    const outcome = await executeTool('search_library', { query: 'x' });

    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, 'no_session');
    assert.equal(outcome.error, 'Library session unavailable.');
    assert.equal(previousSession.executed.length, 0, 'the old library is never queried');
    calls[0].resolve({ text: 'done' });
    await pending;
});

test('a tool call fails closed after an abort', async () => {
    const { render, calls, sessions } = setup();
    const api = render();
    const pending = api.sendMessage('question');
    await flush();
    const executeTool = calls[0].options.executeTool;
    const session = sessions.at(-1);

    api.stop();
    const outcome = await executeTool('search_library', { query: 'x' });

    assert.equal(outcome.ok, false);
    assert.equal(outcome.code, 'no_session');
    assert.equal(outcome.error, 'Library session unavailable.');
    assert.equal(session.executed.length, 0);
    calls[0].resolve({ text: 'done' });
    await pending;
});

test('a failed tool result reaches the model as a fixed reason, never the raw one', async () => {
    const { render, calls, sessions } = setup();
    const api = render();
    const pending = api.sendMessage('question');
    await flush();
    const executeTool = calls[0].options.executeTool;
    const session = sessions.at(-1);
    session.execute = async () => ({ ok: false, code: 'search_unavailable', reason: '/home/me/secret-library.db db=17' });

    const outcome = await executeTool('search_library', { query: 'x' });

    // The model reads `error`; the legacy reason stays out of it.
    assert.equal(outcome.error, 'Search index unavailable; try the table of contents.');
    assert.ok(!outcome.error.includes('secret-library'));
    assert.ok(!outcome.error.includes('17'));
    calls[0].resolve({ text: 'done' });
    await pending;
});

// ---- tool router composition ---------------------------------------------

test('the local tool source is built from only its own db id', () => {
    const { render, configs } = setup();
    render();

    assert.equal(configs.length, 1, 'one local session per chat');
    const config = configs[0];
    assert.equal(config.dbId, '1');
    assert.equal(typeof config.invoke, 'function');
    // Nothing else is handed to the executor: no second id, no path, no config.
    assert.deepEqual(Object.keys(config).sort(), [ 'dbId', 'invoke' ]);
    assert.ok(!JSON.stringify(Object.keys(config)).includes('db_id'));
});

test('library limits still reach the local session', () => {
    const { render, configs } = setup();
    render({ limits: { maxCalls: 2 } });
    assert.deepEqual(configs[0].limits, { maxCalls: 2 });
    assert.deepEqual(Object.keys(configs[0]).sort(), [ 'dbId', 'invoke', 'limits' ]);
});

test('an optional online session joins the router as a second source', () => {
    const onlineSession = {
        executed: [],
        execute: async (name, args) => {
            onlineSession.executed.push({ name, args });
            return { ok: true, data: { online: name } };
        },
        getRetrievedDocs: () => []
    };
    const { render, routers, configs } = setup({ onlineSession });
    render();

    assert.equal(configs.length, 1, 'the local source still opens once');
    const router = routers.at(-1);
    assert.deepEqual(router.getSources(), [ 'local', 'online' ]);
    assert.deepEqual(router.declarations().map(item => item.name), [ 'search_library', 'search_pubmed' ]);
    assert.equal(router.sourceOf('search_library'), 'local');
    assert.equal(router.sourceOf('search_pubmed'), 'online');
});

test('without an online session the router has one source', () => {
    const { render, routers } = setup();
    render();
    assert.deepEqual(routers.at(-1).getSources(), [ 'local' ]);
    assert.deepEqual(routers.at(-1).declarations().map(item => item.name), [ 'search_library' ]);
});

test('turn.tools === false disables every tool for that send', async () => {
    const { render, calls } = setup();
    const api = render({
        turnAdapter: {
            isReady: () => true,
            readinessError: () => 'not ready',
            buildTurn: () => ({ systemPrompt: 'SYS', tools: false }),
            suggestions: () => [],
            citationMeta: () => ({})
        }
    });
    const pending = api.sendMessage('hello');
    await flush();

    assert.equal(calls[0].options.tools, undefined, 'no declaration is offered');
    calls[0].resolve({ text: 'answer' });
    await pending;
});

test('a tool call routes through the router to its owning source', async () => {
    const onlineSession = {
        executed: [],
        execute: async (name, args) => {
            onlineSession.executed.push({ name, args });
            return { ok: true, data: { online: name } };
        },
        getRetrievedDocs: () => []
    };
    const { render, calls, sessions } = setup({ onlineSession });
    const api = render();
    const pending = api.sendMessage('question');
    await flush();
    const executeTool = calls[0].options.executeTool;

    const localOutcome = await executeTool('search_library', { query: 'x' });
    const onlineOutcome = await executeTool('search_pubmed', { query: 'y' });
    const unknownOutcome = await executeTool('delete_everything', {});

    assert.equal(localOutcome.ok, true);
    assert.equal(sessions.at(-1).executed.length, 1, 'the local tool reached the local session');
    assert.equal(onlineSession.executed.length, 1, 'the online tool reached the online session');
    assert.deepEqual(onlineSession.executed[0].args, { query: 'y' }, 'the router adds no argument');
    assert.equal(unknownOutcome.code, 'unknown_tool');
    calls[0].resolve({ text: 'done' });
    await pending;
});

test('the audit log names a db id only for a local-owned tool', async () => {
    const onlineSession = {
        execute: async name => ({ ok: true, data: { online: name } }),
        getRetrievedDocs: () => []
    };
    const { render, calls, logs } = setup({ onlineSession });
    const api = render();
    const pending = api.sendMessage('question');
    await flush();
    const executeTool = calls[0].options.executeTool;

    await executeTool('search_library', { query: 'heart failure', doc_id: '17' });
    await executeTool('search_pubmed', { query: 'lung' });

    const audit = logs.filter(entry => entry.event === 'AI library tool call');
    assert.equal(audit.length, 2);
    assert.deepEqual(audit[0].data, {
        tool: 'search_library',
        dbId: '1',
        query: 'heart failure',
        docId: '17'
    });
    assert.equal(audit[1].data.tool, 'search_pubmed');
    assert.equal(audit[1].data.dbId, undefined, 'an online tool never names a db id');
    assert.equal(audit[1].data.query, 'lung');
    // Metadata only: no result payload ever reaches the audit line.
    for (const entry of audit) {
        assert.deepEqual(Object.keys(entry.data).sort(), [ 'dbId', 'docId', 'query', 'tool' ]);
    }
    calls[0].resolve({ text: 'done' });
    await pending;
});

// ---- reason mapping ------------------------------------------------------

test('safeToolReason maps known codes and drops anything path-like', () => {
    const hooks = createHooks();
    const { deps } = createDeps();
    deps.React = hooks.runtime;
    const { safeToolReason } = loadSessionModule(deps);

    assert.equal(safeToolReason('invalid_doc_id'), 'Invalid document id.');
    assert.equal(safeToolReason('invalid_passage_id'), 'Unknown passage id.');
    assert.equal(safeToolReason('unknown_passage'), 'Unknown passage id.');
    assert.equal(safeToolReason('budget_exhausted'), 'Library lookup budget reached.');
    assert.equal(safeToolReason('search_unavailable'), 'Search index unavailable; try the table of contents.');
    assert.equal(safeToolReason('no_session'), 'Library session unavailable.');
    assert.equal(safeToolReason('invoke_failed'), 'Could not read the library.');

    assert.equal(safeToolReason('tool_failed'), 'Tool failed: tool_failed.');
    assert.equal(safeToolReason('/home/me/library.db'), 'Tool failed.');
    assert.equal(safeToolReason('C:\\library\\questions.db'), 'Tool failed.');
    assert.equal(safeToolReason(''), 'Tool failed.');
    assert.equal(safeToolReason(undefined), 'Tool failed.');
    assert.equal(safeToolReason('x'.repeat(41)), 'Tool failed.');
    assert.equal(safeToolReason('has space'), 'Tool failed.');
});
