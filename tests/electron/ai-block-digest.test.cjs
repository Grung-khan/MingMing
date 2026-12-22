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

// ---- structured parsing ----------------------------------------------------

test('parseDigestGroupMarkdown: splits on Q, Question and ### Q markers in order', async () => {
    const { parseDigestGroupMarkdown } = await load();
    const raw = [
        'Q 2',
        'Clue: second clue',
        '',
        'Question 5',
        'Clue: fifth clue',
        '',
        '### Q9',
        'Clue: ninth clue',
    ].join('\n');

    const { items } = parseDigestGroupMarkdown(raw);
    assert.deepEqual(items.map((item) => item.label), ['Q2', 'Q5', 'Q9']);
    assert.deepEqual(items.map((item) => item.clue), ['second clue', 'fifth clue', 'ninth clue']);
});

test('parseDigestGroupMarkdown: reads bold, bulleted and numbered labels', async () => {
    const { parseDigestGroupMarkdown } = await load();
    const raw = [
        'Q 1',
        '- **Clue:** a clue',
        '- **Trap**: a trap',
        '1. Rule - a rule',
    ].join('\n');

    const [item] = parseDigestGroupMarkdown(raw).items;
    assert.equal(item.clue, 'a clue');
    assert.equal(item.trap, 'a trap');
    assert.equal(item.rule, 'a rule');
    assert.equal(item.complete, true);
});

test('parseDigestGroupMarkdown: unrecognised lines accumulate into extra', async () => {
    const { parseDigestGroupMarkdown } = await load();
    const [item] = parseDigestGroupMarkdown(['Q 1', 'Clue: c', 'some prose', 'more prose', 'Trap: t'].join('\n')).items;

    assert.equal(item.extra, 'some prose\nmore prose');
    assert.equal(item.clue, 'c');
    assert.equal(item.trap, 't');
});

test('parseDigestGroupMarkdown: no marker yields one fallback item', async () => {
    const { parseDigestGroupMarkdown } = await load();
    const { items } = parseDigestGroupMarkdown('Just a paragraph.\nSecond line.');

    assert.equal(items.length, 1);
    assert.equal(items[0].questionId, null);
    assert.equal(items[0].label, '');
    assert.equal(items[0].extra, 'Just a paragraph.\nSecond line.');
    assert.equal(items[0].complete, false);
});

test('parseDigestGroupMarkdown: marker outside includedQuestionIds stays unlinked', async () => {
    const { parseDigestGroupMarkdown } = await load();
    const [item] = parseDigestGroupMarkdown('Q 4\nClue: c', { includedQuestionIds: ['1', '2'] }).items;

    assert.equal(item.questionId, null);
    assert.equal(item.label, 'Q4');
});

test('parseDigestGroupMarkdown: marker matching an included id is linked by string compare', async () => {
    const { parseDigestGroupMarkdown } = await load();
    const [numeric] = parseDigestGroupMarkdown('Question 4\nClue: c', { includedQuestionIds: [4, '7'] }).items;
    const [missing] = parseDigestGroupMarkdown('Q 7\nClue: c', { includedQuestionIds: ['7x'] }).items;

    assert.equal(numeric.questionId, '4');
    assert.equal(missing.questionId, null);
});

test('parseDigestGroupMarkdown: complete requires clue, trap and rule', async () => {
    const { parseDigestGroupMarkdown } = await load();
    const [partial] = parseDigestGroupMarkdown('Q 1\nClue: c\nTrap: t').items;
    const [full] = parseDigestGroupMarkdown('Q 1\nClue: c\nTrap: t\nTakeaway: remember this').items;

    assert.equal(partial.complete, false);
    assert.equal(full.rule, 'remember this');
    assert.equal(full.complete, true);
});

test('parseDigestGroupMarkdown: empty input yields no items', async () => {
    const { parseDigestGroupMarkdown } = await load();
    assert.deepEqual(parseDigestGroupMarkdown(''), { items: [] });
    assert.deepEqual(parseDigestGroupMarkdown('   \n '), { items: [] });
    assert.deepEqual(parseDigestGroupMarkdown(null), { items: [] });
    assert.deepEqual(parseDigestGroupMarkdown({}), { items: [] });
});

