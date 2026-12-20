// ai-reader-context.test.cjs - behavioural tests for the bounded reader context.
//
// The module is pure (no DOM, no storage, no network), so it runs directly under
// Node. These tests cover the ways a reader context can go wrong: a path leaking,
// HTML leaking, the selected text being dropped, the cap being exceeded, and a
// malformed input throwing.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-reader-context.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

function fullInput(overrides = {}) {
    return {
        libraryName: 'Cardio Library',
        articleTitle: 'Heart Failure',
        articleDocId: '42',
        sectionLabel: 'Findings',
        sectionText: 'Ejection fraction is reduced.',
        tocPath: 'Cardiology > Heart Failure > Findings',
        selectedText: 'The patient has reduced ejection fraction.',
        articleText: 'Heart failure is a clinical syndrome.',
        ...overrides,
    };
}

const LABELS = [
    'Library',
    'Article',
    'Document id',
    'Table of contents',
    'Current section',
    'Selected text',
    'Section text',
    'Article excerpt',
];

// Body of one "## label" block, without its heading or trailing separator.
function bodyOf(text, label) {
    const heading = `## ${label}\n`;
    const start = text.indexOf(heading);
    if (start < 0) return null;
    const from = start + heading.length;
    const next = text.indexOf('\n\n## ', from);
    return next < 0 ? text.slice(from) : text.slice(from, next);
}

// ---- section order --------------------------------------------------------

test('sections render in the documented order with their labels', async () => {
    const { buildReaderAiContext } = await load();
    const result = buildReaderAiContext(fullInput(), { includeArticle: true });

    let previous = -1;
    for (const label of LABELS) {
        const index = result.text.indexOf(`## ${label}\n`);
        assert.ok(index > previous, `${label} missing or out of order`);
        previous = index;
    }

    assert.equal(bodyOf(result.text, 'Library'), 'Cardio Library');
    assert.equal(bodyOf(result.text, 'Article'), 'Heart Failure');
    assert.equal(bodyOf(result.text, 'Document id'), '42');
    assert.equal(bodyOf(result.text, 'Table of contents'), 'Cardiology > Heart Failure > Findings');
    assert.equal(bodyOf(result.text, 'Current section'), 'Findings');
    assert.equal(bodyOf(result.text, 'Selected text'), 'The patient has reduced ejection fraction.');
    assert.equal(bodyOf(result.text, 'Section text'), 'Ejection fraction is reduced.');
    assert.equal(bodyOf(result.text, 'Article excerpt'), 'Heart failure is a clinical syndrome.');

    for (const key of Object.keys(result.included)) {
        assert.equal(result.included[key], true, `${key} should be included`);
    }
    assert.deepEqual(result.omitted, []);
});

// ---- selection is protected ----------------------------------------------

test('selected text is truncated to its own cap with an ellipsis', async () => {
    const { buildReaderAiContext } = await load();
    const selection = 's'.repeat(500);
    const result = buildReaderAiContext(fullInput({ selectedText: selection }), {
        maxSelectionChars: 100,
    });
    const body = bodyOf(result.text, 'Selected text');
    assert.equal(result.included.selection, true);
    assert.ok(body.length <= 100, `selection body was ${body.length}`);
    assert.ok(body.endsWith('\u2026'));
    assert.equal(result.truncated, true);
});

test('selected text survives a total cap that cannot hold the other sections', async () => {
    const { buildReaderAiContext } = await load();
    const result = buildReaderAiContext(fullInput({
        selectedText: 's'.repeat(500),
        sectionText: 'x'.repeat(500),
        articleText: 'y'.repeat(500),
    }), { maxTotalChars: 80, includeArticle: true });

    assert.equal(result.included.selection, true);
    assert.ok(!result.omitted.includes('selection'));
    assert.ok(result.text.length <= 80);
    assert.ok(!result.text.includes('## Library'));
    assert.ok(!result.text.includes('## Section text'));
    assert.ok(!result.text.includes('## Article excerpt'));
});

// ---- whole article --------------------------------------------------------

