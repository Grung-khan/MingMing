const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// v0.14.11 — publisher → session-screen (appearance/skin) preference.
//
// The session screen used to be hardcoded per publisher. The user now picks a
// default screen per publisher in Preferences; unchosen defaults to MingMing
// for everyone. A manifest-declared `appearance` is a resource-level author
// choice and is handled by the caller (qbank appearanceForBank) above this
// preference. Skin values are canonical ("study", "exam", "mingming"); legacy
// persisted values normalise on read.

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
  assert.equal(resolveAppearanceChoice('ExampleBank', readAppearanceMap()), null);
  assert.equal(resolveAppearanceChoice('AlphaBank', readAppearanceMap()), null);
  assert.equal(resolveAppearanceChoice('BetaBank', readAppearanceMap()), null);
  assert.equal(resolveAppearanceChoice('LocalBank', {}), null);
});

test('saving a choice returns it for that publisher (case/space insensitive)', async () => {
  const { setAppearanceLink, clearAppearanceLink, resolveAppearanceChoice, readAppearanceMap } = await load();

  assert.equal(setAppearanceLink('ExampleBank', 'exam'), true);
  assert.equal(resolveAppearanceChoice('examplebank', readAppearanceMap()), 'exam');
  assert.equal(resolveAppearanceChoice('  ExampleBank ', readAppearanceMap()), 'exam');
  assert.deepEqual(readAppearanceMap().examplebank, { publisher: 'ExampleBank', appearance: 'exam' });

  assert.equal(setAppearanceLink('AlphaBank', 'study'), true);
  assert.equal(resolveAppearanceChoice('alphabank', readAppearanceMap()), 'study');

  // Clear falls back to unchosen (default mingming at the caller).
  assert.equal(clearAppearanceLink('ExampleBank'), true);
  assert.equal(resolveAppearanceChoice('ExampleBank', readAppearanceMap()), null);
});

test('legacy appearance values are stored and resolved canonically', async () => {
  const { setAppearanceLink, resolveAppearanceChoice, readAppearanceMap } = await load();

  assert.equal(setAppearanceLink('ExampleBank', 'nbme'), true);
  assert.equal(resolveAppearanceChoice('ExampleBank', readAppearanceMap()), 'exam');
  assert.deepEqual(readAppearanceMap().examplebank, { publisher: 'ExampleBank', appearance: 'exam' });

  assert.equal(setAppearanceLink('AlphaBank', 'amboss'), true);
  assert.equal(resolveAppearanceChoice('AlphaBank', readAppearanceMap()), 'study');

  // Pre-existing stored legacy values normalise on read.
  globalThis.localStorage = memoryStorage({
    MM_qbank_appearance_map: JSON.stringify({
      examplebank: { publisher: 'ExampleBank', appearance: 'nbme' },
      alphabank: { publisher: 'AlphaBank', appearance: 'amboss' },
    }),
  });
  const mod = await import(pathToFileURL(MOD).href);
  assert.deepEqual(mod.readAppearanceMap(), {
    examplebank: { publisher: 'ExampleBank', appearance: 'exam' },
    alphabank: { publisher: 'AlphaBank', appearance: 'study' },
  });
});

test('invalid appearances are rejected and never stored', async () => {
  const { setAppearanceLink, readAppearanceMap, resolveAppearanceChoice } = await load();
  assert.equal(setAppearanceLink('ExampleBank', 'uworld'), false);
  assert.equal(setAppearanceLink('ExampleBank', 'bogus'), false);
  assert.deepEqual(readAppearanceMap(), {});
  assert.equal(resolveAppearanceChoice('ExampleBank', readAppearanceMap()), null);
});

test('stored map tolerates malformed data', async () => {
  globalThis.localStorage = memoryStorage({ MM_qbank_appearance_map: '{not json' });
  const mod = await import(pathToFileURL(MOD).href);
  assert.deepEqual(mod.readAppearanceMap(), {});

  globalThis.localStorage = memoryStorage({
    MM_qbank_appearance_map: JSON.stringify({
      examplebank: { publisher: 'ExampleBank', appearance: 'nbme' },
      bad: { publisher: 'X', appearance: 'bogus' },
      '': { publisher: 'Y', appearance: 'study' },
    }),
  });
  const mod2 = await import(pathToFileURL(MOD).href);
  assert.deepEqual(mod2.readAppearanceMap(), { examplebank: { publisher: 'ExampleBank', appearance: 'exam' } });
});

test('identity helpers group installed qbanks by publisher for the picker', async () => {
  const { listQbankIdentities } = await load();
  const rows = listQbankIdentities([
    qbank('u1', 'ExampleBank', 'ExampleBank Step 2'),
    qbank('u2', 'examplebank', 'ExampleBank Step 3'),
    qbank('m1', 'LocalBank', 'LocalBank Step2'),
    { id: 'nm', type: 'qbank', name: 'No Manifest Bank', manifest: { type: 'qbank' } },
  ]);
  assert.deepEqual(rows.map(r => r.label), ['ExampleBank', 'LocalBank', 'No Manifest Bank']);
  assert.equal(rows.find(r => r.label === 'ExampleBank').bankNames.length, 2);
});
