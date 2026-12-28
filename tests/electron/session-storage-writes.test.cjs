// session-storage-writes.test.cjs — storage-write unification for
// qbankSessionService (P2 architecture batch):
//
//  1. Elapsed time has ONE writer/reader source: the scoped
//     qbank_session_time row. The session blob used to carry a second
//     elapsed_time copy, and completeSession updated only the blob, so
//     the two diverged. Legacy blob copies still read (and migrate into
//     the row on the next blob write) — on-disk formats are unchanged.
//  2. The scoped usmle_exam_state row is the ONLY copy of exam state.
//     saveUSMLEExamState used to also embed it into the session blob,
//     rewriting the whole blob on every exam save.
//  3. Unchanged values are not rewritten: the write helpers skip
//     same-value writes, and a no-change session-field patch does not
//     rewrite the blob (nor bump last_active_at). A CHANGED elapsed on
//     the same question is not "unchanged": it still writes the time
//     row and bumps last_active_at (the 15s heartbeat Quick Resume
//     reads), it just no longer duplicates elapsed_time into the blob.
//  4. clearAllLocalData clears resetInProgress in a finally block. It
//     used to set the flag and never clear it.
//
// Harness follows qbank-session-store.test.cjs / session-delete-cleanup:
// the service's leaf imports are stubbed over a fake localStorage whose
// setItem calls are recorded.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const dataUrl = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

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
// info can be made to throw via globalThis.__MM_THROW_INFO__ so a reset
// failure path can be driven deterministically.
const LOGGER_STUB = dataUrl(`
const noop = () => {};
export const logger = {
  debug: noop, warn: noop, error: noop, action: noop, performance: noop,
  info: (...a) => { if (globalThis.__MM_THROW_INFO__) throw new Error("boom"); },
};
`);
const REPO_STUB = dataUrl(`
export const userDataRepository = {
  clearGroupsForReset: async () => { globalThis.__MM_REPO_CALLS__ = (globalThis.__MM_REPO_CALLS__ || 0) + 1; },
};
`);
const VENDOR_STUB = dataUrl(`export const _ = (fn) => fn();`);
const CROSSBANK_STUB = dataUrl(`export async function triggerEPCRecalculation() {}`);

const HOOK = dataUrl(`
const map = ${JSON.stringify({
  './helpers.js': HELPERS_STUB,
  './platform.js': PLATFORM_STUB,
  './logger.js': LOGGER_STUB,
  './user-data-repository.js': REPO_STUB,
  './vendor.js': VENDOR_STUB,
  './crossBankAnalysisService.js': CROSSBANK_STUB,
})};
export async function resolve(specifier, context, next) {
  if (map[specifier]) return { url: map[specifier], shortCircuit: true };
  return next(specifier, context);
}
`);
register(HOOK);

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

async function boot(seed = {}) {
  generation += 1;
  const { ls, writes } = makeLocalStorage(seed);
  globalThis.__MM_USER_ID__ = 'anonymous';
  globalThis.__MM_THROW_INFO__ = false;
  globalThis.__MM_REPO_CALLS__ = 0;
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
  writes.length = 0;
  return { service: mod.qbankSessionService, ls, writes };
}

const SCOPED = 'qbank_session_cache_anonymous';
const blobOf = (ls, id) => JSON.parse(ls.getItem(SCOPED) || '{}')[id];
const countWrites = (writes, prefix) => writes.filter((k) => k.startsWith(prefix)).length;

function seededSession(id, extra = {}) {
  return {
    id,
    platform: 'uworld',
    question_bank: 'bank-x',
    mode: 'tutor',
    title: 'Seeded',
    question_count: 5,
    current_question: 0,
    started_at: '2026-01-01T00:00:00.000Z',
    last_active_at: '2026-01-01T00:00:00.000Z',
    is_active: true,
    ...extra,
  };
}

// (a) Exam state: row is the sole copy after save; resume reads it there.
test('saveUSMLEExamState writes only the scoped row, never the blob', async () => {
  const { service, ls, writes } = await boot();
  const id = await service.startSession({
    title: 'Exam', platform: 'uworld', questionBank: 'bank-x', mode: 'usmle',
    questionCount: 5, filters: {},
  });
  writes.length = 0;

  const state = { currentBlock: 1, blockSelections: { 1: { q1: 'A' } }, secondsLeft: 120 };
  service.saveUSMLEExamState(id, state);

  assert.equal(countWrites(writes, 'qbank_session_cache_'), 0, 'the session blob must not be rewritten for exam state');
  assert.equal(countWrites(writes, 'usmle_exam_state_'), 1, 'exactly one exam-state row write');
  assert.equal(blobOf(ls, id).usmle_exam_state, undefined, 'the blob carries no duplicated exam state');
  assert.deepEqual(JSON.parse(ls.getItem(`usmle_exam_state_anonymous_${id}`)), state, 'the scoped row holds the state');
  assert.deepEqual(service.loadUSMLEExamState(id), state, 'resume reads the state back from the row');

  const resumed = await service.resumeSession(id);
  assert.ok(resumed.session, 'the session still resumes');
  assert.deepEqual(service.loadUSMLEExamState(resumed.session.id), state, 'exam state survives a resume');
});

