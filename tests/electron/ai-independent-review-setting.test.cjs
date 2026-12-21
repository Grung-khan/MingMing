// The Independent review setting.
//
// It is a boolean AI setting (default off) plus the conditional prompt wording
// that lets the AI answer without the official answer. geminiService.js is
// loaded as a copy with its runtime imports stripped and the real LS_KEYS
// injected (same loader as ai-settings-merge.test.cjs), then driven with a
// stubbed localStorage. The prompt registry is imported with a small
// localStorage stub (same approach as ai-prompt-registry.test.cjs).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const GEMINI_PATH = path.join(ASSETS, 'geminiService.js');
const USER_SETTINGS_PATH = path.join(ASSETS, 'UserSettings.js');
const REGISTRY_PATH = path.join(ASSETS, 'ai-prompt-registry.js');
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

let registryPromise = null;
function loadRegistry() {
  if (!registryPromise) {
    installLocalStorage();
    registryPromise = import(pathToFileURL(REGISTRY_PATH).href);
  }
  return registryPromise;
}

test('independent review defaults to false', async () => {
  const { DEFAULT_AI_SETTINGS, geminiClient } = await loadGemini();
  assert.equal(DEFAULT_AI_SETTINGS.independentReview, false);
  assert.equal(geminiClient.getSettings().independentReview, false);
});

test('stored independent review values are sanitized to a boolean', async () => {
  const { geminiClient, store, LS_KEYS } = await loadGemini();
  for (const raw of ['yes', 1, null, [], {}]) {
    store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ independentReview: raw }));
    assert.equal(geminiClient.getSettings().independentReview, false, `stored ${JSON.stringify(raw)}`);
  }
  store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ independentReview: true }));
  assert.equal(geminiClient.getSettings().independentReview, true);
});

test('a partial patch preserves the independent review choice', async () => {
  const { geminiClient } = await loadGemini();
  assert.equal(geminiClient.saveSettings({ independentReview: true }), true);
  assert.equal(geminiClient.saveSettings({ enabled: true }), true);
  assert.equal(geminiClient.getSettings().independentReview, true, 'a later save keeps the earlier choice');
  assert.equal(geminiClient.saveSettings({ independentReview: false }), true);
  assert.equal(geminiClient.getSettings().independentReview, false);
});

test('the AI settings card renders and saves the independent review switch', () => {
  const source = fs.readFileSync(USER_SETTINGS_PATH, 'utf8');
  assert.match(source, /independentReview/, 'reads the setting');
  assert.match(source, /Independent review/, 'shows the label');
  assert.match(source, /Applies to AI explanations and chat\./, 'shows the description');
  assert.match(
    source,
    /saveSettings\(\{[^}]*independentReview:\s*next[^}]*\}\)/s,
    'saves the next value'
  );
});

test('the authoritative-answer chat guardrail is conditional', async () => {
  const { CHAT_GUARDRAILS } = await loadRegistry();
  assert.match(
    CHAT_GUARDRAILS,
    /When a marked answer and provided explanation are supplied, they are authoritative\./
  );
  assert.doesNotMatch(
    CHAT_GUARDRAILS,
    /The marked answer and provided explanation are authoritative\./,
    'no unconditional authority claim is left'
  );
});

test('the explanation style forbids assuming an answer under independent review', async () => {
  const { PROMPT_IDS, PROMPT_DEFINITIONS, validatePromptTemplate } = await loadRegistry();
  const id = PROMPT_IDS.EXPLANATION_STYLE;
  const template = PROMPT_DEFINITIONS[id].defaultTemplate;

  assert.match(template, /If no correct answer is supplied \(independent review\), do not assume any option is correct/);
  assert.match(template, /state when the evidence is ambiguous/);
  assert.deepEqual(validatePromptTemplate(id, template), {
    ok: true,
    errors: [],
    unknownVariables: [],
    missingVariables: [],
  });
});
