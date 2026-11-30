const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// v0.14.10 — publisher → reference-library map.
//
// The qbank Library button used to take the first registered library, which is
// whichever the registry happened to return. The pairing is now a preference:
// bank identity (manifest publisher, else bank name) → library resource id.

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

  assert.equal(normalizePublisherName('  UWorld '), 'uworld');
  assert.equal(normalizePublisherName('UWorld'), normalizePublisherName('uworld'));

  assert.deepEqual(bankIdentity(qbank('uw', 'UWorld', 'UWorld Step 2')), { label: 'UWorld', key: 'uworld', declared: true });
  const unnamed = { id: 'x', type: 'qbank', name: 'Local Bank', manifest: { type: 'qbank' } };
  assert.deepEqual(bankIdentity(unnamed), { label: 'Local Bank', key: 'local bank', declared: false });
});

test('only article-reader libraries are offered as reference sources', async () => {
  const { isReaderLibrary, listReaderLibraries } = await load();

  assert.equal(isReaderLibrary(library('uw', 'UWorld Step 1', 'UWorld')), true);
  assert.equal(isReaderLibrary(library('utd', 'UpToDate', 'UpToDate / Wolters Kluwer', 'uptodate')), true);
  assert.equal(isReaderLibrary(library('lexi', 'Lexi-Tox', 'Lexicomp', 'lexi-drugs')), false);
  assert.equal(isReaderLibrary(library('vdx', 'VisualDX', 'Logical Images', 'visualdx')), false);
  assert.equal(isReaderLibrary(qbank('q', 'P')), false);
  assert.equal(isReaderLibrary(library('legacy', 'Legacy Library', 'Legacy', '')), true);

  const list = listReaderLibraries([
    library('uw', 'UWorld Step 1', 'UWorld'),
    library('amb', 'AMBOSS Library', 'AMBOSS'),
    library('lexi', 'Lexi-Tox', 'Lexicomp', 'lexi-drugs'),
    library('uw', 'UWorld duplicate', 'UWorld'),
  ]);
  assert.deepEqual(list.map(l => l.id), ['amb', 'uw']);
});

test('installed banks group by publisher, unmanifested banks stay mappable', async () => {
  const { listQbankIdentities } = await load();

  const rows = listQbankIdentities([
    qbank('u1', 'UWorld', 'UWorld Step 2 CK'),
    qbank('u2', 'uworld', 'UWorld Step 3'),
    qbank('m1', 'Mehlman', 'Mehlman Step2'),
    { id: 'nm', type: 'qbank', name: 'No Manifest Bank', manifest: { type: 'qbank' } },
    library('uwlib', 'UWorld Step 1 Library', 'UWorld'),
  ]);

  assert.deepEqual(rows.map(r => r.label), ['Mehlman', 'No Manifest Bank', 'UWorld']);
  const uworld = rows.find(r => r.label === 'UWorld');
  assert.equal(uworld.bankNames.length, 2);
  assert.equal(rows.find(r => r.label === 'No Manifest Bank').declared, false);
});

test('resolution prefers the saved mapping, then a suggestion, then the only library', async () => {
  const mod = await load();
  const { resolveLibrarySelection, setLibraryLink, readLibraryMap, clearLibraryLink } = mod;

  const libs = [
    library('uwlib', 'UWorld Step 1 Library', 'UWorld'),
    library('amblib', 'AMBOSS Library', 'AMBOSS'),
  ];

  // 1. Explicit mapping wins, even against a suggestion.
  assert.equal(setLibraryLink('UWorld', 'amblib'), true);
  assert.deepEqual(readLibraryMap().uworld, { publisher: 'UWorld', libraryId: 'amblib' });
  assert.equal(resolveLibrarySelection('UWorld', libs).library.id, 'amblib');
  assert.equal(resolveLibrarySelection('UWorld', libs).source, 'mapped');
  assert.equal(readLibraryMap().uworld.publisher, 'UWorld', 'display spelling is preserved');

  // Case-folded key: the same mapping applies to "uworld".
  assert.equal(resolveLibrarySelection('uworld', libs).source, 'mapped');

  // 2. Suggestion when nothing is stored.
  clearLibraryLink('UWorld');
  assert.equal(resolveLibrarySelection('UWorld', libs).library.id, 'uwlib');
  assert.equal(resolveLibrarySelection('UWorld', libs).source, 'suggested');

  // 3. Only one library installed — unambiguous.
  assert.deepEqual(resolveLibrarySelection('Mehlman', [libs[0]]), { library: libs[0], source: 'only' });

  // 4. Several libraries, no mapping, no match — the user must choose.
  assert.deepEqual(resolveLibrarySelection('Mehlman', libs), { library: null, source: null });

  // A mapping whose library was uninstalled falls back to the next tier.
  setLibraryLink('Mehlman', 'gone');
  const stale = resolveLibrarySelection('Mehlman', libs);
  assert.equal(stale.library, null);
  assert.equal(stale.source, null);
});

test('stored map tolerates malformed data', async () => {
  globalThis.localStorage = memoryStorage({ MM_qbank_library_map: '{not json' });
  const mod = await import(pathToFileURL(MOD).href);
  assert.deepEqual(mod.readLibraryMap(), {});

  globalThis.localStorage = memoryStorage({ MM_qbank_library_map: JSON.stringify({ uworld: { libraryId: '' }, '': { libraryId: 'x' }, ok: { publisher: 'UWorld', libraryId: 'lib' } }) });
  const parsed = mod.readLibraryMap();
  assert.deepEqual(Object.keys(parsed), ['ok']);

  globalThis.localStorage = memoryStorage({ MM_qbank_library_map: '[]' });
  assert.deepEqual(mod.readLibraryMap(), {});
});
