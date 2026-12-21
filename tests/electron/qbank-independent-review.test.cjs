// Independent review in the question-bank session.
//
// Source anchors only: the AI context builders, the explanation prompt values,
// the AI tab UI and the tools-dropped note. The official Explanation tab is not
// touched by the feature.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const SRC = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const SENTINEL =
  'Not provided (independent review). Reason from the question, options and any supplied sources.';
const TOOLS_DROPPED_NOTE =
  'Library tools were rejected for this model; answered without them.';

function occurrences(pattern) {
  return (SRC.match(pattern) || []).length;
}

function sliceBetween(start, end) {
  const startIndex = SRC.indexOf(start);
  assert.notEqual(startIndex, -1, `expected source to include ${start}`);
  const endIndex = SRC.indexOf(end, startIndex + start.length);
  assert.notEqual(endIndex, -1, `expected source to include ${end}`);
  return SRC.slice(startIndex, endIndex);
}

test('each session screen reads independent review once and memoizes it per question', () => {
  assert.equal(
    occurrences(
      /independentReview = i\.useMemo\(\(\) => geminiClient\.getSettings\(\)\.independentReview === !0, \[ currentQuestion\?\.id, isAnswered \]\)/g
    ),
    3,
    'study, review and exam screens each read the setting'
  );
  assert.doesNotMatch(SRC, /setInterval\([^)]*independentReview/, 'the setting is not polled');
});

test('the chat context strips the official answer, the user answer and the explanation', () => {
  const block = sliceBetween(
    'aiContext = currentQuestion && isAnswered && ("study" === mode || isReviewMode)',
    'aiExplanationContext = currentQuestion'
  );

  assert.match(
    block,
    /\.\.\.\(independentReview \? \{\} : \{ isCorrect: e\.is_correct \}\)/,
    'choices lose their correct marker'
  );
  assert.match(
    block,
    /\.\.\.\(independentReview \? \{\} : \{\s*correctAnswer:[\s\S]*?userAnswer:[\s\S]*?selectedAnswerText:[\s\S]*?isCorrect:[\s\S]*?explanation: currentQuestion\.explanation\s*\}\)/,
    'the answer fields and the explanation are omitted together'
  );
  assert.match(block, /labData: currentQuestion\.labs/, 'labs are kept');
  assert.match(block, /attemptHistory: attemptHistory/, 'attempt history is kept');
});

test('every chat and explanation context builder gates the answer fields', () => {
  // Three chat contexts (one per screen) lose the choice marker.
  assert.equal(
    occurrences(/\.\.\.\(independentReview \? \{\} : \{ isCorrect:/g),
    3,
    'one unmarked-choice branch per screen'
  );
  // Three chat contexts + three explanation contexts lose correctAnswer and
  // explanation.
  assert.equal(
    occurrences(/\.\.\.\(independentReview \? \{\} : \{\s*correctAnswer:/g),
    6,
    'six answer-bearing spreads'
  );
  assert.equal(
    occurrences(/explanation: currentQuestion\.explanation\s*\n\s*\}\)/g),
    6,
    'the explanation is inside each independent-review spread'
  );
});

test('the explanation prompt gets a sentinel answer and unmarked options', () => {
  assert.ok(SRC.includes(SENTINEL), 'the sentinel is defined');
  assert.match(
    SRC,
    /\.\.\.\(independentReview \? \{ correct_answer: INDEPENDENT_REVIEW_CORRECT_ANSWER \} : \{ correct_answer: questionContext\.correctAnswer \?\? "" \}\)/,
    'the sentinel replaces the official answer under independent review'
  );
  assert.match(
    SRC,
    /!independentReview && choice\?\.isCorrect \? " \(correct\)" : ""/,
    'no option is marked correct under independent review'
  );
  assert.match(
    SRC,
    /const independentReview = geminiClient\.getSettings\(\)\.independentReview === !0;/,
    'the setting is read at request time'
  );
});

test('every AI tab mount receives the independent review state and the tab switch', () => {
  const blocks = [...SRC.matchAll(/aiTabProps = \{[\s\S]*?\n    \};/g)].map(match => match[0]);
  assert.equal(blocks.length, 3, 'three aiTabProps objects');
  for (const block of blocks) {
    assert.ok(block.includes('independentReview: independentReview'), 'passes the state');
    assert.ok(block.includes('onTabChange: setExplanationTab'), 'passes the tab switch');
    assert.ok(block.includes('toolsDropped: aiChat.toolsDropped'), 'passes the tools note');
  }
});

test('the AI tab shows the badge, the reveal button and the no-library note', () => {
  assert.match(SRC, /children: "Independent review"/, 'badge label');
  assert.ok(
    !SRC.includes('Official answer and explanation are hidden from the AI.'),
    'the duplicate one-line notice is gone'
  );
  assert.match(SRC, /children: "View provided explanation"/, 'reveal button');
  assert.match(
    SRC,
    /onClick: \(\) => onTabChange\("explanation"\)/,
    'the reveal button opens the official Explanation tab'
  );
  assert.match(
    SRC,
    /independentReview && !libraryKey && s\.jsx\("p"/,
    'the no-library note is conditional'
  );
  assert.ok(
    SRC.includes(
      'Select a library for independent review; otherwise the AI uses only its own knowledge.'
    ),
    'no-library note text'
  );
});

test('diagnostics report independent review and the official context state', () => {
  // The shared builder owns both rows; the screen hands it the real flag.
  assert.equal((SRC.match(/independentReview: independentReview,\n            library: aiLibrary,/g) || []).length, 3);
  assert.match(SRC, /buildQbankDiagnosticGroups\(/);
  assert.ok(!SRC.includes('[ "Independent review"'));
  assert.ok(!SRC.includes('[ "Official context"'));
});

test('a dropped tool set is stored and shown in the card and in chat', () => {
  assert.match(SRC, /\[toolsDropped, setToolsDropped\] = i\.useState\(!1\)/, 'chat state');
  assert.match(SRC, /l\?\.toolsDropped === !0 && setToolsDropped\(!0\)/, 'chat result');
  assert.match(SRC, /toolsDropped: toolsDropped/, 'chat state is exposed');
  assert.match(SRC, /toolsDropped: result\?\.toolsDropped === !0/, 'explanation state');
  assert.match(SRC, /explanationToolsDropped = !!aiExplanation\?\.toolsDropped/, 'card reads it');
  assert.match(SRC, /explanationToolsDropped && s\.jsx\("p"/, 'card note');
  assert.match(SRC, /toolsDropped && s\.jsx\("p"/, 'chat note');
  assert.ok(
    SRC.split(TOOLS_DROPPED_NOTE).length - 1 >= 2,
    'the note text is rendered in both places'
  );
});
