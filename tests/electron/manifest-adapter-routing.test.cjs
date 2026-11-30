const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Regression guards for the v0.15 manifest-first adapter routing.
//
// adapterKeyFor() resolves the adapter key in this order (approved
// 2026-11-01, docs/superpowers/plans/2026-11-01-resource-manifest-plan.md):
//   0. resource.manifest.adapter -> explicit registry key
//   1. Lexi-Drugs / AccessMedicine platform names
//   2. type library/book -> article
//   3. vendor platform question-bank keys
//   4. default article
//
// The manifest branch must win even when the legacy platform/type would have
// picked a different (or the same) adapter, and the no-manifest path must stay
// byte-for-byte the legacy behaviour.

const SETTINGS = path.join(process.cwd(), 'public', 'assets', 'settings-config.js');
const src = fs.readFileSync(SETTINGS, 'utf8');

function extractFn(needle) {
  const start = src.indexOf(needle);
  assert.ok(start > -1, `${needle} not found in settings-config.js`);
  let depth = 0;
  let i = src.indexOf('{', start);
  for (; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) { i += 1; break; }
    }
  }
  return src.slice(start, i);
}

function makeGetAdapter() {
  const body = extractFn('function adapterKeyFor(config) {') + '\n' + extractFn('function getAdapter(config) {');
  const adapters = new Map([
    ['article', { key: 'article' }],
    ['qbank', { key: 'qbank' }],
    ['uptodate', { key: 'uptodate' }],
    ['lexi-drugs', { key: 'lexi-drugs' }],
    ['access-medicine', { key: 'access-medicine' }],
    ['uworld', { key: 'uworld' }],
    ['amboss', { key: 'amboss' }],
    ['nbme', { key: 'nbme' }],
  ]);
  const PLATFORM = {
    AMBOSS: 'amboss', NBME: 'nbme', UWORLD: 'uworld', ACCESS_MEDICINE: 'access-medicine',
    LEXI_DRUGS: 'lexi-drugs', UPTODATE: 'uptodate', VISUALDX: 'visualdx', OTHER: 'other',
  };
  const ADAPTER_KEY = {
    ARTICLE: 'article', ACCESS_MEDICINE: 'access-medicine', UWORLD: 'uworld',
    AMBOSS: 'amboss', NBME: 'nbme', LEXI_DRUGS: 'lexi-drugs', QBANK: 'qbank',
    UPTODATE: 'uptodate', FLASHCARD: 'flashcard',
  };
  const isLibraryType = (type) => type === 'library' || type === 'book';
  const factory = new Function(
    'adapters', 'PLATFORM', 'ADAPTER_KEY', 'isLibraryType',
    `${body}\nreturn getAdapter;`
  );
  return factory(adapters, PLATFORM, ADAPTER_KEY, isLibraryType);
}

test('manifest-first routing: manifest adapter wins over legacy platform/type', () => {
  const getAdapter = makeGetAdapter();
  const pick = (config) => getAdapter(config).key;

  // qbank manifest -> new QBANK registry key, even when legacy would pick uworld.
  assert.equal(
    pick({ type: 'question-bank', platform: 'uworld', manifest: { adapter: 'qbank', publisher: 'UWorld' } }),
    'qbank'
  );
  assert.equal(
    pick({ type: 'question-bank', platform: 'amboss', manifest: { adapter: 'qbank', publisher: 'AMBOSS' } }),
    'qbank'
  );

  // Library-family manifest adapters.
  assert.equal(
    pick({ type: 'library', platform: 'uptodate', manifest: { adapter: 'uptodate' } }),
    'uptodate'
  );
  assert.equal(
    pick({ type: 'library', platform: 'uworld', manifest: { adapter: 'lexi-drugs' } }),
    'lexi-drugs'
  );
  assert.equal(
    pick({ type: 'library', platform: 'amboss', manifest: { adapter: 'article' } }),
    'article'
  );

  // Flashcard manifest adapter -> QBANK registry key (no dedicated row exists;
  // FlashcardDatabaseAdapter keeps its deliberate registry bypass).
  assert.equal(
    pick({ type: 'flashcard', platform: 'uworld', manifest: { adapter: 'flashcard' } }),
    'qbank'
  );
});

test('no-manifest routing falls back to the legacy order unchanged', () => {
  const getAdapter = makeGetAdapter();
  const pick = (config) => getAdapter(config).key;

  assert.equal(pick({ type: 'question-bank', platform: 'uworld' }), 'uworld');
  assert.equal(pick({ type: 'question-bank', platform: 'amboss' }), 'amboss');
  assert.equal(pick({ type: 'question-bank', platform: 'nbme' }), 'nbme');
  assert.equal(pick({ type: 'library', platform: 'uworld' }), 'article');
  assert.equal(pick({ type: 'library', platform: 'lexi-drugs' }), 'lexi-drugs');
  assert.equal(pick({ type: 'library', platform: 'access-medicine' }), 'access-medicine');
  assert.equal(pick({ type: 'book', platform: 'uworld' }), 'article');
});
