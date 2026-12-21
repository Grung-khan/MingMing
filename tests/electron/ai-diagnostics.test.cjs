// ai-diagnostics.test.cjs - behavioural tests for the pure diagnostics builders.
//
// The module is pure (no DOM, no network, no storage), so it runs directly
// under Node. The tests pin the shared vocabulary: every reference state, the
// ratio, the tool-session guard, both group layouts, honest zeros for missing
// input, and that no field ever echoes question or article text.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-diagnostics.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

function rowsOf(groups) {
    return groups.flatMap((group) => group.rows.map(([label, value]) => [label, value]));
}

function valuesOf(groups) {
    return rowsOf(groups).map(([, value]) => value);
}

const QBANK_REQUIRED = {
    Status: ['AI status', 'AI explanation', 'Prefetch'],
    Question: ['Question references', 'Independent review', 'Official context'],
    Library: [
        'Library',
        'Tools offered',
        'Tool session',
        'Tool rounds',
        'Tool calls',
        'Retrieved chars',
        'Library sources',
    ],
    Quotes: ['Quote sources', 'Quotes matched', 'Unverified quotes'],
    Errors: ['Last AI error'],
};

const READER_REQUIRED = {
    Article: ['Article', 'Section'],
    Library: [
        'Library',
        'Library status',
        'Tools offered',
        'Tool rounds',
        'Tool calls',
        'Retrieved chars',
        'Library sources',
    ],
    AI: ['Grounding', 'Independent review', 'Last AI error'],
    Technical: ['DB id', 'Registered', 'Section source'],
};

// ---- vocabulary -----------------------------------------------------------

test('QUESTION_REFERENCE_STATES: exact tokens and frozen', async () => {
    const { QUESTION_REFERENCE_STATES } = await load();
    assert.deepEqual({ ...QUESTION_REFERENCE_STATES }, {
        IDLE: 'idle',
        LOADING: 'loading',
        READY: 'ready',
        NONE: 'none',
        UNAVAILABLE: 'unavailable',
        ERROR: 'error',
    });
    assert.ok(Object.isFrozen(QUESTION_REFERENCE_STATES));
});

// ---- question references --------------------------------------------------

test('questionReferencesLabel: every reference state', async () => {
    const { questionReferencesLabel, QUESTION_REFERENCE_STATES: S } = await load();
    assert.equal(questionReferencesLabel(), 'not loaded');
    assert.equal(questionReferencesLabel({ state: S.IDLE }), 'not loaded');
    assert.equal(questionReferencesLabel({ state: S.LOADING, count: 4 }), 'loading');
    assert.equal(questionReferencesLabel({ state: S.READY, count: 3 }), '3 · loaded');
    assert.equal(questionReferencesLabel({ state: S.READY, count: 0 }), 'none in bank');
    assert.equal(questionReferencesLabel({ state: S.NONE }), 'none in bank');
    assert.equal(questionReferencesLabel({ state: S.UNAVAILABLE, count: 3 }), 'not loaded (bank not local)');
    assert.equal(questionReferencesLabel({ state: S.ERROR, error: 'boom' }), 'error: boom');
});

test('questionReferencesLabel: error is short and path-free', async () => {
    const { questionReferencesLabel } = await load();
    const label = questionReferencesLabel({
        state: 'error',
        error: 'cannot open /home/student/.local/share/MingMing/local-databases/bank.db',
    });
    assert.ok(label.startsWith('error: '));
    assert.ok(!label.includes('/home/student'));
    assert.ok(!label.includes('bank.db'));
    assert.ok(label.length <= 80);
    const long = questionReferencesLabel({ state: 'error', error: 'x'.repeat(500) });
    assert.ok(long.length <= 80);
    assert.equal(questionReferencesLabel({ state: 'error' }), 'error: unknown');
});

test('questionReferencesLabel: bad input is safe', async () => {
    const { questionReferencesLabel } = await load();
    for (const bad of [null, undefined, 7, 'ready', [], Symbol('x')]) {
        assert.equal(questionReferencesLabel(bad), 'not loaded');
    }
    assert.equal(questionReferencesLabel({ state: 'bogus', count: 3 }), 'not loaded');
});

// ---- ratio and guard ------------------------------------------------------

test('formatRatio: valid ratio, zero when invalid', async () => {
    const { formatRatio } = await load();
    assert.equal(formatRatio(3, 6), '3/6');
    assert.equal(formatRatio('2', '5'), '2/5');
    assert.equal(formatRatio(0, 0), '0/0');
    assert.equal(formatRatio(undefined, undefined), '0/0');
    assert.equal(formatRatio(NaN, Infinity), '0/0');
    assert.equal(formatRatio(-4, 6), '0/6');
    assert.equal(formatRatio(2.9, 3.9), '2/3');
    assert.equal(formatRatio(Symbol('x'), 3), '0/3');
});

