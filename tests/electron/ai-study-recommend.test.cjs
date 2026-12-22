// ai-study-recommend.test.cjs - behavioural tests for the pure
// study-recommendation layer.
//
// The module is pure, so every test feeds plain objects and inspects the
// returned titles, queries, merged cards and bounded AI input. No DOM, no
// invoke, no storage.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-study-recommend.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

// ---- normalizeRecommendationTitle ------------------------------------------

test('normalization collapses whitespace and casefolds the key', async () => {
    const { normalizeRecommendationTitle } = await load();
    const result = normalizeRecommendationTitle('  Heart   Failure  ');
    assert.equal(result.title, 'Heart Failure');
    assert.equal(result.key, 'heart failure');
});

test('normalization strips trailing punctuation and citation tails', async () => {
    const { normalizeRecommendationTitle } = await load();
    assert.equal(normalizeRecommendationTitle('Diabetes mellitus, 2020.').title, 'Diabetes mellitus');
    assert.equal(normalizeRecommendationTitle('Asthma [updated 2021 Jan 5]').title, 'Asthma');
    assert.equal(normalizeRecommendationTitle('Heart failure PMID: 12345678').title, 'Heart failure');
    assert.equal(normalizeRecommendationTitle('Sepsis. 2019;12(3):45-56.').title, 'Sepsis');
});

test('normalization never throws on bad input', async () => {
    const { normalizeRecommendationTitle } = await load();
    assert.deepEqual(normalizeRecommendationTitle(null), { title: '', key: '' });
    assert.deepEqual(normalizeRecommendationTitle(42), { title: '', key: '' });
    assert.deepEqual(normalizeRecommendationTitle('   '), { title: '', key: '' });
});

// ---- hardenRecommendationCandidates ----------------------------------------

test('hardening dedupes case-insensitively and merges counts', async () => {
    const { hardenRecommendationCandidates } = await load();
    const result = hardenRecommendationCandidates({
        references: [
            { title: 'Sepsis' },
            { title: 'sepsis ', count: 2 },
            { title: 'SEPSIS.' },
        ],
    });
    assert.equal(result.length, 1);
    assert.equal(result[0].title, 'Sepsis');
    assert.equal(result[0].count, 4);
});

test('hardening drops empty, generic and url titles', async () => {
    const { hardenRecommendationCandidates } = await load();
    const result = hardenRecommendationCandidates({
        references: [
            '', '   ', 'See above', 'table', 'Table 2', 'x', '123', 'www.example.com',
            'https://example.com/article', 'Heart failure',
        ],
    });
    assert.deepEqual(result.map((entry) => entry.title), ['Heart failure']);
});

test('hardening keeps id-carrying titles only when a missed question matches', async () => {
    const { hardenRecommendationCandidates } = await load();
    const references = [
        { title: 'Sepsis', questionId: 'q1' },
        { title: 'Asthma', questionId: 'q2' },
        { title: 'Unlinked topic' },
    ];
    assert.deepEqual(
        hardenRecommendationCandidates({ references, missedQuestionIds: ['q1'] }).map((entry) => entry.title),
        ['Sepsis', 'Unlinked topic'],
    );
    // An explicit empty filter excludes every id-carrying entry.
    assert.deepEqual(
        hardenRecommendationCandidates({ references, missedQuestionIds: [] }).map((entry) => entry.title),
        ['Unlinked topic'],
    );
    // No filter at all keeps them.
    assert.equal(hardenRecommendationCandidates({ references }).length, 3);
});

test('hardening sorts by count then title and caps', async () => {
    const { hardenRecommendationCandidates } = await load();
    const references = [
        { title: 'Beta' }, { title: 'Alpha' }, { title: 'Gamma', count: 3 },
        { title: 'Delta', count: 2 },
    ];
    const result = hardenRecommendationCandidates({ references, perTitleLimit: 3 });
    assert.deepEqual(result.map((entry) => entry.title), ['Gamma', 'Delta', 'Alpha']);
});

test('hardening is defensive', async () => {
    const { hardenRecommendationCandidates } = await load();
    assert.deepEqual(hardenRecommendationCandidates(), []);
    assert.deepEqual(hardenRecommendationCandidates({ references: 'nope' }), []);
    assert.deepEqual(hardenRecommendationCandidates({ references: [null, 7, {}] }), []);
});

// ---- buildLibraryMatchQuery ------------------------------------------------

