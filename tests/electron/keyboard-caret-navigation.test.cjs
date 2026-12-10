const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

const caret = read(path.join('public', 'assets', 'keyboard-caret.js'));
const qbank = read(path.join('public', 'assets', 'qbank.js'));

test('word moves always land at the start of a word', () => {
  assert.match(caret, /function nextWordCaret\(root, direction\)/,
    'word positions must be computed over the root text');
  assert.match(caret, /if \(granularity === "word"\) \{\s*const target = nextWordCaret\(originRoot, direction\);/,
    'moveGranularity must use word starts instead of Selection.modify');
  assert.match(caret, /const WORD_CHAR = \/\[\\p\{L\}\\p\{N\}\]\/u/,
    'word boundaries must use unicode letters/numbers');
  assert.match(caret, /while \(i < all\.length && WORD_CHAR\.test\(all\[i\]\)\) i \+= 1;/,
    'forward moves skip the rest of the current word');
});

test('caret can be placed at the first paragraph of the explanation', () => {
  assert.match(caret, /export function focusCaretOnExplanation\(\)/);
  assert.match(caret, /Array\.from\(root\.querySelectorAll\("p, li"\)\)\.find\(isVisible\) \|\| root/,
    'placement must start at the first visible paragraph');
  assert.match(caret, /firstCaretInRoot\([^)]*, false\)/,
    'placement must use the start, not the end, of the text node');
  assert.match(caret, /window\.addEventListener\("mm:focus-caret-on-explanation", scheduleExplanationFocus\)/);
  assert.match(caret, /if \(\+\+attempts < 8\) window\.setTimeout\(tick, 60\)/,
    'submit re-renders the explanation, so placement must retry');
  assert.match(caret, /const generation = restoreGeneration;/,
    'pending retries must be cancelled by user input');
});

test('both quiz submit handlers request explanation caret focus', () => {
  const count = qbank.split('mm:focus-caret-on-explanation').length - 1;
  assert.ok(count >= 2, `expected both submit handlers to dispatch the event, found ${count - 1}`);
  assert.match(qbank, /window\.dispatchEvent\(new CustomEvent\("mm:focus-caret-on-explanation"\)\)/);
});
