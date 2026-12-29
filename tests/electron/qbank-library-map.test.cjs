const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// v0.14.10 — publisher → reference-library map.
//
// The qbank Library button used to take the first registered library, which is
// whichever the registry happened to return. The pairing is now a preference:
// bank identity (manifest publisher, else bank name) → library resource id.
// Library platforms/adapter keys are canonical; legacy persisted values
// normalise on read.

const MOD = path.join(process.cwd(), 'public', 'assets', 'qbank-library-map.js');

function memoryStorage(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: (key) => store.delete(key),
    clear: () => store.clear(),
    key: (i) => Array.from(store.keys())[i] ?? null,
    get length() { return store.size; },
  };
}

function qbank(id, publisher, name) {
  return {
    id,
    resourceId: id,
    type: 'qbank',
    name: name || id,
    manifest: { type: 'qbank', adapter: 'qbank', publisher, displayName: name || id },
  };
}

function library(id, name, publisher, adapter = 'article') {
  return {
    id,
    resourceId: id,
    type: 'library',
    name,
    manifest: { type: 'library', adapter, publisher, displayName: name },
  };
}

async function load() {
  globalThis.localStorage = memoryStorage();
  return import(pathToFileURL(MOD).href);
}

test('publisher identity is case/space insensitive, bank name is the fallback', async () => {
  const { normalizePublisherName, bankIdentity } = await load();

  assert.equal(normalizePublisherName('  ExampleBank '), 'examplebank');
  assert.equal(normalizePublisherName('ExampleBank'), normalizePublisherName('examplebank'));

  assert.deepEqual(bankIdentity(qbank('ex', 'ExampleBank', 'ExampleBank Step 2')), { label: 'ExampleBank', key: 'examplebank', declared: true });
  const unnamed = { id: 'x', type: 'qbank', name: 'Local Bank', manifest: { type: 'qbank' } };
  assert.deepEqual(bankIdentity(unnamed), { label: 'Local Bank', key: 'local bank', declared: false });
});

test('only article-reader libraries are offered as reference sources', async () => {
  const { isReaderLibrary, listReaderLibraries } = await load();

  assert.equal(isReaderLibrary(library('ex', 'ExampleBank Step 1', 'ExampleBank')), true);
  assert.equal(isReaderLibrary(library('parts', 'Reference Parts', 'Reference Publisher', 'article-parts')), true);
  assert.equal(isReaderLibrary(library('utd', 'Reference Library', 'Reference Publisher', 'uptodate')), true);
  assert.equal(isReaderLibrary(library('drug', 'Drug Reference', 'Publisher', 'drug-reference')), false);
  assert.equal(isReaderLibrary(library('lexi', 'Drug Reference', 'Publisher', 'lexi-drugs')), false);
  assert.equal(isReaderLibrary(library('clinical', 'Clinical Workflow', 'Publisher', 'clinical-workflow')), false);
  assert.equal(isReaderLibrary(library('vdx', 'Clinical Workflow', 'Publisher', 'visualdx')), false);
  assert.equal(isReaderLibrary(library('textbook', 'Medical Textbook', 'Publisher', 'textbook')), false);
  assert.equal(isReaderLibrary(library('access', 'Medical Textbook', 'Publisher', 'access-medicine')), false);
  assert.equal(isReaderLibrary(qbank('q', 'P')), false);
  assert.equal(isReaderLibrary(library('legacy', 'Legacy Library', 'Legacy', '')), true);

  // Pre-manifest platform-only resources use the same canonical/normalised check.
  assert.equal(isReaderLibrary({ type: 'library', platform: 'article-parts' }), true);
  assert.equal(isReaderLibrary({ type: 'library', platform: 'uptodate' }), true);
  assert.equal(isReaderLibrary({ type: 'library', platform: 'drug-reference' }), false);
  assert.equal(isReaderLibrary({ type: 'library', platform: 'lexi-drugs' }), false);
  assert.equal(isReaderLibrary({ type: 'library', platform: 'clinical-workflow' }), false);
  assert.equal(isReaderLibrary({ type: 'library', platform: 'visualdx' }), false);
  assert.equal(isReaderLibrary({ type: 'library', platform: 'textbook' }), false);
  assert.equal(isReaderLibrary({ type: 'library', platform: 'access-medicine' }), false);

  const list = listReaderLibraries([
    library('ex', 'ExampleBank Step 1', 'ExampleBank'),
    library('alpha', 'Alpha Library', 'Alpha Publisher'),
    library('lexi', 'Drug Reference', 'Publisher', 'lexi-drugs'),
    library('ex', 'ExampleBank duplicate', 'ExampleBank'),
  ]);
  assert.deepEqual(list.map(l => l.id), ['alpha', 'ex']);
});