// (a, elapsed) Completion routes elapsed_time to the time row only.
test('completeSession puts elapsed_time in the time row, not the blob', async () => {
  const { service, ls } = await boot({
    [SCOPED]: JSON.stringify({ 'sess-c': seededSession('sess-c') }),
    'qbank_session_time_anonymous_sess-c': '10',
  });

  await service.completeSession('sess-c', 99);

  assert.equal(ls.getItem('qbank_session_time_anonymous_sess-c'), '99', 'the row is updated at completion (it used to stay stale)');
  assert.equal(blobOf(ls, 'sess-c').elapsed_time, undefined, 'the blob carries no elapsed_time copy');
  assert.ok(blobOf(ls, 'sess-c').completed_at, 'completion is still recorded on the blob record');
  assert.equal(service.getSessionTime('sess-c'), 99);
  assert.equal(service.getSessionFromLocalStorage('sess-c').elapsed_time, 99, 'reads report the row value (read-through)');
});

// (b) Unchanged writes are skipped across the write sites.
test('unchanged writes are skipped (write-call counts)', async () => {
  const { service, ls, writes } = await boot({
    [SCOPED]: JSON.stringify({ 'sess-w': seededSession('sess-w') }),
  });

  service.saveSessionTime('sess-w', 42);
  assert.equal(countWrites(writes, 'qbank_session_time_'), 1, 'first time-row write lands');
  writes.length = 0;
  service.saveSessionTime('sess-w', 42);
  assert.equal(writes.length, 0, 're-saving the same elapsed time writes nothing');

  await service.updateCurrentQuestion('sess-w', 3, 42);
  assert.equal(countWrites(writes, 'qbank_session_cache_'), 1, 'a real question change rewrites the blob once');
  assert.equal(countWrites(writes, 'qbank_session_time_'), 0, 'the unchanged elapsed time is not rewritten');
  assert.equal(blobOf(ls, 'sess-w').elapsed_time, undefined);
  writes.length = 0;
  await service.updateCurrentQuestion('sess-w', 3, 42);
  assert.equal(writes.length, 0, 're-applying the same question + elapsed writes nothing at all');

  const state = { currentBlock: 0 };
  service.saveUSMLEExamState('sess-w', state);
  writes.length = 0;
  service.saveUSMLEExamState('sess-w', state);
  assert.equal(writes.length, 0, 're-saving identical exam state writes nothing');

  service.upsertAnswerFieldInLocalStorage('sess-w', 'q1', { is_marked: true });
  assert.ok(countWrites(writes, 'qbank_answers_cache_') >= 1, 'the first mark lands');
  writes.length = 0;
  service.upsertAnswerFieldInLocalStorage('sess-w', 'q1', { is_marked: true });
  assert.equal(countWrites(writes, 'qbank_answers_cache_'), 0, 're-applying the same mark rewrites no answer row');

  const rec = service.getSessionFromLocalStorage('sess-w');
  writes.length = 0;
  assert.equal(service.cacheSessionToLocalStorage(rec), true, 'an identical record still reports saved');
  assert.equal(countWrites(writes, 'qbank_session_cache_'), 0, 'an identical session record is not rewritten');
});

// (c) A failed reset clears resetInProgress and a retry succeeds.
test('failed clearAllLocalData clears resetInProgress; retry succeeds', async () => {
  const { service, ls } = await boot({
    [SCOPED]: JSON.stringify({ 'sess-r': seededSession('sess-r') }),
  });
  assert.equal(service.resetInProgress, false, 'the flag starts clear');

  globalThis.__MM_THROW_INFO__ = true;
  await assert.rejects(() => service.clearAllLocalData(), /boom/, 'the injected failure propagates');
  assert.equal(service.resetInProgress, false, 'resetInProgress is cleared even when the reset fails');
  assert.ok(ls.getItem(SCOPED), 'nothing was wiped before the failure point');

  globalThis.__MM_THROW_INFO__ = false;
  await service.clearAllLocalData();
  assert.equal(service.resetInProgress, false, 'the flag is also clear after a successful reset');
  assert.equal(ls.getItem(SCOPED), null, 'the retry actually wiped the session data');
  assert.ok(globalThis.__MM_REPO_CALLS__ >= 1, 'the repository wipe ran on the retry');
});

