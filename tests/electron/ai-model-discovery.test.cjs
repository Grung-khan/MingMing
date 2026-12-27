// AI model discovery contract for geminiService.js and the Settings -> AI card.
//
// listRemoteModels() reads the Gemini model list for the saved key, keeps only
// usable generateContent models, caches them for the session, and never leaks
// the key in an error. The preferred model is any safe id, not only a chain
// member. geminiService.js is an ES module with runtime imports, so it is loaded
// as a copy with those imports stripped and the real LS_KEYS injected (same
// loader as ai-model-selection.test.cjs).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_PATH = path.join(ASSETS, 'geminiService.js');
const SETTINGS_PATH = path.join(ASSETS, 'UserSettings.js');
const CONSTANTS_PATH = path.join(ASSETS, 'constants.js');
const API_KEY = 'AIzaSy_discovery_test_key_1234567890';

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

async function loadClient(settings = { enabled: true, apiKey: API_KEY }) {
  const LS_KEYS = await loadKeys();
  installLocalStorage();
  localStorage.setItem(LS_KEYS.AI_SETTINGS, JSON.stringify(settings));
  let source = fs.readFileSync(MODULE_PATH, 'utf8');
  source = source.replace(/^import .*;\s*$/gm, '');
  source = source.replace(/^export \{[^}]*\};?\s*$/m, '');
  const factory = new Function('n', 'i', 'notifyStorageWriteFailure', `${source}\nreturn geminiClient;`);
  return factory(LS_KEYS, loggerStub, () => {});
}

const realFetch = globalThis.fetch;
test.after(() => setGlobal('fetch', realFetch));

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
    text: async () => JSON.stringify(payload),
  };
}

// Routes every request through a handler and records the URL + init it saw.
function stubFetch(handler) {
  const calls = [];
  setGlobal('fetch', async (url, init = {}) => {
    const entry = { url: String(url), init };
    calls.push(entry);
    return handler(entry, calls.length);
  });
  return calls;
}

const model = (name, methods, displayName) => ({
  name: `models/${name}`,
  displayName: displayName || name,
  supportedGenerationMethods: methods,
});

const PAGE_ONE = {
  models: [
    model('gemini-2.5-flash', ['generateContent', 'countTokens'], 'Gemini 2.5 Flash'),
    model('gemini-embedding-001', ['embedContent']),
    model('gemini-2.5-pro', ['generateContent'], 'Gemini 2.5 Pro'),
    model('gemini-2.5-flash', ['generateContent'], 'Gemini 2.5 Flash duplicate'),
    model('aqa', ['generateContent']),
    model('imagen-4.0-generate-001', ['generateContent']),
    model('veo-3.0-generate-preview', ['generateContent']),
    model('gemma-3-27b-it', ['generateContent']),
    model('gemini-2.0-flash', ['countTokens']),
    model('gemini-embedding-2', ['generateContent']),
  ],
  nextPageToken: 'page-2',
};

const PAGE_TWO = {
  models: [
    model('gemini-3.1-flash-lite-preview', ['generateContent'], 'Gemini 3.1 Flash Lite Preview'),
    model('gemini-2.5-flash', ['generateContent'], 'Gemini 2.5 Flash again'),
  ],
};

const pagedHandler = entry => (entry.url.includes('pageToken=page-2') ? jsonResponse(PAGE_TWO) : jsonResponse(PAGE_ONE));

test('listRemoteModels filters, strips models/, dedupes and follows one page token', async () => {
  const client = await loadClient();
  const calls = stubFetch(pagedHandler);
  const models = await client.listRemoteModels();
  assert.deepEqual(
    models.map(entry => entry.id),
    ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-3.1-flash-lite-preview'],
    'only gemini generateContent ids survive, sorted and deduped'
  );
  assert.equal(models.find(entry => entry.id === 'gemini-2.5-flash').displayName, 'Gemini 2.5 Flash');
  assert.equal(calls.length, 2, 'the second page is fetched through nextPageToken');
  assert.match(calls[0].url, /\/v1beta\/models$/);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.match(calls[1].url, /\/v1beta\/models\?pageToken=page-2$/);
  assert.doesNotMatch(calls[1].url, /[?&]key=/);
  assert.equal(calls[1].init.headers['x-goog-api-key'], API_KEY);
});

