// ai-composer.test.cjs - contract for the shared AiComposer: the focus ring
// that replaces outline-none, the textarea height reset after a controlled
// clear, and the Enter / IME key handling that must not regress.
//
// ai-chat-ui.js imports the vendor jsx runtime, React hooks and the markdown
// renderer. Load a copy with those imports stripped, inject a recording jsx
// stub, a minimal hooks runtime and a fake textarea node, then drive
// AiComposer across renders.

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

function makeTextarea() {
    return { style: { height: '' }, scrollHeight: 200 };
}

// The jsx stub mounts the textarea ref the way React would.
function createRenderer(textarea) {
    function assignRef(ref, node) {
        if (!ref) return;
        if (typeof ref === 'function') ref(node);
        else if (typeof ref === 'object') ref.current = node;
    }

    function jsx(type, props, key) {
        const resolved = props || {};
        if (type === 'textarea') assignRef(resolved.ref, textarea);
        return { type, props: resolved, key };
    }

    return { jsx, jsxs: jsx, Fragment: Symbol.for('react.fragment') };
}

function loadComposer(runtime, hooks) {
    let source = fs.readFileSync(MODULE, 'utf8');
    source = source.replace(/^import .*;\s*$/gm, '');
    source = source.replace(/^export\s+/gm, '');
    const factory = new Function(
        's',
        'React',
        'RenderAIMessageMarkdown',
        `${source}\nreturn { AiComposer };`
    );
    return factory(runtime, hooks.React, () => null);
}

function mount() {
    const textarea = makeTextarea();
    const runtime = createRenderer(textarea);
    const hooks = createHooks();
    const { AiComposer } = loadComposer(runtime, hooks);
    return {
        textarea,
        render: props => hooks.render(AiComposer, props)
    };
}

// ---- tree helpers ---------------------------------------------------------

function findAll(node, predicate, out = []) {
    if (node === null || node === undefined || typeof node === 'boolean') return out;
    if (Array.isArray(node)) {
        node.forEach(child => findAll(child, predicate, out));
        return out;
    }
    if (typeof node !== 'object' || node.type === undefined) return out;
    if (predicate(node)) out.push(node);
    findAll(node.props?.children, predicate, out);
    return out;
}

function textareaOf(tree) {
    return findAll(tree, node => node.type === 'textarea')[0];
}

function keyEvent(overrides = {}) {
    return {
        key: 'Enter',
        shiftKey: false,
        keyCode: 13,
        nativeEvent: {},
        preventDefault() {
            this.defaultPrevented = true;
        },
        ...overrides
    };
}

// ---- focus ring -----------------------------------------------------------

