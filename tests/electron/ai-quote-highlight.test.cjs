// ai-quote-highlight.test.cjs - behavioural tests for the quote verification
// helpers.
//
// The module is pure (no DOM, no network, no storage), so it runs directly
// under Node. The tests cover the ways quote matching can go wrong: a span
// that is not really a quote, markdown inside a quote or a source breaking the
// comparison, code fences leaking quotes, spans overlapping, an unverified
// quote claiming a source, segments that do not reproduce the answer, caps
// ignored, and any entry point throwing on garbage.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-quote-highlight.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

function source(overrides = {}) {
    return { docId: 'doc-1', title: 'Cardiology', text: 'The heart pumps blood through the body.', ...overrides };
}

// ---- constants ------------------------------------------------------------

test('QUOTE_LIMITS: values and frozen', async () => {
    const { QUOTE_LIMITS } = await load();
    assert.deepEqual({ ...QUOTE_LIMITS }, {
        minChars: 12,
        maxChars: 600,
        maxSources: 20,
        maxQuoteChars: 4000,
    });
    assert.ok(Object.isFrozen(QUOTE_LIMITS));
});

// ---- normalizeForMatch ----------------------------------------------------

test('normalizeForMatch: case, markdown emphasis, backticks, whitespace', async () => {
    const { normalizeForMatch } = await load();
    assert.equal(normalizeForMatch('The **Heart** is `big`'), 'the heart is big');
    assert.equal(normalizeForMatch('  A\n\tB   C  '), 'a b c');
    assert.equal(normalizeForMatch('__bold__ and _italic_ and ~~gone~~'), 'bold and italic and gone');
    assert.equal(normalizeForMatch(''), '');
});

test('normalizeForMatch: non-string input is empty', async () => {
    const { normalizeForMatch } = await load();
    assert.equal(normalizeForMatch(null), '');
    assert.equal(normalizeForMatch(undefined), '');
    assert.equal(normalizeForMatch(42), '');
    assert.equal(normalizeForMatch({ text: 'nope' }), '');
});

// ---- extractQuotedSpans ---------------------------------------------------

test('extractQuotedSpans: straight and curly double quotes', async () => {
    const { extractQuotedSpans } = await load();
    const markdown = 'First "the heart pumps blood" then “the lungs exchange gas” end.';
    const spans = extractQuotedSpans(markdown);
    assert.deepEqual(spans.map((span) => span.quote), [
        'the heart pumps blood',
        'the lungs exchange gas',
    ]);
    assert.deepEqual(spans.map((span) => span.inline), [true, true]);
    assert.equal(markdown.slice(spans[0].start, spans[0].end), '"the heart pumps blood"');
    assert.equal(markdown.slice(spans[1].start, spans[1].end), '“the lungs exchange gas”');
});

test('extractQuotedSpans: markdown blockquote lines merge into one span', async () => {
    const { extractQuotedSpans } = await load();
    const markdown = '> first line of the quote\n> second line of the quote\n\nAfter.';
    const spans = extractQuotedSpans(markdown);
    assert.equal(spans.length, 1);
    assert.equal(spans[0].inline, false);
    assert.equal(spans[0].quote, 'first line of the quote\nsecond line of the quote');
    assert.equal(
        markdown.slice(spans[0].start, spans[0].end),
        '> first line of the quote\n> second line of the quote'
    );
});

test('extractQuotedSpans: apostrophes and single quotes are not spans', async () => {
    const { extractQuotedSpans } = await load();
    assert.deepEqual(extractQuotedSpans("It's the patient's heart, and 'single quoted text' too."), []);
});

test('extractQuotedSpans: fenced code blocks are ignored', async () => {
    const { extractQuotedSpans } = await load();
    const markdown = [
        '```',
        '"this quote lives inside a fence"',
        '> a blockquote inside a fence',
        '```',
        '"this quote lives outside the fence"',
    ].join('\n');
    const spans = extractQuotedSpans(markdown);
    assert.equal(spans.length, 1);
    assert.equal(spans[0].quote, 'this quote lives outside the fence');
});