test('the discovered list is cached for the session and force refetches it', async () => {
  const client = await loadClient();
  const calls = stubFetch(pagedHandler);
  await client.listRemoteModels();
  assert.equal(calls.length, 2);
  const cached = await client.listRemoteModels();
  assert.equal(calls.length, 2, 'a cached call does not fetch again');
  assert.deepEqual(cached.map(entry => entry.id), client.getDiscoveredModels().map(entry => entry.id));
  await client.listRemoteModels(true);
  assert.equal(calls.length, 4, 'force bypasses the cache');
});

test('getDiscoveredModels is empty before the first refresh', async () => {
  const client = await loadClient();
  assert.deepEqual(client.getDiscoveredModels(), []);
});

test('a 403 throws the short message and never includes the key', async () => {
  const client = await loadClient();
  stubFetch(() => jsonResponse({ error: { message: 'forbidden' } }, 403));
  await assert.rejects(client.listRemoteModels(), error => {
    assert.equal(error.message, 'Invalid or unauthorized Gemini API key.');
    assert.ok(!error.message.includes(API_KEY), 'the key is not in the error');
    return true;
  });
  assert.deepEqual(client.getDiscoveredModels(), [], 'a failed refresh caches nothing');
});

test('a network failure throws a short message without the key', async () => {
  const client = await loadClient();
  setGlobal('fetch', async () => {
    throw new TypeError(`fetch failed for https://example.test/ (leaked ${API_KEY})`);
  });
  await assert.rejects(client.listRemoteModels(), error => {
    assert.ok(!error.message.includes(API_KEY), 'the key is not in the error');
    assert.ok(!error.message.includes('example.test'), 'the URL is not in the error');
    return true;
  });
});

test('preferredModel accepts a safe non-chain id and rejects unsafe ids', async () => {
  const client = await loadClient();
  assert.equal(client.saveSettings({ preferredModel: 'gemini-9.9-pro-experimental' }), true);
  assert.equal(client.getSettings().preferredModel, 'gemini-9.9-pro-experimental');
  assert.equal(client.getAvailableModels()[0], 'gemini-9.9-pro-experimental', 'a non-chain preference is tried first');
  client.saveSettings({ preferredModel: 'not a/model id' });
  assert.equal(client.getSettings().preferredModel, '', 'unsafe ids mean Auto');
  client.saveSettings({ preferredModel: 'x'.repeat(81) });
  assert.equal(client.getSettings().preferredModel, '', 'over-long ids mean Auto');
});

test('getAvailableModels puts the preference first, then the chain, deduped', async () => {
  const client = await loadClient();
  const chain = client.getModelOptions();
  client.saveSettings({ preferredModel: chain[1] });
  const models = client.getAvailableModels();
  assert.deepEqual(models, [chain[1], chain[0], chain[2]], 'preferred first, chain order kept, no duplicates');
  assert.equal(new Set(models).size, models.length);
  client.saveSettings({ preferredModel: 'gemini-outside-chain' });
  assert.deepEqual(client.getAvailableModels(), ['gemini-outside-chain', ...chain]);
});

test('the Settings AI card renders the Refresh action without a new storage key', async () => {
  const source = fs.readFileSync(SETTINGS_PATH, 'utf8');
  assert.match(source, /children: refreshingModels \? "Refreshing…" : "Refresh"/, 'a Refresh button exists');
  assert.match(source, /Ae\.listRemoteModels\(\s*(?:!0|true)\s*\)/, 'Refresh forces a fetch');
  assert.match(source, /new Set\(\[ \.\.\.Ae\.getModelOptions\(\), \.\.\.discovered\.map/, 'discovered models merge with the chain');
  assert.match(source, /preferredModel && !modelOptions\.includes\(preferredModel\)/, 'the saved model is always an option');
  assert.match(source, /Auto \(recommended\)/, 'Auto stays first');
  assert.match(source, /setModelRefreshNote\(`\$\{discovered\.length\} models`\)/, 'the count is shown on success');
  const constants = fs.readFileSync(CONSTANTS_PATH, 'utf8');
  assert.doesNotMatch(constants, /DISCOVERED_MODELS|REMOTE_MODELS|MODEL_LIST/, 'no new localStorage key');
});
