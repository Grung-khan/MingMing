// ai-block-digest.test.cjs - behavioural tests for the wrong-answer digest logic.
//
// The module is pure (no DOM, no network, no storage), so it runs directly
// under Node. The tests cover the ways a digest can go wrong: bad rows leaking
// into a group, duplicated ids, uncapped text, HTML reaching the model, a
// summary inventing sections, and any entry point throwing on garbage.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-block-digest.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

function row(overrides = {}) {
    return {
        questionId: 'q-1',
        system: 'Cardiology',
        topic: 'Hypertension',
        discipline: 'Medicine',
        isCorrect: false,
        answered: true,
        ...overrides,
    };
}

function question(overrides = {}) {
    return {
        stem: 'A 45-year-old presents with <b>chest pain</b>.',
        correctAnswer: 'Nitroglycerin',
        chosenAnswer: 'Aspirin',
        explanation: '<p>Nitroglycerin relieves ischemic pain.</p>',
        ...overrides,
    };
}

// ---- constants ------------------------------------------------------------

test('DIGEST_LIMITS: values and frozen', async () => {
    const { DIGEST_LIMITS } = await load();
    assert.deepEqual({ ...DIGEST_LIMITS }, {
        maxGroups: 8,
        maxQuestionsPerGroup: 6,
        maxGroupChars: 6000,
        maxTotalChars: 24000,
    });
    assert.ok(Object.isFrozen(DIGEST_LIMITS));
});

// ---- grouping -------------------------------------------------------------

test('groupIncorrectAnswers: groups by system, then discipline, then Other', async () => {
    const { groupIncorrectAnswers } = await load();
    const groups = groupIncorrectAnswers([
        row({ questionId: 'q-1', system: 'Cardiology' }),
        row({ questionId: 'q-2', system: 'Cardiology' }),
        row({ questionId: 'q-3', system: 'Renal' }),
        row({ questionId: 'q-4', system: '', discipline: 'Pharmacology' }),
        row({ questionId: 'q-5', system: '', discipline: '' }),
    ]);

    assert.deepEqual(groups.map((g) => g.key), ['Cardiology', 'Other', 'Pharmacology', 'Renal']);
    assert.deepEqual(groups[0].questionIds, ['q-1', 'q-2']);
});

test('groupIncorrectAnswers: skips correct, unanswered and malformed rows', async () => {
    const { groupIncorrectAnswers } = await load();
    const groups = groupIncorrectAnswers([
        null,
        undefined,
        'not a row',
        42,
        {},
        { questionId: '' },
        { questionId: 'q-correct', answered: true, isCorrect: true },
        { questionId: 'q-unanswered', answered: false },
        { questionId: 'q-ok', system: 'Cardiology', answered: true, isCorrect: false },
    ]);

    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].questionIds, ['q-ok']);
});

test('groupIncorrectAnswers: unique ids and topic counts per group', async () => {
    const { groupIncorrectAnswers } = await load();
    const groups = groupIncorrectAnswers([
        row({ questionId: 'q-1', topic: 'HTN' }),
        row({ questionId: 'q-1', topic: 'HTN' }),
        row({ questionId: 'q-2', topic: 'HTN' }),
        row({ questionId: 'q-3', topic: 'MI' }),
        row({ questionId: 'q-3', topic: 'MI' }),
    ]);

    assert.equal(groups.length, 1);
    assert.deepEqual(groups[0].questionIds, ['q-1', 'q-2', 'q-3']);
    assert.deepEqual(groups[0].topicCounts, [
        { topic: 'HTN', count: 2 },
        { topic: 'MI', count: 1 },
    ]);
});

test('groupIncorrectAnswers: sorts by count then label and applies caps', async () => {
    const { groupIncorrectAnswers } = await load();
    const rows = [
        row({ questionId: 'a-1', system: 'Alpha' }),
        row({ questionId: 'b-1', system: 'Beta' }),
        row({ questionId: 'b-2', system: 'Beta' }),
        row({ questionId: 'c-1', system: 'Gamma' }),
        row({ questionId: 'c-2', system: 'Gamma' }),
    ];
    const groups = groupIncorrectAnswers(rows, { maxGroups: 2, maxQuestionsPerGroup: 1 });

    assert.deepEqual(groups.map((g) => g.label), ['Beta', 'Gamma']);
    assert.deepEqual(groups.map((g) => g.questionIds), [['b-1'], ['c-1']]);
});

