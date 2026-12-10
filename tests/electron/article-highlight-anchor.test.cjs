const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const source = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'DatabaseReaderAdapter.js'), 'utf8');
const start = source.indexOf('const applySelectedHighlight = t => {');
const end = source.indexOf('// `prepareSectionHtml` is not a cheap string transform', start);
assert.notEqual(start, -1);
assert.notEqual(end, -1);
const fn = source.slice(start, end);

test('article highlights anchor to the live DOM selection', () => {
  assert.match(fn, /const liveRange = \(\(\) => \{/,
    'selection must be read at highlight time, not from the debounced state');
  assert.match(fn, /const sel = window\.getSelection\(\);[\s\S]*?sel\.toString\(\)\.trim\(\)/,
    'live range must carry the current selection text');
  assert.match(fn, /const selectedRange = liveRange \|\| fallbackRange;/);
});

test('repeated phrases are disambiguated by the whole section prefix', () => {
  assert.match(fn, /prefix\.selectNodeContents\(c\);[\s\S]*?prefix\.setEnd\(selectedRange\.startContainer, selectedRange\.startOffset\)/,
    'context must come from the section start, not only the local text node');
  assert.match(fn, /ctx = prefix\.toString\(\)\.slice\(-120\)/);
  assert.match(fn, /const ctxNorm = normWs\(ctx\)\.raw\.trimEnd\(\)/);
});
