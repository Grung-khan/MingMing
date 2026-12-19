const test = require('node:test');
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const moduleUrl = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'highlight-word.js')).href;
const load = async () => (await import(moduleUrl)).expandRangeToWord;

const text = 'First alpha beta paragraph.';
const span = r => text.slice(r.start, r.end);

test('one word-character definition covers unicode letters, numbers and underscore', async () => {
  const { isWordChar } = await import(moduleUrl);
  for (const ch of ['a', '9', '_', 'é', '日']) {
    assert.equal(isWordChar(ch), true, `${JSON.stringify(ch)} is a word character`);
  }
  for (const ch of ['-', ' ']) {
    assert.equal(isWordChar(ch), false, `${JSON.stringify(ch)} is a separator`);
  }
});

test('a boundary already on a word start does not pull in that word', async () => {
  const expand = await load();
  // caret sits just before "alpha": selection is "First "
  assert.equal(span(expand(text, 0, 6)), 'First ');
  // caret sits just before "beta": selection is "First alpha "
  assert.equal(span(expand(text, 0, 12)), 'First alpha ');
});

test('a boundary already on a word end does not pull in the previous word', async () => {
  const expand = await load();
  // selection starts exactly where "alpha" ends and stops before "paragraph"
  assert.equal(span(expand(text, 11, 16)), ' beta');
});

test('boundaries inside a word still expand to the whole word', async () => {
  const expand = await load();
  assert.equal(span(expand(text, 2, 8)), 'First alpha');
  assert.equal(span(expand(text, 6, 9)), 'alpha');
});

test('a whole word selected exactly is left unchanged', async () => {
  const expand = await load();
  assert.equal(span(expand(text, 6, 11)), 'alpha');
});