test('groupIncorrectAnswers: bad input yields an empty array', async () => {
    const { groupIncorrectAnswers } = await load();
    assert.deepEqual(groupIncorrectAnswers(null), []);
    assert.deepEqual(groupIncorrectAnswers(undefined), []);
    assert.deepEqual(groupIncorrectAnswers('x'), []);
    assert.deepEqual(groupIncorrectAnswers({}), []);
});

// ---- per-group context ----------------------------------------------------

test('buildDigestContext: strips HTML and labels each block', async () => {
    const { buildDigestContext } = await load();
    const group = { key: 'Cardiology', label: 'Cardiology', questionIds: ['q-1'] };
    const context = buildDigestContext(group, () => question());

    assert.equal(context.groupKey, 'Cardiology');
    assert.equal(context.label, 'Cardiology');
    assert.match(context.text, /Q q-1/);
    assert.match(context.text, /Stem: A 45-year-old presents with chest pain\./);
    assert.match(context.text, /Correct answer: Nitroglycerin/);
    assert.match(context.text, /Your answer: Aspirin/);
    assert.match(context.text, /Explanation: Nitroglycerin relieves ischemic pain\./);
    assert.doesNotMatch(context.text, /<[a-z/]/i);
    assert.equal(context.charCount, context.text.length);
    assert.equal(context.truncated, false);
    assert.deepEqual(context.includedQuestionIds, ['q-1']);
});

test('buildDigestContext: truncates stem and explanation per question', async () => {
    const { buildDigestContext } = await load();
    const group = { key: 'g', label: 'g', questionIds: ['q-1'] };
    const context = buildDigestContext(group, () => question({
        stem: 'S'.repeat(900),
        correctAnswer: 'A',
        chosenAnswer: 'B',
        explanation: 'E'.repeat(2000),
    }));

    const stemLine = context.text.split('\n').find((line) => line.startsWith('Stem: '));
    const explanationLine = context.text.split('\n').find((line) => line.startsWith('Explanation: '));
    assert.equal(stemLine.slice('Stem: '.length).length, 300);
    assert.equal(explanationLine.slice('Explanation: '.length).length, 600);
    assert.ok(stemLine.endsWith('...'));
});

test('buildDigestContext: skips missing questions and survives a throwing lookup', async () => {
    const { buildDigestContext } = await load();
    const group = { key: 'g', label: 'g', questionIds: ['missing', 'throws', 'empty', 'q-ok'] };
    const context = buildDigestContext(group, (id) => {
        if (id === 'throws') throw new Error('boom');
        if (id === 'empty') return {};
        if (id === 'q-ok') return question();
        return null;
    });

    assert.deepEqual(context.includedQuestionIds, ['q-ok']);
    assert.equal(context.truncated, false);
});

test('buildDigestContext: honours maxGroupChars and marks truncation', async () => {
    const { buildDigestContext } = await load();
    const group = { key: 'g', label: 'g', questionIds: ['q-1', 'q-2', 'q-3'] };
    const context = buildDigestContext(group, (id) => question({ stem: `stem for ${id}`, explanation: '' }), {
        maxGroupChars: 60,
    });

    assert.ok(context.charCount <= 60);
    assert.equal(context.truncated, true);
    assert.ok(context.includedQuestionIds.length < 3);
});

test('buildDigestContext: bad group and lookup yield an empty result', async () => {
    const { buildDigestContext } = await load();
    for (const group of [null, undefined, 'x', 7, []]) {
        const context = buildDigestContext(group, null);
        assert.equal(context.text, '');
        assert.equal(context.charCount, 0);
        assert.equal(context.truncated, false);
        assert.deepEqual(context.includedQuestionIds, []);
    }
});

// ---- whole payload ---------------------------------------------------------

test('buildDigestPayloads: respects maxTotalChars and counts dropped groups', async () => {
    const { buildDigestPayloads } = await load();
    const groups = [
        { key: 'a', label: 'a', questionIds: ['a-1'] },
        { key: 'b', label: 'b', questionIds: ['b-1'] },
        { key: 'c', label: 'c', questionIds: ['c-1'] },
    ];
    const result = buildDigestPayloads(groups, (id) => question({ stem: `stem ${id}`, explanation: '' }), {
        maxTotalChars: 70,
        maxGroupChars: 1000,
    });

    assert.ok(result.totalChars <= 70);
    assert.equal(result.totalChars, result.payloads.reduce((sum, p) => sum + p.charCount, 0));
    assert.ok(result.payloads.length < groups.length);
    assert.equal(result.droppedGroups, groups.length - result.payloads.length);
});