test('the match query is short content terms only', async () => {
    const { buildLibraryMatchQuery } = await load();
    assert.equal(
        buildLibraryMatchQuery('Management of heart failure'),
        'management heart failure',
    );
    assert.equal(buildLibraryMatchQuery('a an the of'), '');
    assert.equal(buildLibraryMatchQuery(''), '');
});

test('the match query caps terms and accepts caller-supplied terms', async () => {
    const { buildLibraryMatchQuery } = await load();
    const long = buildLibraryMatchQuery('alpha bravo charlie delta echo foxtrot golf hotel');
    assert.equal(long.split(' ').length, 6);
    assert.equal(
        buildLibraryMatchQuery('Heart failure', { terms: ['Heart', 'failure', 'the', 'heart'] }),
        'heart failure',
    );
});

// ---- mergeLibraryMatches ---------------------------------------------------

const CANDIDATES = [
    { title: 'Heart failure', count: 2 },
    { title: 'Sepsis', count: 1 },
    { title: 'Asthma', count: 1 },
];

test('merge keeps only hits inside the allowed doc-id guard', async () => {
    const { mergeLibraryMatches } = await load();
    const { createAllowedDocIdGuard } = await import(
        pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'ai-library-suggest.js')).href
    );
    const guard = createAllowedDocIdGuard([{ docId: 'd2' }, { docId: 'd4' }], 'lib-a');

    const hits = [
        { docId: 'd1', title: 'Heart failure - overview', score: 9 },
        { docId: 'd2', title: 'Heart failure' },
        { docId: 'd4', title: 'Septic shock', forTitle: 'Sepsis', snippet: 'sepsis management' },
        { docId: 'd5', title: 'Asthma', score: 9 },
        { docId: 'd6', title: 'Unrelated' },
    ];

    const cards = mergeLibraryMatches({
        candidates: CANDIDATES,
        libraryHits: hits,
        allowedDocId: { guard, libraryKey: 'lib-a' },
    });
    assert.deepEqual(cards.map((card) => card.title), ['Heart failure', 'Sepsis']);
    assert.equal(cards[0].docId, 'd2');
    assert.equal(cards[1].docId, 'd4');

    // The same guard rejects everything when the library key changed.
    assert.deepEqual(
        mergeLibraryMatches({ candidates: CANDIDATES, libraryHits: hits, allowedDocId: { guard, libraryKey: 'lib-b' } }),
        [],
    );
});

test('merge ranks an exact title over a prefix over a snippet match', async () => {
    const { mergeLibraryMatches } = await load();
    const hits = [
        { docId: 'd1', title: 'Heart failure - overview', score: 50 },
        { docId: 'd2', title: 'Heart failure', score: 1 },
    ];
    let cards = mergeLibraryMatches({ candidates: [{ title: 'Heart failure' }], libraryHits: hits });
    assert.equal(cards.length, 1);
    assert.equal(cards[0].docId, 'd2');
    assert.equal(cards[0].rank, 0);

    cards = mergeLibraryMatches({
        candidates: [{ title: 'Heart failure' }],
        libraryHits: [
            { docId: 'd1', title: 'Heart failure - overview', score: 5 },
            { docId: 'd3', title: 'Congestive heart failure', forTitle: 'Heart failure', score: 7 },
        ],
    });
    assert.equal(cards[0].docId, 'd1');
    assert.equal(cards[0].rank, 1);
});

test('merge accepts a map of hits, preserves candidate order and drops unmatched', async () => {
    const { mergeLibraryMatches } = await load();
    const cards = mergeLibraryMatches({
        candidates: [{ title: 'Sepsis' }, { title: 'Asthma' }, { title: 'Heart failure' }],
        libraryHits: {
            'Asthma': [{ docId: 'd3', title: 'Asthma' }],
            'Heart failure': [{ docId: 'd1', title: 'Heart failure' }],
        },
        allowedDocId: ['d1', 'd3'],
    });
    assert.deepEqual(cards.map((card) => card.docId), ['d3', 'd1']);
});

test('merge is defensive', async () => {
    const { mergeLibraryMatches } = await load();
    assert.deepEqual(mergeLibraryMatches(), []);
    assert.deepEqual(mergeLibraryMatches({ candidates: 'nope', libraryHits: [] }), []);
    assert.deepEqual(
        mergeLibraryMatches({ candidates: [{ title: 'Sepsis' }], libraryHits: [{ docId: 'd1', title: 'Sepsis' }], allowedDocId: () => { throw new Error('boom'); } }),
        [],
    );
});

