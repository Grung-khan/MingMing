// qbank-library-suggestions.test.cjs - source-level wiring tests for the
// in-session Library window's "Suggested for this question" section.
//
// The pure query/shaping/guard logic is covered behaviourally in
// ai-library-suggest.test.cjs. Here we guard the qbank.js wiring: the query
// context comes from the open question and never the marked answer, hits are
// shaped from the existing library search, the guard gates every suggestion
// open, and an empty search never blocks TOC browsing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const count = (src, pattern) => (src.match(pattern) || []).length;

const modalSource = (src) =>
  sliceBetween(src, 'function ArticleReaderModal(', 'function LargestRemainderPercents(');
const contextSource = (src) =>
  sliceBetween(src, 'function librarySuggestionContext(', 'function ArticleReaderModal(');
const suggestionEffect = (modal) =>
  sliceBetween(modal, '// Suggestions are best-effort', 'const contentRef = i.useRef(null)');
const suggestionRender = (modal) =>
  sliceBetween(modal, 'className: "library-suggestions', 'className: "flex flex-1 overflow-hidden relative"');
const openSuggestion = (modal) =>
  sliceBetween(modal, 'handleOpenSuggestion = i.useCallback', 'windowBgColor =');

test('the suggestion context carries the question, and answer material only after submit', () => {
  const context = contextSource(readQbank());
  const factory = new Function(`${context}; return librarySuggestionContext;`);
  const librarySuggestionContext = factory();

  const pre = librarySuggestionContext(
    {
      topic: 'cardiology',
      system: 'cardiovascular',
      discipline: 'internal medicine',
      question_text: 'A patient with chest pain',
      correct_answer: 'Aortic dissection',
      explanation: 'Intimal flap on imaging.'
    },
    false,
    [{ is_correct: true, answer_text: 'Aortic dissection' }]
  );

  assert.deepEqual(pre, {
    topic: 'cardiology',
    system: 'cardiovascular',
    discipline: 'internal medicine',
    questionText: 'A patient with chest pain',
    submitted: false
  });
  assert.equal('correctAnswerText' in pre, false);
  assert.equal('explanation' in pre, false);

  const post = librarySuggestionContext(
    {
      topic: 'cardiology',
      question_text: 'A patient with chest pain',
      correct_answer: 'Aortic dissection',
      explanation: 'Intimal flap on imaging.'
    },
    true,
    [{ is_correct: true, answer_text: 'Aortic dissection' }]
  );

  assert.equal(post.submitted, true);
  assert.equal(post.correctAnswerText, 'Aortic dissection');
  assert.equal(post.explanation, 'Intimal flap on imaging.');

  // The marked answer is never part of the context, before or after submit.
  assert.doesNotMatch(context, /selectedAnswer|selected_answer|chosenAnswer/);
});

test('both in-session library windows pass the suggestion context', () => {
  const src = readQbank();

  assert.equal(
    count(src, /suggestionContext: librarySuggestionContext\(currentQuestion, isAnswered \|\| submittedInExam\[currentQuestionIndex\], currentAnswerOptions\)/g),
    2,
    'one per in-session library window'
  );
});

test('hits are shaped and rendered in the Suggested section', () => {
  const modal = modalSource(readQbank());
  const effect = suggestionEffect(modal);
  const render = suggestionRender(modal);

  assert.match(effect, /await ft\.search\(libraryDbId, suggestionQuery\.localQuery, 10\)/);
  assert.match(effect, /sources: \[ "search" \]/);
  assert.match(effect, /matchedTerms: suggestionQuery\.terms\.filter\(term => haystack\.includes\(String\(term\)\.toLowerCase\(\)\)\)/);
  assert.match(effect, /const shaped = shapeLibraryCandidates\(\{ local: local \}, \{ limit: 6 \}\)/);

  assert.match(render, /children: "Suggested for this question"/);
  assert.match(render, /onClick: \(\) => handleOpenSuggestion\(item\)/);
  assert.match(render, /children: item\.title/);
  assert.match(render, /item\.why && s\.jsx\("span", \{/);
  assert.match(render, /children: item\.badge/);
});

test('the suggestion search uses the existing library path only', () => {
  const effect = suggestionEffect(modalSource(readQbank()));

  assert.match(effect, /ft\.search\(/);
  assert.doesNotMatch(effect, /db_query|db_search|dbInvoke|MATCH/);
});

test('the guard refuses any doc id outside the shaped list', () => {
  const modal = modalSource(readQbank());
  const open = openSuggestion(modal);

  assert.match(modal, /createAllowedDocIdGuard\(suggestionState\.items, suggestionLibraryKey\)/);
  assert.match(open, /const docId = String\(item\?\.docId \|\| ""\)/);
  assert.match(open, /if \(!docId \|\| !suggestionLibraryKey \|\| !suggestionGuard\.isAllowed\(docId, suggestionLibraryKey\)\) \{/);
  assert.match(open, /it\.error\("This suggested article is no longer available\."\)/);
  assert.ok(
    open.indexOf('handleOpenSearchResult(docId)') > open.indexOf('suggestionGuard.isAllowed'),
    'the open happens only after the guard'
  );
});

test('an empty or failed search is quiet and never blocks TOC browsing', () => {
  const modal = modalSource(readQbank());
  const effect = suggestionEffect(modal);
  const render = suggestionRender(modal);

  assert.match(effect, /status: shaped\.items\.length > 0 \? "ready" : "empty"/);
  assert.match(effect, /status: "error"/);
  assert.match(render, /children: "No related articles found"/);
  assert.match(modal, /tocEntries\.map/, 'the normal TOC still renders');
  assert.doesNotMatch(modal, /if \([^)]*suggestionState[^)]*\) return/);
});

test('the suggestion section stays inside the modal above the session chrome', () => {
  const modal = modalSource(readQbank());
  const render = suggestionRender(modal);

  assert.match(modal, /zIndex: Z_LAYER\.sidebar/);
  assert.match(modal, /zIndex: Z_LAYER\.sidebar \+ 1/);
  assert.match(modal, /\}\), portalTarget\) : null;/);
  assert.ok(
    modal.indexOf('library-suggestions') > modal.indexOf('w.createPortal'),
    'suggestions render inside the portaled modal'
  );
  assert.doesNotMatch(render, /zIndex|createPortal/, 'the section adds no layer of its own');
});
