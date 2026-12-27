// Fallback correctness in geminiService: a 429 limits the model, not the key;
// 403 is authorization; the final error is chosen by priority, not by the last
// failure. geminiService.js is an ES module with runtime imports, so it is
// loaded as a copy with those imports stripped and the real LS_KEYS injected
// (same loader as gemini-transport.test.cjs), then driven with a fake fetch.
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
const CHAIN = ['gemini-3.1-flash-lite-preview', 'gemini-2.5-flash', 'gemini-2.5-flash-lite'];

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

const modelOf = call => call.url.match(/models\/([^:]+):/)[1];
const keyOf = call => call.init.headers['x-goog-api-key'];
const rateLimited = (message = 'quota exhausted') => jsonResponse({ error: { code: 429, message } }, 429);
const forbidden = (message = 'forbidden for this key') => jsonResponse({ error: { code: 403, message } }, 403);
const serverError = (message = 'server exploded') => jsonResponse({ error: { message } }, 500);
const notFound = () => jsonResponse({ error: { message: 'model not found' } }, 404);

// ---------------------------------------------------------------
// RC-1: a 429 benches the model for this call, not the key.
// ---------------------------------------------------------------

test('429 on model 1 falls back to model 2 on the same key and does not bench it', async () => {
  const client = await loadClient();
  const calls = stubFetch([rateLimited(), jsonResponse(okPayload('second model answered'))]);

  const result = await client.generateChatResponseDetailed('p', [], {});

  assert.equal(result.text, 'second model answered');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /:generateContent$/);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.notEqual(modelOf(calls[1]), modelOf(calls[0]), 'the retry uses the next model');
  assert.equal(keyOf(calls[1]), keyOf(calls[0]), 'the same key is tried again first');
  assert.equal(client.rateLimitedKeys.size, 0, 'one 429 must not bench the key');
});

test('every model 429 benches the key, names the models, and the next call explains the cooldown', async () => {
  const client = await loadClient();
  const calls = stubFetch(CHAIN.map(() => rateLimited('quota is gone')));

  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /^Rate limited on all models/);
    for (const model of CHAIN) assert.ok(error.message.includes(model), `${model} is named: ${error.message}`);
    assert.ok(error.message.includes('quota is gone'), error.message);
    return true;
  });
  assert.equal(calls.length, CHAIN.length, 'one fetch per candidate model');
  assert.equal(new Set(calls.map(modelOf)).size, CHAIN.length, 'each model was tried once');
  assert.equal(client.rateLimitedKeys.has(API_KEY), true, 'the key is benched only after all models 429');

  const nextCalls = stubFetch([]); // any fetch would throw
  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /rate-limited/i);
    assert.match(error.message, /Try again in \d+ second/, 'the cooldown is included');
    return true;
  });
  assert.equal(nextCalls.length, 0, 'a cooldown is respected, never cleared by trying again');
});

// ---------------------------------------------------------------
// RC-2: 403 is authorization, not rate limiting.
// ---------------------------------------------------------------

test('403 skips to the next model without benching the key', async () => {
  const client = await loadClient();
  const calls = stubFetch([forbidden(), jsonResponse(okPayload('next model answered'))]);

  const result = await client.generateChatResponseDetailed('p', [], {});

  assert.equal(result.text, 'next model answered');
  assert.equal(calls.length, 2);
  assert.equal(client.rateLimitedKeys.size, 0, 'a 403 never benches the key');
  assert.equal(client.rateLimitedUntil.size, 0, 'a 403 never benches the model');
});

test('every model 403 surfaces a short not-authorized message', async () => {
  const client = await loadClient();
  stubFetch(CHAIN.map(() => forbidden()));

  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /^Not authorized for /);
    assert.ok(error.message.includes('forbidden for this key'), error.message);
    return true;
  });
  assert.equal(client.rateLimitedKeys.size, 0);
});

// ---------------------------------------------------------------
// 404 and 500 keep their fallback behaviour.
// ---------------------------------------------------------------