test('buildDigestPayloads: everything fits when the cap is generous', async () => {
    const { buildDigestPayloads } = await load();
    const groups = [
        { key: 'a', label: 'a', questionIds: ['a-1'] },
        { key: 'b', label: 'b', questionIds: ['b-1'] },
    ];
    const result = buildDigestPayloads(groups, () => question());

    assert.equal(result.payloads.length, 2);
    assert.equal(result.droppedGroups, 0);
    assert.ok(result.totalChars > 0);
});

test('buildDigestPayloads: bad input yields an empty result', async () => {
    const { buildDigestPayloads } = await load();
    for (const groups of [null, undefined, 'x', 5]) {
        const result = buildDigestPayloads(groups, null, null);
        assert.deepEqual(result, { payloads: [], totalChars: 0, droppedGroups: 0 });
    }
});

// ---- summary ---------------------------------------------------------------

test('summarizeDigestResults: one section per success and a Not generated list', async () => {
    const { summarizeDigestResults } = await load();
    const summary = summarizeDigestResults([
        { groupKey: 'cardio', label: 'Cardiology', text: 'Q q-1\nStem: chest pain' },
        { groupKey: 'renal', label: 'Renal', error: 'model unavailable' },
        { groupKey: 'pharm', label: 'Pharmacology', text: 'Q q-2\nStem: dosing' },
    ]);

    assert.match(summary, /^## Wrong-answer digest/);
    assert.match(summary, /### Cardiology\nQ q-1\nStem: chest pain/);
    assert.match(summary, /### Pharmacology\nQ q-2\nStem: dosing/);
    assert.match(summary, /### Not generated\n- Renal: model unavailable/);
});

test('summarizeDigestResults: empty or useless results yield an empty string', async () => {
    const { summarizeDigestResults } = await load();
    assert.equal(summarizeDigestResults(null), '');
    assert.equal(summarizeDigestResults([]), '');
    assert.equal(summarizeDigestResults([null, {}, { label: 'x', text: '' }]), '');
});

test('summarizeDigestResults: never exceeds 12000 chars and never invents text', async () => {
    const { summarizeDigestResults } = await load();
    const summary = summarizeDigestResults([
        { groupKey: 'a', label: 'A', text: 'x'.repeat(20000) },
    ]);

    assert.ok(summary.length <= 12000);
    assert.ok(summary.endsWith('[truncated]'));
});

// ---- cache key -------------------------------------------------------------

test('digestCacheKey: stable joined key', async () => {
    const { digestCacheKey } = await load();
    assert.equal(
        digestCacheKey({ bankKey: 'bank-1', groupKey: 'Cardiology', promptHash: 'abc', model: 'model-x' }),
        'bank-1::Cardiology::abc::model-x'
    );
    assert.equal(
        digestCacheKey({ bankKey: ' bank-1 ', groupKey: 'Cardiology', promptHash: 'abc', model: 'model-x' }),
        'bank-1::Cardiology::abc::model-x'
    );
});

test('digestCacheKey: empty when a part is missing or input is bad', async () => {
    const { digestCacheKey } = await load();
    assert.equal(digestCacheKey({ bankKey: 'b', groupKey: 'g', promptHash: 'p' }), '');
    assert.equal(digestCacheKey({ bankKey: 'b', groupKey: '', promptHash: 'p', model: 'm' }), '');
    assert.equal(digestCacheKey(null), '');
    assert.equal(digestCacheKey(undefined), '');
    assert.equal(digestCacheKey('b::g::p::m'), '');
});

// ---- non-throwing ----------------------------------------------------------

test('every entry point tolerates garbage without throwing', async () => {
    const digest = await load();
    const garbage = [null, undefined, 0, 1, 'x', '', true, [], {}, [null, 1, 'a', {}, []]];

    for (const value of garbage) {
        assert.doesNotThrow(() => digest.groupIncorrectAnswers(value, value));
        assert.doesNotThrow(() => digest.buildDigestContext(value, value, value));
        assert.doesNotThrow(() => digest.buildDigestPayloads(value, value, value));
        assert.doesNotThrow(() => digest.summarizeDigestResults(value));
        assert.doesNotThrow(() => digest.digestCacheKey(value));
    }
});
