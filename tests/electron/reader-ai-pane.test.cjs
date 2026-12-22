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

// The pure quote/source helpers have no imports: evaluate their real source so
// the chat UI's annotation model is exercised, not re-implemented here.
function loadPure(name, exports) {
    const source = stripModule(readSource(name));
    const factory = new Function(`${source}\nreturn { ${exports.join(', ')} };`);
    return factory();
}

function loadChatUi(markdown) {
    const source = stripModule(readSource('ai-chat-ui.js'));
    const quotes = loadPure('ai-quote-highlight.js', [ 'annotateLibraryQuotes' ]);
    const answerSources = loadPure('ai-answer-sources.js', [ 'buildConsultedLines' ]);
    // ai-chat-ui uses React hooks (useRef/useEffect/useState). The app imports
    // them from vendor.js; this harness supplies a minimal stub.
    const React = {
        useRef: value => ({ current: value }),
        useEffect: () => {},
        useState: initial => [typeof initial === 'function' ? initial() : initial, () => {}],
    };
    const factory = new Function(
        's',
        'RenderAIMessageMarkdown',
        'React',
        'annotateLibraryQuotes',
        'buildConsultedLines',
        `${source}\nreturn { AiMessageList, AiComposer, CitationChips, AiStatusLine, AiDiagnostics, AiFigureStrip, figureDisplayKind, figureCaptionText, QuoteReferenceLines, buildMessageQuoteAnnotation };`
    );
    return factory(
        jsxRuntime,
        markdown.RenderAIMessageMarkdown,
        React,
        quotes.annotateLibraryQuotes,
        answerSources.buildConsultedLines
    );
}

function loadPane(chatUi, options = {}) {
    const source = stripModule(readSource('reader-ai-pane.js'));
    const stateQueue = Array.isArray(options.states) ? [ ...options.states ] : [];
    const stateSetters = [];
    const hooks = {
        useState: initial => {
            const value = stateQueue.length
                ? stateQueue.shift()
                : (typeof initial === 'function' ? initial() : initial);
            return [ value, next => stateSetters.push(next) ];
        }
    };
    const factory = new Function(
        's',
        'i',
        'AiMessageList',
        'AiComposer',
        'AiStatusLine',
        'AiDiagnostics',
        `${source}\nreturn { ReaderAiPane };`
    );
    const pane = factory(
        jsxRuntime,
        hooks,
        chatUi.AiMessageList,
        chatUi.AiComposer,
        chatUi.AiStatusLine,
        chatUi.AiDiagnostics
    );
    return { pane, stateSetters };
}

