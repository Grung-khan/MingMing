// ls-keys.test.cjs - the localStorage key vocabulary.
//
// Invariant: LS_KEYS in constants.js is the ONE place a stored key string
// may live. A literal in a feature module is how a key drifts from the
// vocabulary - and a renamed stored string silently loses the user's data.
//
// This is mostly a source-only test by design (README: removal guards and
// build-wide invariants): the runtime behaviour of a key is "the exact
// string the app writes", which only the source can prove. The unique-value
// and pinned-value checks import the real module and assert on its exports.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');
const CONSTANTS = path.join(ASSETS, 'constants.js');

async function loadKeys() {
  const mod = await import(pathToFileURL(CONSTANTS).href);
  return mod.LS_KEYS;
}

function sourceFiles() {
  return fs
    .readdirSync(ASSETS)
    .filter((f) => f.endsWith('.js') && f !== 'constants.js' && f !== 'vendor.js')
    .map((f) => path.join(ASSETS, f));
}

test('every stored key value is unique', async () => {
  const keys = await loadKeys();
  const seen = new Map();
  for (const [name, value] of Object.entries(keys)) {
    if (typeof value !== 'string') continue;
    assert.ok(!seen.has(value), `${name} and ${seen.get(value)} share the stored string ${value}`);
    seen.set(value, name);
  }
});

test('the pinned keys keep their stored strings', async () => {
  const keys = await loadKeys();
  assert.deepEqual(
    {
      USER_ID: keys.USER_ID,
      USER_ID_LEGACY: keys.USER_ID_LEGACY,
      READER_SETTINGS: keys.READER_SETTINGS,
      RESOURCE_CATALOG_CACHE: keys.RESOURCE_CATALOG_CACHE,
      THEME: keys.THEME,
      PAGE_THEME: keys.PAGE_THEME,
      QBANK_QUIZ_SETTINGS: keys.QBANK_QUIZ_SETTINGS,
    },
    {
      USER_ID: 'MM_user_id',
      USER_ID_LEGACY: 'mm_user_id',
      READER_SETTINGS: 'MM_reader_settings',
      RESOURCE_CATALOG_CACHE: 'MM_resource_catalog_cache',
      THEME: 'MM_theme',
      PAGE_THEME: 'MM_page_theme',
      QBANK_QUIZ_SETTINGS: 'MM_qbank_quiz_settings',
    }
  );
});

test('the legacy id is a different stored string from the canonical id', async () => {
  const keys = await loadKeys();
  assert.notEqual(keys.USER_ID_LEGACY, keys.USER_ID, 'mm_user_id must never collapse into MM_user_id');
});

test('the manifest key is the prefix the app actually stores', async () => {
  const keys = await loadKeys();
  assert.equal(keys.resourceManifest('x'), 'resource_manifest_x');
  assert.equal(keys.resourceManifest('uworld-step2-2025'), 'resource_manifest_uworld-step2-2025');
});

test('the migrated literals do not reappear in feature modules', async () => {
  // Each of these was moved into LS_KEYS. A quoted copy in a module means
  // the vocabulary is no longer the single source (and the next rename
  // would miss that site).
  const migrated = [
    'MM_user_id',
    'mm_user_id',
    'MM_theme',
    'MM_reader_settings',
    'MM_resource_catalog_cache',
    'resource_manifest_',
  ];
  const offenders = [];
  for (const file of sourceFiles()) {
    const source = fs.readFileSync(file, 'utf8');
    for (const literal of migrated) {
      const quoted = new RegExp(`["'\`]${literal.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&')}`);
      if (quoted.test(source)) offenders.push(`${path.relative(ROOT, file)}: ${literal}`);
    }
  }
  assert.deepEqual(offenders, [], `use LS_KEYS instead of the literal:\n${offenders.join('\n')}`);
});

test('the unused entries are gone', async () => {
  const keys = await loadKeys();
  const removed = [
    'ANALYTICS_CACHE',
    'ANALYTICS_CACHE_TS',
    'ANALYTICS_QUEUE',
    'ANALYTICS_DATA',
    'OVERALL_ANALYTICS',
    'REALTIME_INSIGHTS_CACHE',
    'REALTIME_INSIGHTS_TS',
    'FLASHCARD_DRAFT',
    'PWA_INSTALL_DISMISSED',
    'OFFLINE_QUEUE',
  ];
  for (const name of removed) assert.ok(!(name in keys), `${name} has no consumer and must stay deleted`);
  assert.ok('USER_PROGRESS_DATA' in keys, 'Rust reads MM_user_progress_data by its literal, so the entry stays');
});
