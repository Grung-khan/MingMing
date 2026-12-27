// Bounded function-calling loop in geminiService.generateChatResponseDetailed.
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

async function loadClient() {
  const LS_KEYS = await loadKeys();
  installLocalStorage();
  localStorage.setItem(LS_KEYS.AI_SETTINGS, JSON.stringify({ enabled: true, apiKey: API_KEY }));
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

// A model turn that only asks for tools. `calls` are [{ name, args }].
function toolCallResponse(calls, extra = {}) {
  return jsonResponse({
    candidates: [
      {
        content: { role: 'model', parts: calls.map(call => ({ functionCall: call })) },
        finishReason: 'STOP',
        ...extra.candidate,
      },
    ],
    ...(extra.usageMetadata ? { usageMetadata: extra.usageMetadata } : {}),
  });
}

function textResponse(text, extra = {}) {
  return jsonResponse({
    candidates: [{ content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP', ...extra.candidate }],
    ...(extra.usageMetadata ? { usageMetadata: extra.usageMetadata } : {}),
  });
}

const chatOpts = overrides => ({
  tools: TOOLS,
  executeTool: async () => ({ ok: true }),
  ...overrides,
});

test('two-step loop: functionCall round, then a text answer', async () => {
  const client = await loadClient();
  const executed = [];
  const toolResults = [];
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: { query: 'aspirin', limit: 5 } }]),
    textResponse('Aspirin is an NSAID.', { usageMetadata: { totalTokenCount: 42 } }),
  ]);

  const result = await client.generateChatResponseDetailed('system prompt', [{ role: 'user', content: 'hi' }], chatOpts({
    executeTool: async (name, args) => {
      executed.push({ name, args });
      return { ok: true, results: [{ docId: 7 }] };
    },
    onToolResult: (name, outcome) => toolResults.push({ name, outcome }),
  }));

  assert.equal(calls.length, 2, 'one fetch per tool round plus the final answer');
  assert.match(calls[0].url, /:generateContent$/);
  assert.match(calls[1].url, /:generateContent$/);
  for (const call of calls) {
    assert.doesNotMatch(call.url, /[?&]key=/);
    assert.equal(call.init.headers['x-goog-api-key'], API_KEY);
  }
  assert.deepEqual(calls[0].body.tools, [{ functionDeclarations: TOOLS }]);
  assert.deepEqual(calls[1].body.tools, [{ functionDeclarations: TOOLS }], 'tools are sent on every round');

  assert.deepEqual(executed, [{ name: 'search_library', args: { query: 'aspirin', limit: 5 } }]);
  assert.equal(toolResults.length, 1);
  assert.equal(toolResults[0].name, 'search_library');

  const contents = calls[1].body.contents;
  assert.equal(contents.length, 3, 'history + model functionCall turn + user functionResponse turn');
  assert.deepEqual(contents[0], { role: 'user', parts: [{ text: 'hi' }] });
  assert.deepEqual(contents[1], {
    role: 'model',
    parts: [{ functionCall: { name: 'search_library', args: { query: 'aspirin', limit: 5 } } }],
  });
  assert.deepEqual(contents[2], {
    role: 'user',
    parts: [
      {
        functionResponse: {
          name: 'search_library',
          response: { result: { ok: true, results: [{ docId: 7 }] } },
        },
      },
    ],
  });

  assert.equal(result.text, 'Aspirin is an NSAID.');
  assert.deepEqual(result.usage, { totalTokenCount: 42 });
  assert.equal(result.finishReason, 'STOP');
  assert.equal(result.truncated, false);
  assert.equal(result.toolRounds, 1);
  assert.ok(result.model);
});

test('an empty history puts a user turn before the functionCall round', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: { query: 'x' } }]),
    textResponse('ok'),
  ]);

  await client.generateChatResponseDetailed('p', [], chatOpts({
    executeTool: async () => ({ ok: true }),
  }));

  const contents = calls[1].body.contents;
  assert.deepEqual(contents[0], {
    role: 'user',
    parts: [{ text: 'Follow the instructions in the system prompt.' }],
  }, 'Gemini requires a user turn before a functionCall turn');
  assert.equal(contents[1].role, 'model');
  assert.ok(contents[1].parts[0].functionCall);
  assert.equal(contents[2].role, 'user');
  assert.ok(contents[2].parts[0].functionResponse);
});