function paneApi(options) {
    const chatUi = loadChatUi(loadMarkdown());
    return { chatUi, ...loadPane(chatUi, options) };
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
    assert.deepEqual(chatUiImports.sort(), ['./ai-answer-sources.js', './ai-markdown.js', './ai-quote-highlight.js', './vendor.js']);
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

// ---- layout --------------------------------------------------------------

test('assistant messages take the full thread width and the thread never scrolls sideways', () => {
    const chatUiSource = readSource('ai-chat-ui.js');
    assert.match(chatUiSource, /mm-ai-msg w-full max-w-none min-w-0 break-words/);
    assert.match(chatUiSource, /max-w-\[85%\] min-w-0 break-words/);
    assert.match(chatUiSource, /overflowX:\s*["']hidden["']/);

    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [
            { id: 'u1', role: 'user', content: 'question' },
            { id: 'a1', role: 'assistant', content: 'answer', citations: [] }
        ]
    });

    const assistant = first(tree, node => typeof node.props?.className === 'string' && node.props.className.startsWith('mm-ai-msg'));
    assert.ok(assistant, 'the assistant bubble exists');
    assert.match(assistant.props.className, /w-full/);
    assert.match(assistant.props.className, /max-w-none/);
    assert.match(assistant.props.className, /min-w-0/);
    assert.match(assistant.props.className, /break-words/);

    const user = first(tree, node => node.props?.className === 'max-w-[85%] min-w-0 break-words');
    assert.ok(user, 'the user bubble stays capped at 85%');

    const thread = first(tree, node => typeof node.props?.className === 'string' && node.props.className.includes('mm-ai-thread'));
    assert.deepEqual(thread.props.style, { overflowX: 'hidden' });
    // Markdown keeps wrapping text anywhere; only table/code wrappers scroll.
    assert.match(readSource('ai-chat-ui.js'), /className: "mm-ai-markdown"/);
    assert.match(fs.readFileSync(path.join(ASSETS, 'mm-ui-legacy.css'), 'utf8'), /\.mm-ai-markdown \{[^}]*overflow-wrap: anywhere;/s);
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
        independentReviewActive: true,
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

test('the library chip is absent when grounding is off and present when on, and the review badge is opt-in', () => {
    const { pane } = paneApi();
    const chip = tree => first(tree, node => typeof node.props?.className === 'string' && node.props.className.includes('mm-reader-ai-library-chip'));

    const ungrounded = pane.ReaderAiPane({ libraryName: 'Cardiology', libraryGrounding: false });
    assert.equal(chip(ungrounded), undefined, 'no chip while grounding is off');
    assert.doesNotMatch(textOf(ungrounded), /Grounded in/);
    assert.doesNotMatch(textOf(ungrounded), /Library: Cardiology/);

    const grounded = pane.ReaderAiPane({ libraryName: 'Cardiology', libraryGrounding: true });
    assert.ok(chip(grounded), 'the chip is present while grounding is on');
    assert.match(textOf(grounded), /Grounded in Cardiology/);

    // The adapter still passes the old prop; the badge only trusts the new one.
    const legacy = pane.ReaderAiPane({ independentReview: true });
    assert.doesNotMatch(textOf(legacy), /Independent review/);
    const active = pane.ReaderAiPane({ independentReviewActive: true });
    assert.match(textOf(active), /Independent review/);
});

// ---- diagnostics ---------------------------------------------------------

test('the diagnostics mount in the header action group, closed by default, rows from the builder', () => {
    const { pane } = paneApi();
    const groups = [
        { title: 'Library', rows: [ [ 'Tools offered', 'yes' ], [ 'Tool calls', '2' ] ] },
        { title: 'AI', rows: [ [ 'Grounding', 'on' ] ] }
    ];
    const tree = pane.ReaderAiPane({ isAIAvailable: true, onSendMessage: () => {}, diagnosticGroups: groups });

    const header = first(tree, node => typeof node.props?.className === 'string' && node.props.className.includes('mm-reader-ai-header'));
    assert.ok(header, 'the header exists');
    const details = first(header, node => node.type === 'details');
    assert.ok(details, 'the panel is mounted in the header');
    assert.equal(details.props.open, undefined, 'closed by default');
    assert.match(details.props.className, /mm-ai-diagnostics/);

    // Compact control: icon-only summary with an explicit accessible name.
    const summary = first(details, node => node.type === 'summary');
    assert.equal(summary.props['aria-label'], 'AI diagnostics');
    assert.equal(summary.props.title, 'AI diagnostics');
    assert.ok(first(summary, node => node.type === 'svg'), 'the summary is the icon');

    // Rows are rendered verbatim from the groups the builder produced: the
    // pane owns no row vocabulary of its own.
    assert.deepEqual(findAll(details, node => node.type === 'h4').map(textOf), [ 'Library', 'AI' ]);
    assert.deepEqual(findAll(details, node => node.type === 'dt').map(textOf), [ 'Tools offered', 'Tool calls', 'Grounding' ]);
    assert.deepEqual(findAll(details, node => node.type === 'dd').map(textOf), [ 'yes', '2', 'on' ]);

    // The action group is the positioned ancestor the panel hangs off.
    const actions = first(header, node => node.props?.className === 'ml-auto flex items-center gap-1 flex-shrink-0');
    assert.ok(actions, 'the action group exists');
    assert.equal(actions.props.style.position, 'relative');
});

test('there is no diagnostics block in the body and none without groups', () => {
    const source = readSource('reader-ai-pane.js');
    assert.match(source, /diagnosticGroups = \[\]/);
    // The old body block and its private row vocabulary are gone.
    assert.doesNotMatch(source, /mm-reader-ai-diagnostics/);
    assert.doesNotMatch(source, /Library registration error/);
    assert.doesNotMatch(source, /Tools declared/);

    const { pane } = paneApi();
    const plain = pane.ReaderAiPane({ isAIAvailable: true, onSendMessage: () => {} });
    assert.equal(first(plain, node => node.type === 'details'), undefined, 'no panel without groups');

    const tree = pane.ReaderAiPane({ isAIAvailable: true, onSendMessage: () => {}, diagnosticGroups: [ { title: 'AI', rows: [] } ] });
    assert.equal(findAll(tree, node => node.type === 'details').length, 1, 'exactly one panel');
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
    assert.equal(first(chip, node => node.type === 'svg'), undefined, 'a local chip has no external-link icon');
    chip.props.onClick();
    assert.deepEqual(opened, [citation]);
});

test('online citation chips name the source, carry the URL and open the whole object', () => {
    const { chatUi } = paneApi();
    const opened = [];
    const pubmed = {
        source: 'online',
        kind: 'pubmed',
        docId: '123',
        pmid: '123',
        title: 'Heart failure review',
        url: 'https://pubmed.ncbi.nlm.nih.gov/123/'
    };
    const pmc = {
        source: 'online',
        kind: 'pmc',
        docId: 'PMC456',
        pmcid: 'PMC456',
        title: 'Lung study',
        url: 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC456/'
    };
    const tree = chatUi.CitationChips({ citations: [ pubmed, pmc ], onOpenCitation: value => opened.push(value) });
    const chips = findAll(tree, node => node.type === 'button');

    assert.equal(chips.length, 2);
    assert.equal(textOf(chips[0]), 'PubMed · PMID 123');
    assert.equal(chips[0].props.title, pubmed.url);
    assert.ok(first(chips[0], node => node.type === 'svg'), 'the external-link icon is shown');
    assert.equal(textOf(chips[1]), 'PMC · PMCID PMC456');
    assert.equal(chips[1].props.title, pmc.url);
    assert.ok(first(chips[1], node => node.type === 'svg'));

    chips[0].props.onClick();
    chips[1].props.onClick();
    assert.deepEqual(opened, [ pubmed, pmc ], 'the whole citation object is handed over');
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

// ---- quote verification ---------------------------------------------------

const ONLINE_CITATION = {
    source: 'online',
    kind: 'pubmed',
    docId: '123',
    pmid: '123',
    title: 'Heart review',
    url: 'https://pubmed.ncbi.nlm.nih.gov/123/'
};

test('a quote from an online source verifies and is marked over the untouched text', () => {
    const { pane } = paneApi();
    const quote = 'heart failure reduces ejection fraction';
    const content = `The review says "${quote}" clearly.`;
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{ id: 'm1', role: 'assistant', content, citations: [ONLINE_CITATION] }],
        quoteSources: docIds => docIds.includes('123')
            ? [{ docId: '123', title: 'Heart review', text: `Background: ${quote} in many patients.` }]
            : []
    });

    const marks = findAll(tree, node => node.type === 'mark');
    assert.equal(marks.length, 1);
    assert.equal(marks[0].props['data-mm-quote'], '123');
    assert.equal(marks[0].props.title, 'Heart review · Docs #123');
    assert.equal(textOf(marks[0]), `"${quote}"`);
    assert.match(textOf(tree), /PubMed · PMID 123/, 'the citation chip still names the source');
});

test('an uncited answer with no quote lines lists what it consulted', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{ id: 'm1', role: 'assistant', content: 'A plain answer without quotes.', citations: [] }],
        quoteSources: () => [],
        retrievedDocs: [
            { docId: '42', source: 'local', title: 'Cardiology', read: true },
            { docId: '77', source: 'local', title: 'Unread', read: false }
        ]
    });

    assert.match(textOf(tree), /Consulted: Cardiology - Docs #42/);
    assert.doesNotMatch(textOf(tree), /Unread/, 'only documents actually read are listed');
});

