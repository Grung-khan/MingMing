// ai-library-suggest.test.cjs - behavioural tests for the pure suggestion
// half of the Library-button picker.
//
// The module is pure, so every test feeds plain objects and inspects the
// returned query strings, shaped candidates and doc-id guard. No DOM, no
// invoke, no storage.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-library-suggest.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

const EMPTY_QUERY = {
    localQuery: '',
    onlineQuery: '',
    terms: [],
    localQueries: [],
    emptyReason: 'no question text',
};

// ---- buildLibrarySuggestionQuery -------------------------------------------

test('topic, system, discipline and stem terms keep that priority order', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const result = buildLibrarySuggestionQuery({
        topic: 'cardiology',
        system: 'cardiovascular',
        discipline: 'internal medicine',
        questionText: 'heart failure',
    });

    assert.deepEqual(result.terms, [
        'cardiology',
        'cardiovascular',
        'internal',
        'medicine',
        'heart',
        'failure',
    ]);
    // The local query is the single highest-priority term; the online query
    // stays the joined pre-answer phrase.
    assert.equal(result.localQuery, 'cardiology');
    assert.equal(result.onlineQuery, 'cardiology cardiovascular internal medicine heart failure');
    assert.deepEqual(result.localQueries, result.terms);
    assert.equal(result.emptyReason, '');
});

test('a repeated term keeps its first, higher-priority position', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const result = buildLibrarySuggestionQuery({
        topic: 'heart failure',
        system: 'heart',
        questionText: 'failure reduced ejection fraction',
    });

    assert.deepEqual(result.terms, ['heart', 'failure', 'reduced', 'ejection', 'fraction']);
});

test('filler is dropped from every field', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const result = buildLibrarySuggestionQuery({
        questionText: 'Which of the following is the diagnosis in this patient?',
    });

    assert.deepEqual(result.terms, ['diagnosis']);
    assert.equal(result.localQuery, 'diagnosis');
    assert.equal(result.onlineQuery, 'diagnosis');
});

test('a query made only of filler is empty', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    assert.deepEqual(buildLibrarySuggestionQuery({ questionText: 'The patient is a one' }), {
        ...EMPTY_QUERY,
        emptyReason: 'no terms',
    });
});

test('the local query is one term while the term pool caps at six and the online query at eight', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const result = buildLibrarySuggestionQuery({
        topic: 'alpha bravo charlie delta echo foxtrot',
        questionText: 'golf hotel india',
    });

    assert.deepEqual(result.terms, ['alpha', 'bravo', 'charlie', 'delta', 'echo', 'foxtrot']);
    assert.equal(result.localQuery, 'alpha');
    assert.equal(result.localQuery.split(' ').length, 1);
    assert.equal(result.localQueries.length, 6);
    assert.equal(result.onlineQuery, 'alpha bravo charlie delta echo foxtrot golf hotel');
});

test('the local query never carries a space, so every Rust search strategy accepts it', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const result = buildLibrarySuggestionQuery({
        topic: 'heart failure',
        system: 'cardiovascular disorders',
        questionText: 'reduced ejection fraction',
    });

    // FTS strategies AND whitespace tokens and the LIKE strategy treats the
    // string as one substring - a joined query would return nothing in both.
    assert.equal(result.localQuery, 'heart');
    assert.ok(!result.localQuery.includes(' '));
    assert.deepEqual(result.localQueries, ['heart', 'failure', 'cardiovascular', 'disorders', 'reduced', 'ejection']);
});

test('the online query is derived terms only: never the full stem, never answers', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const stem = 'A 52-year-old woman presents with sudden onset of severe chest pain radiating to her back';
    const result = buildLibrarySuggestionQuery({
        questionText: stem,
        correctAnswerText: 'aortic dissection',
        explanation: 'An intimal flap is seen on imaging.',
        submitted: true,
    });

    assert.ok(result.onlineQuery.length > 0);
    assert.ok(result.onlineQuery.length <= 160);
    assert.ok(result.onlineQuery.split(' ').length <= 8);
    assert.ok(!result.onlineQuery.includes(stem));
    assert.ok(!result.onlineQuery.includes('aortic'));
    assert.ok(!result.onlineQuery.includes('dissection'));
    assert.ok(!result.onlineQuery.includes('intimal'));
});

test('before submit the answer, explanation and attending tip are never included', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const before = buildLibrarySuggestionQuery({
        topic: 'sarcoidosis',
        questionText: 'granuloma',
        correctAnswerText: 'lymphoma',
        selectedAnswerText: 'tuberculosis',
        explanation: 'caseating necrosis',
        attendingTip: 'think infection',
    });

    assert.deepEqual(before.terms, ['sarcoidosis', 'granuloma']);
    assert.equal(before.localQuery, 'sarcoidosis');
    assert.equal(before.onlineQuery, 'sarcoidosis granuloma');
});