test('toolSessionGuard: truth table', async () => {
    const { toolSessionGuard } = await load();
    const base = {
        selected: { dbId: 'db-1', key: 'lib-a' },
        busy: false,
        libraryKey: 'lib-a',
        grounding: true,
    };
    assert.equal(toolSessionGuard(base), true);
    // Grounding passes unless it is explicitly false.
    assert.equal(toolSessionGuard({ ...base, grounding: undefined }), true);
    assert.equal(toolSessionGuard({ ...base, grounding: false }), false);
    assert.equal(toolSessionGuard({ ...base, busy: true }), false);
    assert.equal(toolSessionGuard({ ...base, selected: { key: 'lib-a' } }), false);
    assert.equal(toolSessionGuard({ ...base, selected: { dbId: 'db-1' } }), false);
    assert.equal(toolSessionGuard({ ...base, libraryKey: 'lib-b' }), false);
    assert.equal(toolSessionGuard({ ...base, selected: { dbId: 'db-1', key: 'lib-b' } }), false);
    assert.equal(toolSessionGuard(), false);
    assert.equal(toolSessionGuard(null), false);
    assert.equal(toolSessionGuard('nope'), false);
});

// ---- question-bank groups -------------------------------------------------

test('buildQbankDiagnosticGroups: every required group and row', async () => {
    const { buildQbankDiagnosticGroups } = await load();
    const groups = buildQbankDiagnosticGroups();
    assert.deepEqual(groups.map((group) => group.title), Object.keys(QBANK_REQUIRED));
    for (const group of groups) {
        assert.deepEqual(group.rows.map(([label]) => label), QBANK_REQUIRED[group.title]);
        for (const [, value] of group.rows) assert.equal(typeof value, 'string');
    }
});

test('buildQbankDiagnosticGroups: renders counts and state', async () => {
    const { buildQbankDiagnosticGroups } = await load();
    const groups = buildQbankDiagnosticGroups({
        aiStatus: 'available',
        explanation: { status: 'ready' },
        prefetch: { enabled: true, status: 'done' },
        references: { count: 3, ready: true },
        independentReview: true,
        library: {
            selected: { name: 'Library A', key: 'lib-a', dbId: 'db-1' },
            libraryKey: 'lib-a',
            busy: false,
            grounding: true,
        },
        toolsOffered: 5,
        toolRounds: 1,
        maxToolRounds: 3,
        toolCalls: 2,
        retrievedChars: 1200,
        librarySources: 4,
        quote: { sources: 2, matched: 1, unverified: 1 },
        lastError: 'rate limited',
    });
    const rows = Object.fromEntries(rowsOf(groups));
    assert.equal(rows['AI status'], 'available');
    assert.equal(rows['AI explanation'], 'ready');
    assert.equal(rows['Prefetch'], 'on · done');
    assert.equal(rows['Question references'], '3 · loaded');
    assert.equal(rows['Independent review'], 'on');
    assert.equal(rows['Official context'], 'hidden');
    assert.equal(rows['Library'], 'Library A · lib-a · resolved');
    assert.equal(rows['Tools offered'], '5');
    assert.equal(rows['Tool session'], 'active');
    assert.equal(rows['Tool rounds'], '1/3');
    assert.equal(rows['Tool calls'], '2');
    assert.equal(rows['Retrieved chars'], '1200');
    assert.equal(rows['Library sources'], '4');
    assert.equal(rows['Quote sources'], '2');
    assert.equal(rows['Quotes matched'], '1');
    assert.equal(rows['Unverified quotes'], '1');
    assert.equal(rows['Last AI error'], 'rate limited');
});

test('buildQbankDiagnosticGroups: missing input is honest, never undefined', async () => {
    const { buildQbankDiagnosticGroups } = await load();
    const groups = buildQbankDiagnosticGroups();
    const rows = Object.fromEntries(rowsOf(groups));
    assert.equal(rows['AI status'], 'off');
    assert.equal(rows['AI explanation'], 'idle');
    assert.equal(rows['Prefetch'], 'off');
    assert.equal(rows['Question references'], 'not loaded');
    assert.equal(rows['Independent review'], 'off');
    assert.equal(rows['Official context'], 'shown');
    assert.equal(rows['Library'], 'not selected');
    assert.equal(rows['Tools offered'], '0');
    assert.equal(rows['Tool session'], 'inactive');
    assert.equal(rows['Tool rounds'], '0/0');
    assert.equal(rows['Tool calls'], '0');
    assert.equal(rows['Retrieved chars'], '0');
    assert.equal(rows['Library sources'], '0');
    assert.equal(rows['Quote sources'], '0');
    assert.equal(rows['Quotes matched'], '0');
    assert.equal(rows['Unverified quotes'], '0');
    assert.equal(rows['Last AI error'], 'none');
    for (const value of valuesOf(groups)) {
        assert.equal(typeof value, 'string');
        assert.ok(!value.includes('undefined'));
        assert.ok(!value.includes('null'));
        assert.ok(!value.includes('NaN'));
    }
});