test('a cited answer adds no consulted fallback', () => {
    const { pane } = paneApi();
    const quote = 'heart failure reduces ejection fraction';
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{ id: 'm1', role: 'assistant', content: `It says "${quote}".`, citations: [ONLINE_CITATION] }],
        quoteSources: () => [{ docId: '123', title: 'Heart review', text: quote }],
        retrievedDocs: [{ docId: '42', source: 'local', title: 'Cardiology', read: true }]
    });

    assert.equal(findAll(tree, node => node.type === 'mark').length, 1);
    assert.doesNotMatch(textOf(tree), /Consulted:/);
});

test('without a quote provider the thread renders exactly as stored', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{ id: 'm1', role: 'assistant', content: 'It says "a quoted passage that is not checked".', citations: [] }],
        retrievedDocs: [{ docId: '42', source: 'local', title: 'Cardiology', read: true }]
    });

    assert.equal(findAll(tree, node => node.type === 'mark').length, 0);
    assert.doesNotMatch(textOf(tree), /Consulted:|Unverified quote/);
});

test('verified blockquotes and unverified quotes become compact reference lines', () => {
    const { pane } = paneApi();
    const quoted = 'heart failure reduces ejection fraction';
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        messages: [{
            id: 'm1',
            role: 'assistant',
            content: `> ${quoted}\n\nAnd it claims "a passage about potassium channels that is absent".`,
            citations: [ONLINE_CITATION]
        }],
        quoteSources: () => [{ docId: '123', title: 'Heart review', text: quoted }]
    });

    assert.equal(findAll(tree, node => node.type === 'mark').length, 0, 'a blockquote is never an inline mark');
    assert.match(textOf(tree), /Quoted from library: "heart failure reduces ejection fraction" - Heart review \(Docs #123\)/);
    assert.match(textOf(tree), /Unverified quote: "a passage about potassium channels that is absent"/);
});

