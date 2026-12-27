const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_PATH = path.join(ASSETS, 'geminiService.js');
const CONSTANTS_PATH = path.join(ASSETS, 'constants.js');
const API_KEY = 'AIzaSy_test_key_1234567890';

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

// geminiService.js is an ES module with three runtime imports. Load a copy with
// those imports stripped and the real LS_KEYS injected, so the class runs in
// Node with stubbed fetch/localStorage exactly like the browser build.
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

function sseResponse(chunks) {
  const encoder = new TextEncoder();
  return {
    ok: true,
    status: 200,
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
        controller.close();
      },
    }),
    json: async () => {
      throw new Error('SSE responses are not JSON');
    },
    text: async () => '',
  };
}

// Emits the given chunks, then errors the stream on the next read.
function brokenSseResponse(chunks = []) {
  const encoder = new TextEncoder();
  return {
    ok: true,
    status: 200,
    body: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      },
      pull(controller) {
        controller.error(new Error('stream dropped'));
      },
    }),
    json: async () => ({}),
    text: async () => '',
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

const okPayload = (text, extra = {}) => ({
  candidates: [{ content: { parts: [{ text }] }, finishReason: 'STOP', ...extra.candidate }],
  ...(extra.usageMetadata ? { usageMetadata: extra.usageMetadata } : {}),
});

const TOOLS = [
  {
    name: 'search_library',
    description: 'Search the selected library',
    parameters: { type: 'object', properties: { query: { type: 'string' } } },
  },
];

const toolCallPayload = calls => ({
  candidates: [
    { content: { role: 'model', parts: calls.map(call => ({ functionCall: call })) }, finishReason: 'STOP' },
  ],
});

function headerBag(map) {
  const entries = new Map(Object.entries(map).map(([name, value]) => [name.toLowerCase(), String(value)]));
  return { get: name => entries.get(String(name).toLowerCase()) ?? null };
}

function imageResponse(bytes, { mime = 'image/png', headers = {} } = {}) {
  return {
    ok: true,
    status: 200,
    headers: headerBag({ 'content-type': mime, ...headers }),
    arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  };
}

test('non-streaming detailed call returns text, usage and finishReason', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse({
      candidates: [{ content: { parts: [{ text: 'Hello ' }, { text: 'world' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 },
    }),
  ]);
  const result = await client.generateChatResponseDetailed('Say hi', [{ role: 'user', content: 'hi' }], {});
  assert.equal(result.text, 'Hello world');
  assert.deepEqual(result.usage, { promptTokenCount: 4, candidatesTokenCount: 2, totalTokenCount: 6 });
  assert.equal(result.finishReason, 'STOP');
  assert.equal(result.truncated, false);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.doesNotMatch(calls[0].url, /key%3D/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
  assert.match(calls[0].url, /:generateContent$/);
  assert.equal(result.model, calls[0].url.match(/models\/([^:]+):/)[1]);
  assert.equal(calls[0].body.generationConfig.maxOutputTokens, 2048, 'detailed default cap is 2048');
});

test('empty history still sends one user content part', async () => {
  const client = await loadClient();
  const calls = stubFetch([jsonResponse(okPayload('ok'))]);
  await client.generateChatResponseDetailed('system only', [], {});
  assert.equal(calls[0].body.contents.length, 1, 'Gemini rejects an empty contents array');
  assert.equal(calls[0].body.contents[0].role, 'user');
  assert.equal(calls[0].body.contents[0].parts[0].text, 'Follow the instructions in the system prompt.');
});

test('SSE stream emits tokens in order and returns the full text', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    sseResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"Hel"}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"lo"}]},"finishReason":"STOP"}],"usageMetadata":{"totalTokenCount":9}}\n\n',
      'data: [DONE]\n\n',
    ]),
  ]);
  const tokens = [];
  const result = await client.generateChatResponseDetailed('Say hi', [{ role: 'user', content: 'hi' }], {
    stream: true,
    onToken: text => tokens.push(text),
  });
  assert.deepEqual(tokens, ['Hel', 'lo']);
  assert.equal(result.text, 'Hello');
  assert.equal(result.finishReason, 'STOP');
  assert.deepEqual(result.usage, { totalTokenCount: 9 });
  assert.equal(result.truncated, false);
  assert.match(calls[0].url, /:streamGenerateContent\?alt=sse$/);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
});

