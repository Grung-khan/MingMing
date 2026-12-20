// Chat history windowing + context-length 400 handling in geminiService.
// geminiService.js is an ES module with runtime imports, so it is loaded as a
// copy with those imports stripped and the real LS_KEYS injected (same loader
// as gemini-transport.test.cjs), then driven with a fake fetch/localStorage.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_PATH = path.join(ASSETS, 'geminiService.js');
const CONSTANTS_PATH = path.join(ASSETS, 'constants.js');
const API_KEY = 'AIzaSy_test_key_1234567890';
const SECOND_KEY = 'AIzaSy_second_key_1234567890';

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

// Loads the client and the module-private helpers in the same scope.
async function loadModule(settings = { enabled: true, apiKey: API_KEY }) {
  const LS_KEYS = await loadKeys();
  installLocalStorage();
  localStorage.setItem(LS_KEYS.AI_SETTINGS, JSON.stringify(settings));
  let source = fs.readFileSync(MODULE_PATH, 'utf8');
  source = source.replace(/^import .*;\s*$/gm, '');
  source = source.replace(/^export \{[^}]*\};?\s*$/m, '');
  const factory = new Function(
    'n',
    'i',
    'notifyStorageWriteFailure',
    `${source}\nreturn { geminiClient, trimChatHistory, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_HISTORY_CHARS };`
  );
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

function stubFetch(responses) {
  const calls = [];
  setGlobal('fetch', async (url, init = {}) => {
    calls.push({ url: String(url), init, body: init.body ? JSON.parse(init.body) : null });
    if (responses.length === 0) throw new Error(`Unexpected fetch: ${url}`);
    const next = responses.shift();
    return typeof next === 'function' ? next(url, init) : next;
  });
  return calls;
}

const okPayload = text => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP' }],
});

const CONTEXT_400 = {
  error: {
    code: 400,
    message:
      'The input token count (1050674) exceeds the maximum number of tokens allowed (1048576).',
  },
};

const contentsCharCount = contents =>
  contents.reduce(
    (total, content) =>
      total +
      (content.parts || []).reduce((sum, part) => sum + (typeof part.text === 'string' ? part.text.length : 0), 0),
    0
  );

const alternatingHistory = count =>
  Array.from({ length: count }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: `message ${index}`,
  }));

test('a 100-message history sends at most 24 contents and keeps the last message', async () => {
  const { geminiClient } = await loadModule();
  const calls = stubFetch([jsonResponse(okPayload('ok'))]);
  await geminiClient.generateChatResponse('system', alternatingHistory(100), {});
  const contents = calls[0].body.contents;
  assert.equal(contents.length, 24);
  assert.equal(contents[0].role, 'user', 'the first content sent is a user turn');
  assert.equal(contents.at(-1).parts[0].text, 'message 99', 'the newest message is kept');
});

test('a char-heavy history sends at most 24000 chars of content', async () => {
  const { geminiClient } = await loadModule();
  const calls = stubFetch([jsonResponse(okPayload('ok'))]);
  const history = Array.from({ length: 40 }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: 'x'.repeat(1000),
  }));
  await geminiClient.generateChatResponse('system', history, {});
  const contents = calls[0].body.contents;
  assert.ok(contents.length >= 1);
  assert.ok(
    contentsCharCount(contents) <= 24000,
    `sent ${contentsCharCount(contents)} chars, expected at most 24000`
  );
});

test('leading assistant turns are dropped after trimming', async () => {
  const { geminiClient } = await loadModule();
  const calls = stubFetch([jsonResponse(okPayload('ok'))]);
  const history = [
    { role: 'assistant', content: 'a0' },
    { role: 'user', content: 'u1' },
    { role: 'assistant', content: 'a2' },
    { role: 'user', content: 'u3' },
    { role: 'assistant', content: 'a4' },
    { role: 'user', content: 'u5' },
  ];
  await geminiClient.generateChatResponse('system', history, { maxHistoryMessages: 4 });
  const contents = calls[0].body.contents;
  assert.deepEqual(contents.map(content => content.parts[0].text), ['u3', 'a4', 'u5']);
  assert.equal(contents[0].role, 'user');
});

test('a short history is unchanged', async () => {
  const { geminiClient } = await loadModule();
  const calls = stubFetch([jsonResponse(okPayload('ok'))]);
  const history = [
    { role: 'user', content: 'u1' },
    { role: 'assistant', content: 'a1' },
    { role: 'user', content: 'u2' },
  ];
  await geminiClient.generateChatResponse('system', history, {});
  assert.deepEqual(
    calls[0].body.contents.map(content => [content.role, content.parts[0].text]),
    [
      ['user', 'u1'],
      ['model', 'a1'],
      ['user', 'u2'],
    ]
  );
});

test('the helper exports the documented caps and never splits a tool pair', async () => {
  const { trimChatHistory, MAX_CHAT_HISTORY_MESSAGES, MAX_CHAT_HISTORY_CHARS } = await loadModule();
  assert.equal(MAX_CHAT_HISTORY_MESSAGES, 24);
  assert.equal(MAX_CHAT_HISTORY_CHARS, 24000);
  const history = [
    { role: 'user', content: 'u0' },
    { role: 'user', content: 'u1' },
    { role: 'user', content: 'u2' },
    { role: 'assistant', content: '', parts: [{ functionCall: { name: 'search_library', args: {} } }] },
    { role: 'user', content: '', parts: [{ functionResponse: { name: 'search_library', response: {} } }] },
    { role: 'user', content: 'u5' },
    { role: 'user', content: 'u6' },
    { role: 'user', content: 'u7' },
  ];
  const kept = trimChatHistory(history, { maxHistoryMessages: 4 });
  assert.equal(kept.length, 3, 'the pair is a unit: it cannot be half-kept');
  assert.equal(kept[0].content, 'u5');
});

test('a 400 context-length body throws the marked error after exactly one fetch', async () => {
  const { geminiClient } = await loadModule({
    enabled: true,
    apiKey: API_KEY,
    additionalApiKeys: [SECOND_KEY],
  });
  const calls = stubFetch([jsonResponse(CONTEXT_400, 400)]);
  await assert.rejects(geminiClient.generateChatResponse('p', [], {}), error => {
    assert.equal(error.contextLengthExceeded, true);
    assert.match(error.message, /This conversation is too long/);
    return true;
  });
  assert.equal(calls.length, 1, 'it must not retry on every model/key');

  const detailedCalls = stubFetch([jsonResponse(CONTEXT_400, 400)]);
  await assert.rejects(geminiClient.generateChatResponseDetailed('p', [], {}), error => {
    assert.equal(error.contextLengthExceeded, true);
    return true;
  });
  assert.equal(detailedCalls.length, 1, 'the detailed path is terminal too');
});

test('a normal 400 still follows the existing retry behavior', async () => {
  const { geminiClient } = await loadModule();
  const calls = stubFetch([
    jsonResponse({ error: { code: 400, message: 'INVALID_ARGUMENT: malformed request' } }, 400),
    jsonResponse(okPayload('fallback answer')),
  ]);
  const result = await geminiClient.generateChatResponse('p', [], {});
  assert.equal(result, 'fallback answer');
  assert.equal(calls.length, 2, 'a non-context 400 still falls through to the next model');
});
