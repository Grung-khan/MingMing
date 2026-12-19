const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('node:path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const qbank = read(path.join('public', 'assets', 'qbank.js'));
const anchor = read(path.join('public', 'assets', 'highlight-anchor.js'));

const section = (src, startMark, endMark) => {
  const a = src.indexOf(startMark);
  const b = src.indexOf(endMark, a);
  assert.notEqual(a, -1, `missing ${startMark}`);
  assert.notEqual(b, -1, `missing ${endMark}`);
  return src.slice(a, b);
};
const apply = section(qbank, 'applyHighlight = i.useCallback(e =>', 'restoreHighlights = i.useCallback');
const restore = section(qbank, 'restoreHighlights = i.useCallback', 'clearHighlights = i.useCallback');

test('qbank saves a global anchor with each highlight', () => {
  assert.match(qbank, /import \{ anchorForRange, resolveHighlightAnchor, wrapHighlightRange \} from "\.\/highlight-anchor\.js";/);
  assert.match(apply, /anchorForRange\(contentRef\.current, anchorRange\)/);
  assert.ok(apply.indexOf('expandRangeToWord') < apply.indexOf('anchorForRange'),
    'the anchor must be computed after full-word expansion');
  assert.match(apply, /\.\.\.anchor,/);
});

test('qbank restores by anchored offsets, not first text match', () => {
  assert.match(restore, /resolveHighlightAnchor\(contentRef\.current, s\)/);
  assert.match(restore, /wrapHighlightRange\(contentRef\.current, resolved\.start, resolved\.end/);
  assert.doesNotMatch(restore, /indexOf\(s\.text\)/,
    'the old first-occurrence restore must be gone');
});

// The anchor behaviour itself (round-trip, repeated-phrase disambiguation,
// non-nesting wrap, absolute offsets with marks, unicode) is exercised against
// the DOM stub in highlight-anchor-roundtrip.test.cjs. What stays here is the
// module contract qbank imports.
test('anchor module exports the qbank-facing API', () => {
  assert.match(anchor, /export function anchorForRange\(root, range\)/);
  assert.match(anchor, /export function resolveHighlightAnchor\(root, record\)/);
  assert.match(anchor, /export function wrapHighlightRange\(root, start, end, color, index, createMark\)/);
});
