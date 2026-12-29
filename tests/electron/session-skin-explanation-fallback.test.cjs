const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Regression: every bank must get usable explanations in the Study session
// skin. Per-option ([A][40%]-style) markers are still supported; generic (Choice X) /
// Choice X: markers are split too; banks with no per-option marker at all
// show the full explanation in place of the option rows.
test('study session parses option explanations from generic marker formats', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

  assert.match(src, /extractOptionExplanations = \(e, correctAnswerLabel\)/);
  assert.match(src, /const findBlockStart = marker =>/);
  assert.match(src, /const sections = \[\]/);
  assert.ok(src.includes('Choice\\s+([A-O])'), 'generic (Choice X) marker pattern present');
  assert.ok(src.includes('\\bChoice\\s+([A-O])\\s*:'), 'generic Choice X: marker pattern present');
  assert.ok(src.includes('\\bIncorrect\\s+(?:Answer|Option)\\s*\\(?([A-O])\\)?'), 'generic Incorrect Answer X marker pattern present');
  assert.ok(src.includes('\\d+%'), 'source keeps the [A][40%] marker pattern');
  assert.match(src, /extractOptionExplanations\(e\.explanation \|\| "", t\?\.find\(t => t\.isCorrect\)\?\.label\)/);
});

test('study session shows the full explanation when no option-level split is possible', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

  assert.match(src, /perOptionExplanationCount/);
  assert.match(
    src,
    /\("study" === mode \|\| isReviewMode\) && isAnswered && !perOptionExplanationCount && !!currentQuestion\?\.explanation/,
    'fallback full explanation should render after answering when no per-option sections parse'
  );
  assert.match(src, /children: "Explanation"/);
});
