// sql-identifier.test.cjs — behavioural test for helpers.sanitizeSqlIdentifier.
//
// Manifest-declared table/column names are interpolated into SQL (identifiers
// cannot be bound as parameters), so the helper must accept only a plain
// identifier and otherwise return the caller's fallback. helpers.js imports
// user-data-repository.js, which reads localStorage lazily, so a small stub is
// all the module needs to boot in Node.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

function makeLocalStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

async function loadHelpers() {
  globalThis.localStorage = makeLocalStorage();
  const url = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'helpers.js')).href;
  return import(url);
}

test('sanitizeSqlIdentifier accepts plain identifiers', async () => {
  const { sanitizeSqlIdentifier } = await loadHelpers();
  for (const ok of ['Docs', 'TOC', 'id', 'docId', '_private', 'a1_b2']) {
    assert.equal(sanitizeSqlIdentifier(ok, 'FALLBACK'), ok);
  }
});

test('sanitizeSqlIdentifier rejects SQL fragments and returns the fallback', async () => {
  const { sanitizeSqlIdentifier } = await loadHelpers();
  const bad = [
    'TOC; DROP TABLE Docs',
    'Docs--',
    'doc) UNION SELECT 1',
    '1table', // must not start with a digit
    'has space',
    'quote"name',
    'back`tick',
    'tab\tname',
    '',
  ];
  for (const value of bad) {
    assert.equal(sanitizeSqlIdentifier(value, 'TOC'), 'TOC', value);
  }
});

test('sanitizeSqlIdentifier handles null, undefined and non-strings', async () => {
  const { sanitizeSqlIdentifier } = await loadHelpers();
  assert.equal(sanitizeSqlIdentifier(null, 'id'), 'id');
  assert.equal(sanitizeSqlIdentifier(undefined, 'id'), 'id');
  assert.equal(sanitizeSqlIdentifier(42, 'id'), 'id');
  assert.equal(sanitizeSqlIdentifier('  Docs  ', 'TOC'), 'Docs');
  assert.equal(sanitizeSqlIdentifier('Docs', null), 'Docs');
  assert.equal(sanitizeSqlIdentifier('bad name', null), null);
});