test('malformed SSE lines are ignored', async () => {
  const client = await loadClient();
  stubFetch([
    sseResponse([
      'event: ping\n\n',
      'data: not-json\n\n',
      'data: \n\n',
      ': comment\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"ok"}]}}]}\n\n',
      'data: {"candidates":null}\n\n',
      'data: [DONE]\n\n',
    ]),
  ]);
  const tokens = [];
  const result = await client.generateChatResponseDetailed('p', [], { stream: true, onToken: t => tokens.push(t) });
  assert.equal(result.text, 'ok');
  assert.deepEqual(tokens, ['ok']);
});

test('MAX_TOKENS marks the result truncated', async () => {
  const client = await loadClient();
  stubFetch([jsonResponse({ candidates: [{ content: { parts: [{ text: 'partial answer' }] }, finishReason: 'MAX_TOKENS' }] })]);
  const result = await client.generateChatResponseDetailed('p', [], {});
  assert.equal(result.text, 'partial answer');
  assert.equal(result.finishReason, 'MAX_TOKENS');
  assert.equal(result.truncated, true);
});

test('SAFETY finish reason is returned, not retried', async () => {
  const client = await loadClient();
  const calls = stubFetch([jsonResponse({ candidates: [{ content: { parts: [] }, finishReason: 'SAFETY' }] })]);
  const result = await client.generateChatResponseDetailed('p', [], {});
  assert.equal(result.text, '');
  assert.equal(result.finishReason, 'SAFETY');
  assert.equal(result.truncated, false);
  assert.equal(calls.length, 1);
});

test('abort rejects with name AbortError and does not retry', async () => {
  const client = await loadClient();
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  setGlobal('fetch', async (url, init = {}) => {
    calls += 1;
    assert.equal(init.signal, controller.signal, 'the signal must reach fetch');
    if (init.signal?.aborted) {
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    }
    return jsonResponse(okPayload('unexpected'));
  });
  await assert.rejects(
    client.generateChatResponseDetailed('p', [], { signal: controller.signal }),
    error => error.name === 'AbortError'
  );
  assert.equal(calls, 1, 'an abort must never fall through to the next model');
});

test('model fallback still works on an HTTP error', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse({ error: 'boom' }, 500),
    jsonResponse(okPayload('fallback answer')),
  ]);
  const result = await client.generateChatResponseDetailed('p', [], {});
  assert.equal(result.text, 'fallback answer');
  assert.equal(calls.length, 2);
  assert.notEqual(calls[0].url, calls[1].url, 'the retry uses the next model in the chain');
  for (const call of calls) {
    assert.doesNotMatch(call.url, /[?&]key=/);
    assert.doesNotMatch(call.url, /key%3D/);
    assert.equal(call.init.headers['x-goog-api-key'], API_KEY);
  }
  assert.match(calls[1].url, /:generateContent$/);
});

test('maxOutputTokens defaults to 2048 and an override is sent', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse(okPayload('a')),
    jsonResponse(okPayload('b')),
    jsonResponse(okPayload('c')),
  ]);
  await client.generateChatResponse('p', [], {});
  await client.generateChatResponse('p', [], { maxOutputTokens: 1024 });
  await client.generateChatResponseDetailed('p', [], { maxOutputTokens: 512 });
  assert.equal(calls[0].body.generationConfig.maxOutputTokens, 2048);
  assert.equal(calls[1].body.generationConfig.maxOutputTokens, 1024);
  assert.equal(calls[2].body.generationConfig.maxOutputTokens, 512);
  assert.equal(calls[0].body.generationConfig.temperature, 0.4, 'other generation params are unchanged');
});