test('extractQuotedSpans: short spans are skipped, long spans are kept and truncated', async () => {
    const { extractQuotedSpans, QUOTE_LIMITS } = await load();
    assert.deepEqual(extractQuotedSpans('"tiny"'), []);

    const atLimit = extractQuotedSpans(`"${'x'.repeat(QUOTE_LIMITS.maxChars)}"`);
    assert.equal(atLimit.length, 1);
    assert.equal(atLimit[0].longQuote, false);
    assert.equal(atLimit[0].quote.length, QUOTE_LIMITS.maxChars);

    const overLimit = extractQuotedSpans(`"${'x'.repeat(QUOTE_LIMITS.maxChars + 50)}"`);
    assert.equal(overLimit.length, 1);
    assert.equal(overLimit[0].longQuote, true);
    assert.equal(overLimit[0].quote.length, QUOTE_LIMITS.maxChars);
    assert.equal(overLimit[0].end - overLimit[0].start, QUOTE_LIMITS.maxChars + 52);
});

test('extractQuotedSpans: nested quotes yield only the outer span', async () => {
    const { extractQuotedSpans } = await load();

    const straight = 'He wrote "the outer "inner quote" remains" here.';
    const straightSpans = extractQuotedSpans(straight);
    assert.equal(straightSpans.length, 1);
    assert.equal(straightSpans[0].quote, 'the outer "inner quote" remains');
    assert.equal(straight.slice(straightSpans[0].start, straightSpans[0].end), '"the outer "inner quote" remains"');

    const curly = 'He wrote “the outer “inner quote” remains” here.';
    const curlySpans = extractQuotedSpans(curly);
    assert.equal(curlySpans.length, 1);
    assert.equal(curlySpans[0].quote, 'the outer “inner quote” remains');
});

test('extractQuotedSpans: overlapping spans yield one, adjacent spans both survive', async () => {
    const { extractQuotedSpans } = await load();
    const nested = '> The passage says "the heart pumps blood" clearly.';
    const nestedSpans = extractQuotedSpans(nested);
    assert.equal(nestedSpans.length, 1);
    assert.equal(nestedSpans[0].inline, false);

    const adjacent = '"aaaaaaaaaaaa""bbbbbbbbbbbb"';
    const adjacentSpans = extractQuotedSpans(adjacent);
    assert.equal(adjacentSpans.length, 2);
    assert.equal(adjacentSpans[0].end, adjacentSpans[1].start);
});

// ---- matchQuotesToSources -------------------------------------------------

test('matchQuotesToSources: verified against the matching source, first in order wins', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const sources = [
        source(),
        source({ docId: 'doc-2', title: 'Nephrology', text: 'The kidneys filter blood and make urine.' }),
    ];
    const spans = extractQuotedSpans('"the heart pumps blood" and "the kidneys filter blood"');
    const matched = matchQuotesToSources(spans, sources);
    assert.equal(matched[0].verified, true);
    assert.equal(matched[0].docId, 'doc-1');
    assert.equal(matched[0].title, 'Cardiology');
    assert.equal(matched[1].verified, true);
    assert.equal(matched[1].docId, 'doc-2');
});

test('matchQuotesToSources: matching ignores case, whitespace and markdown', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const spans = extractQuotedSpans('"the  HEART pumps `blood`"');
    const matched = matchQuotesToSources(spans, [
        source({ text: 'The **heart** pumps blood.' }),
    ]);
    assert.equal(matched[0].verified, true);
});

test('matchQuotesToSources: unverified span keeps no docId or title', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const spans = extractQuotedSpans('"the liver stores glycogen"');
    const matched = matchQuotesToSources(spans, [source()]);
    assert.equal(matched[0].verified, false);
    assert.equal('docId' in matched[0], false);
    assert.equal('title' in matched[0], false);
});

test('matchQuotesToSources: sources are capped at maxSources', async () => {
    const { extractQuotedSpans, matchQuotesToSources, QUOTE_LIMITS } = await load();
    const sources = Array.from({ length: QUOTE_LIMITS.maxSources + 5 }, (_, index) => ({
        docId: `doc-${index}`,
        title: `Source ${index}`,
        text: `passage marker ${index} about an organ`,
    }));
    const inside = matchQuotesToSources(extractQuotedSpans('"passage marker 19"'), sources);
    assert.equal(inside[0].verified, true);
    assert.equal(inside[0].docId, 'doc-19');

    const beyond = matchQuotesToSources(extractQuotedSpans('"passage marker 21"'), sources);
    assert.equal(beyond[0].verified, false);
});

