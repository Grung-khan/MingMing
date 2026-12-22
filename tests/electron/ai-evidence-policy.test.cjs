// ai-evidence-policy.test.cjs - behavioural tests for the pure evidence policy.
//
// The module has no DOM, storage or network, so each test supplies plain
// objects and inspects the returned report.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-evidence-policy.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

const FIELDS = [
    'status',
    'citedRead',
    'citedUnread',
    'sourcesWithVerifiedQuote',
    'droppedCitations',
    'unsourcedNumbers',
    'overstatements',
    'needsRepair',
    'reasons',
];

// ---- vocabulary -----------------------------------------------------------

test('EVIDENCE_STATUS is frozen and pinned', async () => {
    const { EVIDENCE_STATUS } = await load();
    assert.deepEqual({ ...EVIDENCE_STATUS }, {
        SUPPORTED: 'supported',
        UNSUPPORTED: 'unsupported',
        CONFLICT: 'conflict',
        UNVERIFIED: 'unverified',
    });
    assert.ok(Object.isFrozen(EVIDENCE_STATUS));
});

// ---- supported ------------------------------------------------------------

test('a read, cited source with a verified quote is supported', async () => {
    const { checkAnswerEvidence, EVIDENCE_STATUS } = await load();
    const report = checkAnswerEvidence({
        text: 'Metoprolol 5 mg is first-line. Docs #12',
        citations: ['12'],
        retrieved: [{ docId: '12', source: 'local', read: true }],
        quote: { marks: [{ docId: '12', text: 'Metoprolol 5 mg is first-line' }] },
        questionContext: 'A patient on metoprolol 5 mg.',
        toolsAvailable: true,
    });

    assert.equal(report.status, EVIDENCE_STATUS.SUPPORTED);
    assert.deepEqual(report.citedRead, ['12']);
    assert.deepEqual(report.citedUnread, []);
    assert.deepEqual(report.droppedCitations, []);
    assert.equal(report.sourcesWithVerifiedQuote, 1);
    assert.deepEqual(report.unsourcedNumbers, []);
    assert.deepEqual(report.overstatements, []);
    assert.equal(report.needsRepair, false);
});

test('without tools an uncited answer raises nothing', async () => {
    const { checkAnswerEvidence, EVIDENCE_STATUS } = await load();
    const report = checkAnswerEvidence({ text: 'Aspirin is an antiplatelet.' });

    assert.equal(report.status, EVIDENCE_STATUS.SUPPORTED);
    assert.equal(report.needsRepair, false);
    assert.deepEqual(report.reasons, []);
});

// ---- citations ------------------------------------------------------------

test('a citation retrieved but not read is listed as unread', async () => {
    const { checkAnswerEvidence, EVIDENCE_STATUS } = await load();
    const report = checkAnswerEvidence({
        text: 'The dose is high. Docs #7',
        citations: ['7'],
        retrieved: [{ docId: '7', read: false }],
    });

    assert.deepEqual(report.citedUnread, ['7']);
    assert.deepEqual(report.citedRead, []);
    // Tools were not offered, so the unread citation makes the answer unsupported.
    assert.equal(report.status, EVIDENCE_STATUS.UNSUPPORTED);
    assert.equal(report.needsRepair, true);
});

test('a repeated retrieved id keeps its read state', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({
        text: 'Docs #9',
        citations: ['9'],
        retrieved: [{ docId: '9', read: false }, { docId: '9', read: true }],
    });

    assert.deepEqual(report.citedRead, ['9']);
    assert.deepEqual(report.citedUnread, []);
});

test('a citation missing from retrieved is dropped, in every written form', async () => {
    const { checkAnswerEvidence, EVIDENCE_STATUS } = await load();
    const report = checkAnswerEvidence({
        text: 'See Docs #98, [doc:99] and Doc ID: 100.',
        retrieved: [{ docId: '5', read: true }],
    });

    assert.deepEqual([...report.droppedCitations].sort(), ['100', '98', '99']);
    assert.equal(report.status, EVIDENCE_STATUS.UNSUPPORTED);
    assert.equal(report.needsRepair, true);
});

test('a bare retrieved id counts as unread', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({ text: 'Docs #5', citations: ['5'], retrieved: ['5'] });

    assert.deepEqual(report.citedUnread, ['5']);
});

// ---- tools offered --------------------------------------------------------

test('tools offered but nothing read is unverified', async () => {
    const { checkAnswerEvidence, EVIDENCE_STATUS } = await load();
    const report = checkAnswerEvidence({
        text: 'I could not check the library.',
        retrieved: [{ docId: '4', read: false }],
        toolsAvailable: true,
    });

    assert.equal(report.status, EVIDENCE_STATUS.UNVERIFIED);
    assert.equal(report.needsRepair, true);
    assert.ok(report.reasons.includes('Tools were available but no source was read.'));
});