test('several function calls in one turn become several functionResponse parts', async () => {
  const client = await loadClient();
  const executed = [];
  const calls = stubFetch([
    toolCallResponse([
      { name: 'search_library', args: { query: 'a' } },
      { name: 'read_article', args: { docId: 3 } },
    ]),
    textResponse('done'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({
    executeTool: async (name, args) => {
      executed.push(name);
      return { ok: true, echo: args };
    },
  }));

  assert.deepEqual(executed, ['search_library', 'read_article']);
  const responseParts = calls[1].body.contents.at(-1).parts;
  assert.equal(responseParts.length, 2);
  assert.deepEqual(responseParts.map(part => part.functionResponse.name), ['search_library', 'read_article']);
  assert.deepEqual(responseParts[0].functionResponse.response, { result: { ok: true, echo: { query: 'a' } } });
  assert.equal(result.toolRounds, 1);
  assert.equal(result.text, 'done');
});

test('a turn without functionCall ends the loop after one call', async () => {
  const client = await loadClient();
  const calls = stubFetch([textResponse('plain answer')]);
  let executed = 0;

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({
    executeTool: async () => {
      executed += 1;
      return { ok: true };
    },
  }));

  assert.equal(calls.length, 1);
  assert.equal(executed, 0);
  assert.equal(result.text, 'plain answer');
  assert.equal(result.toolRounds, 0);
});

test('tools force the non-streaming endpoint even when stream is true', async () => {
  const client = await loadClient();
  const calls = stubFetch([textResponse('non-streamed answer')]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({
    stream: true,
    onToken: () => assert.fail('onToken must not fire while tools are active'),
  }));

  assert.match(calls[0].url, /:generateContent$/);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.doesNotMatch(calls[0].url, /streamGenerateContent/);
  assert.equal(result.text, 'non-streamed answer');
  assert.equal(result.toolRounds, 0);
});

test('a throwing executeTool sends an error response and the loop continues', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: { query: 'x' } }]),
    textResponse('answer after the failure'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({
    executeTool: async () => {
      throw new Error('database exploded');
    },
  }));

  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].body.contents.at(-1), {
    role: 'user',
    parts: [
      { functionResponse: { name: 'search_library', response: { error: 'database exploded' } } },
    ],
  });
  assert.equal(result.text, 'answer after the failure');
  assert.equal(result.toolRounds, 1);
});

test('an executor returning { ok:false } also sends an error response', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: {} }]),
    textResponse('recovered'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({
    executeTool: async () => ({ ok: false, error: 'library not available' }),
  }));

  assert.deepEqual(calls[1].body.contents.at(-1).parts[0].functionResponse.response, {
    error: 'library not available',
  });
  assert.equal(result.text, 'recovered');
});

test('maxToolRounds exhaustion forces a text answer instead of failing', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: {} }]),
    toolCallResponse([{ name: 'search_library', args: {} }]),
    textResponse('final answer from gathered results'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({ maxToolRounds: 1 }));

  assert.equal(calls.length, 3, 'one forced-text round after the cap');
  assert.deepEqual(calls[2].body.tools, [{ functionDeclarations: TOOLS }], 'tools stay declared for a valid history');
  assert.deepEqual(calls[2].body.toolConfig, { functionCallingConfig: { mode: 'NONE' } }, 'the final round forbids another call');
  assert.ok(
    calls[2].body.contents.at(-1).parts.some(part => typeof part.text === 'string' && part.text.includes('Tool budget exhausted')),
    'the final round carries the explicit answer-now nudge'
  );
  assert.equal(result.text, 'final answer from gathered results');
  assert.equal(result.toolRounds, 1);
});

