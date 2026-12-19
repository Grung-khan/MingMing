// cache-service.test.cjs -- behavioural tests for the TTL cache.
//
// The service is booted in Node against a fake localStorage backed by a Map,
// so eviction, expiry and corrupt-entry handling are asserted on the stored
// keys themselves rather than on the source text.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'cache-service.js')).href;
const PREFIX = 'mingming_cache_';

function makeLocalStorage() {
  const map = new Map();
  return {
    map,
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

async function boot(ls) {
  globalThis.localStorage = ls;
  const mod = await import(`${MODULE_URL}?boot=${Math.random()}`);
  return mod.cacheService;
}

// Date.now is the cache clock; restore it after every test.
function withClock(start, fn) {
  return async () => {
    const realNow = Date.now;
    let clock = start;
    Date.now = () => clock;
    try {
      await fn({
        tick(ms = 1) {
          clock += ms;
        },
      });
    } finally {
      Date.now = realNow;
    }
  };
}

test('a 60-entry cache is trimmed to the 50-entry cap', withClock(1_000, async ({ tick }) => {
  const ls = makeLocalStorage();
  const cache = await boot(ls);
  for (let i = 0; i < 60; i++) {
    tick();
    cache.set(`k${i}`, i);
  }
  assert.equal(ls.length, 50);
  // The oldest ten are gone, the newest survive.
  assert.equal(ls.getItem(`${PREFIX}k9`), null);
  assert.notEqual(ls.getItem(`${PREFIX}k10`), null);
  assert.notEqual(ls.getItem(`${PREFIX}k59`), null);
}));

test('a corrupt entry is removed by the eviction pass', withClock(1_000, async ({ tick }) => {
  const ls = makeLocalStorage();
  const cache = await boot(ls);
  for (let i = 0; i < 50; i++) {
    tick();
    cache.set(`k${i}`, i);
  }
  ls.setItem(`${PREFIX}corrupt`, '{not json');
  tick();
  cache.set('fresh', 'ok'); // 52 entries -> one eviction pass
  assert.equal(ls.getItem(`${PREFIX}corrupt`), null);
  assert.equal(ls.length, 50);
}));

test('an expired entry is removed by the eviction pass', withClock(1_000, async ({ tick }) => {
  const ls = makeLocalStorage();
  const cache = await boot(ls);
  cache.set('short', 'lived', null, 5);
  for (let i = 0; i < 50; i++) {
    tick();
    cache.set(`k${i}`, i);
  }
  tick(10); // 'short' is now expired
  cache.set('fresh', 'ok'); // over the cap -> eviction
  assert.equal(ls.getItem(`${PREFIX}short`), null);
}));

test('get removes an entry once it expires', withClock(1_000, async ({ tick }) => {
  const ls = makeLocalStorage();
  const cache = await boot(ls);
  cache.set('short', 'lived', null, 5);
  assert.equal(cache.get('short'), 'lived');
  tick(10);
  assert.equal(cache.get('short'), null);
  assert.equal(ls.getItem(`${PREFIX}short`), null);
}));

test('getStats reads every entry in one pass', withClock(1_000, async ({ tick }) => {
  const ls = makeLocalStorage();
  const cache = await boot(ls);
  cache.set('valid', 1);
  cache.set('short', 2, null, 5);
  ls.setItem(`${PREFIX}corrupt`, 'nope');
  tick(10);
  const stats = cache.getStats();
  assert.equal(stats.totalEntries, 3);
  assert.equal(stats.validEntries, 1);
  assert.equal(stats.expiredEntries, 2);
  assert.ok(stats.totalSize > 0);
}));
