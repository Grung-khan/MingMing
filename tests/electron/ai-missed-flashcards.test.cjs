// ai-missed-flashcards.test.cjs - behavioural tests for the pure missed-question
// flashcard helpers.
//
// The module is pure (no DOM, no network, no storage), so it runs directly
// under Node. The tests cover the ways a card can go wrong: an ineligible row
// selected, a duplicate counted twice, an unbounded prompt, unsafe HTML kept,
// an overlong or malformed response accepted, and metadata colliding.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-missed-flashcards.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

function row(overrides = {}) {
    return { questionId: 'q-1', isCorrect: false, omitted: false, ...overrides };
}

// ---- constants ------------------------------------------------------------

test('MISSED_CARD_LIMITS: values and frozen', async () => {
    const { MISSED_CARD_LIMITS } = await load();
    assert.deepEqual({ ...MISSED_CARD_LIMITS }, { maxCards: 20, frontMax: 400, backMax: 800 });
    assert.ok(Object.isFrozen(MISSED_CARD_LIMITS));
});

// ---- identity -------------------------------------------------------------

test('dedupeKey: joins bank and question, empty when either is missing', async () => {
    const { dedupeKey } = await load();
    assert.equal(dedupeKey('bank-a', 'q-1'), 'bank-a::q-1');
    assert.equal(dedupeKey(' bank-a ', ' q-1 '), 'bank-a::q-1');
    assert.equal(dedupeKey('', 'q-1'), '');
    assert.equal(dedupeKey('bank-a', ''), '');
    assert.equal(dedupeKey(null, 'q-1'), '');
    assert.equal(dedupeKey('bank-a', undefined), '');
});

test('dedupeKey: the same question in two banks has two identities', async () => {
    const { dedupeKey } = await load();
    const first = dedupeKey('bank-a', 'q-1');
    const second = dedupeKey('bank-b', 'q-1');
    assert.notEqual(first, second);
    assert.ok(first.includes('q-1'));
    assert.ok(second.includes('q-1'));
});

// ---- selection ------------------------------------------------------------

test('selectMissedQuestions: keeps only wrong, answered, not omitted rows', async () => {
    const { selectMissedQuestions } = await load();
    const result = selectMissedQuestions([
        row({ questionId: 'wrong' }),
        row({ questionId: 'correct', isCorrect: true }),
        row({ questionId: 'omitted', omitted: true }),
        row({ questionId: 'missing-flag', isCorrect: undefined }),
        row({ questionId: 'unanswered', isCorrect: null }),
        null,
        'not a row',
        row({ questionId: '' }),
    ]);

    assert.deepEqual(result.selected.map((entry) => entry.questionId), ['wrong']);
    assert.equal(result.skippedOmitted, 1);
    assert.equal(result.total, 1);
    assert.equal(result.capped, false);
});

test('selectMissedQuestions: dedupes by question id, first row wins', async () => {
    const { selectMissedQuestions } = await load();
    const first = row({ questionId: 'q-1', marker: 'first' });
    const result = selectMissedQuestions([
        first,
        row({ questionId: 'q-1', marker: 'second' }),
        row({ questionId: 'q-2' }),
    ]);

    assert.equal(result.selected.length, 2);
    assert.equal(result.selected[0], first);
    assert.equal(result.total, 2);
});

test('selectMissedQuestions: skips saved cards and reports the counts', async () => {
    const { selectMissedQuestions } = await load();
    const result = selectMissedQuestions(
        [row({ questionId: 'q-1' }), row({ questionId: 'q-2' }), row({ questionId: 'q-3' })],
        new Set(['q-2'])
    );

    assert.deepEqual(result.selected.map((entry) => entry.questionId), ['q-1', 'q-3']);
    assert.equal(result.skippedAlreadySaved, 1);
    assert.equal(result.total, 3);
    assert.equal(result.capped, false);
});

test('selectMissedQuestions: accepts a bank-scoped saved key', async () => {
    const { selectMissedQuestions } = await load();
    const result = selectMissedQuestions([row({ questionId: 'q-1' })], new Set(['bank-a::q-1']));
    assert.deepEqual(result.selected, []);
    assert.equal(result.skippedAlreadySaved, 1);
});

test('selectMissedQuestions: caps at maxCards and flags it', async () => {
    const { selectMissedQuestions, MISSED_CARD_LIMITS } = await load();
    const rows = Array.from({ length: MISSED_CARD_LIMITS.maxCards + 5 }, (_, index) =>
        row({ questionId: `q-${index}` })
    );

    const byDefault = selectMissedQuestions(rows);
    assert.equal(byDefault.selected.length, MISSED_CARD_LIMITS.maxCards);
    assert.equal(byDefault.capped, true);
    assert.equal(byDefault.total, MISSED_CARD_LIMITS.maxCards + 5);

    const tight = selectMissedQuestions(rows, new Set(), { maxCards: 3 });
    assert.equal(tight.selected.length, 3);
    assert.equal(tight.capped, true);

    const exact = selectMissedQuestions(rows.slice(0, 3), new Set(), { maxCards: 3 });
    assert.equal(exact.selected.length, 3);
    assert.equal(exact.capped, false);
});

