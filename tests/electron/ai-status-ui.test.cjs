// ai-status-ui.test.cjs - contract for the shared AI status line and the
// compact diagnostics component.
//
// ai-chat-ui.js imports the vendor jsx runtime, React hooks and the markdown
// renderer. Load a copy with those imports stripped, inject a recording jsx
// stub plus a minimal hooks runtime, and inspect the returned element tree.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE = path.join(ASSETS, 'ai-chat-ui.js');
const CSS = path.join(ASSETS, 'mm-ui-legacy.css');

function readSource(name) {
    return fs.readFileSync(path.join(ASSETS, name), 'utf8');
}

function stripModule(source) {
    return source
        .replace(/^import .*;\s*$/gm, '')
        .replace(/^export\s+/gm, '');
}

function jsx(type, props, key) {
    return { type, props: props || {}, key };
}

const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol.for('react.fragment') };

function loadChatUi() {
    const React = {
        useRef: value => ({ current: value }),
        useEffect: () => {},
        useState: initial => [ typeof initial === 'function' ? initial() : initial, () => {} ],
    };
    const factory = new Function(
        's',
        'RenderAIMessageMarkdown',
        'React',
        `${stripModule(readSource('ai-chat-ui.js'))}\nreturn { AiStatusLine, ToolActivityLine, AiDiagnostics };`
    );
    return factory(jsxRuntime, () => null, React);
}

// ---- tree helpers ---------------------------------------------------------

function childNodes(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (Array.isArray(node)) return node.flatMap(childNodes);
    if (typeof node === 'string' || typeof node === 'number') return [ String(node) ];
    if (typeof node === 'object' && node.type !== undefined) {
        if (typeof node.type === 'function') return childNodes(node.type(node.props));
        return childNodes(node.props?.children);
    }
    return [];
}

function textOf(node) {
    return childNodes(node).join('');
}

function findAll(node, predicate, out = []) {
    if (node === null || node === undefined || typeof node === 'boolean') return out;
    if (Array.isArray(node)) {
        node.forEach(child => findAll(child, predicate, out));
        return out;
    }
    if (typeof node !== 'object' || node.type === undefined) return out;
    if (typeof node.type === 'function') {
        findAll(node.type(node.props), predicate, out);
        return out;
    }
    if (predicate(node)) out.push(node);
    findAll(node.props?.children, predicate, out);
    return out;
}

function first(node, predicate) {
    return findAll(node, predicate)[0];
}

const hasClass = name => node => String(node.props?.className || '').split(/\s+/).includes(name);

// ---- status line ----------------------------------------------------------

test('status renders exactly one polite live region', () => {
    const { AiStatusLine } = loadChatUi();
    const tree = AiStatusLine({
        activity: { label: 'Searching library...', tone: 'neutral', running: true },
        isLoading: true,
    });

    const regions = findAll(tree, node => node.props?.role === 'status');
    assert.equal(regions.length, 1, 'one live region per surface');
    assert.equal(regions[0].props['aria-live'], 'polite');
    assert.equal(regions[0].props['aria-atomic'], 'true');
});

test('spinner appears only while running, not merely because an activity exists', () => {
    const { AiStatusLine } = loadChatUi();
    const spinner = node => /animate-spin/.test(String(node.props?.className || ''));

    const idleActivity = AiStatusLine({
        activity: { label: 'Searching library...', tone: 'neutral' },
    });
    assert.equal(first(idleActivity, spinner), undefined, 'no spinner without running');

    const running = AiStatusLine({
        activity: { label: 'Searching library...', tone: 'neutral', running: true },
    });
    const runningSpinner = first(running, spinner);
    assert.ok(runningSpinner, 'spinner while running');
    assert.equal(runningSpinner.props['aria-hidden'], 'true', 'the spinner is decorative');
});

test('the loading fallback shows the label with a spinner when there is no activity', () => {
    const { AiStatusLine } = loadChatUi();
    const tree = AiStatusLine({ isLoading: true, fallbackLabel: 'Working...' });

    assert.match(textOf(tree), /Working\.\.\./);
    assert.ok(first(tree, node => /animate-spin/.test(String(node.props?.className || ''))));

    const idle = AiStatusLine({ isLoading: false });
    assert.doesNotMatch(textOf(idle), /Thinking|Working/);
});

test('tone is carried by data-tone with the documented tokens', () => {
    const { AiStatusLine } = loadChatUi();
    const cases = [
        [ 'neutral', { label: 'a', tone: 'neutral' }, 'var(--mm-exp-muted)' ],
        [ 'success', { label: 'b', tone: 'success' }, 'var(--mm-exp-tone-success, var(--mm-exp-fg))' ],
        [ 'error', { label: 'c', tone: 'error' }, 'var(--mm-exp-tone-error, var(--mm-exp-fg))' ],
    ];
    for (const [ tone, activity, colour ] of cases) {
        const tree = AiStatusLine({ activity });
        assert.equal(tree.props['data-tone'], tone);
        assert.equal(tree.props.style.color, colour);
    }

    const unknown = AiStatusLine({ activity: { label: 'd', tone: 'purple' } });
    assert.equal(unknown.props['data-tone'], 'neutral', 'an unknown tone falls back to neutral');
});

