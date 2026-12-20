const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const A = (...p) => path.join(process.cwd(), 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

const gemini = read(A('geminiService.js'));
const qbank = read(A('qbank.js'));
const constants = read(A('constants.js'));
const ui = read(A('ui-components.js'));

// Removed 2026-10-18: the AI quiz generator was unreachable - the home screen
// took an onOpenAIQuestions handler and never called it, and the card that would
// have rendered it had zero references. AI chat, AI walkthroughs and AI flashcards
// are unrelated and must survive this cleanup.
test('AI quiz generator is gone from the Gemini service', () => {
  for (const name of [
    'generateQuestions',
    'callModelForQuestions',
    'parseQuestionsResponse',
    'SUBJECTS_BY_EXAM',
    'SUBJECTS_TOPICS',
    'filterSubjectsForExam',
    'EXAM_LABELS',
    'IsPlabOrUkmlaExam',
  ]) {
    assert.ok(!gemini.includes(name), `geminiService.js must not contain ${name}`);
  }
  assert.match(gemini, /export \{ geminiClient \};/, 'geminiClient must remain the only export');
});

test('AI quiz generator is gone from the qbank session layer', () => {
  for (const name of [
    'aiQuestions',
    'aiQuiz',
    'onOpenAIQuestions',
    'aiSavedAnswers',
    'onAIAnswerChange',
    'AI_QUESTIONS_SESSIONS',
    'qbankMetadataCache',
    'QbankMetadataCache',
    'toQuizQuestions',
  ]) {
    assert.ok(!qbank.includes(name), `qbank.js must not contain ${name}`);
  }
});

test('AI quiz generator storage key is gone from constants and backups', () => {
  assert.ok(!constants.includes('AI_QUESTIONS_SESSIONS'), 'constants.js must not define the key');
  assert.ok(!ui.includes('aiQuestionsSessions'), 'backup export/import must not carry AI sessions');
  assert.ok(!ui.includes('getAIQuestionsSessions'), 'the backup getter must be gone');
});

// The exact crash this guards. Removing the four props left calls that passed the
// now-unbound locals straight into the questions/answers state setters. Those
// identifiers fell through to window named-element globals, so J(<DOM node>) set
// the question list to a non-array and every session died with
// "Y.map is not a function" on first render.
//
// Full scope analysis is not practical on minified source, so this pins the
// dangerous shapes directly: no setter may be called with one of those locals,
// and the component must not destructure the removed props in the first place.
test('no state setter is fed a removed AI prop identifier', () => {
  const start = qbank.indexOf('function UWorldSessionScreen(');
  assert.ok(start > 0, 'UWorldSessionScreen must exist');
  const next = qbank.slice(start + 10).search(/\n(?:function|const) [A-Za-z_$]/);
  const body = qbank.slice(start, start + 10 + next);

  for (const setter of [
    'setQuestions',
    'setAnswersByQuestionId',
    'setLoadedQuestionCount',
    'setSelectedAnswerByIndex',
    'setAnsweredByIndex',
  ]) {
    for (const name of ['y', 'v', 'j', 'N']) {
      const re = new RegExp(`\\b${setter}\\(\\s*${name}\\b`, 'g');
      assert.equal(
        (body.match(re) || []).length, 0,
        `${setter}(${name}...) must not appear in UWorldSessionScreen`
      );
    }
  }

  const sig = body.slice(0, body.indexOf(') {'));
  for (const gone of ['aiQuestions', 'aiAnswers', 'aiSavedAnswers', 'onAIAnswerChange']) {
    assert.ok(!sig.includes(gone), `UWorldSessionScreen must not destructure ${gone}`);
  }
  assert.ok(!/\bisAI:/.test(body), 'the vestigial isAI prop must not be passed');
});

// The keepers. If any of these disappear the cleanup went too far.
test('AI chat, walkthroughs and flashcards survive the cleanup', () => {
  for (const name of [
    'generateChatResponse',
    'callModelChat',
    'generateWalkthrough',
    'generateFlashcard',
    'parseFlashcardResponse',
    'testApiKey',
  ]) {
    assert.ok(gemini.includes(name), `geminiService.js must keep ${name}`);
  }
  assert.ok(gemini.includes('GEMINI_MODEL_CHAIN'), 'shared model fallback must survive');
  for (const label of ['Ask AI', 'AI Assistant', 'AI Clinical Reasoning Walkthrough']) {
    assert.ok(qbank.includes(label), `qbank.js must keep the "${label}" surface`);
  }
  assert.ok(ui.includes('getAiBackupExtras'), 'the non-secret AI stores must stay in the backup export');
  assert.ok(!ui.includes('getAIWalkthroughs'), 'the dead walkthrough backup must not come back');
});