// ---- figures --------------------------------------------------------------

test('the figure strip renders a local image, a remote link and a fallback', () => {
    const { chatUi } = paneApi();
    const opened = [];
    const figures = [
        { docId: '10', figureId: 'f1', src: 'images/chest.png', alt: 'Chest', caption: 'Chest radiograph', heading: 'Imaging' },
        { docId: '10', figureId: 'f2', src: 'https://example.test/remote.png', alt: 'Remote', caption: 'Remote chest', heading: 'Imaging' },
        { docId: '10', figureId: 'f3', src: '', alt: 'Missing', caption: 'No source', heading: 'Imaging' }
    ];
    const tree = chatUi.AiFigureStrip({ figures, onOpenFigure: figure => opened.push(figure) });

    assert.match(textOf(tree), /Figures/);
    assert.match(textOf(tree), /Docs #10 · f1/);

    const images = findAll(tree, node => node.type === 'img');
    assert.equal(images.length, 1, 'only the local source is an image');
    assert.equal(images[0].props.src, 'images/chest.png');
    assert.equal(images[0].props.loading, 'lazy');
    assert.equal(images[0].props.style.maxHeight, '160px');
    assert.equal(images[0].props.style.objectFit, 'contain');

    const links = findAll(tree, node => node.type === 'a');
    assert.equal(links.length, 1, 'a remote source is a link, never an image');
    assert.equal(links[0].props.href, 'https://example.test/remote.png');
    assert.match(textOf(links[0]), /Remote chest/);

    const imageButton = first(tree, node => node.type === 'button' && node.props.title === 'Chest radiograph');
    imageButton.props.onClick();
    const openButtons = findAll(tree, node => node.type === 'button' && textOf(node) === 'Open article');
    assert.equal(openButtons.length, 2, 'the remote figure and the unknown source still open the article');
    openButtons[0].props.onClick();
    openButtons[1].props.onClick();
    assert.deepEqual(opened.map(figure => figure.figureId), ['f1', 'f2', 'f3']);
});

test('a caption is capped at 200 characters and a dotted label is kept', () => {
    const { chatUi } = paneApi();

    const capped = chatUi.figureCaptionText({ caption: 'x'.repeat(500) });
    assert.equal(capped.length, 200);
    assert.ok(capped.endsWith('…'));
    assert.equal(chatUi.figureCaptionText({ caption: '  short  ' }), 'short');
    assert.equal(chatUi.figureCaptionText({ alt: 'alt only' }), 'alt only');
});

test('the source kind decides how a figure may be shown', () => {
    const { chatUi } = paneApi();

    assert.equal(chatUi.figureDisplayKind('images/chest.png'), 'image');
    assert.equal(chatUi.figureDisplayKind('data:image/png;base64,abc'), 'image');
    assert.equal(chatUi.figureDisplayKind('https://example.test/x.png'), 'remote');
    assert.equal(chatUi.figureDisplayKind('http://example.test/x.png'), 'remote');
    assert.equal(chatUi.figureDisplayKind('javascript:alert(1)'), 'fallback');
    assert.equal(chatUi.figureDisplayKind('data:text/html,<b>x</b>'), 'fallback');
    assert.equal(chatUi.figureDisplayKind(''), 'fallback');
    assert.equal(chatUi.figureDisplayKind(undefined), 'fallback');
    assert.equal(chatUi.figureDisplayKind('images/chest.png', true), 'fallback', 'a failed image falls back');
});

test('the message list renders the figures of an assistant message', () => {
    const { chatUi } = paneApi();
    const tree = chatUi.AiMessageList({
        messages: [{
            id: 'm1',
            role: 'assistant',
            content: 'See the figure.',
            figures: [{ docId: '10', figureId: 'f1', src: 'images/a.png', caption: 'A' }]
        }]
    });

    assert.equal(findAll(tree, node => node.type === 'img').length, 1);
    assert.match(textOf(tree), /Docs #10 · f1/);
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

// ---- library status ------------------------------------------------------

test('pending library registration disables the composer and says it is connecting', () => {
    const { pane } = paneApi({ states: [ 'hello' ] });
    const sent = [];
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        libraryStatus: 'pending',
        onSendMessage: text => sent.push(text),
    });

    assert.match(textOf(tree), /Library connecting\.\.\./);
    assert.equal(first(tree, node => node.type === 'textarea').props.disabled, true);
    assert.equal(sendButton(tree).props.disabled, true);
    sendButton(tree).props.onClick();
    assert.deepEqual(sent, [], 'nothing is sent while registration is unsettled');
});

test('unavailable library lets the chat answer but says so and offers a retry', () => {
    const { pane } = paneApi({ states: [ 'hello' ] });
    let retried = 0;
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        libraryStatus: 'unavailable',
        onRetryLibrary: () => { retried += 1; },
        onSendMessage: () => {},
    });

    assert.match(textOf(tree), /Library unavailable - answers without library tools\./);
    assert.equal(first(tree, node => node.type === 'textarea').props.disabled, false);
    assert.equal(sendButton(tree).props.disabled, false, 'a drafted message can still send');

    const retry = first(tree, node => node.type === 'button' && node.props.className?.includes('mm-reader-ai-library-retry'));
    assert.ok(retry, 'the retry button exists');
    retry.props.onClick();
    assert.equal(retried, 1);
});

