// ai-chat-ui-scroll.test.cjs - the AI thread follows the conversation without
// stealing the reader's place.
//
// ai-chat-ui.js imports the vendor jsx runtime and React. Load a copy with its
// imports stripped, inject a recording jsx stub, a minimal hooks runtime and a
// fake DOM node, then drive AiMessageList across renders to inspect the scroll
// calls it makes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-chat-ui.js');

// ---- minimal hooks runtime ------------------------------------------------

function sameDeps(previous, next) {
    if (!previous || !next || previous.length !== next.length) return false;
    return previous.every((value, index) => Object.is(value, next[index]));
}

function createHooks() {
    const slots = [];
    let cursor = 0;
    let pendingEffects = [];

    const React = {
        useRef(initial) {
            const index = cursor++;
            if (!(index in slots)) slots[index] = { current: initial };
            return slots[index];
        },
        useEffect(fn, deps) {
            const index = cursor++;
            const previous = slots[index];
            if (!previous || !sameDeps(previous.deps, deps)) pendingEffects.push(fn);
            slots[index] = { deps };
        }
    };

    function render(Component, props) {
        cursor = 0;
        pendingEffects = [];
        const tree = Component(props);
        const effects = pendingEffects;
        pendingEffects = [];
        for (const effect of effects) effect();
        return tree;
    }

    return { React, render };
}

// ---- fake DOM ------------------------------------------------------------

function makeContainer({ clientHeight = 400, scrollHeight = 1000, scrollTop = 0 } = {}) {
    return {
        clientHeight,
        scrollHeight,
        scrollTop,
        scrollToCalls: [],
        scrollTo(options) {
            this.scrollToCalls.push(options);
            this.scrollTop = options.top;
        }
    };
}

function makeRow(id) {
    return {
        id,
        scrollIntoViewCalls: [],
        scrollIntoView(options) {
            this.scrollIntoViewCalls.push(options);
        }
    };
}

// The jsx stub mounts refs the way React would: the container ref receives the
// thread node and every row callback receives its own fake node.
function createRenderer(container) {
    const rows = new Map();

    function assignRef(ref, node) {
        if (!ref) return;
        if (typeof ref === 'function') ref(node);
        else if (typeof ref === 'object') ref.current = node;
    }

    function jsx(type, props, key) {
        const resolved = props || {};
        const messageId = resolved['data-message-id'];
        let node = null;
        if (messageId) {
            if (!rows.has(messageId)) rows.set(messageId, makeRow(messageId));
            node = rows.get(messageId);
        } else if (typeof resolved.className === 'string' && resolved.className.includes('mm-ai-message-list')) {
            node = container;
        }
        if (node) assignRef(resolved.ref, node);
        return { type, props: resolved, key };
    }

    return {
        runtime: { jsx, jsxs: jsx, Fragment: Symbol.for('react.fragment') },
        rows
    };
}

function loadAiChatUi(renderer, hooks) {
    let source = fs.readFileSync(MODULE, 'utf8');
    source = source.replace(/^import .*;\s*$/gm, '');
    source = source.replace(/^export\s+/gm, '');
    const factory = new Function(
        's',
        'React',
        'RenderAIMessageMarkdown',
        `${source}\nreturn { AiMessageList, CHAT_NEAR_BOTTOM_PX, distanceFromBottom, isNearBottom, resolveScrollBehavior };`
    );
    return factory(renderer.runtime, hooks.React, () => null);
}

function mount(renderer, hooks) {
    const mod = loadAiChatUi(renderer, hooks);
    return { mod, render: props => hooks.render(mod.AiMessageList, props) };
}

const assistant = (id, content) => ({ id, role: 'assistant', content });
const user = (id, content) => ({ id, role: 'user', content });

// ---- new message ---------------------------------------------------------

test('scrolls a new assistant row into view at its start', () => {
    const container = makeContainer({ scrollTop: 300 });
    const renderer = createRenderer(container);
    const { render } = mount(renderer, createHooks());

    render({ messages: [] });
    render({ messages: [ assistant('a1', 'hello') ] });

    const row = renderer.rows.get('a1');
    assert.ok(row, 'the assistant row is mounted');
    assert.deepEqual(row.scrollIntoViewCalls, [ { block: 'start', inline: 'nearest', behavior: 'smooth' } ]);
    assert.equal(container.scrollTop, 300, 'the thread is not pushed to the bottom');
});

test('scrolls to the bottom for a new user row', () => {
    const container = makeContainer();
    const renderer = createRenderer(container);
    const { render } = mount(renderer, createHooks());

    render({ messages: [] });
    render({ messages: [ user('u1', 'question') ] });

    assert.deepEqual(container.scrollToCalls, [ { top: 1000, behavior: 'smooth' } ]);
    assert.equal(container.scrollTop, 1000);
    assert.equal(renderer.rows.get('u1').scrollIntoViewCalls.length, 0);
});

