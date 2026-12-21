// ai-article-index.test.cjs - behavioural tests for the pure article index.
//
// The module has no DOM and no dependencies beyond ai-context's HTML stripper,
// so each test feeds plain HTML strings and inspects the returned blocks,
// passages, outline and search results.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-article-index.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

const paragraph = (text) => `<p>${text}</p>`;

// ---- blocks ---------------------------------------------------------------

test('HTML is split into typed blocks and empty containers are dropped', async () => {
    const { indexArticle } = await load();
    const index = indexArticle(`
        <!-- a comment -->
        <script>var secret = 1;</script>
        <style>.x { color: red; }</style>
        <h1>Heart Failure</h1>
        <p>First paragraph with <b>bold</b> and &amp; entity.</p>
        <h2>Evaluation</h2>
        <ul><li>One item</li><li>Two item</li></ul>
        <table><tr><td>left</td><td>right</td></tr></table>
        <div>Closing text</div>
    `);

    assert.ok(index);
    assert.deepEqual(index.blocks.map((block) => block.type), [
        'heading',
        'paragraph',
        'heading',
        'list',
        'list',
        'table',
        'paragraph',
    ]);
    assert.equal(index.blocks[0].level, 1);
    assert.equal(index.blocks[0].text, 'Heart Failure');
    assert.equal(index.blocks[2].level, 2);
    assert.equal(index.blocks[1].text, 'First paragraph with bold and & entity.');
    assert.equal(index.blocks[5].text, 'left | right');
    assert.equal(index.blocks[6].text, 'Closing text');

    // Script and style bodies never become blocks.
    assert.ok(!index.blocks.some((block) => block.text.includes('secret')));
    assert.ok(!index.blocks.some((block) => block.text.includes('color')));

    assert.equal(index.docId, null);
    assert.equal(indexArticle('<p>x</p>', { docId: '42' }).docId, '42');
});

// ---- passages -------------------------------------------------------------

// Five 20-character blocks: at passageChars 50 each passage holds two.
const FIVE_BLOCKS = Array.from({ length: 5 }, (_, i) => paragraph(`${i}${'x'.repeat(19)}`)).join('');

test('passages group whole blocks, overlap by one block and never split one', async () => {
    const { indexArticle } = await load();
    const index = indexArticle(FIVE_BLOCKS, {
        passageChars: 50,
        overlapBlocks: 1,
        minPassageChars: 0,
    });

    assert.equal(index.blocks.length, 5);
    assert.ok(index.passages.length > 1);

    for (const passage of index.passages) {
        // The text is exactly the joined blocks it covers: no block is cut.
        const expected = index.blocks
            .slice(passage.startBlock, passage.endBlock + 1)
            .map((block) => block.text)
            .join('\n');
        assert.equal(passage.text, expected);
        assert.equal(passage.chars, expected.length);
        assert.ok(passage.chars <= 50 || passage.endBlock === passage.startBlock);
    }

    // Every passage after the first starts on the previous passage's last block.
    for (let i = 1; i < index.passages.length; i += 1) {
        assert.equal(index.passages[i].startBlock, index.passages[i - 1].endBlock);
    }

    // Ids and indexes are sequential.
    assert.deepEqual(index.passages.map((p) => p.id), index.passages.map((_, i) => `p${i + 1}`));
    assert.deepEqual(index.passages.map((p) => p.index), index.passages.map((_, i) => i));
});

test('a short tail passage is folded into the previous one', async () => {
    const { indexArticle } = await load();
    const merged = indexArticle(FIVE_BLOCKS, { passageChars: 50, overlapBlocks: 0, minPassageChars: 400 });
    const kept = indexArticle(FIVE_BLOCKS, { passageChars: 50, overlapBlocks: 0, minPassageChars: 0 });

    assert.ok(merged.passages.length < kept.passages.length);
    const last = merged.passages[merged.passages.length - 1];
    assert.ok(last.chars >= 400 || last.endBlock === merged.blocks.length - 1);
});