test('mid-stream failure after a token is fatal and is not replayed', async () => {
  const client = await loadClient();
  const tokens = [];
  const calls = stubFetch([
    brokenSseResponse(['data: {"candidates":[{"content":{"parts":[{"text":"partial"}]}}]}\n\n']),
  ]);
  await assert.rejects(
    client.generateChatResponseDetailed('p', [], { stream: true, onToken: t => tokens.push(t) }),
    /stream dropped/
  );
  assert.deepEqual(tokens, ['partial']);
  assert.equal(calls.length, 1, 'already-emitted tokens must not be duplicated by a retry');
});

test('mid-stream failure before any token retries once non-streamed on the next candidate', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    brokenSseResponse([]),
    jsonResponse(okPayload('fallback answer')),
  ]);
  const result = await client.generateChatResponseDetailed('p', [], { stream: true, onToken: () => {} });
  assert.equal(result.text, 'fallback answer');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /:streamGenerateContent\?alt=sse$/);
  assert.match(calls[1].url, /:generateContent$/);
  for (const call of calls) {
    assert.doesNotMatch(call.url, /[?&]key=/);
    assert.equal(call.init.headers['x-goog-api-key'], API_KEY);
  }
});

// ---------------------------------------------------------------
// Image fetching: only local / same-origin images, bounded size.
// ---------------------------------------------------------------

test('image fetch: a disallowed origin is never fetched', async () => {
  const client = await loadClient();
  const calls = stubFetch([]); // any fetch would throw
  const result = await client.fetchImageAsBase64('https://tracker.example/pixel.png?q=secret');
  assert.equal(result, null);
  assert.equal(calls.length, 0, 'a foreign origin must not cause network egress');
});

test('image fetch: same-origin and custom-scheme URLs are fetched', async () => {
  const client = await loadClient();
  const previousLocation = globalThis.location;
  setGlobal('location', {
    href: 'http://localhost:5123/',
    origin: 'http://localhost:5123',
    protocol: 'http:',
    host: 'localhost:5123',
  });
  try {
    const bytes = new TextEncoder().encode('png-bytes');
    const calls = stubFetch([imageResponse(bytes), imageResponse(bytes), imageResponse(bytes)]);
    const sameOrigin = await client.fetchImageAsBase64('/local-databases/qbank/images/a.png');
    const customScheme = await client.fetchImageAsBase64('mingming-local://local-databases/qbank/images/a.png');
    const localhost = await client.fetchImageAsBase64('http://mingming-local.localhost/local-databases/a.png');
    const expected = Buffer.from(bytes).toString('base64');
    assert.deepEqual(sameOrigin, { mimeType: 'image/png', data: expected });
    assert.deepEqual(customScheme, { mimeType: 'image/png', data: expected });
    assert.deepEqual(localhost, { mimeType: 'image/png', data: expected });
    assert.equal(calls.length, 3);
  } finally {
    if (previousLocation === undefined) delete globalThis.location;
    else setGlobal('location', previousLocation);
  }
});

test('image fetch: a relative image under tauri://localhost is same-origin', async () => {
  const client = await loadClient();
  const previousLocation = globalThis.location;
  // WebKitGTK/WKWebView: the document is served from the app's custom scheme.
  setGlobal('location', {
    href: 'tauri://localhost/',
    origin: 'tauri://localhost',
    protocol: 'tauri:',
    host: 'localhost',
  });
  try {
    const bytes = new TextEncoder().encode('png-bytes');
    const calls = stubFetch([imageResponse(bytes)]);
    const result = await client.fetchImageAsBase64('/local-databases/img.png');
    assert.deepEqual(result, { mimeType: 'image/png', data: Buffer.from(bytes).toString('base64') });
    assert.equal(calls.length, 1, 'the relative image is fetched');
  } finally {
    if (previousLocation === undefined) delete globalThis.location;
    else setGlobal('location', previousLocation);
  }
});