// ---- shapeStudyRecommendations --------------------------------------------

test('shaping produces the final card shape', async () => {
    const { shapeStudyRecommendations } = await load();
    const shaped = shapeStudyRecommendations([
        {
            title: 'Heart failure', key: 'heart failure', count: 2, docId: 'd2',
            articleTitle: 'Heart failure', rank: 0, matchedTerms: ['heart', 'failure'],
        },
        { title: 'Sepsis', key: 'sepsis', count: 1, rank: 2 },
    ]);
    assert.equal(shaped.length, 2);
    assert.deepEqual(Object.keys(shaped[0]).sort(), ['articleId', 'articleTitle', 'count', 'docId', 'why']);
    assert.equal(shaped[0].articleId, 'd2');
    assert.match(shaped[0].why, /cited by 2 missed questions/);
    assert.match(shaped[0].why, /exact title match/);
    // No docId: the normalized key is the id and the field is omitted.
    assert.equal(shaped[1].articleId, 'sepsis');
    assert.equal('docId' in shaped[1], false);
});

test('shaping caps, dedupes and is defensive', async () => {
    const { shapeStudyRecommendations } = await load();
    const cards = [
        { title: 'A', key: 'a', docId: 'd1' },
        { title: 'A again', key: 'a', docId: 'd1' },
        { title: 'B', key: 'b', docId: 'd2' },
        { title: 'C', key: 'c', docId: 'd3' },
    ];
    assert.deepEqual(shapeStudyRecommendations(cards, { limit: 2 }).map((card) => card.articleId), ['d1', 'd2']);
    assert.deepEqual(shapeStudyRecommendations(cards, { limit: 0 }), []);
    assert.deepEqual(shapeStudyRecommendations(null), []);
    assert.deepEqual(shapeStudyRecommendations([null, {}, { title: '' }]), []);
});

// ---- buildAiRecommendationInput -------------------------------------------

test('the AI input is bounded and carries no question ids', async () => {
    const { buildAiRecommendationInput } = await load();
    const longStem = 'dyspnea '.repeat(100);
    const result = buildAiRecommendationInput({
        missedQuestions: [
            { topic: 'Heart failure', stem: longStem, questionId: 'q-123' },
            { system: 'Sepsis', questionText: 'fever and hypotension', id: 'q-456' },
        ],
        referenceTitles: ['Heart failure', 'Sepsis management', 'Heart failure', 'Table 2', 'https://x.example'],
        libraryName: 'Internal Library',
    });

    assert.equal(result.libraryName, 'Internal Library');
    assert.match(result.instruction, /Internal Library/);
    assert.equal(result.topics.length, 2);
    assert.ok(result.topics[0].snippet.length <= 240);
    assert.ok(result.topics[0].references.length <= 3);
    assert.deepEqual(result.topics[0].references, ['Heart failure']);
    assert.ok(!JSON.stringify(result).includes('q-123'));
    assert.ok(!JSON.stringify(result).includes('q-456'));
    assert.ok(!JSON.stringify(result).includes('https://x.example'));
});

test('the AI input caps topics, titles and library name', async () => {
    const { buildAiRecommendationInput } = await load();
    const missedQuestions = Array.from({ length: 12 }, (_, index) => ({ topic: `Topic ${index}` }));
    const referenceTitles = Array.from({ length: 30 }, (_, index) => `Article ${index}`);
    const result = buildAiRecommendationInput({
        missedQuestions,
        referenceTitles,
        libraryName: 'L'.repeat(500),
    });
    assert.equal(result.topics.length, 8);
    assert.equal(result.libraryName.length, 120);
    for (const topic of result.topics) {
        assert.ok(topic.references.length <= 3);
        for (const title of topic.references) assert.ok(title.length <= 160);
    }
});

test('the AI input dedupes topics and is defensive', async () => {
    const { buildAiRecommendationInput } = await load();
    const result = buildAiRecommendationInput({
        missedQuestions: [{ topic: 'Sepsis' }, { topic: 'sepsis' }, {}, null],
    });
    assert.equal(result.topics.length, 1);

    const empty = buildAiRecommendationInput();
    assert.deepEqual(empty.topics, []);
    assert.equal(typeof empty.instruction, 'string');
});
