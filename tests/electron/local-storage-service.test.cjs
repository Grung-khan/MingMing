// local-storage-service.test.cjs -- behavioural tests for the IndexedDB
// storage service.
//
// The service is booted in Node with a fake localStorage (helpers.js needs
// one) and its IndexedDB layer replaced per test: openDatabase is stubbed
// directly for the retry/save paths, and a fake indexedDB drives the real
// upgrade callback for the store-creation bug.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const MODULE_URL = pathToFileURL(path.join(ASSETS, 'local-storage-service.js')).href;
const IDB_URL = pathToFileURL(path.join(ASSETS, 'idb-connection.js')).href;

function makeLocalStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

async function boot() {
  globalThis.localStorage = makeLocalStorage();
  const mod = await import(`${MODULE_URL}?boot=${Math.random()}`);
  const service = mod.localStorageService;
  service.db = null;
  service.initPromise = null;
  return service;
}

// Fake IndexedDB: open() reports the requested stores as existing and records
// every createObjectStore call made from onupgradeneeded.
function makeIndexedDB(existing = []) {
  const stores = new Set(existing);
  const created = [];
  return {
    created,
    open() {
      const request = {};
      queueMicrotask(() => {
        const db = {
          objectStoreNames: { contains: (name) => stores.has(name) },
          createObjectStore(name) {
            created.push(name);
            stores.add(name);
            return { createIndex() {} };
          },
          close() {},
        };
        request.result = db;
        request.onupgradeneeded?.({ target: request });
        request.onsuccess?.();
      });
      return request;
    },
  };
}

test('initialize retries after a failed open', async () => {
  const service = await boot();
  let attempts = 0;
  service.openDatabase = async () => {
    attempts++;
    if (attempts === 1) throw new Error('open failed');
    service.db = {};
  };
  await assert.rejects(service.initialize(), /open failed/);
  assert.equal(service.initPromise, null, 'a failed init must not be cached');
  await service.initialize();
  assert.equal(attempts, 2);
});

test('saveQuestions([]) resolves without opening a transaction', async () => {
  const service = await boot();
  const transactions = [];
  const puts = [];
  service.db = {
    transaction(...args) {
      transactions.push(args);
      return {
        objectStore() {
          return {
            put(value) {
              const request = { value };
              puts.push(request);
              queueMicrotask(() => request.onsuccess?.());
              return request;
            },
          };
        },
      };
    },
  };
  await service.saveQuestions([]);
  assert.equal(transactions.length, 0);
  assert.equal(puts.length, 0);

  await service.saveQuestions([{ id: 1 }]);
  assert.equal(transactions.length, 1);
  assert.deepEqual(transactions[0], [['questions'], 'readwrite']);
  assert.equal(puts.length, 1);
});

test('the upgrade creates the media store only when it is missing', async () => {
  const { resetIdbConnections } = await import(IDB_URL);
  const service = await boot();

  let fake = makeIndexedDB([]);
  globalThis.indexedDB = fake;
  resetIdbConnections();
  await service.openDatabase();
  assert.ok(fake.created.includes('media'), 'media store must be created when absent');

  fake = makeIndexedDB(['metadata', 'questions', 'media', 'progress', 'downloads']);
  globalThis.indexedDB = fake;
  resetIdbConnections();
  await service.openDatabase();
  assert.ok(!fake.created.includes('media'), 'an existing media store must not be recreated');
});