test('image fetch: a foreign origin under tauri://localhost is never fetched', async () => {
  const client = await loadClient();
  const previousLocation = globalThis.location;
  setGlobal('location', {
    href: 'tauri://localhost/',
    origin: 'tauri://localhost',
    protocol: 'tauri:',
    host: 'localhost',
  });
  try {
    const calls = stubFetch([]); // any fetch would throw
    const result = await client.fetchImageAsBase64('https://evil.example/x.png');
    assert.equal(result, null);
    assert.equal(calls.length, 0, 'a foreign origin must not cause network egress');
  } finally {
    if (previousLocation === undefined) delete globalThis.location;
    else setGlobal('location', previousLocation);
  }
});

test('image fetch: a data: image URL is decoded without a fetch', async () => {
  const client = await loadClient();
  const calls = stubFetch([]);
  const payload = Buffer.from('inline-bytes').toString('base64');
  const result = await client.fetchImageAsBase64(`data:image/png;base64,${payload}`);
  assert.deepEqual(result, { mimeType: 'image/png', data: payload });
  assert.equal(calls.length, 0);
});

test('image fetch: an oversized image is skipped', async () => {
  const client = await loadClient();
  stubFetch([imageResponse(new Uint8Array(8 * 1024 * 1024 + 1))]);
  assert.equal(await client.fetchImageAsBase64('mingming-local://big.png'), null);
});

test('image fetch: a non-image content type is skipped', async () => {
  const client = await loadClient();
  stubFetch([imageResponse(new TextEncoder().encode('<html></html>'), { mime: 'text/html' })]);
  assert.equal(await client.fetchImageAsBase64('mingming-local://page.html'), null);
});

test('image fetch: the request signal is passed to fetch', async () => {
  const client = await loadClient();
  const controller = new AbortController();
  const calls = stubFetch([imageResponse(new Uint8Array([1, 2, 3]))]);
  await client.fetchImageAsBase64('mingming-local://img.png', controller.signal);
  assert.equal(calls[0].init.signal, controller.signal);
});

// ---------------------------------------------------------------
// Tool-loop retry: a tool round makes the attempt terminal.
// ---------------------------------------------------------------

test('a failure after a tool round is terminal and is not retried', async () => {
  const client = await loadClient();
  let executed = 0;
  const calls = stubFetch([
    jsonResponse(toolCallPayload([{ name: 'search_library', args: { query: 'x' } }])),
    jsonResponse({ error: 'boom' }, 500),
  ]);
  await assert.rejects(
    client.generateChatResponseDetailed('p', [], {
      tools: TOOLS,
      executeTool: async () => {
        executed += 1;
        return { ok: true };
      },
    })
  );
  assert.equal(executed, 1);
  assert.equal(calls.length, 2, 'the tool round must not be replayed on another model');
});

test('a rate limit after a tool round does not replay the tool on the next key', async () => {
  const client = await loadClient({
    enabled: true,
    apiKey: API_KEY,
    additionalApiKeys: ['AIzaSy_second_key_1234567890'],
  });
  let executed = 0;
  const calls = stubFetch([
    jsonResponse(toolCallPayload([{ name: 'search_library', args: {} }])),
    jsonResponse({}, 429),
  ]);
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
  assert.equal(calls.length, 2, 'the second key must not restart the tool loop');
});

test('a failure before any tool round still falls back to the next model', async () => {
  const client = await loadClient();
  const calls = stubFetch([jsonResponse({ error: 'boom' }, 500), jsonResponse(okPayload('fallback answer'))]);
  const result = await client.generateChatResponseDetailed('p', [], { tools: TOOLS, executeTool: async () => ({ ok: true }) });
  assert.equal(result.text, 'fallback answer');
  assert.equal(calls.length, 2);
});

// ---------------------------------------------------------------
// Error surfacing and the drop-tools retry.
// ---------------------------------------------------------------

