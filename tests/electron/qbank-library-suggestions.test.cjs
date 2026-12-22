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
const { pathToFileURL } = require('url');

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

  assert.match(effect, /for \(const query of localQueries\)/);
  assert.match(effect, /await ft\.search\(libraryDbId, query, 10\)/);
  assert.match(effect, /mergeSuggestionHits\(results\)/);
  assert.match(effect, /sources: \[ "search" \]/);
  assert.match(effect, /matchedTerms: suggestionQuery\.terms\.filter\(term => haystack\.includes\(String\(term\)\.toLowerCase\(\)\)\)/);
  assert.match(effect, /const shaped = shapeLibraryCandidates\(\{ local: local \}, \{ limit: LIBRARY_SUGGESTION_LIMIT \}\)/);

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

  assert.match(effect, /suggestionStateFor\(\{/);
  assert.match(effect, /libraryKey: libraryKey/);
  assert.match(effect, /hitCount: merged\.length/);
  assert.match(effect, /error: error instanceof Error \? error\.message : String\(error\)/);
  assert.match(effect, /at\.info\("Library suggestion search", \{/);
  assert.match(effect, /hitCount: rows\.length/);
  assert.match(effect, /if \(mergeSuggestionHits\(results\)\.length >= LIBRARY_SUGGESTION_LIMIT\) break;/);
  assert.match(render, /suggestionState\.message/);
  assert.match(render, /suggestionState\.detail/);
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

// ---- pure suggestion helpers ----------------------------------------------

const helper = (src, start, end, name) => {
  const source = sliceBetween(src, start, end);
  return new Function(`${source}; return ${name};`)();
};

test('library source priority: citation, then AI map, then reference mapping', () => {
  const chooseSuggestionLibrary = helper(
    readQbank(),
    'function chooseSuggestionLibrary(',
    'function mergeSuggestionHits(',
    'chooseSuggestionLibrary'
  );

  // A citation is the exact library its doc id belongs to, so it is an
  // override; among the fallbacks the AI map wins over the reference map.
  assert.deepEqual(chooseSuggestionLibrary({ citationKey: 'c', aiKey: 'a', referenceKey: 'r' }), {
    libraryKey: 'c',
    source: 'citation',
  });
  assert.deepEqual(chooseSuggestionLibrary({ aiKey: 'a', referenceKey: 'r' }), {
    libraryKey: 'a',
    source: 'ai-map',
  });
  assert.deepEqual(chooseSuggestionLibrary({ referenceKey: 'r' }), { libraryKey: 'r', source: 'reference' });
  assert.deepEqual(chooseSuggestionLibrary({}), { libraryKey: '', source: '' });
  assert.deepEqual(chooseSuggestionLibrary(), { libraryKey: '', source: '' });
  assert.deepEqual(chooseSuggestionLibrary({ citationKey: 7, aiKey: '  ', referenceKey: null }), {
    libraryKey: '7',
    source: 'citation',
  });
});

test('the library window resolves the AI map before the reference mapping', () => {
  const modal = modalSource(readQbank());

  const ai = modal.indexOf('await openBankAiLibrary(progressKey)');
  const reference = modal.indexOf('await resolveReferenceLibrary(bankPath)');
  assert.notEqual(ai, -1, 'the AI map is consulted');
  assert.notEqual(reference, -1, 'the reference mapping is the fallback');
  assert.ok(ai < reference, 'the AI map comes first');
  assert.match(modal, /at\.info\("Suggestion library resolved", \{/);
  assert.match(modal, /source: choice\.source \|\| "none"/);
  assert.doesNotMatch(modal, /resolveDbId|bankDbId/, 'the bank itself is never a library candidate');
});

test('the in-session library windows receive the bank progress key', () => {
  const src = readQbank();

  assert.equal(
    (src.match(/progressKey: progressKey,\n            suggestionContext:/g) || []).length,
    2,
    'both suggestion windows pass the key the AI map is stored under'
  );
});

test('multi-query hits are merged and deduped by doc id', () => {
  const mergeSuggestionHits = helper(
    readQbank(),
    'function mergeSuggestionHits(',
    'function suggestionStateFor(',
    'mergeSuggestionHits'
  );

  const merged = mergeSuggestionHits([
    [
      { id: 10, title: 'Ten', snippet: 'first' },
      { id: 11, title: 'Eleven' },
      { id: null, title: 'No id' },
    ],
    [{ docId: '10', title: 'Ten again' }, { id: 12, title: 'Twelve' }],
    'bad',
    null,
  ]);

  assert.deepEqual(
    merged.map((row) => [row.docId, row.title]),
    [
      ['10', 'Ten'],
      ['11', 'Eleven'],
      ['12', 'Twelve'],
    ]
  );
  assert.equal(merged[0].snippet, 'first', 'the first query keeps the row');
  assert.deepEqual(mergeSuggestionHits(null), []);
  assert.deepEqual(mergeSuggestionHits([[{ title: 'no id' }]]), []);
});

test('every suggestion outcome has its own message', () => {
  const suggestionStateFor = helper(
    readQbank(),
    'function suggestionStateFor(',
    'function ArticleReaderModal(',
    'suggestionStateFor'
  );

  const noLibrary = suggestionStateFor({ localQueries: ['heart'] });
  assert.equal(noLibrary.status, 'no-library');
  assert.equal(noLibrary.message, 'Choose a library to see related articles');
  assert.match(noLibrary.detail, /Preferences/, 'the hint says where to choose one');

  const noQuery = suggestionStateFor({ libraryKey: 'lib', localQueries: [], emptyReason: 'no terms' });
  assert.equal(noQuery.status, 'no-query');
  assert.equal(noQuery.message, 'Not enough question text to search');

  const error = suggestionStateFor({ libraryKey: 'lib', localQueries: ['heart'], error: 'boom' });
  assert.equal(error.status, 'error');
  assert.equal(error.message, 'Could not search the library');
  assert.equal(error.detail, 'boom');

  const loading = suggestionStateFor({ libraryKey: 'lib', localQueries: ['heart'], loading: true });
  assert.equal(loading.status, 'loading');

  const empty = suggestionStateFor({ libraryKey: 'lib', localQueries: ['heart'], hitCount: 0 });
  assert.equal(empty.status, 'empty');
  assert.equal(empty.message, 'No related articles found');

  const ready = suggestionStateFor({ libraryKey: 'lib', localQueries: ['heart'], hitCount: 3 });
  assert.equal(ready.status, 'ready');
  assert.equal(ready.message, '');

  // The generic empty line never stands in for another cause.
  for (const state of [noLibrary, noQuery, error, loading]) {
    assert.notEqual(state.message, 'No related articles found');
  }
  assert.equal(
    suggestionStateFor({ libraryKey: 'lib', localQueries: ['heart'], error: 'x', loading: true }).status,
    'error',
    'an error wins over loading'
  );
});

test('the doc-id guard refuses an id outside the result set or a changed library', async () => {
  const { createAllowedDocIdGuard } = await import(
    pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'ai-library-suggest.js')).href
  );
  const guard = createAllowedDocIdGuard([{ docId: '10' }, { docId: '11' }], 'lib-a');

  assert.equal(guard.isAllowed('10', 'lib-a'), true);
  assert.equal(guard.isAllowed('12', 'lib-a'), false, 'an id outside the merged list is refused');
  assert.equal(guard.isAllowed('10', 'lib-b'), false, 'a hit from another library is refused');
  assert.equal(guard.isAllowed('10', ''), false, 'no current library key allows nothing');
});
