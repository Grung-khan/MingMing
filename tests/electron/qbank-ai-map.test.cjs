const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// Per-bank AI preferences: prefetch + library key, stored as one JSON map
// under MM_qbank_ai_map. Reads must tolerate corrupt data; writes go through
// safeLocalStorage and never throw.

const MOD = path.join(process.cwd(), 'public', 'assets', 'qbank-ai-map.js');
const STORAGE_KEY = 'MM_qbank_ai_map';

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

function failingStorage(initial = {}) {
  const base = memoryStorage(initial);
  return {
    getItem: base.getItem,
    setItem: () => { throw new Error('quota exceeded'); },
    removeItem: base.removeItem,
    clear: base.clear,
  };
}

// Minimal DOM so notifyStorageWriteFailure can render its warning banner.
function fakeDocument() {
  const appended = [];
  return {
    appended,
    body: { appendChild: (el) => appended.push(el) },
    getElementById: () => null,
    createElement: () => ({
      id: '',
      style: {},
      setAttribute() {},
      appendChild() {},
      addEventListener() {},
      remove() {},
    }),
  };
}

let mod;
async function load() {
  globalThis.localStorage = memoryStorage();
  mod = await import(pathToFileURL(MOD).href);
  return mod;
}

test('unknown bank reads the frozen defaults', async () => {
  const m = await load();
  assert.equal(Object.isFrozen(m.AI_BANK_DEFAULTS), true);
  assert.deepEqual(m.AI_BANK_DEFAULTS, { prefetch: false, libraryKey: null });
  assert.deepEqual(m.getBankAiSettings('missing-bank'), { prefetch: false, libraryKey: null });
  assert.equal(m.isBankPrefetchEnabled('missing-bank'), false);
  assert.equal(m.getBankLibraryKey('missing-bank'), null);
});

test('set merges with existing settings and persists', async () => {
  const m = await load();

  assert.deepEqual(m.setBankAiSettings('bank-a', { prefetch: true }), { prefetch: true, libraryKey: null });
  assert.deepEqual(m.readAiMap(), { 'bank-a': { prefetch: true, libraryKey: null } });

  assert.deepEqual(m.setBankAiSettings('bank-a', { libraryKey: 'lib-x' }), { prefetch: true, libraryKey: 'lib-x' });
  assert.deepEqual(m.getBankAiSettings('bank-a'), { prefetch: true, libraryKey: 'lib-x' });
  assert.equal(m.isBankPrefetchEnabled('bank-a'), true);
  assert.equal(m.getBankLibraryKey('bank-a'), 'lib-x');

  // Caller keys are trimmed; library keys too.
  m.setBankAiSettings('  bank-a  ', { libraryKey: '  lib-y  ' });
  assert.deepEqual(m.getBankAiSettings('bank-a'), { prefetch: true, libraryKey: 'lib-y' });
  assert.equal('  bank-a  ' in m.readAiMap(), false);

  // A different entry does not disturb the first one.
  m.setBankAiSettings('bank-b', { prefetch: true });
  assert.deepEqual(m.getBankAiSettings('bank-a'), { prefetch: true, libraryKey: 'lib-y' });
  assert.deepEqual(m.getBankAiSettings('bank-b'), { prefetch: true, libraryKey: null });
});

test('default entry is removed from storage', async () => {
  const m = await load();
  m.setBankAiSettings('bank-c', { prefetch: true, libraryKey: 'lib-z' });
  assert.deepEqual(m.readAiMap()['bank-c'], { prefetch: true, libraryKey: 'lib-z' });

  m.setBankAiSettings('bank-c', { prefetch: false, libraryKey: null });
  assert.equal('bank-c' in m.readAiMap(), false);
  assert.deepEqual(m.getBankAiSettings('bank-c'), { prefetch: false, libraryKey: null });
});