test('first message in an empty thread is followed', () => {
    const container = makeContainer();
    const renderer = createRenderer(container);
    const { render } = mount(renderer, createHooks());

    render({ messages: [] });
    render({ messages: [ assistant('a1', 'first') ] });

    assert.equal(renderer.rows.get('a1').scrollIntoViewCalls.length, 1);
});

// ---- hidden panel --------------------------------------------------------

test('does not scroll a hidden (zero-height) list', () => {
    const container = makeContainer({ clientHeight: 0 });
    const renderer = createRenderer(container);
    const { render } = mount(renderer, createHooks());

    render({ messages: [] });
    render({ messages: [ assistant('a1', 'hello') ] });

    assert.equal(renderer.rows.get('a1').scrollIntoViewCalls.length, 0);
    assert.equal(container.scrollToCalls.length, 0);
    assert.equal(container.scrollTop, 0);
});

// ---- streaming growth ----------------------------------------------------

test('follows assistant content growth only when near the bottom', () => {
    // 1000 - 550 - 400 = 50px from the bottom: still following.
    const near = makeContainer({ scrollTop: 550 });
    const nearRenderer = createRenderer(near);
    const nearChat = mount(nearRenderer, createHooks());
    nearChat.render({ messages: [ assistant('a1', 'x') ] });
    const nearRow = nearRenderer.rows.get('a1');
    nearRow.scrollIntoViewCalls.length = 0; // drop the first-answer scroll
    nearChat.render({ messages: [ assistant('a1', 'xx') ] });
    assert.deepEqual(nearRow.scrollIntoViewCalls, [ { block: 'end', inline: 'nearest', behavior: 'smooth' } ]);

    // 1000 - 0 - 400 = 600px from the bottom: the reader scrolled away.
    const far = makeContainer({ scrollTop: 0 });
    const farRenderer = createRenderer(far);
    const farChat = mount(farRenderer, createHooks());
    farChat.render({ messages: [ assistant('a1', 'x') ] });
    const farRow = farRenderer.rows.get('a1');
    farRow.scrollIntoViewCalls.length = 0;
    farChat.render({ messages: [ assistant('a1', 'xx') ] });
    assert.equal(farRow.scrollIntoViewCalls.length, 0, 'a reader who scrolled away is never yanked');
});

// ---- reduced motion ------------------------------------------------------

test('honours reduced motion for the scroll behavior', () => {
    const previous = globalThis.matchMedia;
    globalThis.matchMedia = () => ({ matches: true });
    try {
        const container = makeContainer();
        const renderer = createRenderer(container);
        const { render } = mount(renderer, createHooks());

        render({ messages: [] });
        render({ messages: [ assistant('a1', 'hi') ] });

        assert.equal(renderer.rows.get('a1').scrollIntoViewCalls[0].behavior, 'auto');
    } finally {
        if (previous === undefined) delete globalThis.matchMedia;
        else globalThis.matchMedia = previous;
    }
});

// ---- pure helpers --------------------------------------------------------

test('pure scroll helpers', () => {
    const renderer = createRenderer(makeContainer());
    const { CHAT_NEAR_BOTTOM_PX, distanceFromBottom, isNearBottom, resolveScrollBehavior } = loadAiChatUi(renderer, createHooks());

    assert.equal(distanceFromBottom({ scrollHeight: 1000, scrollTop: 500, clientHeight: 400 }), 100);
    assert.equal(distanceFromBottom(null), Infinity);
    assert.equal(isNearBottom({ scrollHeight: 1000, scrollTop: 550, clientHeight: 400 }), true);
    assert.equal(isNearBottom({ scrollHeight: 1000, scrollTop: 0, clientHeight: 400 }), false);
    assert.equal(CHAT_NEAR_BOTTOM_PX, 80);

    assert.equal(resolveScrollBehavior(() => ({ matches: true })), 'auto');
    assert.equal(resolveScrollBehavior(() => ({ matches: false })), 'smooth');
    assert.equal(resolveScrollBehavior(null), 'smooth');
    assert.equal(resolveScrollBehavior(() => { throw new Error('no media query'); }), 'smooth');
});

// ---- source anchors ------------------------------------------------------

test('source: the thread wires a container ref, row ids and the follow rules', () => {
    const source = fs.readFileSync(MODULE, 'utf8');
    assert.match(source, /ref: scrollRef/);
    assert.match(source, /"data-message-id": rowId/);
    assert.match(source, /scrollIntoView/);
    assert.match(source, /prefers-reduced-motion: reduce/);
    assert.match(source, /CHAT_NEAR_BOTTOM_PX/);
    assert.match(source, /clientHeight === 0/);
    // Scrolling must never move keyboard focus away from the composer.
    assert.doesNotMatch(source, /\.focus\(/);
});
