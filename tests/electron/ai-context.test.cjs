// ai-context.test.cjs - behavioural tests for the bounded AI context builder.
//
// The module is pure (no DOM, no network), so it runs directly under Node.
// These tests cover the four ways context can go wrong: HTML leaking through,
// fields sent that the user turned off, the cap being exceeded, and the
// settings preview disagreeing with what would actually be sent.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-context.js');
let loaded = null;

function load() {
    if (!loaded) loaded = import(pathToFileURL(MODULE).href);
    return loaded;
}

function fullInput(overrides = {}) {
    return {
        questionId: 'q-42',
        questionText: '<p>A 45-year-old presents with <b>chest pain</b>.</p>',
        choices: [
            { label: 'A', text: 'Aspirin', isCorrect: false },
            { label: 'B', text: 'Nitroglycerin', isCorrect: true },
            { label: 'C', text: 'Heparin', isCorrect: false },
        ],
        correctAnswer: 'B',
        userAnswer: 'A',
        selectedAnswerText: 'Aspirin',
        isCorrect: false,
        explanation: '<p>Nitroglycerin relieves ischemic pain.</p>',
        labData: '<table><tr><td>Troponin</td><td>0.2</td></tr></table>',
        tableSummary: 'Vitals stable.',
        topic: 'Cardiology',
        system: 'Cardiovascular',
        discipline: 'Pharmacology',
        imageUrls: ['https://example.invalid/a.png'],
        attemptHistory: {
            attempts: 1,
            lastAnswer: 'A',
            isCorrect: false,
            timeSpentMs: 45000,
            hintUsed: true,
        },
        ...overrides,
    };
}

// ---- constants ------------------------------------------------------------

test('constants: cap, frozen defaults', async () => {
    const { MAX_CONTEXT_CHARS, CONTEXT_FIELD_DEFAULTS } = await load();
    assert.equal(MAX_CONTEXT_CHARS, 12000);
    assert.ok(Object.isFrozen(CONTEXT_FIELD_DEFAULTS));
    assert.deepEqual({ ...CONTEXT_FIELD_DEFAULTS }, {
        stem: true,
        choices: true,
        correctAnswer: true,
        userAnswer: true,
        explanation: true,
        labData: true,
        tables: true,
        images: true,
        attempts: true,
        notes: false,
    });
});

// ---- HTML stripping -------------------------------------------------------

test('stripHtmlForAi removes script and style bodies', async () => {
    const { stripHtmlForAi } = await load();
    const html = '<style>.x{color:red}</style><script>alert("x")</script><p>Hello</p>';
    assert.equal(stripHtmlForAi(html), 'Hello');
});

test('stripHtmlForAi keeps table rows and columns', async () => {
    const { stripHtmlForAi } = await load();
    const html = '<table><tr><td>A</td><td>B</td></tr><tr><td>C</td><td>D</td></tr></table>';
    const out = stripHtmlForAi(html);
    assert.match(out, /A \| B/);
    assert.match(out, /C \| D/);
    assert.equal(out.split('\n').length, 2);
});

test('stripHtmlForAi decodes common entities', async () => {
    const { stripHtmlForAi } = await load();
    const out = stripHtmlForAi('<p>Tom &amp; Jerry &lt;3 &quot;x&quot; &#39;y&#39;</p>');
    assert.equal(out, 'Tom & Jerry <3 "x" \'y\'');
});

test('stripHtmlForAi handles breaks, headings and lists', async () => {
    const { stripHtmlForAi } = await load();
    const out = stripHtmlForAi('<h2>Title</h2><ul><li>one</li><li>two</li></ul>a<br>b');
    assert.match(out, /Title/);
    assert.match(out, /- one/);
    assert.match(out, /- two/);
    assert.match(out, /a\nb/);
});

test('stripHtmlForAi collapses whitespace and keeps plain comparisons', async () => {
    const { stripHtmlForAi } = await load();
    assert.equal(stripHtmlForAi('a&nbsp;&nbsp; b   c'), 'a b c');
    assert.equal(stripHtmlForAi('pH < 7.4 and > 7.0'), 'pH < 7.4 and > 7.0');
    assert.equal(stripHtmlForAi(null), '');
});

// ---- section order --------------------------------------------------------

