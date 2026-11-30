const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// v0.14.11 — publisher → session-screen (appearance/skin) preference.
//
// The session screen used to be hardcoded per publisher (AMBOSS→amboss,
// UWorld/NBME→nbme, others→mingming). The user now picks a default screen per
// publisher in Preferences; unchosen defaults to MingMing for everyone. A
// manifest-declared `appearance` is a resource-level author choice and is
// handled by the caller (qbank appearanceForBank) above this preference.

const MOD = path.join(process.cwd(), 'public', 'assets', 'qbank-appearance-map.js');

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

async function load() {
  globalThis.localStorage = memoryStorage();
  return import(pathToFileURL(MOD).href);
}

test('unchosen publisher defaults to MingMing (no hardcoded mapping)', async () => {
  const { resolveAppearanceChoice, readAppearanceMap, DEFAULT_APPEARANCE } = await load();
  assert.equal(DEFAULT_APPEARANCE, 'mingming');
  assert.equal(resolveAppearanceChoice('UWorld', readAppearanceMap()), null);
  assert.equal(resolveAppearanceChoice('AMBOSS', readAppearanceMap()), null);
  assert.equal(resolveAppearanceChoice('NBME', readAppearanceMap()), null);
  assert.equal(resolveAppearanceChoice('Mehlman', {}), null);
});

test('saving a choice returns it for that publisher (case/space insensitive)', async () => {
  const { setAppearanceLink, clearAppearanceLink, resolveAppearanceChoice, readAppearanceMap } = await load();

  assert.equal(setAppearanceLink('UWorld', 'nbme'), true);
  assert.equal(resolveAppearanceChoice('uworld', readAppearanceMap()), 'nbme');
  assert.equal(resolveAppearanceChoice('  UWorld ', readAppearanceMap()), 'nbme');
  assert.deepEqual(readAppearanceMap().uworld, { publisher: 'UWorld', appearance: 'nbme' });

  assert.equal(setAppearanceLink('AMBOSS', 'amboss'), true);
  assert.equal(resolveAppearanceChoice('amboss', readAppearanceMap()), 'amboss');

  // Clear falls back to unchosen (default mingming at the caller).
  assert.equal(clearAppearanceLink('UWorld'), true);
  assert.equal(resolveAppearanceChoice('UWorld', readAppearanceMap()), null);
});

test('invalid appearances are rejected and never stored', async () => {
  const { setAppearanceLink, readAppearanceMap, resolveAppearanceChoice } = await load();
  assert.equal(setAppearanceLink('UWorld', 'uworld'), false);
  assert.equal(setAppearanceLink('UWorld', 'bogus'), false);
  assert.deepEqual(readAppearanceMap(), {});
  assert.equal(resolveAppearanceChoice('UWorld', readAppearanceMap()), null);
});

test('stored map tolerates malformed data', async () => {
  globalThis.localStorage = memoryStorage({ MM_qbank_appearance_map: '{not json' });
  const mod = await import(pathToFileURL(MOD).href);
  assert.deepEqual(mod.readAppearanceMap(), {});

  globalThis.localStorage = memoryStorage({
    MM_qbank_appearance_map: JSON.stringify({
      uworld: { publisher: 'UWorld', appearance: 'nbme' },
      bad: { publisher: 'X', appearance: 'bogus' },
      '': { publisher: 'Y', appearance: 'amboss' },
    }),
  });
  const mod2 = await import(pathToFileURL(MOD).href);
  assert.deepEqual(mod2.readAppearanceMap(), { uworld: { publisher: 'UWorld', appearance: 'nbme' } });
});

test('identity helpers group installed qbanks by publisher for the picker', async () => {
  const { listQbankIdentities } = await load();
  const rows = listQbankIdentities([
    qbank('u1', 'UWorld', 'UWorld Step 2'),
    qbank('u2', 'uworld', 'UWorld Step 3'),
    qbank('m1', 'Mehlman', 'Mehlman Step2'),
    { id: 'nm', type: 'qbank', name: 'No Manifest Bank', manifest: { type: 'qbank' } },
  ]);
  assert.deepEqual(rows.map(r => r.label), ['Mehlman', 'No Manifest Bank', 'UWorld']);
  assert.equal(rows.find(r => r.label === 'UWorld').bankNames.length, 2);
});
