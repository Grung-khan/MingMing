// AI model preference contract for geminiService.js and the Settings -> AI card.
//
// The preferred model is a stored string in MM_ai_settings. A known model id is
// tried first, the rest of the chain follows in order, and an unknown id means
// Auto. geminiService.js is an ES module with runtime imports, so it is loaded
// as a copy with those imports stripped and the real LS_KEYS injected (same
// loader as ai-settings-merge.test.cjs), then driven with a stubbed localStorage.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_PATH = path.join(ASSETS, 'geminiService.js');
const SETTINGS_PATH = path.join(ASSETS, 'UserSettings.js');
const CONSTANTS_PATH = path.join(ASSETS, 'constants.js');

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
    `${source}\nreturn { geminiClient, DEFAULT_AI_SETTINGS, GEMINI_MODEL_CHAIN };`
  );
  const loaded = factory(LS_KEYS, loggerStub, () => {});
  return { ...loaded, LS_KEYS, store };
}

test('getModelOptions returns the known chain and a fresh copy', async () => {
  const { geminiClient, GEMINI_MODEL_CHAIN } = await loadModule();
  assert.deepEqual(geminiClient.getModelOptions(), GEMINI_MODEL_CHAIN);
  const options = geminiClient.getModelOptions();
  options.pop();
  assert.deepEqual(geminiClient.getModelOptions(), GEMINI_MODEL_CHAIN, 'callers cannot mutate the chain');
});

test('a valid preferred model is first and the chain has no duplicates', async () => {
  const { geminiClient, GEMINI_MODEL_CHAIN } = await loadModule();
  assert.equal(geminiClient.saveSettings({ preferredModel: 'gemini-2.5-flash' }), true);
  const models = geminiClient.getAvailableModels();
  assert.equal(models[0], 'gemini-2.5-flash', 'the preferred model is tried first');
  assert.equal(new Set(models).size, models.length, 'no duplicates');
  assert.equal(models.length, GEMINI_MODEL_CHAIN.length, 'every model is still available');
  assert.deepEqual(models, ['gemini-2.5-flash', 'gemini-3.1-flash-lite-preview', 'gemini-2.5-flash-lite']);
});

test('a safe but unknown preferred model is kept and tried first', async () => {
  const { geminiClient, store, LS_KEYS, GEMINI_MODEL_CHAIN } = await loadModule();
  store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ preferredModel: 'gemini-99-ultra' }));
  assert.equal(geminiClient.getSettings().preferredModel, 'gemini-99-ultra', 'a safe id is kept');
  assert.deepEqual(geminiClient.getAvailableModels(), ['gemini-99-ultra', ...GEMINI_MODEL_CHAIN]);
  geminiClient.saveSettings({ preferredModel: 'bad model!' });
  assert.equal(geminiClient.getSettings().preferredModel, '', 'an unsafe id sanitizes to Auto');
  assert.deepEqual(geminiClient.getAvailableModels(), GEMINI_MODEL_CHAIN);
});

test('a rate-limited preferred model is skipped and the next chain model is used', async () => {
  const { geminiClient } = await loadModule();
  geminiClient.saveSettings({ preferredModel: 'gemini-2.5-flash-lite' });
  geminiClient.markRateLimited('gemini-2.5-flash-lite');
  const models = geminiClient.getAvailableModels();
  assert.ok(!models.includes('gemini-2.5-flash-lite'), 'the limited model is filtered out');
  assert.equal(models[0], 'gemini-3.1-flash-lite-preview', 'the next chain model takes over');
  assert.deepEqual(models, ['gemini-3.1-flash-lite-preview', 'gemini-2.5-flash']);
});

test('settings merge preserves preferredModel across unrelated saves', async () => {
  const { geminiClient, DEFAULT_AI_SETTINGS } = await loadModule();
  assert.equal(DEFAULT_AI_SETTINGS.preferredModel, '', 'the default is Auto');
  geminiClient.saveSettings({ preferredModel: 'gemini-2.5-flash' });
  geminiClient.saveSettings({ enabled: true, apiKey: 'AIzaSy_model_choice_key_1234567890' });
  geminiClient.saveSettings({ persistExplanations: true });
  assert.equal(geminiClient.getSettings().preferredModel, 'gemini-2.5-flash');
});

test('the model row wraps and the select ellipsizes on narrow screens', () => {
  const source = fs.readFileSync(SETTINGS_PATH, 'utf8');
  assert.match(
    source,
    /className: "flex flex-wrap items-start justify-between gap-4 pt-3"/,
    'the model row may wrap'
  );
  assert.match(
    source,
    /className: "mm-themed-select w-full rounded-lg px-2 py-1\.5 text-xs sm:w-auto"/,
    'the select is full width until sm'
  );
  assert.match(source, /maxWidth: "min\(240px, 60vw\)"/, 'the select width is capped');
  assert.match(source, /textOverflow: "ellipsis"/, 'long model ids ellipsize');
  assert.match(
    source,
    /className: "max-w-full break-words text-right text-\[10px\]"/,
    'the refresh note wraps instead of clipping'
  );
});

test('the AI features card renders the model select and saves the choice', () => {
  const source = fs.readFileSync(SETTINGS_PATH, 'utf8');
  assert.match(source, /Ae\.getModelOptions\(\)/, 'options come from the service');
  assert.match(source, /Ae\.saveSettings\(\{\s*preferredModel: next\s*\}\)/, 'the choice is saved');
  assert.match(source, /Auto \(recommended\)/, 'Auto is offered');
  assert.match(source, /value: preferredModel/, 'the select is bound to the stored preference');
  assert.match(source, /t\.preferredModel/, 'the initial value comes from getSettings()');
  assert.match(
    source,
    /Auto uses the fastest available model and falls back if one is rate-limited\./,
    'the description explains Auto'
  );
});