// (d) Legacy blob sessions still load; migration happens on the next write.
test('legacy blob elapsed_time and exam state still load and migrate on write', async () => {
  const legacyExam = { currentBlock: 2, note: 'legacy' };
  const { service, ls } = await boot({
    [SCOPED]: JSON.stringify({
      'sess-l': seededSession('sess-l', {
        elapsed_time: 77,
        usmle_exam_state: JSON.stringify(legacyExam),
      }),
    }),
  });

  // Reads before any write: legacy blob copies are honoured.
  assert.equal(service.getSessionFromLocalStorage('sess-l').elapsed_time, 77, 'the legacy blob elapsed reads as before');
  assert.deepEqual(service.loadUSMLEExamState('sess-l'), legacyExam, 'the legacy blob exam state reads as before');
  const [listed] = await service.getAllSessions();
  assert.equal(listed.total_time, 77, 'history total_time still comes from the legacy blob copy');

  // A blob write without an explicit elapsed migrates the legacy values
  // into their rows and strips the blob copies.
  await service.updateCurrentQuestion('sess-l', 2);
  assert.equal(blobOf(ls, 'sess-l').current_question, 2);
  assert.equal(blobOf(ls, 'sess-l').elapsed_time, undefined, 'the blob copy is stripped after migration');
  assert.equal(blobOf(ls, 'sess-l').usmle_exam_state, undefined, 'the blob exam copy is stripped after migration');
  assert.equal(service.getSessionTime('sess-l'), 77, 'elapsed migrated into the time row');
  assert.deepEqual(service.loadUSMLEExamState('sess-l'), legacyExam, 'exam state migrated into its row and still loads');
});

// (d, row wins) A newer scoped exam row is never clobbered by a stale blob copy.
test('legacy blob exam copy never overwrites a newer scoped row', async () => {
  const { service, ls } = await boot({
    [SCOPED]: JSON.stringify({
      'sess-n': seededSession('sess-n', { usmle_exam_state: JSON.stringify({ currentBlock: 0 }) }),
    }),
    'usmle_exam_state_anonymous_sess-n': JSON.stringify({ currentBlock: 3 }),
  });

  assert.deepEqual(service.loadUSMLEExamState('sess-n'), { currentBlock: 3 }, 'the row wins on read, as before');

  await service.updateCurrentQuestion('sess-n', 1);
  assert.equal(blobOf(ls, 'sess-n').usmle_exam_state, undefined, 'the stale blob copy is stripped');
  assert.deepEqual(service.loadUSMLEExamState('sess-n'), { currentBlock: 3 }, 'the newer row survives the migration write');
});

// Heartbeat: the 15s interval calls updateCurrentQuestion with the same
// question and advancing elapsed. That must still write the time row and
// bump last_active_at (Quick Resume's stamp), without putting
// elapsed_time back into the blob.
test('advancing elapsed on the same question writes the row and bumps last_active_at', async () => {
  const { service, ls, writes } = await boot({
    [SCOPED]: JSON.stringify({ 'sess-h': seededSession('sess-h') }),
    'qbank_session_time_anonymous_sess-h': '10',
  });
  const before = blobOf(ls, 'sess-h').last_active_at;
  writes.length = 0;

  await service.updateCurrentQuestion('sess-h', 0, 25);

  assert.equal(countWrites(writes, 'qbank_session_time_'), 1, 'the advancing elapsed lands in the time row');
  assert.equal(countWrites(writes, 'qbank_session_cache_'), 1, 'the heartbeat still rewrites the blob for last_active_at');
  assert.ok(blobOf(ls, 'sess-h').last_active_at > before, 'last_active_at advanced');
  assert.equal(blobOf(ls, 'sess-h').elapsed_time, undefined, 'the blob carries no elapsed_time copy');
  assert.equal(service.getSessionTime('sess-h'), 25);
});

// cacheSessionToLocalStorage (complete/rename/abandon path) migrates a
// legacy record's blob copies into their rows, strips the blob, and a
// second identical cache writes nothing.
test('cacheSessionToLocalStorage migrates legacy blob copies into their rows', async () => {
  const exam = { currentBlock: 4 };
  const { service, ls, writes } = await boot({
    [SCOPED]: JSON.stringify({
      'sess-u': seededSession('sess-u', {
        elapsed_time: 33,
        usmle_exam_state: JSON.stringify(exam),
      }),
    }),
  });

  const rec = service.getSessionFromLocalStorage('sess-u');
  assert.equal(service.cacheSessionToLocalStorage(rec), true);
  assert.equal(blobOf(ls, 'sess-u').elapsed_time, undefined, 'the blob elapsed copy is stripped');
  assert.equal(blobOf(ls, 'sess-u').usmle_exam_state, undefined, 'the blob exam copy is stripped');
  assert.equal(service.getSessionTime('sess-u'), 33, 'elapsed migrated into the time row');
  assert.deepEqual(service.loadUSMLEExamState('sess-u'), exam, 'exam state migrated into its row');

  writes.length = 0;
  const rec2 = service.getSessionFromLocalStorage('sess-u');
  assert.equal(service.cacheSessionToLocalStorage(rec2), true, 'an identical record still reports saved');
  assert.equal(countWrites(writes, 'qbank_session_cache_'), 0, 're-caching the migrated record writes no blob');
});