// ---- quotes ---------------------------------------------------------------

test('distinct verified quote sources are counted once each', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({
        text: 'Two sources agree.',
        quote: {
            marks: [
                { docId: '1', text: 'alpha' },
                { docId: '2' },
                { docId: '2', text: 'beta' },
                { docId: '3', verified: false },
            ],
        },
    });

    assert.equal(report.sourcesWithVerifiedQuote, 2);
});

test('matched count attributes sources when no marks are supplied', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({
        text: 'Two sources agree.',
        quote: {
            matched: 2,
            sources: [{ docId: '8', text: 'gamma' }, { docId: '9' }, { docId: '10' }],
        },
    });

    assert.equal(report.sourcesWithVerifiedQuote, 2);
});

// ---- numbers --------------------------------------------------------------

test('a dose absent from the question and every verified quote is unsourced', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({
        text: 'Give 10 mg now, then 5 mg later, and repeat 10mg tomorrow.',
        questionContext: 'The maintenance dose is 5 mg.',
        quote: { marks: [{ docId: '1', text: '5 mg once daily' }] },
    });

    assert.deepEqual(report.unsourcedNumbers, ['10 mg']);
});

test('spacing between a number and its unit does not break the match', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({
        text: 'Push 2mL and titrate 50% oxygen.',
        questionContext: 'Give 2 mL, keep oxygen at 50 %.',
    });

    assert.deepEqual(report.unsourcedNumbers, []);
});

test('a different unit for the same number is not treated as support', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({
        text: 'Give 10 mg.',
        questionContext: 'Give 10 mL.',
    });

    assert.deepEqual(report.unsourcedNumbers, ['10 mg']);
});

// ---- overstatements -------------------------------------------------------

test('an absolute claim without a verified quote is flagged', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({
        text: 'This always cures the disease. It never fails: "the drug cures it". Always consult a clinician.',
        quote: { marks: [{ docId: '1', text: 'the drug cures it' }] },
    });

    assert.equal(report.overstatements.length, 1);
    assert.equal(report.overstatements[0].word, 'always');
    assert.match(report.overstatements[0].sentence, /always cures/);
});

test('an absolute word in a non-claim sentence is not flagged', async () => {
    const { checkAnswerEvidence } = await load();
    const report = checkAnswerEvidence({ text: 'It is always.' });

    assert.deepEqual(report.overstatements, []);
});

// ---- conflict -------------------------------------------------------------

test('an explicit conflict flag wins over other states', async () => {
    const { checkAnswerEvidence, EVIDENCE_STATUS } = await load();
    const report = checkAnswerEvidence({
        text: 'Docs #1 says the dose is 5 mg.',
        citations: ['1'],
        retrieved: [{ docId: '1', read: true, conflict: true }],
        quote: { marks: [{ docId: '1', text: 'the dose is 5 mg' }] },
        questionContext: 'the dose is 5 mg',
        toolsAvailable: true,
    });

    assert.equal(report.status, EVIDENCE_STATUS.CONFLICT);
    assert.ok(report.reasons.some((reason) => reason.includes('conflicting')));
});

// ---- defensive ------------------------------------------------------------

test('bad input returns a safe report instead of throwing', async () => {
    const { checkAnswerEvidence, EVIDENCE_STATUS } = await load();

    for (const input of [
        undefined,
        null,
        'not an object',
        42,
        { text: 42, citations: 'nope', retrieved: {}, quote: 5, questionContext: [], toolsAvailable: 'yes' },
        { citations: [null, {}, { docId: 7 }], retrieved: [null, undefined, { read: true }] },
    ]) {
        let report;
        assert.doesNotThrow(() => {
            report = checkAnswerEvidence(input);
        });
        for (const field of FIELDS) assert.ok(field in report, `missing ${field}`);
        assert.ok(Object.values(EVIDENCE_STATUS).includes(report.status));
        assert.ok(Array.isArray(report.citedRead));
        assert.ok(Array.isArray(report.citedUnread));
        assert.ok(Array.isArray(report.droppedCitations));
        assert.ok(Array.isArray(report.unsourcedNumbers));
        assert.ok(Array.isArray(report.overstatements));
        assert.ok(Array.isArray(report.reasons));
        assert.equal(typeof report.sourcesWithVerifiedQuote, 'number');
        assert.equal(typeof report.needsRepair, 'boolean');
    }
});
