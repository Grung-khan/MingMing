// Backoff / anti-hammer behaviour in geminiService: a 429 or 5xx waits before
// the next candidate, a server hint (Retry-After, then RetryInfo.retryDelay)
// wins over bounded exponential backoff, the wait is abortable and capped, and
// a malformed 400 is terminal. geminiService.js is an ES module with runtime
// imports, so it is loaded as a copy with those imports stripped and the real
// LS_KEYS injected (same loader as gemini-transport.test.cjs).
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

const TOOLS = [
  {
    name: 'search_library',
    description: 'Search the selected library',
    parameters: { type: 'object', properties: { query: { type: 'string' } } },
  },
];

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

// `headers` is a plain lowercase map, like a real fetch Headers bag.
function jsonResponse(payload, status = 200, headers = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: name => headers[String(name).toLowerCase()] ?? null },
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

const ok = text => jsonResponse(okPayload(text));

const rateLimited = ({ headers = {}, details } = {}) =>
  jsonResponse(
    {
      error: {
        code: 429,
        message: 'quota exhausted',
        ...(details ? { details } : {}),
      },
    },
    429,
    headers
  );

const serverError = (message = 'server exploded') => jsonResponse({ error: { message } }, 500);

const modelOf = call => call.url.match(/models\/([^:]+):/)[1];
const keyOf = call => call.init.headers['x-goog-api-key'];

// Records every delay the fallback loop would have slept, while sleeping none.
function recorder() {
  const delays = [];
  return {
    delays,
    opts: extra => ({ retryDelayMs: 0, onRetryDelay: (ms, meta) => delays.push({ ms, ...meta }), ...extra }),
  };
}

// ---------------------------------------------------------------
// Server hints: Retry-After first, then RetryInfo.retryDelay.
// ---------------------------------------------------------------

test('Retry-After seconds is honoured', async () => {
  const client = await loadClient();
  const record = recorder();
  const calls = stubFetch([rateLimited({ headers: { 'retry-after': '3' } }), ok('answered')]);

  const result = await client.generateChatResponseDetailed('p', [], record.opts());

  assert.equal(result.text, 'answered');
  assert.equal(calls.length, 2);
  assert.deepEqual(record.delays.map(delay => delay.ms), [3000]);
  assert.equal(record.delays[0].source, 'server');
});

test('Retry-After HTTP date is honoured', async () => {
  const client = await loadClient();
  const record = recorder();
  const when = new Date(Date.now() + 4000).toUTCString();
  stubFetch([rateLimited({ headers: { 'retry-after': when } }), ok('answered')]);

  await client.generateChatResponseDetailed('p', [], record.opts());

  assert.equal(record.delays.length, 1);
  assert.ok(record.delays[0].ms >= 2000 && record.delays[0].ms <= 4000, `delay ${record.delays[0].ms}ms`);
});

test('RetryInfo retryDelay is the fallback when Retry-After is absent', async () => {
  const client = await loadClient();
  const record = recorder();
  stubFetch([
    rateLimited({ details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '2s' }] }),
    ok('answered'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], record.opts());

  assert.equal(result.text, 'answered');
  assert.deepEqual(record.delays.map(delay => delay.ms), [2000]);
  assert.equal(record.delays[0].source, 'server');
});

test('the total wait per attempt list is capped', async () => {
  const client = await loadClient();
  const record = recorder();
  stubFetch([
    rateLimited({ headers: { 'retry-after': '30' } }),
    rateLimited({ headers: { 'retry-after': '30' } }),
    ok('answered'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], record.opts());

  assert.equal(result.text, 'answered');
  assert.deepEqual(record.delays.map(delay => delay.ms), [5000], 'one capped wait, then the budget is spent');
});

// ---------------------------------------------------------------
// Exponential fallback with jitter stays small and bounded.
// ---------------------------------------------------------------

test('exponential fallback is bounded', async () => {
  const client = await loadClient({ enabled: true, apiKey: API_KEY, additionalApiKeys: [SECOND_KEY] });
  const record = recorder();
  stubFetch(Array.from({ length: 6 }, () => rateLimited()));

  await assert.rejects(client.generateChatResponseDetailed('p', [], record.opts()), /Rate limited/);

  assert.equal(record.delays.length, 5, 'one wait before each attempt after the first');
  assert.ok(record.delays.every(delay => delay.source === 'backoff'));
  assert.ok(record.delays[0].ms >= 125 && record.delays[0].ms <= 250, `first delay ${record.delays[0].ms}ms`);
  assert.ok(record.delays.every(delay => delay.ms <= 2000), 'never above the 2s cap');
  assert.ok(record.delays[4].ms >= 1000, `later attempts grow: ${record.delays.map(delay => delay.ms)}`);
});

// ---------------------------------------------------------------
// The wait is abortable.
// ---------------------------------------------------------------

test('abort during backoff stops immediately', async () => {
  const client = await loadClient();
  const controller = new AbortController();
  const calls = stubFetch([rateLimited(), ok('must not be reached')]);
  const started = Date.now();

  await assert.rejects(
    client.generateChatResponseDetailed('p', [], {
      signal: controller.signal,
      // Fires right before the real sleep, so the abort lands mid-backoff.
      onRetryDelay: () => controller.abort(),
    }),
    error => error.name === 'AbortError'
  );

  assert.equal(calls.length, 1, 'no fetch after the abort');
  assert.ok(Date.now() - started < 1000, 'the sleep did not run to completion');
});

// ---------------------------------------------------------------
// A malformed 400 is terminal.
// ---------------------------------------------------------------

test('a 400 after the no-tools retry is terminal on one model and key', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse({ error: { message: 'Invalid tools payload' } }, 400),
    jsonResponse({ error: { message: 'Invalid argument' } }, 400),
    ok('must not be reached'),
  ]);

  await assert.rejects(
    client.generateChatResponseDetailed('p', [], { tools: TOOLS, executeTool: async () => ({ ok: true }) }),
    error => {
      assert.match(error.message, /AI request failed: Invalid argument/);
      assert.equal(error.status, 400);
      return true;
    }
  );

  assert.equal(calls.length, 2, 'the no-tools retry runs once, then the chain stops');
  assert.equal(modelOf(calls[1]), modelOf(calls[0]), 'same model');
  assert.equal(keyOf(calls[1]), keyOf(calls[0]), 'same key');
});

