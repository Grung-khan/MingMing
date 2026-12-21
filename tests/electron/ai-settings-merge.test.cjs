// AI settings merge contract for geminiService.js.
//
// MM_ai_settings is read/written as one object, so every save must merge over
// the current effective settings instead of replacing them. geminiService.js is
// an ES module with runtime imports, so it is loaded as a copy with those
// imports stripped and the real LS_KEYS injected (same loader as
// gemini-transport.test.cjs), then driven with a stubbed localStorage.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_PATH = path.join(ASSETS, 'geminiService.js');
const CONSTANTS_PATH = path.join(ASSETS, 'constants.js');

const DEFAULTS = {
  enabled: false,
  apiKey: '',
  additionalApiKeys: [],
  persistExplanations: false,
  libraryGrounding: true,
  sendImages: true,
  preferredModel: '',
  independentReview: false,
  conciseExplanations: false,
  onlineSources: false,
};

const loggerStub = { info() {}, warn() {}, error() {}, action() {}, debug() {} };

let cachedKeys = null;
async function loadKeys() {
  if (!cachedKeys) cachedKeys = (await import(pathToFileURL(CONSTANTS_PATH).href)).LS_KEYS;
  return cachedKeys;
}

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function installLocalStorage() {
  const store = new Map();
  setGlobal('localStorage', {
    getItem: key => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key),
    clear: () => store.clear(),
    key: index => [...store.keys()][index] ?? null,
    get length() {
      return store.size;
    },
  });
  return store;
}

async function loadModule() {
  const LS_KEYS = await loadKeys();
  const store = installLocalStorage();
  let source = fs.readFileSync(MODULE_PATH, 'utf8');
  source = source.replace(/^import .*;\s*$/gm, '');
  source = source.replace(/^export \{[^}]*\};?\s*$/m, '');
  const factory = new Function(
    'n',
    'i',
    'notifyStorageWriteFailure',
    `${source}\nreturn { geminiClient, DEFAULT_AI_SETTINGS };`
  );
  const loaded = factory(LS_KEYS, loggerStub, () => {});
  return { ...loaded, LS_KEYS, store };
}

test('DEFAULT_AI_SETTINGS is frozen and holds the full settings shape', async () => {
  const { DEFAULT_AI_SETTINGS } = await loadModule();
  assert.ok(Object.isFrozen(DEFAULT_AI_SETTINGS), 'defaults must be frozen');
  assert.deepEqual({ ...DEFAULT_AI_SETTINGS }, DEFAULTS);
});

test('empty storage returns the defaults', async () => {
  const { geminiClient } = await loadModule();
  assert.deepEqual(geminiClient.getSettings(), DEFAULTS);
});

test('corrupt or non-object storage returns the defaults', async () => {
  const { geminiClient, store, LS_KEYS } = await loadModule();
  for (const raw of ['{not json', 'null', '42', '"text"', '[]', 'true']) {
    store.set(LS_KEYS.AI_SETTINGS, raw);
    assert.deepEqual(geminiClient.getSettings(), DEFAULTS, `stored ${raw}`);
  }
});

test('wrong-typed stored fields fall back to their default type', async () => {
  const { geminiClient, store, LS_KEYS } = await loadModule();
  store.set(
    LS_KEYS.AI_SETTINGS,
    JSON.stringify({
      enabled: 'yes',
      apiKey: 123,
      additionalApiKeys: 'nope',
      persistExplanations: 1,
      libraryGrounding: null,
      sendImages: 'true',
    })
  );
  assert.deepEqual(geminiClient.getSettings(), DEFAULTS);
});

test('a partial patch preserves unrelated fields', async () => {
  const { geminiClient } = await loadModule();
  assert.equal(geminiClient.saveSettings({ persistExplanations: true, libraryGrounding: false }), true);
  assert.equal(geminiClient.saveSettings({ enabled: true }), true);
  const settings = geminiClient.getSettings();
  assert.equal(settings.enabled, true);
  assert.equal(settings.persistExplanations, true, 'earlier field survives a later save');
  assert.equal(settings.libraryGrounding, false, 'earlier field survives a later save');
  assert.equal(settings.sendImages, true);
});