test('matchQuotesToSources: exact match is verified and carries status/longQuote', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const matched = matchQuotesToSources(extractQuotedSpans('"the heart pumps blood"'), [source()]);
    assert.equal(matched[0].status, 'verified');
    assert.equal(matched[0].verified, true);
    assert.equal(matched[0].longQuote, false);
    assert.equal(matched[0].docId, 'doc-1');
});

test('matchQuotesToSources: citation markers and doc-id parentheticals are stripped', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const sources = [source({ docId: 'd1', text: 'The heart pumps blood through the body.' })];
    const suffixes = [' [pmid:12345]', ' [pmcid:PMC6789]', ' [doc:abc-1]', ' (Docs #42)', ' (Doc ID: 42)'];
    for (const suffix of suffixes) {
        const spans = extractQuotedSpans(`"The heart pumps blood through the body.${suffix}"`);
        const matched = matchQuotesToSources(spans, sources);
        assert.equal(matched[0].status, 'verified', suffix);
        assert.equal(matched[0].docId, 'd1', suffix);
    }
});

test('matchQuotesToSources: a long quote matches on its truncated prefix', async () => {
    const { extractQuotedSpans, matchQuotesToSources, QUOTE_LIMITS } = await load();
    const body = 'x'.repeat(QUOTE_LIMITS.maxChars + 100);
    const matched = matchQuotesToSources(extractQuotedSpans(`"${body}"`), [
        source({ docId: 'd1', text: `${body} tail` }),
    ]);
    assert.equal(matched[0].status, 'verified');
    assert.equal(matched[0].longQuote, true);
});

test('matchQuotesToSources: ellipsis fragments in order are partial, out of order is not', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const sources = [source({ docId: 'd1', text: 'The heart pumps blood through the body and the lungs exchange gas.' })];

    const inOrder = matchQuotesToSources(
        extractQuotedSpans('"the heart pumps blood ... the lungs exchange gas"'),
        sources
    );
    assert.equal(inOrder[0].status, 'partial');
    assert.equal(inOrder[0].verified, false);
    assert.equal(inOrder[0].docId, 'd1');

    const unicodeEllipsis = matchQuotesToSources(
        extractQuotedSpans('"the heart pumps blood … the lungs exchange gas"'),
        sources
    );
    assert.equal(unicodeEllipsis[0].status, 'partial');

    const reversed = matchQuotesToSources(
        extractQuotedSpans('"the lungs exchange gas ... the heart pumps blood"'),
        sources
    );
    assert.equal(reversed[0].status, 'unverified');
});

test('matchQuotesToSources: sentences in order are partial', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const sources = [source({ docId: 'd1', text: 'The heart pumps blood. It is strong. The lungs exchange gas.' })];
    const matched = matchQuotesToSources(
        extractQuotedSpans('"The heart pumps blood. The lungs exchange gas."'),
        sources
    );
    assert.equal(matched[0].status, 'partial');
    assert.equal(matched[0].verified, false);
});

test('matchQuotesToSources: a cited source wins over retrieval order', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const sources = [
        source({ docId: 'd1', title: 'First', text: 'The heart pumps blood.' }),
        source({ docId: 'd2', title: 'Second', text: 'The heart pumps blood.' }),
    ];
    const spans = extractQuotedSpans('"the heart pumps blood"');

    const uncited = matchQuotesToSources(spans, sources);
    assert.equal(uncited[0].status, 'ambiguous');
    assert.equal(uncited[0].ambiguous, true);
    assert.equal('docId' in uncited[0], false);

    const cited = matchQuotesToSources(spans, sources, { citedDocIds: ['d2'] });
    assert.equal(cited[0].status, 'verified');
    assert.equal(cited[0].docId, 'd2');
    assert.equal(cited[0].title, 'Second');
    assert.notEqual(cited[0].ambiguous, true);
});

test('matchQuotesToSources: several passages of one document are not ambiguous', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const sources = [
        source({ docId: 'd1', text: 'The heart pumps blood.' }),
        source({ docId: 'd1', text: 'The heart pumps blood through the body.' }),
    ];
    const matched = matchQuotesToSources(extractQuotedSpans('"the heart pumps blood"'), sources);
    assert.equal(matched[0].status, 'verified');
    assert.equal(matched[0].docId, 'd1');
});