test('the label carries a title and the two-line clamp class', () => {
    const { AiStatusLine } = loadChatUi();
    const tree = AiStatusLine({ activity: { label: 'A long tool label', tone: 'neutral' } });

    const label = first(tree, hasClass('mm-ai-status-label'));
    assert.ok(label);
    assert.equal(label.props.title, 'A long tool label');
    assert.equal(label.props.children, 'A long tool label');
});

test('ToolActivityLine stays as a backward-compatible export', () => {
    const { AiStatusLine, ToolActivityLine } = loadChatUi();
    assert.equal(typeof AiStatusLine, 'function');
    assert.equal(typeof ToolActivityLine, 'function');

    const legacy = ToolActivityLine({ activity: { label: 'Searching library...', tone: 'error' } });
    const region = first(legacy, node => node.props?.role === 'status');
    assert.ok(region, 'the legacy name still renders the status region');
    assert.match(textOf(region), /Searching library/);
    assert.equal(region.props.style.color, 'var(--mm-exp-tone-error, var(--mm-exp-fg))');

    assert.equal(ToolActivityLine({ activity: null }), null, 'nothing renders when idle');
});

test('the tool tag renders once, before the label, inside the single live region', () => {
    const { AiStatusLine } = loadChatUi();
    const tree = AiStatusLine({
        activity: { label: 'Searching PubMed for "sepsis"', tone: 'neutral', tool: 'search_pubmed' },
    });

    const regions = findAll(tree, node => node.props?.role === 'status');
    assert.equal(regions.length, 1, 'one live region per surface');
    assert.equal(regions[0].props['aria-live'], 'polite');

    const tags = findAll(tree, hasClass('mm-ai-status-tool'));
    assert.equal(tags.length, 1, 'one tag');
    const tag = tags[0];
    assert.equal(textOf(tag), 'search_pubmed');
    assert.equal(tag.props.style.fontSize, '10px');
    assert.match(String(tag.props.style.fontFamily), /monospace/);
    assert.equal(tag.props.style.whiteSpace, 'nowrap');
    assert.equal(tag.props.style.color, 'var(--mm-exp-muted)');

    const children = tree.props.children.filter(Boolean);
    assert.ok(hasClass('mm-ai-status-tool')(children[0]), 'tag comes before the label');
    assert.ok(hasClass('mm-ai-status-label')(children[1]));
});

test('the tool tag is bounded and absent when the activity has no tool', () => {
    const { AiStatusLine } = loadChatUi();

    const long = AiStatusLine({ activity: { label: 'x', tone: 'neutral', tool: 't'.repeat(80) } });
    const tags = findAll(long, hasClass('mm-ai-status-tool'));
    assert.equal(tags.length, 1);
    assert.equal(textOf(tags[0]).length, 40);

    const none = AiStatusLine({ activity: { label: 'Searching library...', tone: 'neutral' } });
    assert.equal(findAll(none, hasClass('mm-ai-status-tool')).length, 0);
});

// ---- diagnostics ----------------------------------------------------------

const GROUPS = [
    {
        title: 'Library',
        rows: [
            [ 'Library', 'Reference library · key · resolved' ],
            [ 'Tool calls', '3' ],
        ],
    },
    {
        title: 'Errors',
        rows: [ [ 'Last AI error', 'none' ] ],
    },
];

test('diagnostics is closed by default and opens only on request', () => {
    const { AiDiagnostics } = loadChatUi();
    const closed = AiDiagnostics({ groups: GROUPS, summary: '3 calls' });
    assert.equal(closed.type, 'details');
    assert.ok(!closed.props.open, 'no open attribute by default');

    const open = AiDiagnostics({ groups: GROUPS, summary: '3 calls', defaultOpen: true });
    assert.equal(open.props.open, true);
});

test('summary is an accessible 32px icon toggle with text, busy spinner and error dot', () => {
    const { AiDiagnostics } = loadChatUi();
    const tree = AiDiagnostics({
        groups: GROUPS,
        summary: '3 calls',
        busy: true,
        error: new Error('rate limited'),
    });

    const summary = first(tree, node => node.type === 'summary');
    assert.ok(summary);
    assert.equal(summary.props['aria-label'], 'AI diagnostics');
    assert.equal(summary.props.title, 'AI diagnostics');
    assert.match(textOf(summary), /3 calls/);
    assert.ok(first(summary, node => /animate-spin/.test(String(node.props?.className || ''))), 'busy spinner');
    const dot = first(summary, hasClass('mm-ai-diagnostics-dot'));
    assert.ok(dot, 'warning dot on error');
    assert.equal(dot.props.title, 'rate limited');

    const css = fs.readFileSync(CSS, 'utf8');
    const rule = css.slice(css.indexOf('.mm-ai-diagnostics-summary {'), css.indexOf('}', css.indexOf('.mm-ai-diagnostics-summary {')));
    assert.match(rule, /min-width:\s*32px/);
    assert.match(rule, /min-height:\s*32px/);
});