// ---- merging results -------------------------------------------------------

test('mergeDigestResults: keeps order after a failed group and lists it', async () => {
    const { mergeDigestResults } = await load();
    const merged = mergeDigestResults([
        { groupKey: 'a', label: 'Alpha', status: 'done', raw: 'Q 1\nClue: a' },
        { groupKey: 'b', label: 'Beta', status: 'failed', raw: '', error: 'model unavailable' },
        { groupKey: 'c', label: 'Gamma', status: 'done', raw: 'Q 2\nClue: c' },
    ]);

    assert.equal(merged.generated, 2);
    assert.deepEqual(merged.failed.map((entry) => entry.label), ['Beta']);
    assert.equal(merged.raw, 'Q 1\nClue: a\n\nQ 2\nClue: c');
    const alphaIndex = merged.summary.indexOf('### Alpha');
    const gammaIndex = merged.summary.indexOf('### Gamma');
    assert.ok(alphaIndex >= 0 && gammaIndex > alphaIndex);
    assert.match(merged.summary, /### Not generated\n- Beta: model unavailable/);
});

test('mergeDigestResults: summary keeps the digest prefix and summarize behaviour', async () => {
    const { mergeDigestResults } = await load();
    const merged = mergeDigestResults([
        { groupKey: 'a', label: 'Alpha', status: 'done', raw: 'Q 1\nClue: a' },
    ]);

    assert.match(merged.summary, /^## Wrong-answer digest/);
    assert.match(merged.summary, /### Alpha\nQ 1\nClue: a/);

    assert.deepEqual(mergeDigestResults([]), { summary: '', raw: '', generated: 0, failed: [] });
    assert.deepEqual(mergeDigestResults(null), { summary: '', raw: '', generated: 0, failed: [] });
});

test('mergeDigestResults: pending, empty and malformed groups are skipped', async () => {
    const { mergeDigestResults } = await load();
    const merged = mergeDigestResults([
        null,
        'x',
        { groupKey: 'p', label: 'Pending', status: 'running' },
        { groupKey: 'e', label: 'Empty', status: 'done', raw: '   ' },
    ]);

    assert.deepEqual(merged, { summary: '', raw: '', generated: 0, failed: [] });
});

// ---- metadata --------------------------------------------------------------

test('digestMeta: honest group, question, request, model and truncation counts', async () => {
    const { digestMeta } = await load();
    const meta = digestMeta({
        groups: [
            { questionIds: ['1', '2'] },
            { includedQuestionIds: [2, 3] },
            { items: [{ questionId: '4' }, { questionId: null }] },
            { questions: 2 },
        ],
        requests: 3,
        model: 'model-x',
        truncated: true,
    });

    assert.deepEqual(meta, { groups: 4, questions: 7, requests: 3, model: 'model-x', truncated: true });
});

test('digestMeta: accepts a group count and defaults the rest', async () => {
    const { digestMeta } = await load();
    assert.deepEqual(digestMeta({ groups: 2 }), { groups: 2, questions: 0, requests: 0, model: '', truncated: false });
    assert.deepEqual(digestMeta(null), { groups: 0, questions: 0, requests: 0, model: '', truncated: false });
    assert.deepEqual(digestMeta({ groups: [], requests: -1, truncated: 'yes' }), {
        groups: 0,
        questions: 0,
        requests: 0,
        model: '',
        truncated: true,
    });
});

// ---- non-throwing ----------------------------------------------------------

test('structured entry points tolerate garbage without throwing', async () => {
    const digest = await load();
    const garbage = [null, undefined, 0, 1, 'x', '', true, [], {}, [null, 1, 'a', {}, []]];

    for (const value of garbage) {
        assert.doesNotThrow(() => digest.parseDigestGroupMarkdown(value, value));
        assert.doesNotThrow(() => digest.mergeDigestResults(value));
        assert.doesNotThrow(() => digest.digestMeta(value));
    }
});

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