test('an oversized block is pre-split at sentence boundaries', async () => {
    const { indexArticle } = await load();
    const sentence = (n) => `Sentence number ${n} talks about the heart. `;
    const long = Array.from({ length: 12 }, (_, i) => sentence(i + 1)).join('');
    assert.ok(long.length > 80);

    const index = indexArticle(paragraph(long), { passageChars: 40, minPassageChars: 0 });
    assert.ok(index.blocks.length > 1);
    for (const block of index.blocks) {
        assert.ok(block.text.length <= 40, `${block.text.length} > 40: ${block.text}`);
        assert.equal(block.type, 'paragraph');
    }
    // Sentence content survives, in order.
    const joined = index.blocks.map((block) => block.text).join(' ');
    assert.ok(joined.startsWith('Sentence number 1'));
    assert.ok(joined.includes('Sentence number 12'));
});

// ---- search ---------------------------------------------------------------

function passageOf(id, text, heading = '') {
    return { id, index: Number(id.slice(1)) - 1, startBlock: 0, endBlock: 0, heading, text, chars: text.length };
}

test('BM25 ranks passages by matching terms and drops non-matches', async () => {
    const { searchPassages } = await load();
    const index = {
        passages: [
            passageOf('p1', 'failure of the heart muscle'),
            passageOf('p2', 'heart is fine'),
            passageOf('p3', 'the lungs are fine'),
        ],
    };

    const results = searchPassages(index, 'heart failure');
    assert.deepEqual(results.map((result) => result.id), ['p1', 'p2']);
    assert.deepEqual(results[0].matchedTerms, ['heart', 'failure']);
    assert.deepEqual(results[1].matchedTerms, ['heart']);
    assert.ok(results[0].score > results[1].score);
    assert.ok(!results.some((result) => result.id === 'p3'));
});

test('an exact phrase adds a flat bonus over the same BM25 score', async () => {
    const { searchPassages } = await load();
    const index = {
        passages: [
            passageOf('p1', 'alpha beta gamma delta'),
            passageOf('p2', 'alpha x beta delta'),
        ],
    };

    const [first, second] = searchPassages(index, 'alpha beta');
    assert.equal(first.id, 'p1');
    assert.ok(Math.abs(first.score - second.score - 4) < 1e-9);
});

test('a heading match adds two per term', async () => {
    const { searchPassages } = await load();
    const index = {
        passages: [
            passageOf('p1', 'heart text', ''),
            passageOf('p2', 'heart text', 'Heart'),
        ],
    };

    const [first, second] = searchPassages(index, 'heart');
    assert.equal(first.id, 'p2');
    assert.ok(Math.abs(first.score - second.score - 2) < 1e-9);
    assert.equal(first.heading, 'Heart');
});

test('the excerpt is centered on the match and capped', async () => {
    const { searchPassages } = await load();
    const text = `${'a'.repeat(300)} NEEDLE ${'b'.repeat(300)}`;
    const index = { passages: [passageOf('p1', text)] };

    const [result] = searchPassages(index, 'needle', { maxChars: 100 });
    assert.ok(result.text.length <= 100);
    assert.ok(result.text.includes('NEEDLE'));
    assert.ok(result.text.startsWith('\u2026'));
    assert.ok(result.text.endsWith('\u2026'));

    // A small excerpt still fits.
    const [small] = searchPassages(index, 'needle', { maxChars: 30 });
    assert.ok(small.text.length <= 30);
    assert.ok(small.text.includes('NEEDLE'));

    // Short passages are returned whole.
    const shortIndex = { passages: [passageOf('p1', 'heart failure')] };
    assert.equal(searchPassages(shortIndex, 'heart')[0].text, 'heart failure');
});