test('the whole article is absent by default', async () => {
    const { buildReaderAiContext } = await load();
    const result = buildReaderAiContext(fullInput());
    assert.equal(result.included.article, false);
    assert.ok(!result.text.includes('## Article excerpt'));
    assert.ok(result.omitted.includes('article'));
});

test('the whole article is present and bounded when includeArticle is set', async () => {
    const { buildReaderAiContext } = await load();
    const result = buildReaderAiContext(fullInput({ articleText: 'a'.repeat(500) }), {
        includeArticle: true,
        maxArticleChars: 60,
    });
    const body = bodyOf(result.text, 'Article excerpt');
    assert.equal(result.included.article, true);
    assert.ok(body.length <= 60, `article body was ${body.length}`);
    assert.ok(body.endsWith('[truncated]'));
    assert.equal(result.truncated, true);
});

// ---- budget ---------------------------------------------------------------

test('budget keeps higher priority sections and reports the dropped ones', async () => {
    const { buildReaderAiContext } = await load();
    const result = buildReaderAiContext(fullInput({
        selectedText: '',
        sectionText: 'x'.repeat(200),
        articleText: 'y'.repeat(200),
        tocPath: 'A > B > C',
        sectionLabel: 'Findings',
        articleDocId: '42',
        articleTitle: 'Heart Failure',
        libraryName: 'Cardio Library',
    }), { maxTotalChars: 60, includeArticle: true });

    assert.ok(result.text.length <= 60);
    assert.equal(result.truncated, true);

    assert.equal(result.included.toc, true);
    assert.equal(result.included.sectionLabel, true);
    assert.equal(result.included.sectionText, false);
    assert.equal(result.included.article, false);
    assert.equal(result.included.docId, false);
    assert.equal(result.included.title, false);
    assert.equal(result.included.library, false);

    for (const key of ['sectionText', 'article', 'docId', 'title', 'library']) {
        assert.ok(result.omitted.includes(key), `${key} should be omitted`);
    }
    assert.ok(!result.text.includes('## Section text'));
    assert.ok(!result.text.includes('## Article excerpt'));
    assert.ok(!result.text.includes('## Library'));
});

// ---- HTML -----------------------------------------------------------------

test('HTML inputs are stripped before they reach the context', async () => {
    const { buildReaderAiContext } = await load();
    const result = buildReaderAiContext(fullInput({
        articleTitle: '<b>Heart</b> <i>Failure</i>',
        selectedText: '<p>Beta <b>blockers</b> help.</p>',
        sectionText: '<script>alert("x")</script><p>Ejection fraction &lt; 40%.</p>',
        articleText: '<div>Line one</div><div>Line two</div>',
    }), { includeArticle: true });

    assert.equal(bodyOf(result.text, 'Article'), 'Heart Failure');
    assert.equal(bodyOf(result.text, 'Selected text'), 'Beta blockers help.');
    assert.equal(bodyOf(result.text, 'Section text'), 'Ejection fraction < 40%.');
    assert.equal(bodyOf(result.text, 'Article excerpt'), 'Line one\nLine two');

    assert.ok(!result.text.includes('<b>'));
    assert.ok(!result.text.includes('<script>'));
    assert.ok(!result.text.includes('alert'));
});

// ---- doc id ---------------------------------------------------------------

test('path-like and placeholder doc ids are omitted', async () => {
    const { buildReaderAiContext } = await load();
    for (const articleDocId of [
        'C:\\library\\questions.db',
        '/home/user/article.html',
        'mingming-local://article/12',
        'unknown',
        '   ',
        '',
    ]) {
        const result = buildReaderAiContext(fullInput({ articleDocId }));
        assert.equal(result.included.docId, false, `${articleDocId} should be omitted`);
        assert.ok(!result.text.includes('## Document id'));
        assert.ok(!result.text.includes('questions.db'));
        assert.ok(!result.text.includes('article.html'));
    }
});

