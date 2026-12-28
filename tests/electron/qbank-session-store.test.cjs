// qbank-session-store.test.cjs -- the session storage layout and the
// legacy-key migration.
//
// QB-26: the unscoped legacy keys used to be removed right after a plain
// copy-if-absent. When the scoped key already existed the legacy value was
// dropped unmerged, losing whatever the scoped blob did not carry. The
// migration now merges per key (scoped wins, legacy fills the gaps) and
// only removes a legacy key after the merged write succeeded.
//
// QB-25: updateCurrentQuestion wrote the session blob twice (its own write
// plus saveSessionTime's). saveSessionTime now owns only the time row.
//
// qbankSessionService.js imports the app barrel (./index.js), the browser
// vendor bundle (./vendor.js) and the user-data repository, which cannot
// load in Node. A resolve hook stubs them: the barrel gets a localStorage
// facade backed by the fake storage below, the repository a no-op.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

const dataUrl = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

// The barrel stub delegates to globalThis at CALL time: the stub module is
// cached across the fresh service imports, but each test installs its own
// fake storage.
const INDEX_STUB = dataUrl(`
const noop = () => {};
export const logger = { debug: noop, info: noop, warn: noop, error: noop, action: noop, performance: noop };
export const getUserId = () => globalThis.__MM_USER_ID__ || "anonymous";
export const safeLocalStorage = {
  getItem: (k, d = null) => globalThis.__MM_LS__.getItem(k, d),
  setItem: (k, v) => globalThis.__MM_LS__.setItem(k, v),
  removeItem: (k) => globalThis.__MM_LS__.removeItem(k),
  entriesWithPrefix: (p) => globalThis.__MM_LS__.entriesWithPrefix(p),
  entriesWithPrefixParsed: (p) => globalThis.__MM_LS__.entriesWithPrefixParsed(p),
};
`);

const REPO_STUB = dataUrl(`export const userDataRepository = { clearGroupsForReset: async () => {} };`);
const VENDOR_STUB = dataUrl(`export const _ = (fn) => fn();`);
// The service reaches the storage facade and the progress scope through
// their leaf modules now, so the harness has to stub those too.
const HELPERS_STUB = dataUrl(`
export const safeLocalStorage = {
  getItem: (k, d = null) => globalThis.__MM_LS__.getItem(k, d),
  setItem: (k, v) => globalThis.__MM_LS__.setItem(k, v),
  removeItem: (k) => globalThis.__MM_LS__.removeItem(k),
  entriesWithPrefix: (p) => globalThis.__MM_LS__.entriesWithPrefix(p),
  entriesWithPrefixParsed: (p) => globalThis.__MM_LS__.entriesWithPrefixParsed(p),
};
`);
const PLATFORM_STUB = dataUrl(`
export const getUserId = () => globalThis.__MM_USER_ID__ || "anonymous";
export const getProgressScopeId = () => getUserId() || "anonymous";
`);

const HOOK = dataUrl(`
const map = ${JSON.stringify({
  './index.js': INDEX_STUB,
  './helpers.js': HELPERS_STUB,
  './platform.js': PLATFORM_STUB,
  './user-data-repository.js': REPO_STUB,
  './vendor.js': VENDOR_STUB,
})};
export async function resolve(specifier, context, next) {
  if (map[specifier]) return { url: map[specifier], shortCircuit: true };
  return next(specifier, context);
}
`);

register(HOOK);