test('the search limit clamps to 1-5 and ties sort by passage order', async () => {
    const { searchPassages } = await load();
    const index = {
        passages: Array.from({ length: 10 }, (_, i) => passageOf(`p${i + 1}`, 'same heart text')),
    };

    assert.equal(searchPassages(index, 'heart').length, 5);
    assert.equal(searchPassages(index, 'heart', { limit: 99 }).length, 5);
    assert.equal(searchPassages(index, 'heart', { limit: 0 }).length, 5);
    assert.equal(searchPassages(index, 'heart', { limit: 2 }).length, 2);
    assert.deepEqual(searchPassages(index, 'heart').map((result) => result.id), ['p1', 'p2', 'p3', 'p4', 'p5']);
    assert.deepEqual(searchPassages(index, 'nothingmatches'), []);
});

test('a relative score band trims weak passages when the pool exceeds the limit', async () => {
    const { searchPassages } = await load();
    const passages = [
        passageOf('p1', 'heart failure heart failure'),
        ...Array.from({ length: 5 }, (_, i) => passageOf(`p${i + 2}`, 'heart')),
    ];

    const results = searchPassages({ passages }, 'heart failure');
    // Six matches, one strong: the weak tail is dropped instead of filling five slots.
    assert.equal(results[0].id, 'p1');
    assert.ok(results.length < 6);
    assert.ok(results.length >= 1);

    // Equal scores are never trimmed: the band keeps the whole tie.
    const flat = {
        passages: Array.from({ length: 6 }, (_, i) => passageOf(`p${i + 1}`, 'same heart text')),
    };
    assert.equal(searchPassages(flat, 'heart').length, 5);
});

// ---- query terms ----------------------------------------------------------

test('query terms lowercase, split, dedupe and drop stopwords and short tokens', async () => {
    const { extractQueryTerms } = await load();

    const { terms, phrase } = extractQueryTerms(
        'Which of the following is the HEART-FAILURE cause in a patient? heart',
    );
    assert.deepEqual(terms, ['heart', 'failure', 'cause']);
    assert.equal(phrase, 'heart failure cause');

    assert.deepEqual(extractQueryTerms('the of and is'), { terms: [], phrase: '' });
    assert.deepEqual(extractQueryTerms(null), { terms: [], phrase: '' });

    const many = extractQueryTerms('alpha beta gamma delta epsilon zeta eta theta iota kappa');
    assert.equal(many.terms.length, 8);
    assert.equal(many.phrase, many.terms.join(' '));
});

// ---- passage lookup -------------------------------------------------------

test('getPassage returns the passage with one neighbour on each side', async () => {
    const { indexArticle, getPassage } = await load();
    const index = indexArticle(
        ['<p>' + 'a'.repeat(60) + '</p>', '<p>' + 'b'.repeat(60) + '</p>', '<p>' + 'c'.repeat(60) + '</p>'].join(''),
        { passageChars: 60, overlapBlocks: 0, minPassageChars: 0 },
    );
    assert.equal(index.passages.length, 3);

    const middle = getPassage(index, 'p2');
    assert.equal(middle.id, 'p2');
    assert.equal(middle.text, 'b'.repeat(60));
    assert.equal(middle.before, 'a'.repeat(60));
    assert.equal(middle.after, 'c'.repeat(60));

    const alone = getPassage(index, 'p2', { context: 0 });
    assert.equal(alone.before, '');
    assert.equal(alone.after, '');
    assert.equal(alone.text, 'b'.repeat(60));

    // Edges have only one neighbour.
    assert.equal(getPassage(index, 'p1').before, '');
    assert.equal(getPassage(index, 'p3').after, '');

    // A numeric id is normalized like a string one.
    assert.equal(getPassage(index, 2).id, 'p2');
});

test('getPassage caps text and neighbours', async () => {
    const { getPassage } = await load();
    const index = {
        passages: [
            passageOf('p1', 'x'.repeat(900)),
            passageOf('p2', 'y'.repeat(5000)),
            passageOf('p3', 'z'.repeat(900)),
        ],
    };

    const result = getPassage(index, 'p2');
    assert.equal(result.text.length, 2000);
    assert.equal(result.before.length, 500);
    assert.equal(result.after.length, 500);
});