test('after submit the correct answer and explanation may join the local query only', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const base = {
        topic: 'sarcoidosis',
        questionText: 'granuloma',
        correctAnswerText: 'lymphoma',
        selectedAnswerText: 'tuberculosis',
        explanation: 'caseating necrosis',
        attendingTip: 'think infection',
    };
    const after = buildLibrarySuggestionQuery({ ...base, submitted: true });

    assert.deepEqual(after.terms, ['sarcoidosis', 'granuloma', 'lymphoma', 'caseating', 'necrosis']);
    assert.equal(after.localQuery, 'sarcoidosis');
    assert.deepEqual(after.localQueries, after.terms);
    assert.equal(after.onlineQuery, 'sarcoidosis granuloma');
    assert.ok(!after.localQuery.includes('tuberculosis'));
    assert.ok(!after.localQuery.includes('infection'));
});

test('only a strict boolean submit unlocks post-answer fields', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const truthy = buildLibrarySuggestionQuery({
        topic: 'sarcoidosis',
        questionText: 'granuloma',
        correctAnswerText: 'lymphoma',
        submitted: 'true',
    });

    assert.deepEqual(truthy.terms, ['sarcoidosis', 'granuloma']);
});

test('the local term is capped at 300 chars and the online query at 160', async () => {
    const { buildLibrarySuggestionQuery } = await load();
    const capped = buildLibrarySuggestionQuery({ topic: 'x'.repeat(400) });

    assert.equal(capped.localQuery.length, 300);
    assert.equal(capped.onlineQuery.length, 160);
});

test('emptyReason names why there is no local query', async () => {
    const { buildLibrarySuggestionQuery } = await load();

    assert.equal(buildLibrarySuggestionQuery().emptyReason, 'no question text');
    assert.equal(buildLibrarySuggestionQuery({ topic: '', questionText: '   ' }).emptyReason, 'no question text');
    assert.equal(buildLibrarySuggestionQuery({ questionText: 'The patient is a one' }).emptyReason, 'no terms');
    assert.equal(buildLibrarySuggestionQuery({ topic: 'sepsis' }).emptyReason, '');
});

test('bad query input returns the empty default and never throws', async () => {
    const { buildLibrarySuggestionQuery } = await load();

    assert.deepEqual(buildLibrarySuggestionQuery(), EMPTY_QUERY);
    assert.deepEqual(buildLibrarySuggestionQuery(null), EMPTY_QUERY);
    assert.deepEqual(buildLibrarySuggestionQuery('heart failure'), EMPTY_QUERY);
    assert.deepEqual(
        buildLibrarySuggestionQuery({
            topic: 42,
            system: ['x'],
            discipline: {},
            questionText: null,
            submitted: true,
        }),
        EMPTY_QUERY,
    );
});

// ---- shapeLibraryCandidates ------------------------------------------------

test('tiers come in reference, local, online order and the list is capped', async () => {
    const { shapeLibraryCandidates } = await load();
    const shaped = shapeLibraryCandidates(
        {
            references: [{ title: 'Cited Review' }],
            local: [
                { docId: '10', title: 'Doc Ten' },
                { docId: '10', title: 'Doc Ten again' },
                { docId: '11', title: 'Doc Eleven' },
            ],
            online: [
                { pmid: '123', title: 'Paper One' },
                { pmid: '123', title: 'Paper One again' },
                { pmid: '456', title: 'Paper Two' },
            ],
        },
        { limit: 4 },
    );

    assert.equal(shaped.items.length, 4);
    assert.deepEqual(
        shaped.items.map((item) => item.source),
        ['reference', 'local', 'local', 'online'],
    );
    assert.deepEqual(
        shaped.items.map((item) => item.title),
        ['Cited Review', 'Doc Ten', 'Doc Eleven', 'Paper One'],
    );
    assert.deepEqual(
        shaped.groups.map((group) => [group.source, group.items.length]),
        [
            ['reference', 1],
            ['local', 2],
            ['online', 1],
        ],
    );
});

test('the default limit is five and a zero limit returns nothing', async () => {
    const { shapeLibraryCandidates } = await load();
    const local = Array.from({ length: 7 }, (_, index) => ({
        docId: String(index + 1),
        title: `Doc ${index + 1}`,
    }));

    assert.equal(shapeLibraryCandidates({ local }).items.length, 5);
    assert.deepEqual(shapeLibraryCandidates({ local }, { limit: 0 }), { items: [], groups: [] });
});

test('why carries matched terms and partial coverage from the returned data only', async () => {
    const { shapeLibraryCandidates } = await load();
    const shaped = shapeLibraryCandidates({
        references: [{ title: 'Ref' }],
        local: [
            { docId: '1', title: 'Full', sources: ['search', 'toc'], matchedTerms: ['heart', 'failure'], coverage: 0.5 },
            { docId: '2', title: 'Nav', sources: ['toc'] },
            { docId: '3', title: 'Complete', matchedTerms: ['sepsis'], coverage: 1 },
        ],
        online: [{ pmid: '999', title: 'Paper' }],
    });

    const [ref, full, nav, complete, paper] = shaped.items;
    assert.equal(ref.why, '');
    assert.equal(full.why, 'heart, failure \u00b7 50% coverage');
    assert.equal(nav.why, '');
    assert.equal(complete.why, 'sepsis');
    assert.equal(paper.why, '');
});

