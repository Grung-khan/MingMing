// qbank-ai-attempt-context.test.cjs - source anchors for the attempt history
// handed to the AI tutor chat.
//
// qbank.js imports the real vendor facade at load time, so the session screens
// cannot be instantiated in Node. These tests pin the wiring contract instead:
// each of the three session screens resolves the current question's progress
// record through the existing progress API, summarizes only its last few
// entries, adds the summary to the chat context, and leaves the answer-
// independent explanation context untouched.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

// Every occurrence of a section, from one anchor to the next.
function segments(startAnchor, endAnchor) {
    const out = [];
    let from = 0;
    for (;;) {
        const start = QBNK.indexOf(startAnchor, from);
        if (start < 0) break;
        const end = QBNK.indexOf(endAnchor, start);
        assert.ok(end > start, `"${startAnchor}" is followed by "${endAnchor}"`);
        out.push(QBNK.slice(start, end));
        from = end;
    }
    return out;
}

function attemptHelper() {
    const start = QBNK.indexOf('const ATTEMPT_HISTORY_LIMIT = 5;');
    assert.ok(start >= 0, 'the attempt helper is present');
    const end = QBNK.indexOf('// Qbank capabilities for a registered bank', start);
    assert.ok(end > start, 'the helper ends before the capability section');
    return QBNK.slice(start, end);
}

// ---- chat context only ----------------------------------------------------

test('all three chat contexts carry the attempt history', () => {
    const contexts = segments('aiContext =', 'aiExplanationContext =');
    assert.equal(contexts.length, 3, 'one chat context per session screen');
    for (const context of contexts) {
        assert.ok(context.includes('attemptHistory: attemptHistory'), 'the chat context receives it');
    }
    assert.equal(
        (QBNK.match(/attemptHistory: attemptHistory/g) || []).length,
        3,
        'exactly the three chat contexts'
    );
});

test('the answer-independent explanation contexts stay without attempt history', () => {
    const contexts = segments('aiExplanationContext =', '[prefetchEnabled');
    assert.equal(contexts.length, 3, 'one explanation context per session screen');
    for (const context of contexts) {
        assert.ok(!context.includes('attemptHistory'), 'prefetch context is answer-independent');
    }
});

test('each screen resolves the current question through the existing progress API', () => {
    const memos = QBNK.match(/attemptHistory = i\.useMemo\(\(\) => attemptHistoryForQuestion\(\{/g) || [];
    assert.equal(memos.length, 3, 'one resolved attempt summary per session screen');
    const aliases = QBNK.match(/progressKey: progressKey,\n\s+bankId: bankId,\n\s+dbId: contentDbIdForPath\(dbPath\),\n\s+platform: platform,\n\s+questionId: currentQuestion\?\.id/g) || [];
    assert.equal(aliases.length, 3, 'each screen passes the same progress aliases');
});

// ---- shape and cap --------------------------------------------------------

test('the summary carries only count, last choice, result, timing and hint', () => {
    const helper = attemptHelper();
    assert.ok(
        helper.includes('return { attempts, lastAnswer, lastCorrect, timeSpent, usedHint };'),
        'the documented shape'
    );
    assert.ok(helper.includes('record.answerHistory'), 'the record answer history is the source');
    assert.ok(helper.includes('.slice(-ATTEMPT_HISTORY_LIMIT)'), 'only the newest entries are read');
    assert.ok(helper.includes('const ATTEMPT_HISTORY_LIMIT = 5;'), 'five entries at most');
    assert.ok(helper.includes("last?.selectedAnswer"), 'the last choice is an answer key');
    assert.ok(helper.includes("last?.isCorrect"), 'the result is a boolean');
    assert.ok(helper.includes('readMergedProgressQuestions(progressAliasKeys('), 'the existing progress read path is reused');
    assert.ok(helper.includes('questions[String(questionId)]'), 'only this question is looked up');
});

test('missing or unanswered progress yields nothing instead of zeros', () => {
    const helper = attemptHistoryBody();
    assert.ok(helper.includes('questionId === void 0 || questionId === null || questionId === ""'), 'no id, no read');
    assert.ok(helper.includes('if (attempts === void 0 && lastAnswer === void 0 && lastCorrect === void 0 && timeSpent === void 0 && !usedHint) return;'), 'an empty record is omitted');
    assert.ok(helper.includes('history.length || void 0'), 'no attempt count is invented');
});

// ---- no side effects ------------------------------------------------------

test('the attempt path adds no storage key, no write and no network call', () => {
    const helper = attemptHelper();
    for (const banned of [ 'localStorage', 'sessionStorage', 'LS_KEYS', 'setItem', 'MM_', 'fetch(', 'gemini', 'invoke(' ]) {
        assert.ok(!helper.includes(banned), `the helper does not use ${banned}`);
    }
});

test('no other question text can enter the attempt summary', () => {
    const helper = attemptHelper();
    for (const banned of [ 'question_text', 'answer_text', 'explanation' ]) {
        assert.ok(!helper.includes(banned), `the helper does not read ${banned}`);
    }
});

function attemptHistoryBody() {
    const helper = attemptHelper();
    const start = helper.indexOf('const summarizeQuestionAttempts =');
    assert.ok(start >= 0);
    return helper.slice(start);
}