test('off and ready show no library caption and keep the composer usable', () => {
    const { pane } = paneApi();
    for (const libraryStatus of [ 'off', 'ready', undefined ]) {
        const tree = pane.ReaderAiPane({ isAIAvailable: true, libraryStatus, onSendMessage: () => {} });
        assert.doesNotMatch(textOf(tree), /Library connecting|Library unavailable/);
        assert.equal(first(tree, node => node.type === 'textarea').props.disabled, false);
    }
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

test('the status line is the single loading indicator and carries the reader source', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({ isAIAvailable: true, isLoading: true, onSendMessage: () => {} });

    const status = first(tree, node => node.type === 'div' && node.props.role === 'status');
    assert.ok(status, 'the status line exists while loading');
    assert.equal(status.props['data-source'], 'reader');
    assert.equal(status.props['aria-live'], 'polite');
    assert.equal(status.props['aria-atomic'], 'true');
    assert.match(textOf(status), /Thinking\.\.\./);
    assert.ok(first(status, node => /animate-spin/.test(node.props?.className || '')), 'the spinner is shown');

    // Exactly one indicator: the thread's own "Thinking..." row is suppressed.
    assert.equal(findAll(tree, node => node.props?.className === 'mm-ai-loading').length, 0);
    assert.equal((textOf(tree).match(/Thinking\.\.\./g) || []).length, 1);

    const idle = pane.ReaderAiPane({ isAIAvailable: true, onSendMessage: () => {} });
    const idleStatus = first(idle, node => node.type === 'div' && node.props.role === 'status');
    assert.ok(idleStatus, 'the live region stays mounted while idle');
    assert.equal(textOf(idleStatus), '', 'nothing is said when idle');
    assert.equal(first(idleStatus, node => /animate-spin/.test(node.props?.className || '')), undefined);
});

test('tool activity wins over the loading label and keeps its tone', () => {
    const { pane } = paneApi();
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        isLoading: true,
        onSendMessage: () => {},
        // describeToolEvent has no `running` field: an activity is live by default.
        toolActivity: { label: 'Searching library...', tone: 'neutral' }
    });

    const status = first(tree, node => node.type === 'div' && node.props.role === 'status');
    assert.match(textOf(status), /Searching library/);
    assert.doesNotMatch(textOf(status), /Thinking/, 'tool activity wins over the plain loading label');
    assert.equal(status.props['data-tone'], 'neutral');
    assert.equal(status.props.style.color, 'var(--mm-exp-muted)');
    assert.ok(first(status, node => /animate-spin/.test(node.props?.className || '')), 'the spinner is shown');

    const settled = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        toolActivity: { label: 'Found 2 articles', tone: 'success', running: false }
    });
    const settledStatus = first(settled, node => node.type === 'div' && node.props.role === 'status');
    assert.equal(first(settledStatus, node => /animate-spin/.test(node.props?.className || '')), undefined, 'a settled activity has no spinner');

    const errorTree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => {},
        toolActivity: { label: 'Library lookup failed', tone: 'error' }
    });
    const errorStatus = first(errorTree, node => node.type === 'div' && node.props.role === 'status');
    assert.equal(errorStatus.props.style.color, 'var(--mm-exp-tone-error, var(--mm-exp-fg))', 'the tone colours the line');
});