test('badges say Full text, TOC or PubMed from the row data', async () => {
    const { shapeLibraryCandidates } = await load();
    const shaped = shapeLibraryCandidates({
        references: [{ title: 'Ref' }, { title: 'Nav Ref', fullText: false }],
        local: [{ docId: '1', title: 'Full' }, { docId: '2', title: 'Nav', sources: ['toc'] }],
        online: [{ pmid: '999', title: 'Paper' }],
    });

    assert.deepEqual(
        shaped.items.map((item) => item.badge),
        ['Full text', 'TOC', 'Full text', 'TOC', 'PubMed'],
    );
});

test('bad candidate input returns the empty default and never throws', async () => {
    const { shapeLibraryCandidates } = await load();

    assert.deepEqual(shapeLibraryCandidates(), { items: [], groups: [] });
    assert.deepEqual(shapeLibraryCandidates(null, null), { items: [], groups: [] });
    assert.deepEqual(shapeLibraryCandidates([], []), { items: [], groups: [] });
    assert.deepEqual(shapeLibraryCandidates({ references: 'x', local: [null, 5, {}], online: [undefined] }), {
        items: [],
        groups: [],
    });
});

// ---- createAllowedDocIdGuard ----------------------------------------------

test('the guard accepts only listed ids and only for the same library', async () => {
    const { shapeLibraryCandidates, createAllowedDocIdGuard } = await load();
    const { items } = shapeLibraryCandidates({
        local: [
            { docId: '10', title: 'A' },
            { docId: '11', title: 'B' },
        ],
        online: [{ pmid: '999', title: 'P' }],
    });
    const guard = createAllowedDocIdGuard(items, 'library-a');

    assert.equal(guard.isAllowed('10', 'library-a'), true);
    assert.equal(guard.isAllowed(10, 'library-a'), true);
    assert.equal(guard.isAllowed('11', 'library-a'), true);
    // A pmid is not a doc id.
    assert.equal(guard.isAllowed('999', 'library-a'), false);
    // Not in the current result set.
    assert.equal(guard.isAllowed('12', 'library-a'), false);
    // Different library.
    assert.equal(guard.isAllowed('10', 'library-b'), false);
    // No current key at all.
    assert.equal(guard.isAllowed('10', undefined), false);
});

test('a stale library key rejects every id', async () => {
    const { createAllowedDocIdGuard } = await load();
    const guard = createAllowedDocIdGuard([{ docId: '1' }], 'library-a');

    assert.equal(guard.isAllowed('1', 'library-a'), true);
    assert.equal(guard.isAllowed('1', 'library-b'), false);
    assert.equal(guard.isAllowed('1', 'library-a'), true);
});

test('an empty library key allows nothing, even when the current key is empty too', async () => {
    const { createAllowedDocIdGuard } = await load();

    for (const empty of ['', '   ', null, undefined]) {
        const guard = createAllowedDocIdGuard([{ docId: '1' }], empty);
        assert.equal(guard.isAllowed('1', empty), false, `guard key ${JSON.stringify(empty)}`);
        assert.equal(guard.isAllowed('1', 'library-a'), false, `guard key ${JSON.stringify(empty)}`);
    }

    // A valid guard still refuses an empty current key.
    const guard = createAllowedDocIdGuard([{ docId: '1' }], 'library-a');
    assert.equal(guard.isAllowed('1', ''), false);
    assert.equal(guard.isAllowed('1', '   '), false);
    // A numeric library id is a valid key.
    const numeric = createAllowedDocIdGuard([{ docId: '1' }], 42);
    assert.equal(numeric.isAllowed('1', 42), true);
    assert.equal(numeric.isAllowed('1', '42'), true);
});

test('the guard accepts the shaped result object or a plain list', async () => {
    const { createAllowedDocIdGuard } = await load();

    const fromList = createAllowedDocIdGuard([{ docId: '1' }], 'k');
    const fromResult = createAllowedDocIdGuard({ items: [{ docId: '1' }] }, 'k');
    assert.equal(fromList.isAllowed('1', 'k'), true);
    assert.equal(fromResult.isAllowed('1', 'k'), true);
});

test('bad guard input rejects everything and never throws', async () => {
    const { createAllowedDocIdGuard } = await load();

    assert.equal(createAllowedDocIdGuard(null, null).isAllowed('1', null), false);
    assert.equal(createAllowedDocIdGuard([{ docId: '1' }], 'k').isAllowed(null, 'k'), false);
    assert.equal(createAllowedDocIdGuard([{ docId: '1' }], 'k').isAllowed('1', {}), false);
    assert.equal(createAllowedDocIdGuard([{ docId: '1' }], { key: 'k' }).isAllowed('1', { key: 'k' }), false);
});