test('focus draws a token-based outline and blur removes it', () => {
    const { textarea, render } = mount();
    const tree = render({ value: '', onChange: () => {} });
    const node = textareaOf(tree);

    assert.ok(node, 'the composer renders a textarea');
    assert.equal(typeof node.props.onFocus, 'function', 'onFocus handler is wired');
    assert.equal(typeof node.props.onBlur, 'function', 'onBlur handler is wired');
    assert.match(String(node.props.className), /outline-none/, 'the class still hides the default ring');

    node.props.onFocus({ target: textarea });
    assert.equal(textarea.style.outline, '2px solid var(--mm-exp-fg, currentColor)');
    assert.equal(textarea.style.outlineOffset, '-1px');
    assert.doesNotMatch(textarea.style.outline, /#[0-9a-f]{3,8}/i, 'no hex colour');

    node.props.onBlur({ target: textarea });
    assert.equal(textarea.style.outline, '');
    assert.equal(textarea.style.outlineOffset, '');
});

test('the focus handlers tolerate a missing target', () => {
    const { render } = mount();
    const node = textareaOf(render({ value: '', onChange: () => {} }));
    assert.doesNotThrow(() => node.props.onFocus({}));
    assert.doesNotThrow(() => node.props.onBlur(undefined));
});

// ---- height reset --------------------------------------------------------

test('input grows the textarea up to the 96px cap', () => {
    const { textarea, render } = mount();
    const node = textareaOf(render({ value: 'hello', onChange: () => {} }));

    node.props.onInput({ target: textarea });
    assert.equal(textarea.style.height, '96px');
});

test('an empty controlled value resets the grown height', () => {
    const { textarea, render } = mount();
    let tree = render({ value: 'hello', onChange: () => {} });
    textareaOf(tree).props.onInput({ target: textarea });
    assert.equal(textarea.style.height, '96px');

    tree = render({ value: '', onChange: () => {} });
    assert.equal(textarea.style.height, 'auto', 'clearing the value collapses the textarea');
});

test('a non-empty value leaves the measured height alone', () => {
    const { textarea, render } = mount();
    render({ value: 'a', onChange: () => {} });
    textarea.style.height = '40px';

    render({ value: 'ab', onChange: () => {} });
    assert.equal(textarea.style.height, '40px');
});

// ---- Enter / IME ---------------------------------------------------------

test('Enter sends, Shift+Enter and IME composition do not', () => {
    const { render } = mount();
    let sent = 0;
    const node = textareaOf(render({
        value: 'hi',
        onChange: () => {},
        onSend: () => {
            sent++;
        }
    }));

    const plain = keyEvent();
    node.props.onKeyDown(plain);
    assert.equal(sent, 1, 'Enter sends');
    assert.equal(plain.defaultPrevented, true, 'the newline is prevented');

    const shift = keyEvent({ shiftKey: true });
    node.props.onKeyDown(shift);
    assert.equal(sent, 1, 'Shift+Enter inserts a newline');
    assert.equal(shift.defaultPrevented, undefined);

    const composing = keyEvent({ nativeEvent: { isComposing: true } });
    node.props.onKeyDown(composing);
    assert.equal(sent, 1, 'the IME commit Enter never sends');
    assert.equal(composing.defaultPrevented, undefined);

    const imeKeyCode = keyEvent({ keyCode: 229 });
    node.props.onKeyDown(imeKeyCode);
    assert.equal(sent, 1, 'keyCode 229 is an IME commit');
    assert.equal(imeKeyCode.defaultPrevented, undefined);
});

test('an empty or whitespace value does not send', () => {
    const { render } = mount();
    let sent = 0;
    const node = textareaOf(render({
        value: '   ',
        onChange: () => {},
        onSend: () => {
            sent++;
        }
    }));

    const event = keyEvent();
    node.props.onKeyDown(event);
    assert.equal(sent, 0);
    assert.equal(event.defaultPrevented, undefined);
});

// ---- source anchors ------------------------------------------------------

test('source: the composer wires the focus handlers, the ref effect and keeps IME handling', () => {
    const source = fs.readFileSync(MODULE, 'utf8');
    assert.match(source, /onFocus: handleFocus/);
    assert.match(source, /onBlur: handleBlur/);
    assert.match(source, /outline = "2px solid var\(--mm-exp-fg, currentColor\)"/);
    assert.match(source, /outlineOffset = "-1px"/);
    assert.match(source, /outlineOffset = ""/);
    assert.match(source, /ref: inputRef/);
    assert.match(source, /element\.style\.height = "auto"/);
    assert.match(source, /isComposing/);
    assert.match(source, /keyCode === 229/);
});

test('source: the field is the one elevated surface and owns the send button', () => {
    const source = fs.readFileSync(MODULE, 'utf8');

    // The strip inherits the pane; it never paints an app-background band.
    const strip = source.slice(source.indexOf('mm-ai-composer flex'), source.indexOf('mm-ai-composer-row'));
    assert.doesNotMatch(strip, /backgroundColor/, 'the composer strip has no surface of its own');

    // The field carries the border and the surface, like the qbank composer.
    const field = source.slice(source.indexOf('mm-ai-composer-field'), source.indexOf('mm-ai-composer-input'));
    assert.match(field, /borderColor: "color-mix\(in srgb, var\(--mm-exp-border\) 55%, var\(--mm-exp-fg\) 45%\)"/);
    assert.match(field, /backgroundColor: "var\(--mm-exp-surface\)"/);

    // The textarea is edge-to-edge inside the field and clears the button.
    const textarea = source.slice(source.indexOf('mm-ai-composer-input'), source.indexOf('onInput:'));
    assert.match(textarea, /borderWidth: 0/);
    assert.match(textarea, /backgroundColor: "transparent"/);
    assert.match(textarea, /paddingRight: "40px"/);

    // Send and Stop both overlay the right end of the field.
    assert.equal((source.match(/mm-ai-composer-action absolute/g) || []).length, 2);
    assert.equal((source.match(/right: "4px"/g) || []).length, 2);
    assert.match(source, /color: "var\(--mm-exp-accent-ink, var\(--mm-accent-ink, #fff\)\)"/);
});