test('a 400 surfaces the API error message and sets status 400', async () => {
  const client = await loadClient();
  const calls = stubFetch([jsonResponse({ error: { message: 'Invalid tools payload' } }, 400)]);
  await assert.rejects(
    client.callModelChatDetailed('gemini-2.5-flash', 'p', [], API_KEY, undefined, {}),
    error => {
      assert.match(error.message, /Invalid tools payload/);
      assert.equal(error.status, 400);
      return true;
    }
  );
  assert.equal(calls.length, 1);
});

test('a 400 with API_KEY_INVALID keeps the invalid-key message', async () => {
  const client = await loadClient();
  stubFetch([
    jsonResponse(
      {
        error: {
          code: 400,
          message: 'API key not valid. Please pass a valid API key.',
          details: [{ reason: 'API_KEY_INVALID' }],
        },
      },
      400
    ),
  ]);
  await assert.rejects(
    client.callModelChatDetailed('gemini-2.5-flash', 'p', [], API_KEY, undefined, {}),
    error => {
      assert.match(error.message, /Invalid Gemini API key/);
      assert.doesNotMatch(error.message, /API key not valid/);
      return true;
    }
  );
});

test('a tools 400 retries once without tools on the same model and key', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse({ error: { message: 'Invalid tools payload' } }, 400),
    jsonResponse(okPayload('answer without tools')),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], {
    tools: TOOLS,
    executeTool: async () => ({ ok: true }),
  });

  assert.equal(calls.length, 2, 'exactly one no-tools retry');
  assert.deepEqual(calls[0].body.tools, [{ functionDeclarations: TOOLS }]);
  assert.equal(calls[1].body.tools, undefined, 'the retry sends no tools');
  assert.equal(calls[0].url, calls[1].url, 'the retry stays on the same model and key');
  assert.equal(result.text, 'answer without tools');
  assert.equal(result.toolsDropped, true);
});

test('a tools 400 twice throws the surfaced message instead of hiding it', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse({ error: { message: 'Invalid tools payload' } }, 400),
    jsonResponse({ error: { message: 'Invalid tools payload' } }, 400),
  ]);

  await assert.rejects(
    client.generateChatResponseDetailed('p', [], { tools: TOOLS, executeTool: async () => ({ ok: true }) }),
    error => {
      assert.match(error.message, /AI request failed: Invalid tools payload/);
      assert.equal(error.status, 400);
      return true;
    }
  );
  assert.equal(calls.length, 2, 'a failed no-tools retry is terminal, not replayed on another model');
});

test('a non-tool 400 is terminal and does not walk the model chain', async () => {
  const client = await loadClient();
  const calls = stubFetch([jsonResponse({ error: { message: 'Invalid argument' } }, 400)]);

  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /AI request failed: Invalid argument/);
    assert.equal(error.status, 400);
    return true;
  });

  assert.equal(calls.length, 1, 'a malformed request is not replayed on another model');
  assert.equal(calls[0].body.tools, undefined);
});

// ---------------------------------------------------------------
// Server-side failure reasons survive into the surfaced error.
// ---------------------------------------------------------------

test('a 429 surfaces the API message in the final error', async () => {
  const client = await loadClient();
  const detail = 'This model is experiencing high demand. Please try again later.';
  stubFetch([jsonResponse({ error: { code: 429, message: detail } }, 429)]);

  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /^Rate limited on /);
    assert.ok(error.message.includes(detail), error.message);
    return true;
  });
});

test('a 503 surfaces the status and the API message', async () => {
  const client = await loadClient();
  const detail = 'The model is overloaded. Please try again later.';
  stubFetch([jsonResponse({ error: { code: 503, message: detail } }, 503)]);

  await assert.rejects(
    client.callModelChatDetailed('gemini-2.5-flash', 'p', [], API_KEY, undefined, {}),
    error => {
      assert.match(error.message, /AI service error \(503\)/);
      assert.ok(error.message.includes(detail), error.message);
      return true;
    }
  );
});