// ---------------------------------------------------------------
// The legacy transport forwards the signal and reports its model.
// ---------------------------------------------------------------

test('callModelChat forwards the abort signal to fetch', async () => {
  const client = await loadClient();
  const controller = new AbortController();
  const calls = stubFetch([ok('hello')]);

  await client.callModelChat('gemini-2.5-flash', 'p', [], API_KEY, undefined, { signal: controller.signal });

  assert.equal(calls[0].init.signal, controller.signal);
});

test('generateChatResponse forwards the abort signal to the digest fetch', async () => {
  const client = await loadClient();
  const controller = new AbortController();
  const calls = stubFetch([ok('digest')]);

  const text = await client.generateChatResponse('p', [], { signal: controller.signal });

  assert.equal(text, 'digest');
  assert.equal(calls[0].init.signal, controller.signal);
});

test('legacy callModelChat success returns the answering model', async () => {
  const client = await loadClient();
  stubFetch([ok('hello')]);

  const result = await client.callModelChat('gemini-2.5-flash', 'p', [], API_KEY, undefined, {});

  assert.equal(result.ok, true);
  assert.equal(result.text, 'hello');
  assert.equal(result.model, 'gemini-2.5-flash');
});

test('the legacy final error carries the last model', async () => {
  const client = await loadClient();
  const calls = stubFetch([serverError(), serverError(), serverError()]);

  await assert.rejects(client.generateChatResponse('p', [], { retryDelayMs: 0 }), error => {
    assert.equal(error.status, 500);
    assert.equal(error.model, modelOf(calls.at(-1)));
    return true;
  });
  assert.equal(calls.length, 3, 'a 5xx still falls back through the chain');
});

// ---------------------------------------------------------------
// Key cooldown selection (A2): never clear cooldowns; wait for expiry.
// ---------------------------------------------------------------

test('all keys limited: selection returns null and does NOT clear cooldowns', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const client = await loadClient({ enabled: true, apiKey: API_KEY, additionalApiKeys: [SECOND_KEY] });
  client.markKeyRateLimited(API_KEY);
  client.markKeyRateLimited(SECOND_KEY);

  assert.equal(client.getNextAvailableApiKey(), null, 'no key is available while all are limited');
  assert.equal(client.isKeyRateLimited(API_KEY), true, 'first key cooldown must not be cleared');
  assert.equal(client.isKeyRateLimited(SECOND_KEY), true, 'second key cooldown must not be cleared');
  assert.equal(client.rateLimitedKeys.size, 2, 'cooldown map must keep both entries');

  // After the cooldown expires the key becomes available again (no manual clear).
  t.mock.timers.tick(60001);
  assert.equal(client.isKeyRateLimited(API_KEY), false);
  assert.equal(client.isKeyRateLimited(SECOND_KEY), false);
  assert.equal(client.getNextAvailableApiKey(), API_KEY);
});

test('all keys limited: the key expiring soonest is used next', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const client = await loadClient({ enabled: true, apiKey: API_KEY, additionalApiKeys: [SECOND_KEY] });
  // Make the second key expire sooner than the first.
  client.markKeyRateLimited(SECOND_KEY); // expires at now + 60s
  t.mock.timers.tick(10000);
  client.markKeyRateLimited(API_KEY); // expires at now + 70s (60s from here)

  assert.equal(client.getNextAvailableApiKey(), null, 'both still limited');
  assert.equal(client.getRateLimitCooldownMs() > 0, true, 'cooldown is reported');

  t.mock.timers.tick(50001); // past second key's expiry (t=60.001s), before first's (t=70s)
  assert.equal(client.isKeyRateLimited(SECOND_KEY), false, 'soonest-expiring key is available');
  assert.equal(client.isKeyRateLimited(API_KEY), true, 'later key is still limited');
  assert.equal(client.getNextAvailableApiKey(), SECOND_KEY, 'soonest-expiring key is selected next');
});

test('all keys limited end-to-end: no immediate re-call, then recovers after cooldown', async t => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const client = await loadClient({ enabled: true, apiKey: API_KEY, additionalApiKeys: [SECOND_KEY] });
  const calls = stubFetch([ok('recovered')]);
  client.markKeyRateLimited(API_KEY);
  client.markKeyRateLimited(SECOND_KEY);

  await assert.rejects(client.generateChatResponseDetailed('p', []), error => {
    assert.match(error.message, /rate-limited right now|Rate limited/i);
    return true;
  });
  assert.equal(calls.length, 0, 'no fetch while every key is on cooldown');

  t.mock.timers.tick(60001); // cooldown expires
  const result = await client.generateChatResponseDetailed('p', []);
  assert.equal(result.text, 'recovered');
  assert.equal(calls.length, 1, 'fetch happens only after cooldown expires');
  assert.equal(keyOf(calls[0]), API_KEY, 'recovered on the first available key');
});