test('404 and 500 still fall back to the next model', async () => {
  const client = await loadClient();
  const calls404 = stubFetch([notFound(), jsonResponse(okPayload('after 404'))]);
  const result404 = await client.generateChatResponseDetailed('p', [], {});
  assert.equal(result404.text, 'after 404');
  assert.equal(calls404.length, 2);
  assert.notEqual(modelOf(calls404[1]), modelOf(calls404[0]));

  const client500 = await loadClient();
  const calls500 = stubFetch([serverError(), jsonResponse(okPayload('after 500'))]);
  const result500 = await client500.generateChatResponseDetailed('p', [], {});
  assert.equal(result500.text, 'after 500');
  assert.equal(calls500.length, 2);
  assert.notEqual(modelOf(calls500[1]), modelOf(calls500[0]));
});

// ---------------------------------------------------------------
// Model order and multiple keys.
// ---------------------------------------------------------------

test('a preferred model that 429s still reaches the chain', async () => {
  const client = await loadClient({ enabled: true, apiKey: API_KEY, preferredModel: 'gemini-2.5-flash' });
  const calls = stubFetch([rateLimited(), jsonResponse(okPayload('chain answered'))]);

  const result = await client.generateChatResponseDetailed('p', [], {});

  assert.equal(modelOf(calls[0]), 'gemini-2.5-flash', 'the preference goes first');
  assert.notEqual(modelOf(calls[1]), 'gemini-2.5-flash', 'the 429 moves on to the chain');
  assert.ok(CHAIN.includes(modelOf(calls[1])));
  assert.equal(result.text, 'chain answered');
});

test('multi-key: key 1 429s and key 2 succeeds on the same model', async () => {
  const client = await loadClient({ enabled: true, apiKey: API_KEY, additionalApiKeys: [SECOND_KEY] });
  const calls = stubFetch([rateLimited(), jsonResponse(okPayload('second key answered'))]);

  const result = await client.generateChatResponseDetailed('p', [], {});

  assert.equal(result.text, 'second key answered');
  assert.equal(calls.length, 2);
  assert.equal(modelOf(calls[1]), modelOf(calls[0]), 'the same model is retried with the next key');
  assert.equal(keyOf(calls[0]), API_KEY);
  assert.equal(keyOf(calls[1]), SECOND_KEY);
  assert.equal(client.rateLimitedKeys.size, 0);
});

// ---------------------------------------------------------------
// Tool loop interaction.
// ---------------------------------------------------------------

test('with tools, a 429 before any tool round still falls back', async () => {
  const client = await loadClient();
  const calls = stubFetch([rateLimited(), jsonResponse(okPayload('tool-mode fallback'))]);

  const result = await client.generateChatResponseDetailed('p', [], {
    tools: TOOLS,
    executeTool: async () => ({ ok: true }),
  });

  assert.equal(result.text, 'tool-mode fallback');
  assert.equal(calls.length, 2);
  assert.ok(calls[0].body.tools, 'tools are declared on the first attempt');
  assert.ok(calls[1].body.tools, 'tools are declared on the fallback attempt too');
});

test('a 429 after a tool round is terminal: the tool runs once and is never replayed', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse({
      candidates: [
        { content: { role: 'model', parts: [{ functionCall: { name: 'search_library', args: { query: 'x' } } }] }, finishReason: 'STOP' },
      ],
    }),
    rateLimited(),
  ]);
  let executed = 0;

  await assert.rejects(
    client.generateChatResponseDetailed('p', [], {
      tools: TOOLS,
      executeTool: async () => {
        executed += 1;
        return { ok: true };
      },
    }),
    /Rate limited/
  );

  assert.equal(executed, 1);
  assert.equal(calls.length, 2, 'the tool loop is not restarted on another model or key');
});

// ---------------------------------------------------------------
// RC-3: error aggregation.
// ---------------------------------------------------------------

