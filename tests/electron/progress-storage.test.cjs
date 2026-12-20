// progress-storage.test.cjs — behavioural tests for the progress storage
// layout.
//
// Progress used to live in ONE row per user: a JSON blob holding every
// bank's progress. Answering a question re-serialized the whole blob
// (402 KB on a machine with nine banks, 11 ms of main-thread JSON.stringify)
// and rewrote the row. Per bank that still meant 369 KB for the big bank -
// every answer rewrote every question of it.
//
// It is now stored as:
//   <scoped key>_<bankId>          -> the bank meta (aggregates, subjects)
//   <scoped key>_<bankId>__<qid>  -> one question
//
// so an answer writes ~300 bytes.
//
// settings-config.js is normally unreachable from Node (it pulls in the app
// barrel), so a resolve hook stubs the two modules that cannot load. The hook
// also stamps every import with a generation, so "restart the app" really is
// a fresh module graph: the repository and the progress service are module
// singletons and would otherwise carry their in-memory cache across the
// restart and the test would measure nothing.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const FIXTURES = path.join(__dirname, 'fixtures');
const ASSETS = path.join(process.cwd(), 'public', 'assets');
const GEN_FILE = path.join(FIXTURES, '.generation');

process.env.MINGMING_TEST_GEN_FILE = GEN_FILE;
fs.writeFileSync(GEN_FILE, '0');
register(pathToFileURL(path.join(FIXTURES, 'settings-config-hook.mjs')));

// --- fake browser + fake Rust store ----------------------------------------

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

function makeStore() {
  const kv = new Map();
  const migrated = new Set();
  return {
    kv,
    migrated,
    get(group, key) {
      return kv.get(`${group} ${key}`);
    },
    keys(group) {
      return [...kv.keys()].filter((k) => k.startsWith(`${group} `)).map((k) => k.slice(group.length + 1));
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
            const [g, key] = k.split(' ');
            if (g === args.group) out.push([key, v]);
          }
          return out;
        }
        case 'ud_put_many':
          for (const [k, v] of args.entries) kv.set(`${args.group} ${k}`, v);
          return args.entries.length;
        case 'ud_delete_many':
          for (const k of args.keys) kv.delete(`${args.group} ${k}`);
          return args.keys.length;
        default:
          throw new Error(`unexpected command: ${cmd}`);
      }
    },
  };
}

const GROUP = 'test://app::progress';
const SCOPED = 'qbank_progress_anonymous';

let store;
let ls;
let service;
let generation = 0;

// Start the app modules the way the app does: globals first, then import.
// The store and localStorage persist across boots - that is the point of a
// restart: the data must survive it.
async function boot() {
  generation++;
  fs.writeFileSync(GEN_FILE, String(generation));
  const loc = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.window = {
    __TAURI__: { core: { invoke: store.invoke } },
    location: loc,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, addListener: () => {} }),
  };
  globalThis.location = loc;
  globalThis.localStorage = ls;
  globalThis.document = {
    addEventListener: () => {},
    visibilityState: 'visible',
    body: null,
    getElementById: () => null,
    querySelectorAll: () => [],
  };
  const url = pathToFileURL(path.join(ASSETS, 'settings-config.js')).href;
  const repoUrl = pathToFileURL(path.join(ASSETS, 'user-data-repository.js')).href;
  // The repository starts its migration on import; wait for it, otherwise
  // the first read after a boot races the migration and sees nothing.
  const repo = await import(`${repoUrl}?gen=${generation}`);
  await repo.repositoryReady;
  const mod = await import(`${url}?gen=${generation}`);
  service = mod.questionBankProgressService;
  return service;
}

// The service debounces its flush by 500 ms.
const flush = () => new Promise((r) => setTimeout(r, 700));
// The repository flushes its outbox on a microtask.
const settle = () => new Promise((r) => setTimeout(r, 0));

const rows = () => store.keys(GROUP).filter((k) => k.startsWith(`${SCOPED}_`));

test.beforeEach(async () => {
  store = makeStore();
  ls = makeLocalStorage();
  await boot();
});

test('a question is stored in its own row', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  await flush();

  const question = store.get(GROUP, `${SCOPED}_bank-a__q1`);
  assert.ok(question, 'the answered question must have its own row');
  const parsed = JSON.parse(question);
  assert.equal(parsed.questionId, 'q1');
  assert.equal(parsed.attempts, 1);
  assert.equal(store.get(GROUP, `${SCOPED}_bank-a__q2`), undefined, 'no row for a question that was not answered');
  assert.equal(store.get(GROUP, SCOPED), undefined, 'the single-blob row must not be written any more');
});