// A fake Storage: Object.keys() must list the stored keys, because the
// migration scans them - so the proxy exposes the data as own enumerable
// properties, exactly like a browser Storage object.
function makeLocalStorage(seed = {}) {
  const data = new Map(Object.entries(seed).map(([k, v]) => [k, String(v)]));
  const writes = [];
  const proxy = new Proxy({}, {
    get(target, prop) {
      if (prop === 'getItem') return (k) => (data.has(k) ? data.get(k) : null);
      if (prop === 'setItem') return (k, v) => {
        writes.push(k);
        data.set(k, String(v));
        return true;
      };
      if (prop === 'removeItem') return (k) => {
        data.delete(k);
        return true;
      };
      if (prop === 'key') return (i) => [...data.keys()][i] ?? null;
      if (prop === 'length') return data.size;
      if (prop === 'clear') return () => data.clear();
      if (prop in target) return target[prop];
      return data.has(prop) ? data.get(prop) : undefined;
    },
    set(target, prop, value) {
      data.set(prop, String(value));
      return true;
    },
    has(target, prop) {
      return data.has(prop) || prop in target;
    },
    ownKeys(target) {
      return [...data.keys(), ...Reflect.ownKeys(target)];
    },
    getOwnPropertyDescriptor(target, prop) {
      if (data.has(prop)) return { enumerable: true, configurable: true, value: data.get(prop), writable: true };
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
    deleteProperty(target, prop) {
      data.delete(prop);
      return true;
    },
  });
  return { ls: proxy, writes };
}

let generation = 0;

// Import a fresh module graph per test (the service is a singleton and its
// constructor runs the migration).
async function boot(seed = {}) {
  generation += 1;
  const { ls, writes } = makeLocalStorage(seed);
  globalThis.__MM_USER_ID__ = 'anonymous';
  globalThis.localStorage = ls;
  globalThis.__MM_LS__ = {
    getItem: (k, d = null) => ls.getItem(k) ?? d,
    setItem: (k, v) => (ls.setItem(k, v), true),
    removeItem: (k) => ls.removeItem(k),
    entriesWithPrefix: (prefix) => {
      const out = {};
      for (const k of Object.keys(ls)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = ls.getItem(k);
      return out;
    },
    entriesWithPrefixParsed: (prefix) => {
      const out = {};
      for (const k of Object.keys(ls)) {
        if (!k.startsWith(prefix)) continue;
        try {
          out[k.slice(prefix.length)] = JSON.parse(ls.getItem(k));
        } catch {}
      }
      return out;
    },
  };
  const url = `${pathToFileURL(path.join(ASSETS, 'qbankSessionService.js')).href}?case=${generation}`;
  const mod = await import(url);
  return { service: mod.qbankSessionService, ls, writes };
}

const SCOPED = 'qbank_session_cache_anonymous';
const MARKER = 'qbank_scoped_migration_done_anonymous';

test('legacy session cache is merged into the scoped one, scoped wins per key', async () => {
  const { ls } = await boot({
    qbank_session_cache: JSON.stringify({
      legacyOnly: { id: 'legacyOnly', title: 'legacy' },
      shared: { id: 'shared', title: 'legacy' },
    }),
    [SCOPED]: JSON.stringify({
      scopedOnly: { id: 'scopedOnly', title: 'scoped' },
      shared: { id: 'shared', title: 'scoped' },
    }),
  });

  const merged = JSON.parse(ls.getItem(SCOPED));
  assert.equal(merged.legacyOnly.title, 'legacy', 'the legacy-only session must survive');
  assert.equal(merged.scopedOnly.title, 'scoped', 'the scoped-only session must survive');
  assert.equal(merged.shared.title, 'scoped', 'the scoped value wins for a shared id');
  assert.equal(ls.getItem('qbank_session_cache'), null, 'the legacy key must be removed after the merged write');
  assert.equal(ls.getItem(MARKER), '1', 'the marker is set when every key migrated');
});

test('an unparseable legacy key is kept and nothing throws', async () => {
  const { service, ls } = await boot({
    qbank_session_cache: '{not json',
    [SCOPED]: JSON.stringify({ a: { id: 'a' } }),
  });

  assert.ok(service, 'the service must still construct');
  assert.equal(ls.getItem('qbank_session_cache'), '{not json', 'the legacy key must be left untouched');
  assert.equal(ls.getItem(MARKER), null, 'the marker must not be set when a key did not migrate');
});

test('active sessions are unioned by id with the scoped entry winning', async () => {
  const { ls } = await boot({
    qbank_active_sessions: JSON.stringify([{ id: 'x', from: 'legacy' }, { id: 'y' }]),
    qbank_active_sessions_anonymous: JSON.stringify([{ id: 'x', from: 'scoped' }, { id: 'z' }]),
  });

  const merged = JSON.parse(ls.getItem('qbank_active_sessions_anonymous'));
  const byId = Object.fromEntries(merged.map((s) => [s.id, s.from]));
  assert.equal(byId.x, 'scoped', 'the scoped entry wins for a shared id');
  assert.ok('y' in byId, 'the legacy-only session must survive');
  assert.ok('z' in byId, 'the scoped-only session must survive');
  assert.equal(ls.getItem('qbank_active_sessions'), null);
});

test('the answers blob is unioned per session and keeps the later answered_at', async () => {
  const { ls } = await boot({
    qbank_answers_cache: JSON.stringify({
      s1: [
        { question_id: 1, answered_at: '2026-01-01T00:00:00.000Z' },
        { question_id: 2, answered_at: '2026-02-01T00:00:00.000Z' },
        { question_id: 4, answered_at: '2026-03-01T00:00:00.000Z' },
      ],
    }),
    qbank_answers_cache_anonymous: JSON.stringify({
      s1: [
        { question_id: 1, answered_at: '2026-01-02T00:00:00.000Z' },
        { question_id: 3, answered_at: '2026-01-03T00:00:00.000Z' },
        { question_id: 4, answered_at: '2026-02-15T00:00:00.000Z' },
      ],
    }),
  });

  const merged = JSON.parse(ls.getItem('qbank_answers_cache_anonymous'));
  const byQid = Object.fromEntries(merged.s1.map((a) => [a.question_id, a.answered_at]));
  assert.equal(byQid[1], '2026-01-02T00:00:00.000Z', 'the scoped answer is later');
  assert.equal(byQid[2], '2026-02-01T00:00:00.000Z', 'the legacy-only answer must survive');
  assert.equal(byQid[3], '2026-01-03T00:00:00.000Z', 'the scoped-only answer must survive');
  assert.equal(byQid[4], '2026-03-01T00:00:00.000Z', 'the legacy answer wins when it is later');
  assert.equal(ls.getItem('qbank_answers_cache'), null);
});

test('progress suffix keys merge destination-first, questions included', async () => {
  const { ls } = await boot({
    'qbank_progress_cache_platform_bank': JSON.stringify({
      totalCorrect: 2,
      questions: { q1: { attempts: 5 }, q2: { attempts: 1 } },
    }),
    'qbank_progress_cache_anonymous_platform_bank': JSON.stringify({
      totalCorrect: 9,
      questions: { q1: { attempts: 1 } },
    }),
  });

  const merged = JSON.parse(ls.getItem('qbank_progress_cache_anonymous_platform_bank'));
  assert.equal(merged.totalCorrect, 9, 'the destination wins per top-level key');
  assert.equal(merged.questions.q1.attempts, 1, 'the destination wins per question');
  assert.equal(merged.questions.q2.attempts, 1, 'the legacy question fills the gap');
  assert.equal(ls.getItem('qbank_progress_cache_platform_bank'), null);
});

test('a suffix key is copied when the scoped key is absent', async () => {
  const { ls } = await boot({
    'qbank_stats_cache_platform_bank': JSON.stringify({ correct: 3 }),
  });

  assert.equal(ls.getItem('qbank_stats_cache_anonymous_platform_bank'), JSON.stringify({ correct: 3 }));
  assert.equal(ls.getItem('qbank_stats_cache_platform_bank'), null);
});

test('an unparseable suffix key is kept', async () => {
  const { ls } = await boot({
    'qbank_session_time_platform_bank': 'not json',
    'qbank_session_time_anonymous_platform_bank': '42',
  });

  assert.equal(ls.getItem('qbank_session_time_platform_bank'), 'not json');
  assert.equal(ls.getItem('qbank_session_time_anonymous_platform_bank'), '42');
});

test('QB-25: updateCurrentQuestion writes the session blob once plus the time row', async () => {
  const sid = 'sid-1';
  const { service, ls, writes } = await boot({
    [SCOPED]: JSON.stringify({ [sid]: { id: sid, current_question: 0, elapsed_time: 0 } }),
  });
  writes.length = 0;

  await service.updateCurrentQuestion(sid, 3, 42);

  const blobWrites = writes.filter((k) => k.startsWith('qbank_session_cache_'));
  const timeWrites = writes.filter((k) => k.startsWith('qbank_session_time_'));
  assert.equal(blobWrites.length, 1, `the session blob must be written once, got ${blobWrites.length}`);
  assert.equal(timeWrites.length, 1, `the time row must be written once, got ${timeWrites.length}`);

  const blob = JSON.parse(ls.getItem(SCOPED));
  assert.equal(blob[sid].current_question, 3);
  // Storage-writes unification: elapsed_time lives ONLY in the time row.
  // The seeded legacy blob field (0) is migrated/stripped on this write,
  // and the explicit 42 lands in the row — there is no second copy.
  assert.equal(blob[sid].elapsed_time, undefined, 'the blob must not carry a duplicated elapsed_time');
  assert.equal(ls.getItem(`qbank_session_time_anonymous_${sid}`), '42');
  assert.equal(service.getSessionTime(sid), 42, 'the row is the elapsed-time read source');
});

test('a rejected session write is reported, not treated as saved', async () => {
  const { service } = await boot();
  const { logger } = await import(pathToFileURL(path.join(ASSETS, 'logger.js')).href);
  const errors = [];
  const originalError = logger.error;
  logger.error = (message, data, context) => errors.push({ message, context });
  const originalSet = globalThis.__MM_LS__.setItem;
  globalThis.__MM_LS__.setItem = () => false;
  try {
    assert.equal(
      service.cacheSessionToLocalStorage({ id: 's-rejected', title: 'x' }),
      false,
      'a rejected write must not be reported as a saved session'
    );
  } finally {
    globalThis.__MM_LS__.setItem = originalSet;
    logger.error = originalError;
  }
  assert.ok(
    errors.some((e) => e.context === 'qbankSessionService'),
    'the failure must be logged with its context'
  );
});

test('a rejected answer-row write keeps the legacy blob', async () => {
  const blob = JSON.stringify({ s1: [{ question_id: 1, answered_at: '2026-01-01T00:00:00.000Z' }] });
  const { service, ls } = await boot({ qbank_answers_cache_anonymous: blob });
  const originalSet = globalThis.__MM_LS__.setItem;
  globalThis.__MM_LS__.setItem = () => false;
  try {
    service.answersGroupedBySession();
  } finally {
    globalThis.__MM_LS__.setItem = originalSet;
  }
  assert.equal(
    ls.getItem('qbank_answers_cache_anonymous'),
    blob,
    'the blob is the only copy of the answers that did not land: it must survive a failed lift'
  );
  // Once storage accepts writes again the lift completes and drops the blob.
  service.answersGroupedBySession();
  assert.equal(ls.getItem('qbank_answers_cache_anonymous'), null, 'the blob is removed after a successful lift');
  assert.ok(
    Object.keys(ls).some((k) => k.startsWith('qbank_answers_cache_anonymous_s1__')),
    'the answer now has its own row'
  );
});
