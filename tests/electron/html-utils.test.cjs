// html-utils.test.cjs -- behavioural tests for the shared HTML text helpers.
//
// html-utils.js is dependency-free, so it boots directly in Node. The
// invalid-code-point cases matter: the two copies this module replaced called
// String.fromCodePoint unguarded, which throws RangeError on an out-of-range
// reference and would take down a whole qbank render.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const MODULE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'html-utils.js')).href;
const load = () => import(MODULE_URL);

test('escapeHtml escapes exactly & < > "', async () => {
  const { escapeHtml } = await load();
  assert.equal(escapeHtml('&'), '&amp;');
  assert.equal(escapeHtml('<'), '&lt;');
  assert.equal(escapeHtml('>'), '&gt;');
  assert.equal(escapeHtml('"'), '&quot;');
  assert.equal(escapeHtml("'"), "'", 'single quotes are not escaped');
});

test('escapeHtml handles mixed text and non-strings', async () => {
  const { escapeHtml } = await load();
  assert.equal(escapeHtml('a < b & "c" > d'), 'a &lt; b &amp; &quot;c&quot; &gt; d');
  assert.equal(escapeHtml(null), '');
  assert.equal(escapeHtml(undefined), '');
  assert.equal(escapeHtml(''), '');
  assert.equal(escapeHtml(0), '0');
});

test('decodeHtmlEntities decodes decimal and hex references', async () => {
  const { decodeHtmlEntities } = await load();
  assert.equal(decodeHtmlEntities('&#65;&#66;'), 'AB');
  assert.equal(decodeHtmlEntities('&#x41;&#x42;'), 'AB');
  assert.equal(decodeHtmlEntities('x &#38; y'), 'x & y');
});

test('decodeHtmlEntities passes null, undefined and empty through unchanged', async () => {
  const { decodeHtmlEntities } = await load();
  assert.equal(decodeHtmlEntities(null), null);
  assert.equal(decodeHtmlEntities(undefined), undefined);
  assert.equal(decodeHtmlEntities(''), '');
});

test('decodeHtmlEntities leaves invalid references as text and never throws', async () => {
  const { decodeHtmlEntities } = await load();
  // Out of the Unicode range: String.fromCodePoint would throw RangeError.
  assert.equal(decodeHtmlEntities('&#999999999;'), '&#999999999;');
  assert.equal(decodeHtmlEntities('&#x110000;'), '&#x110000;');
  // Not a numeric reference at all.
  assert.equal(decodeHtmlEntities('&#xZZ;'), '&#xZZ;');
  assert.equal(decodeHtmlEntities('&amp;'), '&amp;', 'named entities are out of scope');
  assert.doesNotThrow(() => decodeHtmlEntities('&#999999999;&#x110000;'));
});

test('decodeHtmlEntities decodes an astral code point', async () => {
  const { decodeHtmlEntities } = await load();
  assert.equal(decodeHtmlEntities('&#128512;'), '\u{1F600}');
  assert.equal(decodeHtmlEntities('&#x1F600;'), '\u{1F600}');
});