test('every key 429 keeps the last detail in the final error', async () => {
  const client = await loadClient({
    enabled: true,
    apiKey: API_KEY,
    additionalApiKeys: ['AIzaSy_second_key_1234567890'],
  });
  stubFetch([
    jsonResponse({ error: { message: 'quota exhausted for the first key' } }, 429),
    jsonResponse({ error: { message: 'quota exhausted for the second key' } }, 429),
  ]);

  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.match(error.message, /^Rate limited on /);
    assert.ok(error.message.includes('quota exhausted for the second key'), error.message);
    assert.ok(!error.message.includes('quota exhausted for the first key'), 'the last detail wins');
    return true;
  });
});

test('the API key never appears in a surfaced error', async () => {
  const client = await loadClient();
  const leaky = () => ({ error: { message: `Quota exceeded for key ${API_KEY}` } });

  stubFetch([jsonResponse(leaky(), 429)]);
  await assert.rejects(client.generateChatResponseDetailed('p', [], {}), error => {
    assert.ok(!error.message.includes(API_KEY), error.message);
    assert.match(error.message, /\[redacted\]/);
    return true;
  });

  stubFetch([jsonResponse(leaky(), 503)]);
  await assert.rejects(
    client.callModelChatDetailed('gemini-2.5-flash', 'p', [], API_KEY, undefined, {}),
    error => {
      assert.ok(!error.message.includes(API_KEY), error.message);
      assert.match(error.message, /\[redacted\]/);
      return true;
    }
  );
});

test('listRemoteModels sends key in header, not URL (and keeps pageToken)', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    jsonResponse({
      models: [
        { name: 'models/gemini-2.5-flash', displayName: 'Gemini 2.5 Flash', supportedGenerationMethods: ['generateContent'] },
      ],
      nextPageToken: 'page-2',
    }),
    jsonResponse({
      models: [
        { name: 'models/gemini-2.5-flash-lite', displayName: 'Gemini 2.5 Flash Lite', supportedGenerationMethods: ['generateContent'] },
      ],
    }),
  ]);

  const models = await client.listRemoteModels(true);

  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models$/);
  assert.match(calls[1].url, /^https:\/\/generativelanguage\.googleapis\.com\/v1beta\/models\?pageToken=page-2$/);
  for (const call of calls) {
    assert.doesNotMatch(call.url, /[?&]key=/);
    assert.doesNotMatch(call.url, /key%3D/);
    assert.equal(call.init.headers['x-goog-api-key'], API_KEY);
  }
  assert.deepEqual(models.map(m => m.id), ['gemini-2.5-flash', 'gemini-2.5-flash-lite']);
});

test('testApiKey sends key in header, not URL', async () => {
  const client = await loadClient();
  const calls = stubFetch([jsonResponse(okPayload('ok'))]);

  const result = await client.testApiKey(API_KEY);

  assert.deepEqual(result, { valid: true });
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /:generateContent$/);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.doesNotMatch(calls[0].url, /key%3D/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.equal(calls[0].init.headers['Content-Type'], 'application/json');
});

test('multi-key fallback sends each attempt its own key in the header (not URL)', async () => {
  const SECOND_KEY = 'AIzaSy_second_key_1234567890';
  const client = await loadClient({
    enabled: true,
    apiKey: API_KEY,
    additionalApiKeys: [SECOND_KEY],
  });
  const calls = stubFetch([
    jsonResponse({ error: { message: 'quota exhausted' } }, 429),
    jsonResponse(okPayload('second key answered')),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], {});

  assert.equal(result.text, 'second key answered');
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.equal(calls[1].init.headers['x-goog-api-key'], SECOND_KEY);
  for (const call of calls) {
    assert.doesNotMatch(call.url, /[?&]key=/);
    assert.doesNotMatch(call.url, /key%3D/);
  }
});