test('matchQuotesToSources: no sources means unverified with no docId', async () => {
    const { extractQuotedSpans, matchQuotesToSources } = await load();
    const matched = matchQuotesToSources(extractQuotedSpans('"the heart pumps blood"'), []);
    assert.equal(matched[0].status, 'unverified');
    assert.equal(matched[0].verified, false);
    assert.equal('docId' in matched[0], false);
    assert.equal('title' in matched[0], false);
});

// ---- annotateLibraryQuotes ------------------------------------------------

test('annotateLibraryQuotes: segments reproduce the input and carry metadata', async () => {
    const { annotateLibraryQuotes } = await load();
    const markdown = 'Intro text.\n\n> A quoted passage that is long enough.\n\nMiddle "the heart pumps blood" end.';
    const result = annotateLibraryQuotes(markdown, [
        source({ docId: 'd1', title: 'Cardiology', text: 'The heart pumps blood.' }),
    ]);

    assert.equal(result.segments.map((segment) => segment.text).join(''), markdown);
    assert.equal(result.matchedCount, 1);

    const quoteSegments = result.segments.filter((segment) => segment.type === 'quote');
    assert.equal(quoteSegments.length, 2);
    assert.deepEqual(quoteSegments[0], {
        type: 'quote',
        text: '> A quoted passage that is long enough.',
        verified: false,
    });
    assert.deepEqual(quoteSegments[1], {
        type: 'quote',
        text: '"the heart pumps blood"',
        verified: true,
        docId: 'd1',
        title: 'Cardiology',
    });

    assert.deepEqual(result.unmatched, [
        { quote: 'A quoted passage that is long enough.', inline: false },
    ]);
});

test('annotateLibraryQuotes: no quotes means one text segment', async () => {
    const { annotateLibraryQuotes } = await load();
    const markdown = 'Just a plain answer with no quotes in it.';
    const result = annotateLibraryQuotes(markdown, [source()]);
    assert.deepEqual(result.segments, [{ type: 'text', text: markdown }]);
    assert.deepEqual(result.unmatched, []);
    assert.equal(result.matchedCount, 0);
});

test('annotateLibraryQuotes: unmatched quotes are capped at maxQuoteChars', async () => {
    const { annotateLibraryQuotes, QUOTE_LIMITS } = await load();
    const markdown = Array.from({ length: 10 }, (_, index) => `"${String(index).padEnd(500, 'z')}"`).join('\n');
    const result = annotateLibraryQuotes(markdown, []);
    const total = result.unmatched.reduce((sum, entry) => sum + entry.quote.length, 0);
    assert.ok(total <= QUOTE_LIMITS.maxQuoteChars, `total ${total} exceeds cap`);
    assert.equal(result.unmatched.length, 8);
    assert.equal(result.segments.map((segment) => segment.text).join(''), markdown);
});

// ---- summarizeUnmatchedQuotes ---------------------------------------------

test('summarizeUnmatchedQuotes: empty for no entries, short line otherwise', async () => {
    const { summarizeUnmatchedQuotes } = await load();
    assert.equal(summarizeUnmatchedQuotes([]), '');
    assert.equal(summarizeUnmatchedQuotes(null), '');
    assert.equal(
        summarizeUnmatchedQuotes([{ quote: 'first thing' }, { quote: 'second thing' }]),
        'Unverified quotes: "first thing" (2)'
    );
});

// ---- defensive ------------------------------------------------------------

test('bad input returns empty results and never throws', async () => {
    const { extractQuotedSpans, matchQuotesToSources, annotateLibraryQuotes, summarizeUnmatchedQuotes } = await load();

    assert.deepEqual(extractQuotedSpans(null), []);
    assert.deepEqual(extractQuotedSpans(42), []);
    assert.deepEqual(extractQuotedSpans({}), []);
    assert.deepEqual(matchQuotesToSources(null, null), []);
    assert.doesNotThrow(() => matchQuotesToSources([null, 42, { quote: 7 }, 'x'], [null, 3, { text: null }]));
    assert.deepEqual(annotateLibraryQuotes(undefined, 'nope'), { segments: [], unmatched: [], matchedCount: 0 });
    assert.deepEqual(annotateLibraryQuotes('', null), { segments: [], unmatched: [], matchedCount: 0 });
    assert.equal(summarizeUnmatchedQuotes([null, {}, { quote: 5 }]), '');
});
