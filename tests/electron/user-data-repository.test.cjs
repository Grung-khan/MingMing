// user-data-repository.test.cjs -- behavioural tests for the localStorage ->
// Rust SQLite storage boundary.
//
// This is NOT a source-grep test. user-data-repository.js is a plain ES module
// whose only import is logger.js (no DOM, no window), so it can be booted in
// Node against a fake localStorage and a fake Rust user-data store. That lets
// us assert the actual migration semantics instead of their shape.
//
// The bug this pins (2026-10-20): questionAttemptsService wrote
// "mingming_question_attempts" with a raw localStorage.setItem while its reads
// went through the repository. The key belongs to the repository's "progress"
// group, so the migration uploaded it once and then DELETED it on every
// subsequent boot without re-uploading it - the attempt history silently reset
// on every restart.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE_PATH = path.join(process.cwd(), 'public', 'assets', 'user-data-repository.js');
const MODULE_URL = pathToFileURL(MODULE_PATH).href;
const PROGRESS_GROUP = 'test://app::progress';
const ATTEMPTS_KEY = 'mingming_question_attempts';
// The Rust store joins (group, key) with a NUL byte; name it instead of embedding it.
const SEP = '\u0000';

// The repository only uses these four members of the Storage interface.
function makeLocalStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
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

// Fake Rust user-data store: the real one is a `kv` table keyed by
// (group_name, key) plus a `migration_state` table.
function makeStore() {
  const kv = new Map();
  const migrated = new Set();
  const calls = { put_many: 0, put_entries: 0 };
  return {
    kv,
    calls,
    get(group, key) {
      return kv.get(`${group}${SEP}${key}`);
    },
    invoke: async (cmd, args) => {
      switch (cmd) {
        case 'ud_migration_state':
          return migrated.has(args.group);
        case 'ud_mark_migrated':
          migrated.add(args.group);
          return;
        case 'ud_get_all': {
          const out = [];
          for (const [k, v] of kv) {
            const [g, key] = k.split(SEP);
            if (g === args.group) out.push([key, v]);
          }
          return out;
        }
        case 'ud_put_many':
          calls.put_many++;
          calls.put_entries += args.entries.length;
          for (const [k, v] of args.entries) kv.set(`${args.group}${SEP}${k}`, v);
          return args.entries.length;
        case 'ud_delete_many':
          for (const k of args.keys) kv.delete(`${args.group}${SEP}${k}`);
          return args.keys.length;
        default:
          throw new Error(`unexpected command: ${cmd}`);
      }
    },
  };
}

// Boot the module the way the app does: globals first, then import, then
// await the migration promise the module starts on load.
async function boot(ls, store) {
  globalThis.localStorage = ls;
  globalThis.location = { origin: 'test://app' };
  globalThis.window = { __TAURI__: { core: { invoke: store.invoke } } };
  const mod = await import(`${MODULE_URL}?boot=${Math.random()}`);
  await mod.repositoryReady;
  return mod;
}

test('first boot uploads legacy localStorage keys to the Rust store and clears them', async () => {
  const payload = '{"1":{"lastWasCorrect":true}}';
  const ls = makeLocalStorage({ [ATTEMPTS_KEY]: payload });
  const store = makeStore();

  await boot(ls, store);

  assert.equal(store.get(PROGRESS_GROUP, ATTEMPTS_KEY), payload, 'key must reach the Rust store');
  assert.equal(ls.getItem(ATTEMPTS_KEY), null, 'migrated key must be removed from localStorage');
});

test('a localStorage write that bypassed the repository is merged on the next boot, not dropped', async () => {
  // Regression pin for the questionAttemptsService bug: the key was uploaded
  // once, then deleted by every later boot without ever being re-uploaded.
  const ls = makeLocalStorage();
  const store = makeStore();
  await boot(ls, store);

  // Simulate the bypass: a raw localStorage write after the group migrated.
  const payload = '{"2":{"lastWasCorrect":false}}';
  ls.setItem(ATTEMPTS_KEY, payload);

  await boot(ls, store);

  assert.equal(store.get(PROGRESS_GROUP, ATTEMPTS_KEY), payload, 'the divergent write must reach the Rust store');
  assert.equal(ls.getItem(ATTEMPTS_KEY), null, 'the merged key must be cleared from localStorage');
});

test('a divergent localStorage value wins over the stored one (the local write is newer)', async () => {
  const ls = makeLocalStorage();
  const store = makeStore();
  await boot(ls, store);

  store.kv.set(`${PROGRESS_GROUP}${SEP}${ATTEMPTS_KEY}`, '{"1":{"lastWasCorrect":true}}');
  ls.setItem(ATTEMPTS_KEY, '{"1":{"lastWasCorrect":false}}');

  await boot(ls, store);

  assert.equal(
    store.get(PROGRESS_GROUP, ATTEMPTS_KEY),
    '{"1":{"lastWasCorrect":false}}',
    'the newer local value must overwrite the stored one'
  );
});

