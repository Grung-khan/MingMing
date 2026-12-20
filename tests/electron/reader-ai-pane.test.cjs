// reader-ai-pane.test.cjs - contract and behaviour for the reusable reader AI
// pane.
//
// The pane imports the vendor jsx runtime and the shared chat UI. Load copies
// with those imports stripped: a recording jsx stub, a one-shot useState stub,
// and the real ai-chat-ui / ai-markdown implementations, so the assertions
// exercise the composed tree instead of only grepping source text.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

function jsx(type, props, key) {
    return { type, props: props || {}, key };
}

const jsxRuntime = { jsx, jsxs: jsx, Fragment: Symbol.for('react.fragment') };

function readSource(name) {
    return fs.readFileSync(path.join(ASSETS, name), 'utf8');
}

function stripModule(source) {
    return source
        .replace(/^import .*;\s*$/gm, '')
        .replace(/^export\s+/gm, '');
}

function loadMarkdown() {
    const source = stripModule(readSource('ai-markdown.js'));
    const factory = new Function(
        's',
        'j',
        `${source}\nreturn { RenderInlineMarkdown, RenderMarkdownTable, RenderAIMessageMarkdown };`
    );
    return factory(jsxRuntime, { Fragment: jsxRuntime.Fragment });
}

function loadChatUi(markdown) {
    const source = stripModule(readSource('ai-chat-ui.js'));
    const factory = new Function(
        's',
        'RenderAIMessageMarkdown',
        `${source}\nreturn { AiMessageList, AiComposer, CitationChips, ToolActivityLine };`
    );
    return factory(jsxRuntime, markdown.RenderAIMessageMarkdown);
}

function loadPane(chatUi) {
    const source = stripModule(readSource('reader-ai-pane.js'));
    const hooks = {
        useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}]
    };
    const factory = new Function(
        's',
        'i',
        'AiMessageList',
        'AiComposer',
        'ToolActivityLine',
        `${source}\nreturn { ReaderAiPane };`
    );
    return factory(jsxRuntime, hooks, chatUi.AiMessageList, chatUi.AiComposer, chatUi.ToolActivityLine);
}

function paneApi() {
    const chatUi = loadChatUi(loadMarkdown());
    return { chatUi, pane: loadPane(chatUi) };
}

// ---- tree helpers ---------------------------------------------------------

// The chat UI components are hook-free presentational functions, so a
// function-type element is rendered by calling it with its props.
function childNodes(node) {
    if (node === null || node === undefined || typeof node === 'boolean') return [];
    if (Array.isArray(node)) return node.flatMap(childNodes);
    if (typeof node === 'string' || typeof node === 'number') return [String(node)];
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
        for (const child of node) findAll(child, predicate, out);
        return out;
    }
    if (typeof node !== 'object') return out;
    if (predicate(node)) out.push(node);
    if (typeof node.type === 'function') findAll(node.type(node.props), predicate, out);
    else findAll(node.props?.children, predicate, out);
    return out;
}

function first(node, predicate) {
    return findAll(node, predicate)[0];
}

function buttonByText(tree, label) {
    return first(tree, node => node.type === 'button' && textOf(node) === label);
}

// ---- source contract ------------------------------------------------------

test('reader-ai-pane imports only vendor + ai modules, never qbank or the adapter', () => {
    const source = readSource('reader-ai-pane.js');
    const imports = [...source.matchAll(/^import\s+.*?from\s+["']([^"']+)["']/gm)].map(match => match[1]);
    assert.deepEqual(imports.sort(), ['./ai-chat-ui.js', './vendor.js']);

    const chatUiImports = [...readSource('ai-chat-ui.js').matchAll(/^import\s+.*?from\s+["']([^"']+)["']/gm)]
        .map(match => match[1]);
    assert.deepEqual(chatUiImports.sort(), ['./ai-markdown.js', './vendor.js']);
});

test('reader-ai-pane carries no medical disclaimer (it lives in Settings)', () => {
    const source = readSource('reader-ai-pane.js');
    assert.doesNotMatch(source, /medical advice/i);
    assert.doesNotMatch(source, /medical education and study only/i);
    assert.doesNotMatch(source, /diagnosis, or treatment/i);

    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{ id: 'm1', role: 'assistant', content: 'Plain answer.', citations: [] }]
    });
    assert.doesNotMatch(textOf(tree), /medical advice|diagnosis|treatment/i);
});

// ---- region + header ------------------------------------------------------

test('the pane is a labelled complementary region with the stable id', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({ title: 'Article AI', isAIAvailable: true, onSendMessage: () => {} });

    assert.equal(tree.type, 'aside');
    assert.equal(tree.props.id, 'reader-ai-chat');
    assert.equal(tree.props.role, 'complementary');
    assert.equal(tree.props['aria-label'], 'Article AI assistant');
});

test('width accepts a number (px) or a CSS length', () => {
    const { pane } = paneApi();
    assert.equal(pane.ReaderAiPane({ width: 360 }).props.style.width, '360px');
    assert.equal(pane.ReaderAiPane({ width: '40%' }).props.style.width, '40%');
    assert.equal(pane.ReaderAiPane({}).props.style.width, undefined);
});

