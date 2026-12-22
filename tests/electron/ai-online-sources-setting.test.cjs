// Online sources (NCBI) setting contract.
//
// geminiService owns the setting (default off) inside MM_ai_settings; the
// Settings -> AI card only reads and patches it. The switch is disabled in the
// browser build because the NCBI request is a Tauri-only command. The session
// wiring is a later commit, so this file guards storage, sanitizing and UI
// anchors only.
//
// geminiService.js is an ES module with runtime imports, so it is loaded as a
// copy with those imports stripped and the real LS_KEYS injected (same loader
// as ai-settings-merge.test.cjs), then driven with a stubbed localStorage.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_PATH = path.join(ASSETS, 'geminiService.js');
const CONSTANTS_PATH = path.join(ASSETS, 'constants.js');
const SETTINGS_SRC = fs.readFileSync(path.join(ASSETS, 'UserSettings.js'), 'utf8');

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
    `${source}\nreturn { geminiClient, DEFAULT_AI_SETTINGS, sanitizeAiSettings };`
  );
  const loaded = factory(LS_KEYS, loggerStub, () => {});
  return { ...loaded, LS_KEYS, store };
}

// The privacy card is its own component, so this slice is exact.
const PRIVACY_CARD_SRC = (() => {
  const start = SETTINGS_SRC.indexOf('const AiPrivacyCard =');
  assert.ok(start >= 0, 'AiPrivacyCard is defined');
  const end = SETTINGS_SRC.indexOf('function AiSettingsPanel', start);
  assert.ok(end > start, 'AiPrivacyCard ends before AiSettingsPanel');
  return SETTINGS_SRC.slice(start, end);
})();

test('onlineSources defaults to false', async () => {
  const { DEFAULT_AI_SETTINGS, geminiClient } = await loadModule();
  assert.equal(DEFAULT_AI_SETTINGS.onlineSources, false);
  assert.equal(geminiClient.getSettings().onlineSources, false);
});

test('sanitize coerces non-booleans to false and keeps an explicit true', async () => {
  const { sanitizeAiSettings, geminiClient, store, LS_KEYS } = await loadModule();
  for (const raw of ['yes', 'true', 1, 0, null, {}, [], undefined]) {
    assert.equal(
      sanitizeAiSettings({ onlineSources: raw }).onlineSources,
      false,
      `sanitized ${String(raw)}`
    );
  }
  assert.equal(sanitizeAiSettings({ onlineSources: true }).onlineSources, true);
  store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ onlineSources: 'on' }));
  assert.equal(geminiClient.getSettings().onlineSources, false, 'stored garbage falls back');
  store.set(LS_KEYS.AI_SETTINGS, JSON.stringify({ onlineSources: true }));
  assert.equal(geminiClient.getSettings().onlineSources, true, 'stored true is read');
});

test('a partial patch preserves onlineSources and vice versa', async () => {
  const { geminiClient } = await loadModule();
  assert.equal(geminiClient.saveSettings({ onlineSources: true }), true);
  assert.equal(geminiClient.getSettings().enabled, false, 'saving it does not enable AI');
  geminiClient.saveSettings({ enabled: true, persistExplanations: true });
  assert.equal(geminiClient.getSettings().onlineSources, true, 'later saves keep it');
  geminiClient.saveSettings({ onlineSources: false });
  const settings = geminiClient.getSettings();
  assert.equal(settings.onlineSources, false);
  assert.equal(settings.enabled, true);
  assert.equal(settings.persistExplanations, true);
});

test('the setting adds no storage key', async () => {
  const { geminiClient, store, LS_KEYS } = await loadModule();
  geminiClient.saveSettings({ onlineSources: true });
  assert.deepEqual([...store.keys()], [LS_KEYS.AI_SETTINGS]);
  assert.equal(LS_KEYS.AI_SETTINGS, 'MM_ai_settings');
  for (const [name, value] of Object.entries(LS_KEYS)) {
    assert.doesNotMatch(String(value), /online|ncbi/i, `${name} is not a new key`);
  }
});

test('Settings -> AI renders the online-sources switch through geminiClient', () => {
  // geminiClient is imported as `Ae` in this file.
  assert.match(
    SETTINGS_SRC,
    /\[onlineSources, setOnlineSources\] = r\.useState\(!!t\.onlineSources\)/
  );
  assert.match(SETTINGS_SRC, /Ae\.saveSettings\(\{\s*onlineSources: next\s*\}\)/);
  // Label, state line, description and accessible switch name.
  assert.match(SETTINGS_SRC, /children: "Online sources \(NCBI\)"/);
  assert.match(SETTINGS_SRC, /checked: onlineSources,/, 'the switch conveys the state');
  assert.ok(
    SETTINGS_SRC.includes(
      'Let the AI search PubMed and PubMed Central. Off by default. Only derived search terms, the tool name, app version and a project contact email are sent to NCBI (US) - no libraries, files, notes, chat history or API keys. Do not search for patient identifiers.'
    ),
    'the online-sources description is rendered'
  );
  assert.match(SETTINGS_SRC, /"aria-label": "Online sources \(NCBI\)"/);
});

test('the online-sources switch is disabled without Tauri', () => {
  assert.match(SETTINGS_SRC, /const onlineSourcesAvailable = !!window\.__TAURI__;/);
  assert.match(SETTINGS_SRC, /disabled: !onlineSourcesAvailable/);
  assert.match(SETTINGS_SRC, /!onlineSourcesAvailable && e\.jsx\("p"/);
  assert.match(SETTINGS_SRC, /the browser build cannot reach NCBI/);
});

test('the online-sources switch stays usable while AI is disabled', () => {
  const handler = SETTINGS_SRC.match(/onCheckedChange: next => \{\s*setOnlineSources[\s\S]*?\n\s*\},/);
  assert.ok(handler, 'the online-sources switch has its own handler');
  // Independent of the AI enable toggle (state `a`), like the other rows.
  assert.doesNotMatch(handler[0], /\benabled\b/);
  assert.doesNotMatch(handler[0], /\ba\b/);
  assert.match(handler[0], /setOnlineSources\(next\)/);
  assert.match(handler[0], /Ae\.saveSettings\(/);
});

test('the privacy list ties online search terms to the setting', () => {
  assert.match(
    PRIVACY_CARD_SRC,
    /online search terms \(only when Online sources is on\)/
  );
});
