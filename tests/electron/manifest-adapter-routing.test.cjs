const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// Regression guards for the v0.15 manifest-first adapter routing.
//
// adapterKeyFor() resolves the adapter key in this order:
//   0. resource.manifest.adapter -> explicit registry key
//   1. drug-reference / textbook platforms (before the library type check)
//   2. type library/book -> article
//   3. canonical question-bank platform keys
//   4. default article
//
// The manifest branch must win even when the legacy platform/type would have
// picked a different (or the same) adapter, and the no-manifest path must stay
// byte-for-byte the legacy behaviour. Platform/adapter values are canonical;
// persisted legacy spellings normalise on read.

const SETTINGS = path.join(process.cwd(), 'public', 'assets', 'settings-config.js');
const KEYS = path.join(process.cwd(), 'public', 'assets', 'platform-keys.js');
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

async function makeGetAdapter() {
  const keys = await import(pathToFileURL(KEYS).href);
  const body = extractFn('function adapterKeyFor(config) {') + '\n' + extractFn('function getAdapter(config) {');
  const adapters = new Map(Object.values(keys.ADAPTER_KEY).map((key) => [key, { key }]));
  const factory = new Function(
    'adapters', 'PLATFORM', 'ADAPTER_KEY', 'isLibraryType', 'normalizeAdapterKey', 'normalizePlatform',
    `${body}\nreturn getAdapter;`
  );
  return factory(
    adapters, keys.PLATFORM, keys.ADAPTER_KEY, keys.isLibraryType,
    keys.normalizeAdapterKey, keys.normalizePlatform
  );
}

test('manifest-first routing: manifest adapter wins over legacy platform/type', async () => {
  const keys = await import(pathToFileURL(KEYS).href);
  const getAdapter = await makeGetAdapter();
  const pick = (config) => getAdapter(config).key;

  // qbank manifest -> QBANK registry key, even when the persisted platform is legacy.
  assert.equal(
    pick({ type: 'question-bank', platform: 'uworld', manifest: { adapter: keys.ADAPTER_KEY.QBANK, publisher: 'ExampleBank' } }),
    keys.ADAPTER_KEY.QBANK
  );
  assert.equal(
    pick({ type: 'question-bank', platform: 'amboss', manifest: { adapter: keys.ADAPTER_KEY.QBANK, publisher: 'AnotherBank' } }),
    keys.ADAPTER_KEY.QBANK
  );

  // Library-family manifest adapters (canonical and legacy alias).
  assert.equal(
    pick({ type: 'library', platform: 'uptodate', manifest: { adapter: keys.ADAPTER_KEY.ARTICLE_PARTS } }),
    keys.ADAPTER_KEY.ARTICLE_PARTS
  );
  assert.equal(
    pick({ type: 'library', platform: 'uworld', manifest: { adapter: 'uptodate' } }),
    keys.ADAPTER_KEY.ARTICLE_PARTS
  );
  assert.equal(
    pick({ type: 'library', platform: 'uworld', manifest: { adapter: keys.ADAPTER_KEY.DRUG_REFERENCE } }),
    keys.ADAPTER_KEY.DRUG_REFERENCE
  );
  assert.equal(
    pick({ type: 'library', platform: 'uworld', manifest: { adapter: 'lexi-drugs' } }),
    keys.ADAPTER_KEY.DRUG_REFERENCE
  );
  assert.equal(
    pick({ type: 'library', platform: 'amboss', manifest: { adapter: keys.ADAPTER_KEY.ARTICLE } }),
    keys.ADAPTER_KEY.ARTICLE
  );
  assert.equal(
    pick({ type: 'library', platform: 'other', manifest: { adapter: keys.ADAPTER_KEY.TEXTBOOK } }),
    keys.ADAPTER_KEY.TEXTBOOK
  );
  assert.equal(
    pick({ type: 'library', platform: 'other', manifest: { adapter: 'access-medicine' } }),
    keys.ADAPTER_KEY.TEXTBOOK
  );

  // Question-bank manifest aliases resolve to their canonical registry key.
  assert.equal(
    pick({ type: 'question-bank', platform: 'other', manifest: { adapter: 'amboss' } }),
    keys.ADAPTER_KEY.STUDY_QBANK
  );
  assert.equal(
    pick({ type: 'question-bank', platform: 'other', manifest: { adapter: 'nbme' } }),
    keys.ADAPTER_KEY.EXAM_QBANK
  );
  assert.equal(
    pick({ type: 'question-bank', platform: 'other', manifest: { adapter: 'uworld' } }),
    keys.ADAPTER_KEY.QBANK
  );

  // Flashcard manifest adapter -> QBANK registry key (no dedicated row exists;
  // FlashcardDatabaseAdapter keeps its deliberate registry bypass).
  assert.equal(
    pick({ type: 'flashcard', platform: 'uworld', manifest: { adapter: keys.ADAPTER_KEY.FLASHCARD } }),
    keys.ADAPTER_KEY.QBANK
  );
});

test('no-manifest routing uses canonical platforms and normalises legacy values', async () => {
  const keys = await import(pathToFileURL(KEYS).href);
  const getAdapter = await makeGetAdapter();
  const pick = (config) => getAdapter(config).key;

  assert.equal(pick({ type: 'question-bank', platform: keys.PLATFORM.QBANK }), keys.ADAPTER_KEY.QBANK);
  assert.equal(pick({ type: 'question-bank', platform: keys.PLATFORM.STUDY_QBANK }), keys.ADAPTER_KEY.STUDY_QBANK);
  assert.equal(pick({ type: 'question-bank', platform: keys.PLATFORM.EXAM_QBANK }), keys.ADAPTER_KEY.EXAM_QBANK);

  // Legacy persisted platform values route as their canonical member.
  assert.equal(pick({ type: 'question-bank', platform: 'uworld' }), keys.ADAPTER_KEY.QBANK);
  assert.equal(pick({ type: 'question-bank', platform: 'amboss' }), keys.ADAPTER_KEY.STUDY_QBANK);
  assert.equal(pick({ type: 'question-bank', platform: 'nbme' }), keys.ADAPTER_KEY.EXAM_QBANK);

  assert.equal(pick({ type: 'library', platform: keys.PLATFORM.QBANK }), keys.ADAPTER_KEY.ARTICLE);
  assert.equal(pick({ type: 'library', platform: keys.PLATFORM.ARTICLE_PARTS }), keys.ADAPTER_KEY.ARTICLE);
  assert.equal(pick({ type: 'library', platform: keys.PLATFORM.DRUG_REFERENCE }), keys.ADAPTER_KEY.DRUG_REFERENCE);
  assert.equal(pick({ type: 'library', platform: keys.PLATFORM.TEXTBOOK }), keys.ADAPTER_KEY.TEXTBOOK);
  assert.equal(pick({ type: 'library', platform: 'lexi-drugs' }), keys.ADAPTER_KEY.DRUG_REFERENCE);
  assert.equal(pick({ type: 'library', platform: 'access-medicine' }), keys.ADAPTER_KEY.TEXTBOOK);
  assert.equal(pick({ type: 'book', platform: keys.PLATFORM.QBANK }), keys.ADAPTER_KEY.ARTICLE);
});