test('an unchanged key is not re-uploaded on every boot', async () => {
  const ls = makeLocalStorage();
  const store = makeStore();
  await boot(ls, store);

  const callsAfterFirstBoot = store.calls.put_many;
  await boot(ls, store);

  assert.equal(store.calls.put_many, callsAfterFirstBoot, 'an empty localStorage must not trigger an upload');
});

test('the repository keeps serving reads and writes for a migrated group', async () => {
  const ls = makeLocalStorage();
  const store = makeStore();
  const mod = await boot(ls, store);

  mod.userDataRepository.put(ATTEMPTS_KEY, '{"3":{}}');
  await new Promise((r) => setTimeout(r, 0));

  assert.equal(mod.userDataRepository.get(ATTEMPTS_KEY), '{"3":{}}', 'the in-memory cache must serve the read');
  assert.equal(store.get(PROGRESS_GROUP, ATTEMPTS_KEY), '{"3":{}}', 'the write must be flushed to the Rust store');
  assert.equal(ls.getItem(ATTEMPTS_KEY), null, 'a repository write must never land in raw localStorage');
});

// The service-side half of that bug is no longer testable at the source:
// questionAttemptsService.js was removed as dead code in P6-14. The key stays
// registered in the repository's progress group, so existing stored attempts
// still migrate - the tests above pin that path.

// --- SEC-4: a rejected flush must lose nothing ----------------------
// The outbox used to shift() entries before the IPC call, so a rejected flush
// dropped them for good. The entries now stay at the head until the invoke
// resolves; the next write's flush retries them (puts upsert, deletes delete).

const drain = () => new Promise((resolve) => setTimeout(resolve, 0));

test('a rejected ud_put_many keeps the batch and retries it in order on the next write', async () => {
  const ls = makeLocalStorage();
  const store = makeStore();
  const mod = await boot(ls, store);

  const realInvoke = store.invoke;
  const putBatches = [];
  let failNextPut = true;
  globalThis.window.__TAURI__.core.invoke = async (cmd, args) => {
    if (cmd === 'ud_put_many') {
      putBatches.push(args.entries.map(([k, v]) => [k, v]));
      if (failNextPut) {
        failNextPut = false;
        throw new Error('injected ud_put_many failure');
      }
    }
    return realInvoke(cmd, args);
  };

  mod.userDataRepository.put(ATTEMPTS_KEY, 'first');
  await drain();

  assert.equal(store.get(PROGRESS_GROUP, ATTEMPTS_KEY), undefined, 'a failed flush must not reach the store');
  assert.equal(mod.userDataRepository.get(ATTEMPTS_KEY), 'first', 'the cache still serves the write');

  mod.userDataRepository.put(ATTEMPTS_KEY, 'second');
  await drain();

  assert.equal(store.get(PROGRESS_GROUP, ATTEMPTS_KEY), 'second', 'the retry lands the newest value');
  assert.deepEqual(
    putBatches[putBatches.length - 1],
    [[ATTEMPTS_KEY, 'first'], [ATTEMPTS_KEY, 'second']],
    'the retried batch replays the failed entry before the newer one'
  );
});

test('a delete queued after a failed put runs after the put is retried, not before it', async () => {
  const ls = makeLocalStorage();
  const store = makeStore();
  const mod = await boot(ls, store);

  const realInvoke = store.invoke;
  const ops = [];
  let failNextPut = true;
  globalThis.window.__TAURI__.core.invoke = async (cmd, args) => {
    if (cmd === 'ud_put_many') {
      ops.push(`put:${args.entries.map(([k]) => k).join(',')}`);
      if (failNextPut) {
        failNextPut = false;
        throw new Error('injected ud_put_many failure');
      }
    } else if (cmd === 'ud_delete_many') {
      ops.push(`del:${args.keys.join(',')}`);
    }
    return realInvoke(cmd, args);
  };

  mod.userDataRepository.put(ATTEMPTS_KEY, 'stale');
  await drain();
  mod.userDataRepository.remove(ATTEMPTS_KEY);
  // Schedule the retry with an unrelated write.
  mod.userDataRepository.put('qbank_progress_probe', 'trigger');
  await drain();

  assert.equal(store.get(PROGRESS_GROUP, ATTEMPTS_KEY), undefined, 'the delete must win over the retried put');
  assert.deepEqual(ops, [
    `put:${ATTEMPTS_KEY}`,
    `put:${ATTEMPTS_KEY}`,
    `del:${ATTEMPTS_KEY}`,
    'put:qbank_progress_probe',
  ], 'the failed put is replayed before the queued delete');
});
