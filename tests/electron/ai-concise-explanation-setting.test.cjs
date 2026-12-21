// The Short AI explanations setting.
//
// It is an independent boolean AI setting (default off). geminiService.js is
// loaded as a copy with its runtime imports stripped and the real LS_KEYS
// injected (same loader as ai-settings-merge.test.cjs), then driven with a
// stubbed localStorage. The AI settings card is checked at source level.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const GEMINI_PATH = path.join(ASSETS, 'geminiService.js');
const USER_SETTINGS_PATH = path.join(ASSETS, 'UserSettings.js');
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

async function loadGemini() {
  const LS_KEYS = await loadKeys();
  const store = installLocalStorage();
  let source = fs.readFileSync(GEMINI_PATH, 'utf8');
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

test('concise explanations defaults to false', async () => {
  const { DEFAULT_AI_SETTINGS, geminiClient } = await loadGemini();
  assert.equal(DEFAULT_AI_SETTINGS.conciseExplanations, false);
  assert.equal(geminiClient.getSettings().conciseExplanations, false);
});

test('stored concise explanation values are sanitized to a boolean', async () => {
  const { geminiClient, store, LS_KEYS } = await loadGemini();
  for (const raw of ['yes', 1, null, [], {}]) {
    store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ conciseExplanations: raw }));
    assert.equal(
      geminiClient.getSettings().conciseExplanations,
      false,
      `stored ${JSON.stringify(raw)}`
    );
  }
  store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ conciseExplanations: true }));
  assert.equal(geminiClient.getSettings().conciseExplanations, true);
});

test('a partial patch preserves the concise explanation choice', async () => {
  const { geminiClient } = await loadGemini();
  assert.equal(geminiClient.saveSettings({ conciseExplanations: true }), true);
  assert.equal(geminiClient.saveSettings({ enabled: true }), true);
  assert.equal(
    geminiClient.getSettings().conciseExplanations,
    true,
    'a later save keeps the earlier choice'
  );
  assert.equal(geminiClient.saveSettings({ conciseExplanations: false }), true);
  assert.equal(geminiClient.getSettings().conciseExplanations, false);
});

test('the AI settings card renders and saves the concise explanation switch', () => {
  const source = fs.readFileSync(USER_SETTINGS_PATH, 'utf8');
  assert.match(source, /conciseExplanations/, 'reads the setting');
  assert.match(source, /Short AI explanations/, 'shows the label');
  assert.match(
    source,
    /Aim for 120-180 words instead of 300-500, keeping the same structure, tone and teaching method\. The educational objective and references stay\./,
    'shows the description'
  );
  assert.match(
    source,
    /saveSettings\(\{[^}]*conciseExplanations:\s*next[^}]*\}\)/s,
    'saves the next value'
  );
});

test('the switch is independent of the AI enable toggle', () => {
  const source = fs.readFileSync(USER_SETTINGS_PATH, 'utf8');
  assert.match(
    source,
    /\[conciseExplanations, setConciseExplanations\] = r\.useState\(!!t\.conciseExplanations\)/,
    'keeps its own state'
  );
  assert.match(
    source,
    /checked: conciseExplanations,/,
    'the switch is bound to its own state, not the AI enable state'
  );
});

test('the medical disclaimer is untouched', () => {
  const source = fs.readFileSync(USER_SETTINGS_PATH, 'utf8');
  assert.match(
    source,
    /AI-generated content can be wrong, incomplete, or outdated\. It is for medical education and study only, not medical advice, diagnosis, or treatment\. Always verify against the provided explanation, the source article, or a clinician\./
  );
});