// ---- prompt input ---------------------------------------------------------

test('buildMissedCardInput: carries the question id and system, one question only', async () => {
    const { buildMissedCardInput } = await load();
    const text = buildMissedCardInput({
        questionId: 'q-42',
        system: 'Cardiology',
        contextText: 'A 60-year-old with chest pain.',
        correctLabel: 'B. Nitroglycerin',
        chosenLabel: 'A. Aspirin',
        explanation: 'Nitroglycerin relieves ischemic pain.',
    });

    assert.ok(text.includes('q-42'));
    assert.ok(text.includes('Cardiology'));
    assert.ok(text.includes('B. Nitroglycerin'));
    assert.ok(text.includes('A. Aspirin'));
    assert.ok(text.includes('Nitroglycerin relieves ischemic pain.'));
    assert.equal(text.match(/Question ID:/g).length, 1, 'exactly one question is described');
});

test('buildMissedCardInput: bounds the context at 12000 and the explanation at 4000', async () => {
    const { buildMissedCardInput } = await load();
    const text = buildMissedCardInput({
        questionId: 'q-1',
        contextText: 'c'.repeat(20000),
        explanation: 'e'.repeat(9000),
    });

    const contextPart = text.split('Question context:\n')[1].split('\n\nProvided explanation:')[0];
    const explanationPart = text.split('Provided explanation:\n')[1];
    assert.ok(contextPart.length <= 12000, `context was ${contextPart.length}`);
    assert.ok(contextPart.endsWith('\u2026'));
    assert.ok(explanationPart.length <= 4000, `explanation was ${explanationPart.length}`);
    assert.ok(explanationPart.endsWith('\u2026'));
});

test('buildMissedCardInput: empty input yields an empty string', async () => {
    const { buildMissedCardInput } = await load();
    assert.equal(buildMissedCardInput(), '');
    assert.equal(buildMissedCardInput({}), '');
});

// ---- HTML safety ----------------------------------------------------------

test('sanitizeCardHtml: keeps b, i, br, ul, li and strips every attribute', async () => {
    const { sanitizeCardHtml } = await load();
    assert.equal(
        sanitizeCardHtml('<b onclick="evil()">Bold</b> <i style="x">It</i>'),
        '<b>Bold</b> <i>It</i>'
    );
    assert.equal(sanitizeCardHtml('<ul class="x"><li data-id="1">one</li></ul>'), '<ul><li>one</li></ul>');
    assert.equal(sanitizeCardHtml('a<br/>b<br>c'), 'a<br>b<br>c');
});

test('sanitizeCardHtml: drops a disallowed tag but keeps its text', async () => {
    const { sanitizeCardHtml } = await load();
    assert.equal(sanitizeCardHtml('<div>Hello <span>there</span></div>'), 'Hello there');
    assert.equal(sanitizeCardHtml('<script>alert(1)</script>'), 'alert(1)');
    assert.equal(sanitizeCardHtml('<a href="https://x.test">link</a>'), 'link');
});

test('sanitizeCardHtml: escapes stray angle brackets', async () => {
    const { sanitizeCardHtml } = await load();
    assert.equal(sanitizeCardHtml('a < b > c'), 'a &lt; b &gt; c');
    assert.equal(sanitizeCardHtml('unclosed <b'), 'unclosed &lt;b');
    assert.equal(sanitizeCardHtml(null), '');
});

// ---- response parsing -----------------------------------------------------

test('parseMissedCardResponse: accepts a plain JSON object', async () => {
    const { parseMissedCardResponse } = await load();
    const result = parseMissedCardResponse('{"front":"What is the mechanism?","back":"<b>Vasodilation</b>"}');
    assert.deepEqual(result, {
        ok: true,
        front: 'What is the mechanism?',
        back: '<b>Vasodilation</b>',
        error: '',
    });
});

test('parseMissedCardResponse: strips code fences and surrounding prose', async () => {
    const { parseMissedCardResponse } = await load();
    const fenced = parseMissedCardResponse('```json\n{"front":"F","back":"B"}\n```');
    assert.equal(fenced.ok, true);
    assert.equal(fenced.front, 'F');
    assert.equal(fenced.back, 'B');

    const prose = parseMissedCardResponse('Here is the card: {"front":"F","back":"B"} done.');
    assert.equal(prose.ok, true);
});