test('the bank meta row holds the aggregates, not the questions', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  await flush();

  const meta = store.get(GROUP, `${SCOPED}_bank-a`);
  assert.ok(meta, 'the bank must have a meta row');
  const parsed = JSON.parse(meta);
  assert.equal(parsed.questions, undefined, 'the meta row must not carry the questions');
  assert.equal(parsed.bankId, 'bank-a');
  assert.equal(parsed.totalIncorrect, 1, 'the aggregates live in the meta row');
});

test('answering a question does not rewrite the other questions of the bank', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  service.recordAnswer('bank-a', 'q2', 'C', 'C', 12, 'Medicine', !1, !1, 'Cardio');
  await flush();

  const q1Before = store.get(GROUP, `${SCOPED}_bank-a__q1`);
  const metaBefore = store.get(GROUP, `${SCOPED}_bank-a`);

  service.recordAnswer('bank-a', 'q3', 'A', 'B', 8, 'Medicine', !1, !1, 'Heme');
  await flush();

  assert.equal(store.get(GROUP, `${SCOPED}_bank-a__q1`), q1Before, "q1's row must be byte-identical");
  assert.ok(store.get(GROUP, `${SCOPED}_bank-a__q3`), 'the answered question must have a row');
  // The aggregates changed, so the meta row is rewritten - but it is small.
  assert.notEqual(store.get(GROUP, `${SCOPED}_bank-a`), metaBefore, 'the meta row must be rewritten');
  assert.ok(
    store.get(GROUP, `${SCOPED}_bank-a`).length < 2000,
    'the meta row must stay small'
  );
});

test('answering in one bank does not touch the other bank', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  await flush();
  const before = store.get(GROUP, `${SCOPED}_bank-a__q1`);

  service.recordAnswer('bank-b', 'q2', 'C', 'C', 12, 'Medicine', !1, !1, 'Cardio');
  await flush();

  assert.equal(store.get(GROUP, `${SCOPED}_bank-a__q1`), before, "bank-a's row must be byte-identical");
  assert.ok(store.get(GROUP, `${SCOPED}_bank-b__q2`), 'bank-b must have its own row');
});

test('every answered question gets exactly one row', async () => {
  for (let i = 0; i < 25; i++) service.recordAnswer('bank-a', `q${i}`, 'A', 'B', 5, 'Medicine', !1, !1, 'Heme');
  await flush();

  const questionRows = rows().filter((k) => k.includes('__'));
  assert.equal(questionRows.length, 25, `expected 25 question rows, got ${questionRows.length}`);
  const metaRows = rows().filter((k) => !k.includes('__'));
  assert.equal(metaRows.length, 1, 'the bank must have exactly one meta row');
});

test('progress survives a restart', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  await flush();

  await boot();
  const progress = service.getProgress('bank-a', 'Bank A', 100);
  assert.equal(progress.questions.q1.attempts, 1);
  assert.equal(progress.questions.q1.correct, false);
  assert.equal(progress.totalIncorrect, 1, 'the aggregates must survive too');
});

test('a legacy single-blob row is migrated into the row layout', async () => {
  const legacy = {
    version: 1,
    lastSync: '2026-01-01T00:00:00.000Z',
    banks: {
      'bank-a': { bankId: 'bank-a', questions: { q1: { attempts: 2, correct: true } } },
      'bank-b': { bankId: 'bank-b', questions: { q2: { attempts: 1, correct: false } } },
    },
  };
  store.kv.set(`${GROUP} ${SCOPED}`, JSON.stringify(legacy));

  await boot();
  const progress = service.getProgress('bank-a', 'Bank A', 100);
  await settle(); // the migration writes are queued on the outbox

  assert.equal(progress.questions.q1.attempts, 2, 'the legacy data must still be readable');
  assert.ok(store.get(GROUP, `${SCOPED}_bank-a__q1`), 'the legacy question must have been migrated into its own row');
  assert.ok(store.get(GROUP, `${SCOPED}_bank-b__q2`), 'every legacy question must be migrated');
  assert.ok(store.get(GROUP, `${SCOPED}_bank-a`), 'the legacy bank must have a meta row');
  assert.equal(store.get(GROUP, SCOPED), undefined, 'the legacy blob must be dropped once migrated');
});

test('a legacy blob and the rows coexist: the blob wins, the rows keep the rest', async () => {
  // The blob is a full snapshot (an import writes one), so it wins for the
  // bank it covers. A question the blob does not have must survive.
  store.kv.set(
    `${GROUP} ${SCOPED}`,
    JSON.stringify({ version: 1, banks: { 'bank-a': { bankId: 'bank-a', questions: { q1: { attempts: 1 } } } } })
  );
  store.kv.set(
    `${GROUP} ${SCOPED}_bank-a`,
    JSON.stringify({ bankId: 'bank-a', totalCorrect: 5 })
  );
  store.kv.set(`${GROUP} ${SCOPED}_bank-a__q9`, JSON.stringify({ questionId: 'q9', attempts: 3 }));

  await boot();
  const progress = service.getProgress('bank-a', 'Bank A', 100);
  await settle();
  assert.equal(progress.questions.q1.attempts, 1, 'the blob is the newer write for the bank it covers');
  assert.equal(progress.questions.q9.attempts, 3, 'a question the blob does not have must survive');
});