test('groups render as heading plus dl rows', () => {
    const { AiDiagnostics } = loadChatUi();
    const tree = AiDiagnostics({ groups: GROUPS, summary: '3 calls' });

    const headings = findAll(tree, node => node.type === 'h4').map(node => textOf(node));
    assert.deepEqual(headings, [ 'Library', 'Errors' ]);

    const grids = findAll(tree, hasClass('mm-ai-diagnostics-grid'));
    assert.equal(grids.length, 2);
    assert.equal(grids[0].type, 'dl');

    const terms = findAll(tree, node => node.type === 'dt').map(node => textOf(node));
    const values = findAll(tree, node => node.type === 'dd').map(node => textOf(node));
    assert.deepEqual(terms, [ 'Library', 'Tool calls', 'Last AI error' ]);
    assert.deepEqual(values, [ 'Reference library · key · resolved', '3', 'none' ]);
});

test('panel and values wrap instead of truncating', () => {
    const { AiDiagnostics } = loadChatUi();
    const tree = AiDiagnostics({ groups: GROUPS, summary: '3 calls' });

    const panel = first(tree, hasClass('mm-ai-diagnostics-panel'));
    assert.ok(panel);
    const values = findAll(tree, hasClass('mm-ai-diagnostics-value'));
    assert.ok(values.length > 0);
    for (const value of values) assert.equal(value.props.title, undefined, 'no truncated title fallback');

    const css = fs.readFileSync(CSS, 'utf8');
    const gridRule = css.slice(css.indexOf('.mm-ai-diagnostics-grid {'), css.indexOf('}', css.indexOf('.mm-ai-diagnostics-grid {')));
    assert.match(gridRule, /grid-template-columns:\s*max-content minmax\(0,\s*1fr\)/);
    const valueRule = css.slice(css.indexOf('.mm-ai-diagnostics-value {'), css.indexOf('}', css.indexOf('.mm-ai-diagnostics-value {')));
    assert.match(valueRule, /overflow-wrap:\s*anywhere/);
    assert.doesNotMatch(valueRule, /text-overflow:\s*ellipsis/);
});

test('the panel is anchored to the actions bar and becomes a bottom sheet on mobile', () => {
    const css = fs.readFileSync(CSS, 'utf8');
    assert.match(css, /\.mm-explanation-tab-actions \{[^}]*position:\s*relative/);

    const panelRule = css.slice(css.indexOf('.mm-ai-diagnostics-panel {'), css.indexOf('}', css.indexOf('.mm-ai-diagnostics-panel {')));
    assert.match(panelRule, /position:\s*absolute/);
    assert.match(panelRule, /right:\s*0/);
    assert.match(panelRule, /width:\s*min\(340px, calc\(100vw - 24px\)\)/);
    assert.match(panelRule, /max-height:\s*min\(50vh, 420px\)/);
    assert.match(panelRule, /overflow:\s*auto/);
    assert.match(panelRule, /overscroll-behavior:\s*contain/);
    assert.match(panelRule, /background:\s*var\(--mm-exp-surface\)/);
    assert.match(panelRule, /border:\s*1px solid var\(--mm-exp-border\)/);

    const media = css.slice(css.indexOf('@media (max-width: 640px) {', css.indexOf('.mm-ai-diagnostics-panel')));
    const mobileRule = media.slice(media.indexOf('.mm-ai-diagnostics-panel {'), media.indexOf('}', media.indexOf('.mm-ai-diagnostics-panel {')));
    assert.match(mobileRule, /position:\s*fixed/);
    assert.match(mobileRule, /inset:\s*8px/);
});

test('status tones are CSS rules on data-tone, not inline literals', () => {
    const css = fs.readFileSync(CSS, 'utf8');
    assert.match(css, /\.mm-ai-status-line\[data-tone='neutral'\] \{\s*color:\s*var\(--mm-exp-muted\)/);
    assert.match(css, /\.mm-ai-status-line\[data-tone='success'\] \{\s*color:\s*var\(--mm-exp-tone-success, var\(--mm-exp-fg\)\)/);
    assert.match(css, /\.mm-ai-status-line\[data-tone='error'\] \{\s*color:\s*var\(--mm-exp-tone-error, var\(--mm-exp-fg\)\)/);
    const clampRule = css.slice(css.indexOf('.mm-ai-status-label {'), css.indexOf('}', css.indexOf('.mm-ai-status-label {')));
    assert.match(clampRule, /-webkit-line-clamp:\s*2/);
    assert.doesNotMatch(clampRule, /white-space:\s*nowrap/);
});