test('dot, dot-dot, drive letters and file extensions are omitted as doc ids', async () => {
    const { buildReaderAiContext } = await load();
    for (const articleDocId of [
        '.',
        '..',
        'C:',
        'C:article-12',
        'notes.htm',
        'page.xhtml',
        'library.sqlite',
        'library.sqlite3',
        'paper.pdf',
        'readme.md',
        'data.json',
        'feed.xml',
        'notes.txt',
        'rows.csv',
    ]) {
        const result = buildReaderAiContext(fullInput({ articleDocId }));
        assert.equal(result.included.docId, false, `${articleDocId} should be omitted`);
        assert.ok(!result.text.includes('## Document id'), articleDocId);
    }
});

test('a library display name keeps its slash; a real path collapses', async () => {
    const { buildReaderAiContext } = await load();
    const nameOf = libraryName => bodyOf(
        buildReaderAiContext(fullInput({ libraryName })).text,
        'Library'
    );

    assert.equal(nameOf('MSK / Rheumatology'), 'MSK / Rheumatology');
    assert.equal(nameOf('Cardiology'), 'Cardiology');
    assert.equal(nameOf('/home/me/Cardio Library'), 'Cardio Library');
    assert.equal(nameOf('C:\\Data\\Neuro Library'), 'Neuro Library');
    assert.equal(nameOf('Cardio/Heart Failure'), 'Heart Failure');
    assert.equal(nameOf('Cardio/'), 'Cardio');
});


test('a normal doc id is kept, numeric or string', async () => {
    const { buildReaderAiContext } = await load();
    const numeric = buildReaderAiContext(fullInput({ articleDocId: 42 }));
    assert.equal(bodyOf(numeric.text, 'Document id'), '42');

    const named = buildReaderAiContext(fullInput({ articleDocId: 'doc-7f3a' }));
    assert.equal(bodyOf(named.text, 'Document id'), 'doc-7f3a');
});

// ---- bad input ------------------------------------------------------------

test('bad input returns an empty but valid result and never throws', async () => {
    const { buildReaderAiContext } = await load();
    const badInputs = [
        undefined,
        null,
        0,
        'a string',
        [],
        { articleTitle: { nested: true } },
        { selectedText: { text: 'not text' }, tocPath: 42 },
        { articleDocId: { id: 1 }, sectionText: ['a', null, 'b'] },
    ];
    const badOptions = [
        undefined,
        null,
        'x',
        { maxTotalChars: -5, maxSelectionChars: 'nope', maxArticleChars: 0 },
    ];

    for (const input of badInputs) {
        for (const options of badOptions) {
            const result = buildReaderAiContext(input, options);
            assert.equal(typeof result.text, 'string');
            assert.equal(result.charCount, result.text.length);
            assert.equal(typeof result.truncated, 'boolean');
            assert.equal(typeof result.included, 'object');
            assert.ok(Array.isArray(result.omitted));
        }
    }

    const empty = buildReaderAiContext(null);
    assert.equal(empty.text, '');
    assert.equal(empty.charCount, 0);
    assert.equal(empty.truncated, false);
    assert.deepEqual(empty.omitted, []);
    assert.equal(empty.included.selection, false);
});

// ---- cap invariant --------------------------------------------------------

test('char count matches the text and never exceeds the total cap', async () => {
    const { buildReaderAiContext } = await load();
    const cases = [
        [fullInput(), undefined, 10000],
        [fullInput({ articleText: 'a'.repeat(20000), sectionText: 'x'.repeat(20000), selectedText: 's'.repeat(5000) }),
            { includeArticle: true }, 10000],
        [fullInput({ selectedText: 's'.repeat(500) }), { maxTotalChars: 25 }, 25],
        [fullInput({ selectedText: 'abc' }), { maxTotalChars: 1 }, 1],
        [fullInput(), { maxTotalChars: 5000, maxSectionChars: 200, maxTocChars: 10, maxSelectionChars: 50 }, 5000],
    ];

    for (const [input, options, cap] of cases) {
        const result = buildReaderAiContext(input, options);
        assert.equal(result.charCount, result.text.length);
        assert.ok(result.charCount <= cap, `${result.charCount} > ${cap}`);
    }
});