// ---- draft lifecycle ------------------------------------------------------

function sendButton(tree) {
    return first(tree, node => node.type === 'button' && node.props['aria-label'] === 'Send message');
}

test('a refused send keeps the draft', () => {
    const { pane, stateSetters } = paneApi({ states: [ 'hello' ] });
    const sent = [];
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: text => { sent.push(text); return undefined; }
    });

    sendButton(tree).props.onClick();
    assert.deepEqual(sent, [ 'hello' ]);
    assert.deepEqual(stateSetters, [], 'the draft is not cleared when nothing started');
});

test('a started send clears the draft', () => {
    const { pane, stateSetters } = paneApi({ states: [ 'hello' ] });
    const tree = pane.ReaderAiPane({
        isAIAvailable: true,
        onSendMessage: () => Promise.resolve()
    });

    sendButton(tree).props.onClick();
    assert.deepEqual(stateSetters, [ '' ]);
});

// ---- composer Enter handling ---------------------------------------------

test('Enter sends only a sendable message and never during IME composition', () => {
    const { chatUi } = paneApi();
    const sent = [];
    const composer = chatUi.AiComposer({
        value: 'hello',
        onChange: () => {},
        onSend: () => sent.push('hello'),
        isLoading: false,
        disabled: false
    });
    const textarea = first(composer, node => node.type === 'textarea');

    const press = overrides => {
        const event = {
            key: 'Enter',
            shiftKey: false,
            prevented: false,
            preventDefault() { event.prevented = true; },
            ...overrides
        };
        textarea.props.onKeyDown(event);
        return event;
    };

    assert.equal(press({ nativeEvent: { isComposing: true } }).prevented, false);
    assert.equal(press({ keyCode: 229 }).prevented, false);
    assert.equal(press({ shiftKey: true }).prevented, false);
    assert.equal(sent.length, 0);

    const event = press({});
    assert.equal(event.prevented, true);
    assert.deepEqual(sent, [ 'hello' ]);

    const emptyComposer = chatUi.AiComposer({ value: '   ', onChange: () => {}, onSend: () => sent.push('empty') });
    const emptyEvent = {
        key: 'Enter',
        shiftKey: false,
        prevented: false,
        preventDefault() { emptyEvent.prevented = true; }
    };
    first(emptyComposer, node => node.type === 'textarea').props.onKeyDown(emptyEvent);
    assert.equal(emptyEvent.prevented, false, 'an unsendable message never blocks the default');
    assert.equal(sent.length, 1);
});