test('getPassage is defensive about unknown or malformed ids', async () => {
    const { getPassage } = await load();
    const index = { passages: [passageOf('p1', 'text')] };

    for (const id of ['p9', 'nope', '', null, undefined, 0, -1, 1.5, {}]) {
        assert.equal(getPassage(index, id), null);
    }
    assert.equal(getPassage(null, 'p1'), null);
});

// ---- outline --------------------------------------------------------------

test('the outline lists headings with levels and their passage ids', async () => {
    const { indexArticle, getOutline } = await load();
    const index = indexArticle(
        '<h1>Top</h1><p>intro text here</p><h2>Middle</h2><p>more text here</p><h3>Deep</h3><p>end text</p>',
        { passageChars: 30, overlapBlocks: 0, minPassageChars: 0 },
    );

    const outline = getOutline(index);
    assert.equal(outline.chars, index.textLength);
    assert.equal(outline.blocks, index.blocks.length);
    assert.equal(outline.passages, index.passages.length);
    assert.equal(outline.truncated, false);
    assert.deepEqual(outline.headings.map((h) => [h.level, h.text]), [
        [1, 'Top'],
        [2, 'Middle'],
        [3, 'Deep'],
    ]);
    for (const heading of outline.headings) {
        assert.match(heading.passageId, /^p\d+$/);
        const passage = index.passages.find((item) => item.id === heading.passageId);
        assert.ok(passage);
        assert.ok(passage.text.includes(heading.text));
    }

    // A copy: mutating it does not touch the index.
    outline.headings.pop();
    assert.equal(getOutline(index).headings.length, 3);
});

// ---- caps, empties and bad input -------------------------------------------

test('block and passage caps mark the outline truncated', async () => {
    const { indexArticle } = await load();

    const blocksCapped = indexArticle(FIVE_BLOCKS, { maxBlocks: 2 });
    assert.equal(blocksCapped.blocks.length, 2);
    assert.equal(blocksCapped.outline.truncated, true);

    const passagesCapped = indexArticle(FIVE_BLOCKS, {
        passageChars: 50,
        overlapBlocks: 0,
        minPassageChars: 0,
        maxPassages: 2,
    });
    assert.equal(passagesCapped.passages.length, 2);
    assert.equal(passagesCapped.outline.truncated, true);

    const untouched = indexArticle(FIVE_BLOCKS);
    assert.equal(untouched.outline.truncated, false);
});

test('empty and non-string input returns null, and helpers never throw', async () => {
    const { indexArticle, searchPassages, getPassage, getOutline } = await load();

    for (const value of [null, undefined, '', '   ', 5, {}, [], true]) {
        assert.equal(indexArticle(value), null);
    }

    assert.deepEqual(searchPassages(null, 'heart'), []);
    assert.deepEqual(searchPassages({}, 'heart'), []);
    assert.equal(getPassage(null, 'p1'), null);
    assert.equal(getOutline(null), null);
    assert.equal(getOutline({}), null);

    // Unbalanced markup still yields an index instead of throwing.
    const messy = indexArticle('<p>open <b>bold <div>div text <h2>heading');
    assert.ok(messy);
    assert.ok(messy.blocks.length > 0);
});

test('INDEX_DEFAULTS is frozen and complete', async () => {
    const { INDEX_DEFAULTS } = await load();

    assert.ok(Object.isFrozen(INDEX_DEFAULTS));
    assert.deepEqual(Object.keys(INDEX_DEFAULTS).sort(), [
        'maxBlocks',
        'maxPassages',
        'minPassageChars',
        'overlapBlocks',
        'passageChars',
    ]);
    assert.equal(INDEX_DEFAULTS.passageChars, 1200);
    assert.equal(INDEX_DEFAULTS.minPassageChars, 400);
    assert.equal(INDEX_DEFAULTS.overlapBlocks, 1);
    assert.equal(INDEX_DEFAULTS.maxBlocks, 20000);
    assert.equal(INDEX_DEFAULTS.maxPassages, 2000);
});
