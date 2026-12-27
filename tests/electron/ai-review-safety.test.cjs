// ai-review-safety.test.cjs - independent-review safety is a builder contract.
//
// Regression: correct-answer fields were stripped only by the qbank caller.
// Any caller that forgot to pre-strip leaked the answer key into the model
// context. The builder must strip answer-key fields internally when review
// mode is requested.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('node:url');

const CONTEXT_MODULE = path.join(process.cwd(), 'public', 'assets', 'ai-context.js');
const QBANK = path.join(process.cwd(), 'public', 'assets', 'qbank.js');
let loaded = null;
function load() {
    if (!loaded) loaded = import(pathToFileURL(CONTEXT_MODULE).href);
    return loaded;
}

function rawQuestion(overrides = {}) {
    return {
        questionId: 'q-review-1',
        questionText: '<p>Adult with chest pain and diaphoresis.</p>',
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
        labData: '<p>Troponin 0.2</p>',
        tableSummary: 'Vitals stable.',
        topic: 'Cardiology',
        system: 'Cardiovascular',
        discipline: 'Pharmacology',
        imageUrls: ['https://example.invalid/figure.png'],
        attemptHistory: { attempts: 2, lastAnswer: 'A', isCorrect: false },
        ...overrides,
    };
}

const LEAK_MARKERS = [
    'Nitroglycerin relieves ischemic pain', // explanation body
    '## Correct answer',                     // correct-answer section
    '(correct)',                             // correct-choice marker
    '## Your answer',                        // user answer/result section
    'Result: Incorrect',
    'Result: Correct',
];

test('review mode strips answer-key fields even when caller did not pre-strip', async () => {
    const { buildAiContext } = await load();
    // Caller passes the FULL raw question (no pre-stripping) but requests review mode.
    const result = buildAiContext(rawQuestion(), { independentReview: true });

    for (const marker of LEAK_MARKERS) {
        assert.equal(result.text.includes(marker), false, `review payload leaked: ${marker}\n${result.text}`);
    }
    // User answer/result must not leak either.
    assert.equal(result.text.includes('Your answer'), false, `review payload leaked user-answer section\n${result.text}`);
    assert.equal(result.text.includes('Result: Incorrect'), false, `review payload leaked result\n${result.text}`);
    assert.equal(result.text.includes('Result: Correct'), false, `review payload leaked result\n${result.text}`);

    // Safe content still present (choices shown, but without correctness marker).
    assert.match(result.text, /chest pain/);
    assert.match(result.text, /A\.\s*Aspirin/);
    assert.match(result.text, /B\.\s*Nitroglycerin/);
    assert.match(result.text, /Cardiology/);
    assert.equal(result.included.correctAnswer, false);
    assert.equal(result.included.userAnswer, false);
    assert.equal(result.included.explanation, false);
    assert.equal(result.included.stem, true);
    assert.equal(result.included.choices, true);
});

test('non-review payload is unchanged and still includes answer-key material', async () => {
    const { buildAiContext } = await load();
    const result = buildAiContext(rawQuestion());

    assert.match(result.text, /## Correct answer/);
    assert.match(result.text, /Nitroglycerin relieves ischemic pain/);
    assert.match(result.text, /\(correct\)/); // choice marker
    assert.match(result.text, /## Your answer/);
    assert.equal(result.included.correctAnswer, true);
    assert.equal(result.included.explanation, true);
    assert.equal(result.included.userAnswer, true);
});

test('review mode overrides a stale markCorrectChoice true option', async () => {
    const { buildAiContext } = await load();
    const result = buildAiContext(rawQuestion(), { independentReview: true, markCorrectChoice: true });

    assert.equal(result.text.includes('(correct)'), false, result.text);
    assert.equal(result.text.includes('## Correct answer'), false, result.text);
    assert.equal(result.included.correctAnswer, false);
});

test('buildContextPreview honors independentReview contract', async () => {
    const { buildContextPreview } = await load();
    const preview = buildContextPreview(rawQuestion(), { independentReview: true });
    const joined = preview.sections.map(s => s.text).join('\n');

    assert.equal(joined.includes('Nitroglycerin relieves ischemic pain'), false, joined);
    assert.equal(joined.includes('## Correct answer'), false, joined);
    assert.equal(joined.includes('(correct)'), false, joined);
    assert.equal(joined.includes('## Your answer'), false, joined);
    assert.equal(joined.includes('Result: Incorrect'), false, joined);

    // Sanitized sections have no body, so preview omits them entirely.
    const keys = preview.sections.map(s => s.key);
    assert.equal(keys.includes('correctAnswer'), false, keys.join(','));
    assert.equal(keys.includes('explanation'), false, keys.join(','));
    assert.equal(keys.includes('userAnswer'), false, keys.join(','));
    assert.equal(keys.includes('stem'), true, keys.join(','));
    assert.equal(keys.includes('choices'), true, keys.join(','));
});

test('qbank turn builder accepts independentReview and routes it to buildAiContext', () => {
    const src = fs.readFileSync(QBANK, 'utf8');
    // Contract: turn builder takes independentReview explicitly.
    assert.match(src, /function buildQbankTurn\(\{[\s\S]*?independentReview\s*=\s*!1[\s\S]*?\}\)/);
    // Contract: turn builder passes review mode to the context builder (no caller pre-strip needed).
    assert.match(src, /buildAiContext\(context,\s*\{\s*independentReview:\s*independentReview\s*===\s*!0\s*\}\)/);
    // Direct caller passes review mode through the contract.
    assert.match(src, /buildQbankTurn\(\{[\s\S]*?independentReview:\s*geminiClient\.getSettings\(\)\.independentReview\s*===\s*!0/);
});
