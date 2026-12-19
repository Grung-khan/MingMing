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
  assert.match(caret, /import \{ isWordChar, readHighlightFullWords \} from "\.\/highlight-word\.js";/,
    'the word-character definition must come from highlight-word.js');
  assert.doesNotMatch(caret, /const WORD_CHAR = /,
    'the caret must not keep a second word definition');
  assert.match(caret, /while \(i < stream\.length && isWordChar\(stream\[i\]\)\) i \+= 1;/,
    'forward moves skip the rest of the current word');
  assert.match(caret, /const BLOCK_SELECTOR = /,
    'block boundaries must act as word separators');
  assert.match(caret, /if \(previousBlock !== null && \(block !== previousBlock \|\| pendingBreak\)\) stream \+= " ";/,
    'table cells, paragraphs and images must not merge into one word');
  assert.match(caret, /function streamIndexForRealOffset/, 'real offsets must map into the separator stream');
});

test('caret can be placed at the first paragraph of the explanation', () => {
  assert.match(caret, /export function focusCaretOnExplanation\(\)/);
  assert.match(caret, /Array\.from\(root\.querySelectorAll\("p, li"\)\)\.find\(isVisible\) \|\| root/,
    'placement must start at the first visible paragraph');
  assert.match(caret, /firstCaretInRoot\([^)]*, false\)/,
    'placement must use the start, not the end, of the text node');
  assert.match(caret, /window\.addEventListener\("mm:focus-caret-on-explanation", scheduleExplanationFocus\)/);
  assert.match(caret, /if \(\+\+attempts < 30\) window\.setTimeout\(tick, 100\)/,
    'submit re-renders the explanation, so placement must retry');
  assert.match(caret, /const generation = restoreGeneration;/,
    'pending retries must be cancelled by user input');
});

test('both quiz submit handlers request explanation caret focus', () => {
  const count = qbank.split('mm:focus-caret-on-explanation').length - 1;
  assert.ok(count >= 2, `expected both submit handlers to dispatch the event, found ${count - 1}`);
  assert.match(qbank, /window\.dispatchEvent\(new CustomEvent\("mm:focus-caret-on-explanation"\)\)/);
});

test('media and links are targeted as units', () => {
  assert.match(caret, /function syncMediaTarget\(\)/);
  assert.match(caret, /el\.closest\?\.\("a\[href\]"\),?/, 'links must be detected');
  assert.match(caret, /function adjacentImage\(node, offset\)/);
  assert.match(caret, /function imageNearCaret\(rect\)/,
    'inline images wrapped in elements are found by probing beside the caret');
  assert.match(caret, /function mediaElementAtSelection\(\)/,
    'Enter must not depend on the outline still being set');
  assert.match(caret, /mm-caret-media/);
  assert.match(caret, /const media = mediaElementAtSelection\(\);/,
    'Enter must activate the media found at the selection');
});

test('media and element boundaries separate words', () => {
  assert.match(caret, /NodeFilter\.SHOW_TEXT \| NodeFilter\.SHOW_ELEMENT/,
    'the text stream must see image elements');
  assert.match(caret, /if \(\/\^\(IMG\|BR\|HR\|VIDEO\|AUDIO\|IFRAME\|SVG\)\$\/\.test\(node\.tagName\)\) pendingBreak = true;/);
  assert.match(caret, /block !== previousBlock \|\| pendingBreak/);
});

test('caret offsets are exact for element positions', () => {
  assert.match(caret, /function textOffsetOf\(root, node, offset\) \{[\s\S]*?prefix\.selectNodeContents\(root\);\s*prefix\.setEnd\(node, clampOffset\(node, offset\)\);\s*return prefix\.toString\(\)\.length;/,
    'element positions must not double-count the root text');
});