test('the legacy three-field save preserves newer fields', async () => {
  const { geminiClient } = await loadModule();
  geminiClient.saveSettings({ persistExplanations: true, libraryGrounding: false, sendImages: false });
  const mainKey = 'AIzaSy_main_key_1234567890';
  const extraKey = 'AIzaSy_extra_key_1234567890';
  assert.equal(geminiClient.saveSettings({ enabled: true, apiKey: mainKey, additionalApiKeys: [extraKey] }), true);
  const settings = geminiClient.getSettings();
  assert.equal(settings.persistExplanations, true);
  assert.equal(settings.libraryGrounding, false);
  assert.equal(settings.sendImages, false);
  assert.equal(settings.apiKey, mainKey);
  assert.deepEqual(settings.additionalApiKeys, [extraKey]);
});

test('additionalApiKeys is sanitized to strings only', async () => {
  const { geminiClient, store, LS_KEYS } = await loadModule();
  store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ additionalApiKeys: ['a', 1, null, {}, 'b', true] }));
  assert.deepEqual(geminiClient.getSettings().additionalApiKeys, ['a', 'b']);
  geminiClient.saveSettings({ additionalApiKeys: ['c', 2, false, 'd'] });
  assert.deepEqual(geminiClient.getSettings().additionalApiKeys, ['c', 'd']);
});

test('an invalid patch writes nothing and returns false', async () => {
  const { geminiClient, store, LS_KEYS } = await loadModule();
  geminiClient.saveSettings({ enabled: true, apiKey: 'AIzaSy_initial_key_1234567890' });
  const before = store.get(LS_KEYS.AI_SETTINGS);
  for (const patch of [null, undefined, 'text', 5, true, [], new Date(), () => {}]) {
    assert.equal(geminiClient.saveSettings(patch), false, `patch ${String(patch)}`);
    assert.equal(store.get(LS_KEYS.AI_SETTINGS), before, `patch ${String(patch)} must not write`);
  }
});

test('isAvailable still requires enabled and a key longer than 10 characters', async () => {
  const { geminiClient } = await loadModule();
  assert.equal(geminiClient.isAvailable(), false);
  geminiClient.saveSettings({ enabled: true, apiKey: '1234567890' });
  assert.equal(geminiClient.isAvailable(), false, '10 characters is not enough');
  geminiClient.saveSettings({ apiKey: '12345678901' });
  assert.equal(geminiClient.isAvailable(), true, '11 characters is enough');
  geminiClient.saveSettings({ enabled: false });
  assert.equal(geminiClient.isAvailable(), false);
});

test('key getters read the merged settings', async () => {
  const { geminiClient } = await loadModule();
  const mainKey = 'AIzaSy_main_key_1234567890';
  const extraKey = 'AIzaSy_extra_key_1234567890';
  geminiClient.saveSettings({ apiKey: mainKey, additionalApiKeys: ['short', extraKey] });
  assert.equal(geminiClient.getApiKey(), mainKey);
  assert.deepEqual(geminiClient.getAllApiKeys(), [mainKey, extraKey]);
  assert.equal(geminiClient.getNextAvailableApiKey(), mainKey);
});

test('the storage key remains exactly LS_KEYS.AI_SETTINGS', async () => {
  const { geminiClient, store, LS_KEYS } = await loadModule();
  assert.equal(LS_KEYS.AI_SETTINGS, 'MM_ai_settings');
  geminiClient.saveSettings({ enabled: true });
  assert.deepEqual([...store.keys()], [LS_KEYS.AI_SETTINGS]);
  assert.deepEqual(JSON.parse(store.get(LS_KEYS.AI_SETTINGS)), { ...DEFAULTS, enabled: true });
});

test('getSettings never throws when storage access fails', async () => {
  const { geminiClient } = await loadModule();
  setGlobal('localStorage', {
    getItem() {
      throw new Error('storage denied');
    },
  });
  assert.deepEqual(geminiClient.getSettings(), DEFAULTS);
  assert.equal(geminiClient.isAvailable(), false);
});

test('saveSettings returns false when the write fails', async () => {
  const { geminiClient } = await loadModule();
  setGlobal('localStorage', {
    getItem: () => null,
    setItem() {
      throw new Error('quota exceeded');
    },
  });
  assert.equal(geminiClient.saveSettings({ enabled: true }), false);
});
