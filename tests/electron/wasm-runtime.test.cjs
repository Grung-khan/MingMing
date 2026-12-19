// wasm-runtime.test.cjs -- the worker transport must never leave a request
// pending forever.
//
// Worker is replaced with a fake that records what was posted and lets each
// test decide whether the worker answers, fails to deserialize, or crashes.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'wasm-runtime.js')).href;

class FakeWorker {
  constructor() {
    this.listeners = new Map();
    this.posted = [];
    this.terminated = false;
    this.onPost = null;
    FakeWorker.last = this;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  postMessage(message) {
    this.posted.push(message);
    this.onPost?.(message);
  }
  terminate() {
    this.terminated = true;
  }
  dispatch(type, event = {}) {
    for (const fn of this.listeners.get(type) || []) fn(event);
  }
}

async function boot() {
  globalThis.Worker = FakeWorker;
  return import(`${MODULE_URL}?boot=${Math.random()}`);
}

test('a request that never answers rejects on the timeout', async () => {
  const { wasmInvoke } = await boot();
  const started = Date.now();
  await assert.rejects(
    wasmInvoke('db_query', { __timeoutMs: 20 }),
    /timed out after 20ms: db_query/
  );
  assert.ok(Date.now() - started < 1000);
  assert.equal(FakeWorker.last.posted.length, 1);
});

test('a worker answer resolves the request', async () => {
  const { wasmInvoke } = await boot();
  FakeWorker.last = null;
  globalThis.Worker = class extends FakeWorker {
    constructor() {
      super();
      this.onPost = (message) => {
        queueMicrotask(() => this.dispatch('message', { data: { id: message.id, ok: true, result: { pong: 1 } } }));
      };
    }
  };
  const result = await wasmInvoke('ping');
  assert.deepEqual(result, { pong: 1 });
});

test('messageerror rejects every pending request', async () => {
  const { wasmInvoke } = await boot();
  globalThis.Worker = class extends FakeWorker {
    constructor() {
      super();
      this.onPost = () => queueMicrotask(() => this.dispatch('messageerror', {}));
    }
  };
  await assert.rejects(wasmInvoke('db_query'), /could not be deserialized/);
});

test('a worker error rejects pending work and terminates the worker', async () => {
  const { wasmInvoke } = await boot();
  globalThis.Worker = class extends FakeWorker {
    constructor() {
      super();
      this.onPost = () => queueMicrotask(() => this.dispatch('error', { message: 'worker crashed' }));
    }
  };
  await assert.rejects(wasmInvoke('db_query'), /worker crashed/);
  assert.equal(FakeWorker.last.terminated, true);
});