test('resetting one bank removes its meta row and every question row', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  service.recordAnswer('bank-a', 'q2', 'C', 'C', 12, 'Medicine', !1, !1, 'Cardio');
  service.recordAnswer('bank-b', 'q3', 'A', 'B', 9, 'Medicine', !1, !1, 'Heme');
  await flush();

  service.resetBankProgress('bank-a');
  await settle();

  assert.equal(store.get(GROUP, `${SCOPED}_bank-a`), undefined, "bank-a's meta row must be gone");
  assert.equal(store.get(GROUP, `${SCOPED}_bank-a__q1`), undefined, "bank-a's question rows must be gone");
  assert.equal(store.get(GROUP, `${SCOPED}_bank-a__q2`), undefined, "bank-a's question rows must be gone");
  assert.ok(store.get(GROUP, `${SCOPED}_bank-b__q3`), "bank-b's rows must survive");
});

test('resetting all progress removes every row', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  service.recordAnswer('bank-b', 'q2', 'C', 'C', 12, 'Medicine', !1, !1, 'Cardio');
  await flush();

  service.resetAllProgress();
  await settle();

  assert.equal(rows().length, 0, 'no progress row may survive');
});

test('the exported progress keeps the blob shape the backup expects', async () => {
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  await flush();

  const exported = service.exportProgressParsed();
  assert.equal(exported.version, 1);
  assert.ok(exported.banks, 'the export must keep the {banks: {...}} shape');
  assert.ok(exported.banks['bank-a'], 'the bank must be inside banks');
  assert.equal(exported.banks['bank-a'].questions.q1.attempts, 1);
});

test('the per-bank key keeps the bank id when the user id is replaced', async () => {
  // The backup rescope (ui-components.js rescopeUserKey) cuts at the first
  // "_" after a known prefix, so the key must be <prefix>_<userId>_<bankId>:
  // the bank id survives, a "/" separator would not.
  service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
  await flush();

  const key = rows().find((k) => k.includes('__'));
  assert.ok(key, 'the question row must exist');
  const suffix = key.slice(`${SCOPED}_`.length);
  assert.equal(suffix, 'bank-a__q1');
  assert.ok(!suffix.includes('/'), 'the separator must be "_" so the rescope can find the bank id');

  // And the rescope prefix list must know about the scoped progress key.
  const ui = fs.readFileSync(path.join(ASSETS, 'ui-components.js'), 'utf8');
  assert.ok(/"qbank_progress_"/.test(ui), 'rescopeUserKey must know the qbank_progress_ prefix');
  const legacyPrefix = ['my','world','_progress_'].join('');
  assert.ok(!ui.includes('"' + legacyPrefix + '"'), 'rescopeUserKey must not keep legacy progress prefix aliases');
});

test('a rejected write is reported, not swallowed', async () => {
  // Force the repository's raw-localStorage fallback (its Rust store is
  // unavailable), then make localStorage reject writes like a full or
  // read-only WebKit store. Progress must report the failure, not success.
  store = makeStore();
  store.invoke = async () => { throw new Error('user-data store unavailable'); };
  ls = makeLocalStorage();
  await boot();
  const { logger } = await import(`${pathToFileURL(path.join(ASSETS, 'logger.js')).href}?gen=${generation}`);
  const errors = [];
  const original = logger.error;
  logger.error = (message, data, context) => errors.push({ message, context });
  const realSet = ls.setItem;
  ls.setItem = () => { throw new Error('QuotaExceededError'); };
  try {
    service.recordAnswer('bank-a', 'q1', 'A', 'B', 10, 'Medicine', !1, !1, 'Heme');
    assert.equal(service.flushDirtyBanks(), false, 'flushDirtyBanks must report the rejected write');
    const imported = service.importProgress(JSON.stringify({
      banks: { 'bank-a': { bankId: 'bank-a', questions: { q1: { attempts: 1 } } } },
    }));
    assert.equal(imported, false, 'importProgress must not report success when a row was rejected');
  } finally {
    service.saveTimeout && clearTimeout(service.saveTimeout);
    ls.setItem = realSet;
    logger.error = original;
  }
  assert.ok(
    errors.some((e) => e.context === 'questionBankProgressService'),
    'the failure must be logged with its context'
  );
});