test('buildAiContext renders sections in the documented order', async () => {
    const { buildAiContext } = await load();
    const { text } = buildAiContext(fullInput());
    const labels = [
        'Question metadata',
        'Question stem',
        'Answer choices',
        'Correct answer',
        'Your answer',
        'Laboratory data',
        'Table summary',
        'Official explanation',
        'Attempt history',
    ];
    let previous = -1;
    for (const label of labels) {
        const index = text.indexOf(label);
        assert.ok(index > previous, `${label} missing or out of order`);
        previous = index;
    }
    assert.match(text, /## Answer choices\nA\. Aspirin\nB\. Nitroglycerin \(correct\)/);
    assert.match(text, /## Correct answer\nB/);
    assert.match(text, /## Your answer\nA\. Aspirin \(incorrect\)/);
    assert.match(text, /Topic: Cardiology/);
    assert.match(text, /Troponin \| 0\.2/);
});

test('buildAiContext carries ids and image info without binary data', async () => {
    const { buildAiContext } = await load();
    const result = buildAiContext(fullInput());
    assert.equal(result.questionId, 'q-42');
    assert.equal(result.hasImage, true);
    assert.deepEqual(result.imageUrls, ['https://example.invalid/a.png']);
    assert.equal(result.charCount, result.text.length);
});

// ---- options --------------------------------------------------------------

test('options disable fields and mark them omitted', async () => {
    const { buildAiContext } = await load();
    const result = buildAiContext(fullInput(), {
        explanation: false,
        labData: false,
        images: false,
        attempts: false,
    });
    for (const key of ['explanation', 'labData', 'images', 'attempts']) {
        assert.equal(result.included[key], false, `${key} should be excluded`);
        assert.ok(result.omitted.includes(key), `${key} should be omitted`);
    }
    assert.ok(!result.text.includes('Official explanation'));
    assert.ok(!result.text.includes('Laboratory data'));
    assert.ok(!result.text.includes('Attempt history'));
    assert.equal(result.hasImage, false);
    assert.deepEqual(result.imageUrls, []);
    // Off by default.
    assert.equal(result.included.notes, false);
});

test('notes are only rendered when enabled and supplied', async () => {
    const { buildAiContext } = await load();
    const off = buildAiContext(fullInput({ notes: 'Remember the dose.' }));
    assert.ok(!off.text.includes('Remember the dose.'));

    const on = buildAiContext(fullInput({ notes: 'Remember the dose.' }), { notes: true });
    assert.equal(on.included.notes, true);
    assert.match(on.text, /## Notes\nRemember the dose\./);
});

// ---- budget ---------------------------------------------------------------

test('budget drops optional sections before protected ones', async () => {
    const { buildAiContext, MAX_CONTEXT_CHARS } = await load();
    const huge = 'x'.repeat(MAX_CONTEXT_CHARS + 500);
    const result = buildAiContext(fullInput({ explanation: huge, labData: 'Normal labs.' }));

    assert.ok(result.text.length <= MAX_CONTEXT_CHARS);
    assert.equal(result.truncated, true);
    assert.ok(result.omitted.includes('explanation'));
    assert.ok(result.text.includes('Question stem'));
    assert.ok(result.text.includes('Answer choices'));
    assert.ok(!result.text.includes('Official explanation'));
    // Lower priority than the dropped explanation, so it still fits.
    assert.ok(result.text.includes('Normal labs.'));
});

test('budget keeps higher priority sections when a lower one is huge', async () => {
    const { buildAiContext, MAX_CONTEXT_CHARS } = await load();
    const result = buildAiContext(fullInput({
        explanation: 'Short explanation.',
        labData: 'y'.repeat(MAX_CONTEXT_CHARS),
    }));
    assert.ok(result.text.length <= MAX_CONTEXT_CHARS);
    assert.ok(result.omitted.includes('labData'));
    assert.ok(result.text.includes('Short explanation.'));
});

test('a stem larger than the cap is shortened, never over the cap', async () => {
    const { buildAiContext, MAX_CONTEXT_CHARS } = await load();
    const result = buildAiContext(fullInput({
        questionText: 'z'.repeat(MAX_CONTEXT_CHARS + 100),
    }));
    assert.ok(result.text.length <= MAX_CONTEXT_CHARS);
    assert.equal(result.truncated, true);
    assert.ok(result.text.includes('Question stem'));
    // Choices are protected too; a heading survives for each.
    assert.ok(result.text.includes('Answer choices'));
});

// ---- attempt history ------------------------------------------------------

test('summarizeAttemptHistory handles the empty cases', async () => {
    const { summarizeAttemptHistory } = await load();
    assert.equal(summarizeAttemptHistory(undefined), '');
    assert.equal(summarizeAttemptHistory(null), '');
    assert.equal(summarizeAttemptHistory({}), '');
    assert.equal(summarizeAttemptHistory([]), '');
});

test('summarizeAttemptHistory formats count, last answer, time and hint', async () => {
    const { summarizeAttemptHistory } = await load();
    assert.equal(
        summarizeAttemptHistory({
            attempts: 2,
            lastAnswer: 'B',
            isCorrect: false,
            timeMs: 200000,
            hintUsed: true,
        }),
        'Attempts: 2; last answer: B (wrong); time: 3m 20s; hint used.',
    );
    assert.equal(
        summarizeAttemptHistory([
            { label: 'A', isCorrect: false },
            { label: 'C', isCorrect: true, timeSpentMs: 65000 },
        ]),
        'Attempts: 2; last answer: C (correct); time: 1m 5s.',
    );
    assert.equal(
        summarizeAttemptHistory({ attempts: 1, seconds: 45 }),
        'Attempts: 1; time: 45s.',
    );
});

// ---- independent review ---------------------------------------------------

test('default marks the correct choice and includes the correct answer', async () => {
    const { buildAiContext } = await load();
    const result = buildAiContext(fullInput());
    assert.match(result.text, /B\. Nitroglycerin \(correct\)/);
    assert.match(result.text, /## Correct answer\nB/);
    assert.equal(result.included.correctAnswer, true);
});

test('markCorrectChoice:false hides the marker and the correct answer', async () => {
    const { buildAiContext } = await load();
    const result = buildAiContext(fullInput(), { markCorrectChoice: false });

    assert.ok(!result.text.includes('(correct)'));
    assert.doesNotMatch(result.text, /Nitroglycerin \(correct\)/);
    assert.ok(!result.text.includes('## Correct answer'));
    assert.ok(!result.text.includes('Correct answer'));
    // The choices themselves are still there.
    assert.match(result.text, /A\. Aspirin/);
    assert.match(result.text, /B\. Nitroglycerin/);
    assert.match(result.text, /C\. Heparin/);

    assert.equal(result.included.correctAnswer, false);
    assert.ok(result.omitted.includes('correctAnswer'));
});

test('markCorrectChoice:false does not report an unsupplied correct answer as omitted', async () => {
    const { buildAiContext } = await load();
    const result = buildAiContext(fullInput({ correctAnswer: undefined }), { markCorrectChoice: false });
    assert.equal(result.included.correctAnswer, false);
    assert.ok(!result.omitted.includes('correctAnswer'));
});

test('preview mirrors markCorrectChoice:false', async () => {
    const { buildAiContext, buildContextPreview } = await load();
    const options = { markCorrectChoice: false };
    const preview = buildContextPreview(fullInput(), options);
    const built = buildAiContext(fullInput(), options);

    const correctSection = preview.sections.find((section) => section.key === 'correctAnswer');
    assert.ok(correctSection);
    assert.equal(correctSection.included, false);
    assert.equal(correctSection.text, '');

    const sum = preview.sections.reduce((total, section) => total + section.chars, 0);
    assert.equal(sum, preview.totalChars);
    assert.equal(preview.totalChars, built.charCount);
    assert.equal(preview.sections.map((section) => section.text).join(''), built.text);
    assert.ok(!built.text.includes('(correct)'));
});

// ---- preview --------------------------------------------------------------

test('preview section chars sum to totalChars and match the built context', async () => {
    const { buildAiContext, buildContextPreview, MAX_CONTEXT_CHARS } = await load();

    for (const [input, options] of [
        [fullInput(), undefined],
        [fullInput(), { labData: false, images: false }],
        [fullInput({ explanation: 'e'.repeat(MAX_CONTEXT_CHARS + 200) }), undefined],
    ]) {
        const preview = buildContextPreview(input, options);
        const built = buildAiContext(input, options);
        const sum = preview.sections.reduce((total, section) => total + section.chars, 0);

        assert.equal(sum, preview.totalChars);
        assert.equal(preview.totalChars, built.charCount);
        assert.equal(preview.truncated, built.truncated);
        assert.equal(preview.sections.map((section) => section.text).join(''), built.text);
        assert.ok(preview.totalChars <= MAX_CONTEXT_CHARS);
    }
});