test('a mixed 429 + 500 outcome surfaces the last real error with a rate-limit note', async () => {
  const client = await loadClient();
  stubFetch([serverError('first model blew up'), rateLimited('quota on the second model'), serverError('third model blew up')]);

  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /third model blew up/, 'the last real error is surfaced');
    assert.match(error.message, /Rate limited on gemini-2\.5-flash/, 'a short rate-limit note names the 429 model');
    assert.doesNotMatch(error.message, /all models/, 'one 429 must not claim every model was rate limited');
    return true;
  });
});

test('every model 429 still says all models were rate limited', async () => {
  const client = await loadClient();
  stubFetch(CHAIN.map(() => rateLimited('quota gone')));

  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /^Rate limited on all models/);
    return true;
  });
});

// ---------------------------------------------------------------
// A 429 is per key: another key can still use the same model.
// ---------------------------------------------------------------

test('a 429 on key 1 does not hide the model from key 2', async () => {
  const client = await loadClient({ enabled: true, apiKey: API_KEY, additionalApiKeys: [SECOND_KEY] });
  const firstModel = client.getAvailableModels()[0];
  const firstCall = stubFetch([rateLimited(), serverError(), serverError(), serverError(), serverError(), serverError()]);

  await assert.rejects(client.generateChatResponseDetailed('p', [], { retryDelayMs: 0 }));

  assert.equal(modelOf(firstCall[0]), firstModel);
  assert.equal(keyOf(firstCall[0]), API_KEY);
  assert.equal(client.rateLimitedUntil.has(firstModel), false, 'a 429 never benches the model globally');
  assert.equal(client.rateLimitedKeys.size, 0, 'one 429 on one model does not bench the key');
  assert.ok(client.getRateLimitCooldownMs() > 0, 'the model+key cooldown is still tracked');

  const secondCall = stubFetch([jsonResponse(okPayload('second key answered'))]);
  const result = await client.generateChatResponseDetailed('p', [], { retryDelayMs: 0 });

  assert.equal(result.text, 'second key answered');
  assert.equal(modelOf(secondCall[0]), firstModel, 'the model is still a candidate');
  assert.equal(keyOf(secondCall[0]), SECOND_KEY, 'key 2 skips key 1 cooldown');
});

// ---------------------------------------------------------------
// The walkthrough / flashcard transports share the same policy.
// ---------------------------------------------------------------

function installDocumentStub() {
  setGlobal('document', {
    createElement: () => {
      const el = {
        _html: '',
        set innerHTML(value) {
          this._html = String(value);
        },
        get innerHTML() {
          return this._html;
        },
        get textContent() {
          return this._html.replace(/<[^>]*>/g, '');
        },
        get innerText() {
          return this.textContent;
        },
        querySelectorAll: () => [],
      };
      return el;
    },
  });
}

const walkthroughQuestion = () => ({
  questionId: 'q-walkthrough-1',
  questionText: 'A 60-year-old man has chest pain. <b>ECG shows ST elevation.</b>',
  explanation: 'He has an myocardial infarction.',
  choices: [
    { label: 'A', text: 'Aspirin', isCorrect: true },
    { label: 'B', text: 'Warfarin', isCorrect: false },
  ],
  correctAnswer: 'A',
  userAnswer: 'B',
  discipline: 'Cardiology',
  system: 'Cardiovascular',
  topic: 'MI',
  imageUrls: [],
});

const flashcardQuestion = () => ({
  questionText: 'A 60-year-old man has chest pain. <b>ECG shows ST elevation.</b>',
  explanation: 'He has a myocardial infarction.',
  choices: [
    { label: 'A', text: 'Aspirin', isCorrect: true },
    { label: 'B', text: 'Warfarin', isCorrect: false },
  ],
  correctAnswer: 'A',
  discipline: 'Cardiology',
  system: 'Cardiovascular',
  topic: 'MI',
  cardType: 'auto',
  imageUrls: [],
});