test('maxToolRounds defaults to 3', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: {} }]),
    toolCallResponse([{ name: 'search_library', args: {} }]),
    toolCallResponse([{ name: 'search_library', args: {} }]),
    toolCallResponse([{ name: 'search_library', args: {} }]),
    textResponse('answer'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts());

  assert.equal(result.toolRounds, 3);
  assert.equal(calls.length, 5, 'three tool rounds, the capped round, and the forced answer');
  assert.deepEqual(calls[4].body.toolConfig, { functionCallingConfig: { mode: 'NONE' } });
  assert.ok(calls[4].body.contents.at(-1).parts.some(part => typeof part.text === 'string' && part.text.includes('Tool budget exhausted')));
  assert.equal(result.text, 'answer');
});

test('forceFirstToolCall sends ANY on the first tool request only', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: { query: 'x' } }]),
    textResponse('answer'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({
    forceFirstToolCall: true,
    executeTool: async () => ({ ok: true }),
  }));

  assert.deepEqual(calls[0].body.toolConfig, { functionCallingConfig: { mode: 'ANY' } }, 'the first request must call a tool');
  assert.equal(calls[1].body.toolConfig, undefined, 'later rounds fall back to AUTO');
  assert.equal(result.text, 'answer');
  assert.equal(result.toolRounds, 1);
});

test('forceFirstToolCall is ignored when no tools are declared', async () => {
  const client = await loadClient();
  const calls = stubFetch([textResponse('plain')]);

  await client.generateChatResponseDetailed('p', [], { forceFirstToolCall: true });

  assert.equal(calls[0].body.tools, undefined);
  assert.equal(calls[0].body.toolConfig, undefined, 'nothing to call, so no mode');
});

test('forceFirstToolCall never overrides the forced-text round', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    toolCallResponse([{ name: 'search_library', args: {} }]),
    toolCallResponse([{ name: 'search_library', args: {} }]),
    textResponse('final'),
  ]);

  const result = await client.generateChatResponseDetailed('p', [], chatOpts({
    forceFirstToolCall: true,
    maxToolRounds: 1,
  }));

  assert.deepEqual(calls[0].body.toolConfig, { functionCallingConfig: { mode: 'ANY' } }, 'round 0 is forced');
  assert.equal(calls[1].body.toolConfig, undefined, 'round 1 is not');
  assert.deepEqual(calls[2].body.toolConfig, { functionCallingConfig: { mode: 'NONE' } }, 'the forced-text round wins');
  assert.equal(result.text, 'final');
});

test('without tools the non-streaming path is unchanged', async () => {
  const client = await loadClient();
  const calls = stubFetch([textResponse('hello')]);

  const result = await client.generateChatResponseDetailed('p', [], {});

  assert.match(calls[0].url, /:generateContent$/);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.equal(calls[0].body.tools, undefined, 'no tools key when tools are omitted');
  assert.equal(result.text, 'hello');
  assert.equal(result.toolRounds, 0);
});

test('without tools the streaming path is unchanged', async () => {
  const client = await loadClient();
  const calls = stubFetch([
    sseResponse([
      'data: {"candidates":[{"content":{"parts":[{"text":"Hel"}]}}]}\n\n',
      'data: {"candidates":[{"content":{"parts":[{"text":"lo"}]},"finishReason":"STOP"}]}\n\n',
      'data: [DONE]\n\n',
    ]),
  ]);
  const tokens = [];

  const result = await client.generateChatResponseDetailed('p', [{ role: 'user', content: 'hi' }], {
    stream: true,
    onToken: token => tokens.push(token),
  });

  assert.match(calls[0].url, /:streamGenerateContent\?alt=sse$/);
  assert.doesNotMatch(calls[0].url, /[?&]key=/);
  assert.equal(calls[0].init.headers['x-goog-api-key'], API_KEY);
  assert.deepEqual(tokens, ['Hel', 'lo']);
  assert.equal(result.text, 'Hello');
  assert.equal(result.toolRounds, 0);
});