test('per-bank isolation and clear', async () => {
  const m = await load();
  m.setBankAiSettings('bank-1', { prefetch: true });
  m.setBankAiSettings('bank-2', { libraryKey: 'lib-2' });

  assert.deepEqual(m.getBankAiSettings('bank-1'), { prefetch: true, libraryKey: null });
  assert.deepEqual(m.getBankAiSettings('bank-2'), { prefetch: false, libraryKey: 'lib-2' });

  assert.equal(m.clearBankAi('bank-1'), true);
  assert.equal(m.clearBankAi('bank-1'), false);
  assert.deepEqual(m.readAiMap(), { 'bank-2': { prefetch: false, libraryKey: 'lib-2' } });
});

test('empty bank keys are rejected', async () => {
  const m = await load();
  assert.deepEqual(m.getBankAiSettings(''), { prefetch: false, libraryKey: null });
  assert.deepEqual(m.getBankAiSettings('   '), { prefetch: false, libraryKey: null });
  assert.deepEqual(m.setBankAiSettings('   ', { prefetch: true }), { prefetch: false, libraryKey: null });
  assert.equal(m.isBankPrefetchEnabled(''), false);
  assert.equal(m.getBankLibraryKey(''), null);
  assert.equal(m.clearBankAi(''), false);
  assert.deepEqual(m.readAiMap(), {});
});

test('corrupt or foreign stored data reads as defaults', async () => {
  const m = await load();

  globalThis.localStorage = memoryStorage({ [STORAGE_KEY]: '{not json' });
  assert.deepEqual(m.readAiMap(), {});

  globalThis.localStorage = memoryStorage({ [STORAGE_KEY]: '[1,2,3]' });
  assert.deepEqual(m.readAiMap(), {});

  globalThis.localStorage = memoryStorage({
    [STORAGE_KEY]: JSON.stringify({
      good: { prefetch: true, libraryKey: 'lib' },
      stringEntry: 'nope',
      arrayEntry: [],
      emptyEntry: {},
      '': { prefetch: true },
      defaultEntry: { prefetch: false, libraryKey: null },
      badFields: { prefetch: 'yes', libraryKey: 42 },
    }),
  });
  assert.deepEqual(m.readAiMap(), { good: { prefetch: true, libraryKey: 'lib' } });
  assert.deepEqual(m.getBankAiSettings('stringEntry'), { prefetch: false, libraryKey: null });
});

test('set reports the write outcome through a non-enumerable persisted flag', async () => {
  const m = await load();

  const stored = m.setBankAiSettings('bank-ok', { prefetch: true });
  assert.deepEqual(stored, { prefetch: true, libraryKey: null });
  assert.equal(stored.persisted, true);
  assert.equal(Object.keys(stored).includes('persisted'), false, 'the flag is not enumerable');
  assert.deepEqual({ ...stored }, { prefetch: true, libraryKey: null }, 'spreading never stores the flag');

  // No document stub here: notifyStorageWriteFailure must not render, so this
  // test cannot consume the warning banner throttle of the test that follows.
  globalThis.localStorage = failingStorage();
  const failed = m.setBankAiSettings('bank-x', { prefetch: true });
  assert.deepEqual(failed, { prefetch: true, libraryKey: null }, 'the merged settings are still returned');
  assert.equal(failed.persisted, false);
  assert.equal('persisted' in { ...failed }, false);
});

test('storage write failure returns false, notifies, and never throws', async () => {
  const m = await load();
  globalThis.localStorage = failingStorage();
  const doc = fakeDocument();
  globalThis.document = doc;

  try {
    assert.doesNotThrow(() => m.writeAiMap({ 'bank-x': { prefetch: true } }));
    assert.equal(m.writeAiMap({ 'bank-x': { prefetch: true } }), false);
    assert.equal(doc.appended.length >= 1, true);
    assert.equal(doc.appended[0].id, 'mm-storage-write-warning');

    // The merged result is still returned even when it cannot be stored.
    assert.deepEqual(m.setBankAiSettings('bank-x', { prefetch: true }), { prefetch: true, libraryKey: null });
    assert.equal(m.clearBankAi('bank-x'), false);
  } finally {
    delete globalThis.document;
  }
});