const walkthroughPayload = () =>
  jsonResponse(
    okPayload(
      JSON.stringify([{ type: 'clinical_reasoning', title: 'Clinical Reasoning Walkthrough', content: 'ST elevation means acute injury.' }])
    )
  );

const flashcardPayload = () => jsonResponse(okPayload(JSON.stringify({ front: '<b>ST elevation</b> → ?', back: '<b>Acute MI</b>' })));

test('walkthrough: a 400 is terminal and does not walk the model chain', async () => {
  installDocumentStub();
  const client = await loadClient();
  const calls = stubFetch([jsonResponse({ error: { message: 'Invalid argument' } }, 400)]);

  await assert.rejects(client.generateWalkthrough(walkthroughQuestion(), { retryDelayMs: 0 }), error => {
    assert.match(error.message, /AI request failed: Invalid argument/);
    assert.equal(error.status, 400, 'the status survives so the loop can stop');
    return true;
  });

  assert.equal(calls.length, 1, 'a malformed request is not replayed on another model or key');
});

test('walkthrough: a 5xx backs off before falling back to the next model', async () => {
  installDocumentStub();
  const client = await loadClient();
  const delays = [];
  const calls = stubFetch([serverError('overloaded'), walkthroughPayload()]);

  const result = await client.generateWalkthrough(walkthroughQuestion(), {
    retryDelayMs: 0,
    onRetryDelay: (ms, meta) => delays.push({ ms, ...meta }),
  });

  assert.equal(result.steps.length, 1);
  assert.equal(calls.length, 2);
  assert.notEqual(modelOf(calls[1]), modelOf(calls[0]), 'the next model answers');
  assert.equal(delays.length, 1, 'one wait before the retry');
  assert.equal(delays[0].source, 'backoff');
  assert.ok(delays[0].ms >= 125 && delays[0].ms <= 250, `bounded delay ${delays[0].ms}ms`);
});

test('flashcard: a 400 is terminal and does not walk the model chain', async () => {
  installDocumentStub();
  const client = await loadClient();
  const calls = stubFetch([jsonResponse({ error: { message: 'Invalid argument' } }, 400)]);

  await assert.rejects(client.generateFlashcard(flashcardQuestion(), { retryDelayMs: 0 }), error => {
    assert.match(error.message, /AI request failed: Invalid argument/);
    assert.equal(error.status, 400);
    return true;
  });

  assert.equal(calls.length, 1);
});

test('flashcard: a 5xx backs off before falling back to the next model', async () => {
  installDocumentStub();
  const client = await loadClient();
  const delays = [];
  const calls = stubFetch([serverError('overloaded'), flashcardPayload()]);

  const result = await client.generateFlashcard(flashcardQuestion(), {
    retryDelayMs: 0,
    onRetryDelay: (ms, meta) => delays.push({ ms, ...meta }),
  });

  assert.match(result.front, /ST elevation/);
  assert.equal(calls.length, 2);
  assert.notEqual(modelOf(calls[1]), modelOf(calls[0]));
  assert.equal(delays.length, 1);
  assert.equal(delays[0].source, 'backoff');
  assert.ok(delays[0].ms >= 125 && delays[0].ms <= 250, `bounded delay ${delays[0].ms}ms`);
});

// ---------------------------------------------------------------
// The digest path (generateChatResponse) shares the same policy.
// ---------------------------------------------------------------

test('generateChatResponse has the same 429 model fallback', async () => {
  const client = await loadClient();
  const calls = stubFetch([rateLimited(), jsonResponse(okPayload('digest answer'))]);

  const result = await client.generateChatResponse('p', [], {});

  assert.equal(result, 'digest answer');
  assert.equal(calls.length, 2);
  assert.notEqual(modelOf(calls[1]), modelOf(calls[0]));
  assert.equal(keyOf(calls[1]), keyOf(calls[0]));
  assert.equal(client.rateLimitedKeys.size, 0);
});