test('parseMissedCardResponse: rejects malformed input without throwing', async () => {
    const { parseMissedCardResponse } = await load();
    for (const raw of [null, undefined, 42, {}, '', 'not json', '{broken', '[1,2,3]']) {
        const result = parseMissedCardResponse(raw);
        assert.equal(result.ok, false, String(raw));
        assert.equal(result.front, '');
        assert.equal(result.back, '');
        assert.equal(typeof result.error, 'string');
        assert.ok(result.error.length > 0);
    }

    assert.equal(parseMissedCardResponse('{"front":"F"}').ok, false);
    assert.equal(parseMissedCardResponse('{"front":1,"back":"B"}').ok, false);
    assert.equal(parseMissedCardResponse('{"front":"  ","back":"B"}').ok, false);
    assert.equal(parseMissedCardResponse('{"front":"<script></script>","back":"B"}').ok, false);
});

test('parseMissedCardResponse: caps an overlong front and back with an ellipsis', async () => {
    const { parseMissedCardResponse, MISSED_CARD_LIMITS } = await load();
    const result = parseMissedCardResponse(JSON.stringify({
        front: 'f'.repeat(1000),
        back: 'b'.repeat(2000),
    }));

    assert.equal(result.ok, true);
    assert.equal(result.front.length, MISSED_CARD_LIMITS.frontMax);
    assert.equal(result.back.length, MISSED_CARD_LIMITS.backMax);
    assert.ok(result.front.endsWith('\u2026'));
    assert.ok(result.back.endsWith('\u2026'));
});

test('parseMissedCardResponse: sanitizes unsafe HTML in both sides', async () => {
    const { parseMissedCardResponse } = await load();
    const result = parseMissedCardResponse(JSON.stringify({
        front: '<script>alert(1)</script><b onclick="x">Hi</b>',
        back: '<div>Keep</div><img src=x onerror="y">',
    }));

    assert.equal(result.ok, true);
    assert.equal(result.front, 'alert(1)<b>Hi</b>');
    assert.equal(result.back, 'Keep');
    assert.doesNotMatch(result.front, /<script|onclick/i);
    assert.doesNotMatch(result.back, /<img|onerror/i);
});

// ---- metadata -------------------------------------------------------------

test('cardMetadata: full shape, tags and fields', async () => {
    const { cardMetadata } = await load();
    const before = Date.now();
    const meta = cardMetadata({
        question: { id: 'q-7' },
        bankKey: 'bank-a',
        sessionId: 'session-1',
        deckId: 'deck-1',
        system: 'Cardiology',
        topic: 'Heart failure',
        discipline: 'Medicine',
        promptHash: 'abcd1234',
    });
    const after = Date.now();

    assert.equal(meta.questionId, 'q-7');
    assert.equal(meta.bankKey, 'bank-a');
    assert.equal(meta.sessionId, 'session-1');
    assert.equal(meta.deckId, 'deck-1');
    assert.equal(meta.system, 'Cardiology');
    assert.equal(meta.topic, 'Heart failure');
    assert.equal(meta.discipline, 'Medicine');
    assert.equal(meta.sourceType, 'qbank');
    assert.equal(meta.aiGenerated, true);
    assert.equal(meta.aiPromptHash, 'abcd1234');
    assert.ok(meta.createdAt >= before && meta.createdAt <= after);

    const date = new Date(meta.createdAt).toISOString().slice(0, 10);
    assert.deepEqual(meta.tags, ['AI', 'Missed', 'Cardiology', `Session ${date}`]);
});

test('cardMetadata: ids are unique and never contain an underscore', async () => {
    const { cardMetadata } = await load();
    const first = cardMetadata({ question: 'q-1' });
    const second = cardMetadata({ question: 'q-1' });
    assert.notEqual(first.id, second.id);
    for (const id of [first.id, second.id]) {
        assert.ok(id.length > 0);
        assert.doesNotMatch(id, /_/);
        assert.match(id, /^[0-9a-z]+$/);
    }
});

test('cardMetadata: tags are filtered, unique and at most four', async () => {
    const { cardMetadata } = await load();
    const empty = cardMetadata({ question: 'q-1' });
    assert.deepEqual(empty.tags.slice(0, 2), ['AI', 'Missed']);
    assert.ok(empty.tags.length <= 4);
    assert.ok(empty.tags.every((tag) => tag.length > 0));

    const duplicate = cardMetadata({ question: 'q-1', system: 'AI' });
    assert.deepEqual(duplicate.tags.slice(0, 3), ['AI', 'Missed', `Session ${new Date(duplicate.createdAt).toISOString().slice(0, 10)}`]);

    const topicFallback = cardMetadata({ question: 'q-1', system: '', topic: 'Renal' });
    assert.ok(topicFallback.tags.includes('Renal'));
});

test('cardMetadata: tolerates missing input', async () => {
    const { cardMetadata } = await load();
    const meta = cardMetadata();
    assert.equal(meta.questionId, '');
    assert.equal(meta.deckId, '');
    assert.equal(meta.aiPromptHash, '');
    assert.ok(Array.isArray(meta.tags));
    assert.doesNotMatch(meta.id, /_/);
});