test('buildQbankDiagnosticGroups: bad input and no question text', async () => {
    const { buildQbankDiagnosticGroups } = await load();
    const secret = 'A 62-year-old with crushing chest pain';
    for (const bad of [null, undefined, 'x', 42, [], Symbol('x')]) {
        const groups = buildQbankDiagnosticGroups(bad);
        assert.equal(groups.length, 5);
        for (const value of valuesOf(groups)) assert.equal(typeof value, 'string');
    }
    const groups = buildQbankDiagnosticGroups({ questionText: secret, stem: secret, answer: secret });
    for (const value of valuesOf(groups)) assert.ok(!value.includes(secret));
});

// ---- reader groups --------------------------------------------------------

test('buildReaderDiagnosticGroups: every required group and row', async () => {
    const { buildReaderDiagnosticGroups } = await load();
    const groups = buildReaderDiagnosticGroups();
    assert.deepEqual(groups.map((group) => group.title), Object.keys(READER_REQUIRED));
    for (const group of groups) {
        assert.deepEqual(group.rows.map(([label]) => label), READER_REQUIRED[group.title]);
        for (const [, value] of group.rows) assert.equal(typeof value, 'string');
    }
});

test('buildReaderDiagnosticGroups: renders article, library and AI state', async () => {
    const { buildReaderDiagnosticGroups } = await load();
    const groups = buildReaderDiagnosticGroups({
        articleId: 'doc-1',
        articleTitle: 'Heart failure',
        sectionLabel: 'Introduction',
        sectionChars: 120,
        sectionSource: 'nav',
        library: { libraryName: 'Library A', libraryKey: 'lib-a' },
        libraryStatus: 'ready',
        toolsOffered: 4,
        toolRounds: 2,
        maxToolRounds: 3,
        toolCalls: 2,
        retrievedChars: 900,
        librarySources: 3,
        grounding: true,
        independentReview: true,
        lastAiError: '',
        dbId: 'db-1',
        registered: true,
    });
    const rows = Object.fromEntries(rowsOf(groups));
    assert.equal(rows['Article'], 'doc-1 · Heart failure');
    assert.equal(rows['Section'], 'Introduction · 120 chars · nav');
    assert.equal(rows['Library'], 'Library A · lib-a');
    assert.equal(rows['Library status'], 'ready');
    assert.equal(rows['Tools offered'], '4');
    assert.equal(rows['Tool rounds'], '2/3');
    assert.equal(rows['Tool calls'], '2');
    assert.equal(rows['Retrieved chars'], '900');
    assert.equal(rows['Library sources'], '3');
    assert.equal(rows['Grounding'], 'on');
    assert.equal(rows['Independent review'], 'on');
    assert.equal(rows['Last AI error'], 'none');
    assert.equal(rows['DB id'], 'db-1');
    assert.equal(rows['Registered'], 'yes');
    assert.equal(rows['Section source'], 'nav');
});

test('buildReaderDiagnosticGroups: missing input is honest, never undefined', async () => {
    const { buildReaderDiagnosticGroups } = await load();
    const groups = buildReaderDiagnosticGroups();
    const rows = Object.fromEntries(rowsOf(groups));
    assert.equal(rows['Article'], 'none');
    assert.equal(rows['Section'], 'none · 0 chars · none');
    assert.equal(rows['Library'], 'none');
    assert.equal(rows['Library status'], 'none');
    assert.equal(rows['Tools offered'], '0');
    assert.equal(rows['Tool rounds'], '0/0');
    assert.equal(rows['Tool calls'], '0');
    assert.equal(rows['Retrieved chars'], '0');
    assert.equal(rows['Library sources'], '0');
    assert.equal(rows['Grounding'], 'off');
    assert.equal(rows['Independent review'], 'off');
    assert.equal(rows['Last AI error'], 'none');
    assert.equal(rows['DB id'], 'none');
    assert.equal(rows['Registered'], 'no');
    assert.equal(rows['Section source'], 'none');
    for (const value of valuesOf(groups)) {
        assert.equal(typeof value, 'string');
        assert.ok(!value.includes('undefined'));
        assert.ok(!value.includes('null'));
        assert.ok(!value.includes('NaN'));
    }
});

test('buildReaderDiagnosticGroups: db id as-is, no article text, bad input', async () => {
    const { buildReaderDiagnosticGroups } = await load();
    const dbId = '/home/student/.local/share/MingMing/local-databases/bank.db';
    const rows = Object.fromEntries(rowsOf(buildReaderDiagnosticGroups({ dbId })));
    assert.equal(rows['DB id'], dbId);

    const secret = 'The failing heart cannot maintain adequate output';
    const groups = buildReaderDiagnosticGroups({ articleText: secret, sectionText: secret });
    for (const value of valuesOf(groups)) assert.ok(!value.includes(secret));

    const errorRows = Object.fromEntries(
        rowsOf(buildReaderDiagnosticGroups({ lastAiError: 'open failed: /home/student/bank.db' })),
    );
    assert.ok(!errorRows['Last AI error'].includes('/home/student'));
    assert.ok(!errorRows['Last AI error'].includes('bank.db'));

    for (const bad of [null, undefined, 'x', 42, [], Symbol('x')]) {
        const result = buildReaderDiagnosticGroups(bad);
        assert.equal(result.length, 4);
        for (const value of valuesOf(result)) assert.equal(typeof value, 'string');
    }
});