test('header shows the library chip, badges and wired clear/close actions', () => {
    const { pane } = paneApi();
    let cleared = 0;
    let closed = 0;
    const tree = pane.ReaderAiPane({
        libraryName: 'Cardiology',
        libraryGrounding: true,
        independentReview: true,
        onClearChat: () => { cleared += 1; },
        onClose: () => { closed += 1; }
    });

    assert.match(textOf(tree), /Grounded in Cardiology/);
    assert.match(textOf(tree), /Independent review/);

    buttonByText(tree, 'Clear').props.onClick();
    assert.equal(cleared, 1);

    first(tree, node => node.type === 'button' && node.props['aria-label'] === 'Close AI chat').props.onClick();
    assert.equal(closed, 1);
});

// ---- no-key state ---------------------------------------------------------

test('without a key the setup card is the only state and opens settings', () => {
    const { pane } = paneApi();
    let opened = 0;
    const tree = pane.ReaderAiPane({ isAIAvailable: false, onOpenSettings: () => { opened += 1; } });

    assert.match(textOf(tree), /AI Not Configured/);
    assert.match(textOf(tree), /Open AI Settings/);
    assert.equal(first(tree, node => node.type === 'textarea'), undefined, 'no composer without a key');
    assert.equal(findAll(tree, node => node.props?.role === 'log').length, 0, 'no thread without a key');

    buttonByText(tree, 'Open AI Settings').props.onClick();
    assert.equal(opened, 1);
});

// ---- empty state + prompts ------------------------------------------------

test('empty state prompt chips use onPromptChip when supplied', () => {
    const { pane } = paneApi();
    const prompted = [];
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        onPromptChip: question => prompted.push(question),
        suggestedQuestions: ['What is the mechanism?', 'Summarize the article']
    });

    const chip = buttonByText(tree, 'What is the mechanism?');
    assert.ok(chip);
    assert.match(chip.props.className, /mm-ai-suggestion/);
    chip.props.onClick();
    assert.deepEqual(prompted, ['What is the mechanism?']);
});

test('without onPromptChip a chip sends the question directly', () => {
    const { pane } = paneApi();
    const sent = [];
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: question => sent.push(question),
        suggestedQuestions: ['What is the mechanism?']
    });

    buttonByText(tree, 'What is the mechanism?').props.onClick();
    assert.deepEqual(sent, ['What is the mechanism?']);
});

// ---- messages, markdown and citations -------------------------------------

test('assistant content renders through the shared markdown renderer', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{ id: 'm1', role: 'assistant', content: 'A **bold** answer with a list:\n\n- one\n- two', citations: [] }]
    });

    const markdownRoot = first(tree, node => node.props?.className === 'mm-ai-markdown');
    assert.ok(markdownRoot, 'the markdown root keeps its class contract');
    assert.equal(findAll(markdownRoot, node => node.type === 'strong').length, 1);
    assert.equal(findAll(markdownRoot, node => node.type === 'ul').length, 1);
});

test('citation chips name the source and call onOpenCitation', () => {
    const { pane } = paneApi();
    const opened = [];
    const citation = { docId: '42', title: 'Heart failure', via: { tool: 'read_article' }, libraryName: 'Cardiology' };
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        onOpenCitation: value => opened.push(value),
        messages: [{ id: 'm1', role: 'assistant', content: 'See the article.', citations: [citation] }]
    });

    const chip = buttonByText(tree, 'Heart failure · Docs #42');
    assert.ok(chip, 'the chip names the document');
    assert.equal(chip.props.title, 'Cardiology · article read');
    assert.equal(chip.props.disabled, false);
    chip.props.onClick();
    assert.deepEqual(opened, [citation]);
});

test('citation chips stay visible but disabled without a handler', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{ id: 'm1', role: 'assistant', content: 'See the article.', citations: [{ docId: '7', title: 'Renal' }] }]
    });

    const chip = buttonByText(tree, 'Renal · Docs #7');
    assert.ok(chip);
    assert.equal(chip.props.disabled, true);
    assert.equal(chip.props.onClick, undefined);
});

test('a failed turn renders the error with a Retry action', () => {
    const { pane } = paneApi();
    let retried = 0;
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        error: 'Network unavailable',
        onRetry: () => { retried += 1; }
    });

    assert.match(textOf(tree), /Network unavailable/);
    buttonByText(tree, 'Retry').props.onClick();
    assert.equal(retried, 1);
});

// ---- composer + activity --------------------------------------------------

test('composer is labelled and the send button is disabled for an empty draft', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({ isAIAvailable: true, onSendMessage: () => {} });

    const textarea = first(tree, node => node.type === 'textarea');
    assert.equal(textarea.props['aria-label'], 'Ask about this article...');
    assert.equal(textarea.props.value, '');

    const send = first(tree, node => node.type === 'button' && node.props['aria-label'] === 'Send message');
    assert.ok(send);
    assert.equal(send.props.disabled, true);
});

test('while loading the composer offers Stop instead of Send', () => {
    const { pane } = paneApi();
    let stopped = 0;
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        isLoading: true,
        onSendMessage: () => {},
        onStop: () => { stopped += 1; }
    });

    assert.equal(first(tree, node => node.type === 'button' && node.props['aria-label'] === 'Send message'), undefined);
    const stop = first(tree, node => node.type === 'button' && node.props['aria-label'] === 'Stop response');
    assert.ok(stop);
    stop.props.onClick();
    assert.equal(stopped, 1);
});

test('tool activity is a polite live region with the activity label', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        toolActivity: { label: 'Searching library...', tone: 'neutral' }
    });

    const status = first(tree, node => node.type === 'div' && node.props.role === 'status');
    assert.ok(status);
    assert.equal(status.props['aria-live'], 'polite');
    assert.equal(status.props['aria-atomic'], 'true');
    assert.match(textOf(status), /Searching library/);
});