test('installed banks group by publisher, unmanifested banks stay mappable', async () => {
  const { listQbankIdentities } = await load();

  const rows = listQbankIdentities([
    qbank('e1', 'ExampleBank', 'ExampleBank Step 2 CK'),
    qbank('e2', 'examplebank', 'ExampleBank Step 3'),
    qbank('m1', 'LocalBank', 'LocalBank Step2'),
    { id: 'nm', type: 'qbank', name: 'No Manifest Bank', manifest: { type: 'qbank' } },
    library('exlib', 'ExampleBank Step 1 Library', 'ExampleBank'),
  ]);

  assert.deepEqual(rows.map(r => r.label), ['ExampleBank', 'LocalBank', 'No Manifest Bank']);
  const example = rows.find(r => r.label === 'ExampleBank');
  assert.equal(example.bankNames.length, 2);
  assert.equal(rows.find(r => r.label === 'No Manifest Bank').declared, false);
});

test('resolution prefers the saved mapping, then a suggestion, then the only library', async () => {
  const mod = await load();
  const { resolveLibrarySelection, setLibraryLink, readLibraryMap, clearLibraryLink } = mod;

  const libs = [
    library('exlib', 'ExampleBank Step 1 Library', 'ExampleBank'),
    library('alphalib', 'Alpha Library', 'Alpha Publisher'),
  ];

  // 1. Explicit mapping wins, even against a suggestion.
  assert.equal(setLibraryLink('ExampleBank', 'alphalib'), true);
  assert.deepEqual(readLibraryMap().examplebank, { publisher: 'ExampleBank', libraryId: 'alphalib' });
  assert.equal(resolveLibrarySelection('ExampleBank', libs).library.id, 'alphalib');
  assert.equal(resolveLibrarySelection('ExampleBank', libs).source, 'mapped');
  assert.equal(readLibraryMap().examplebank.publisher, 'ExampleBank', 'display spelling is preserved');

  // Case-folded key: the same mapping applies to "examplebank".
  assert.equal(resolveLibrarySelection('examplebank', libs).source, 'mapped');

  // 2. Suggestion when nothing is stored.
  clearLibraryLink('ExampleBank');
  assert.equal(resolveLibrarySelection('ExampleBank', libs).library.id, 'exlib');
  assert.equal(resolveLibrarySelection('ExampleBank', libs).source, 'suggested');

  // 3. Only one library installed — unambiguous.
  assert.deepEqual(resolveLibrarySelection('LocalBank', [libs[0]]), { library: libs[0], source: 'only' });

  // 4. Several libraries, no mapping, no match — the user must choose.
  assert.deepEqual(resolveLibrarySelection('LocalBank', libs), { library: null, source: null });

  // A mapping whose library was uninstalled falls back to the next tier.
  setLibraryLink('LocalBank', 'gone');
  const stale = resolveLibrarySelection('LocalBank', libs);
  assert.equal(stale.library, null);
  assert.equal(stale.source, null);
});

test('stored map tolerates malformed data', async () => {
  globalThis.localStorage = memoryStorage({ MM_qbank_library_map: '{not json' });
  const mod = await import(pathToFileURL(MOD).href);
  assert.deepEqual(mod.readLibraryMap(), {});

  globalThis.localStorage = memoryStorage({ MM_qbank_library_map: JSON.stringify({ examplebank: { libraryId: '' }, '': { libraryId: 'x' }, ok: { publisher: 'ExampleBank', libraryId: 'lib' } }) });
  const parsed = mod.readLibraryMap();
  assert.deepEqual(Object.keys(parsed), ['ok']);

  globalThis.localStorage = memoryStorage({ MM_qbank_library_map: '[]' });
  assert.deepEqual(mod.readLibraryMap(), {});
});
