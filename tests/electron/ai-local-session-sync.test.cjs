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
                figures: [],
                execute: async (name, args) => {
                    session.executed.push({ name, args });
                    return { ok: true, data: { echo: name } };
                },
                getRetrievedDocs: () => [],
                getFigures: () => session.figures.map(figure => ({ ...figure }))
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
        extractOnlineCitedIds: text => {
            const cited = [];
            for (const match of String(text ?? '').matchAll(/\[pmid:(\d{1,9})\]|\[pmcid:(PMC\d{1,9})\]/g)) {
                cited.push(match[1] ? { kind: 'pmid', id: match[1] } : { kind: 'pmcid', id: match[2] });
            }
            return cited;
        },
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
        'extractOnlineCitedIds',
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
        deps.extractOnlineCitedIds,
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


// ---- A5a: local session ref sync ----------------------------------------

test('A5a: after library switch, tool calls target the current session (not stale)', async () => {
    const { render, calls, sessions, configs } = setup();
    // First send on library A opens router+session A.
    const apiA = render({ library: makeLibrary('lib-a', '1', 'Library A') });
    const pendingA = apiA.sendMessage('first');
    await flush();
    assert.equal(configs.length, 1);
    assert.equal(configs[0].dbId, '1');
    calls[0].resolve({ text: 'done' });
    await pendingA;
    await flush();

    // Switch to library B and send again. Router must be rebuilt for B.
    const apiB = render({ library: makeLibrary('lib-b', '2', 'Library B') });
    const pendingB = apiB.sendMessage('second');
    await flush();
    const executeTool = calls.at(-1).options.executeTool;
    const outcome = await executeTool('search_library', { query: 'heart' });

    // Current (B) session executed; stale (A) session never did.
    assert.equal(outcome.ok, true);
    const sessionA = sessions[0];
    const sessionB = sessions.at(-1);
    assert.notEqual(sessionA, sessionB);
    assert.equal(sessionB.dbId, '2');
    assert.equal(sessionA.executed.length, 0, 'stale library A must not be queried');
    assert.equal(sessionB.executed.length, 1, 'current library B must be queried');
    assert.equal(sessionB.executed[0].name, 'search_library');

    calls.at(-1).resolve({ text: 'done' });
    await pendingB;
});

test('A5a: re-render with same library keeps using the same session (no stale reset)', async () => {
    const { render, calls, sessions } = setup();
    const lib = makeLibrary('lib-a', '1', 'Library A');
    const api = render({ library: lib });
    const p1 = api.sendMessage('first');
    await flush();
    calls[0].resolve({ text: 'done' });
    await p1;
    await flush();

    // Re-render same library and send again.
    const api2 = render({ library: lib });
    const p2 = api2.sendMessage('second');
    await flush();
    const executeTool = calls.at(-1).options.executeTool;
    const outcome = await executeTool('search_library', { query: 'x' });
    assert.equal(outcome.ok, true);
    // Only one session created for the same library; it is the one used.
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].executed.length, 1);
    calls.at(-1).resolve({ text: 'done' });
    await p2;
});
