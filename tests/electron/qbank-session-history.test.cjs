// qbank-session-history.test.cjs — the Sessions tab lists localStorage history.
//
// The header carried a "Sync sessions" button that called
// `getAllSessions(…, true)`. The third argument was the Supabase-era force
// flag: it used to pull sessions and their answers from the cloud. Supabase is
// gone, the argument was never read, and the button only re-read localStorage
// behind a spinner. It is deleted; a new test still keeps the real reload (the
// `refreshKey` bump after a test is created) and the delete-all control.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');
const read = f => fs.readFileSync(f, 'utf8');
const qbank = read(path.join(ASSETS, 'qbank.js'));
const service = read(path.join(ASSETS, 'qbankSessionService.js'));

test('the dead Sync sessions button is gone', () => {
  assert.doesNotMatch(qbank, /title: "Sync sessions"/, 'the Supabase-era sync button must not come back');
  assert.doesNotMatch(qbank, /sync error:/, 'its error branch went with it');
});

test('getAllSessions has no unused force flag', () => {
  assert.match(service, /async getAllSessions\(e, t\) \{/, 'the third parameter was never read');
  assert.doesNotMatch(qbank, /getAllSessions\(e, t, /, 'callers must not pass a force flag');
});

test('the session list still loads and still reloads after a test is created', () => {
  // One read lives in `P`, reached by the mount effect and the refreshKey effect.
  const calls = qbank.match(/It\.getAllSessions\(platform, questionBank\)/g) || [];
  assert.equal(calls.length, 1, 'the read happens through the single reload callback');
  assert.match(qbank, /i\.useEffect\(\(\) => \{\s*loadSessions\(\);\s*\}, \[ loadSessions \]\)/, 'the list loads on mount');
  assert.match(qbank, /refreshKey && refreshKey > 0 && loadSessions\(!0\)/, 'a new test must refresh the list silently');
  assert.match(qbank, /const loadSessions = i\.useCallback\(async \(silent = !1\) => \{/, 'the reload keeps its silent mode');
});

test('deleting all sessions is still offered', () => {
  assert.match(qbank, /title: "Delete all sessions"/);
  assert.match(qbank, /It\.deleteAllSessions\(platform, questionBank\)/);
});

// ---------------------------------------------------------------------------
// Harness: qbankSessionService imports the app barrel, the browser vendor
// bundle and the user-data repository, none of which load in Node. The barrel
// is stubbed with a localStorage facade over the fake storage below, the other
// two with no-ops.
// ---------------------------------------------------------------------------

const dataUrl = (code) => ` data:text/javascript,${encodeURIComponent(code)}`.trim();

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

// A fake Storage: Object.keys() must list the stored keys because the legacy
// migration scans them, so the proxy exposes the data as own enumerable
// properties exactly like a browser Storage object.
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

// Import a fresh module graph per test: the service is a singleton and its
// constructor runs the migration. `parsed: false` makes the parsed snapshot
// unavailable, so callers must fall back to entriesWithPrefix.
async function boot(seed = {}, { parsed = true } = {}) {
  generation += 1;
  const { ls, writes } = makeLocalStorage(seed);
  const counters = { entriesWithPrefix: 0, entriesWithPrefixParsed: 0 };
  globalThis.__MM_USER_ID__ = 'anonymous';
  globalThis.localStorage = ls;
  globalThis.__MM_LS__ = {
    getItem: (k, d = null) => ls.getItem(k) ?? d,
    setItem: (k, v) => (ls.setItem(k, v), true),
    removeItem: (k) => ls.removeItem(k),
    entriesWithPrefix: (prefix) => {
      counters.entriesWithPrefix += 1;
      const out = {};
      for (const k of Object.keys(ls)) if (k.startsWith(prefix)) out[k.slice(prefix.length)] = ls.getItem(k);
      return out;
    },
    entriesWithPrefixParsed: (prefix) => {
      counters.entriesWithPrefixParsed += 1;
      if (!parsed) return null;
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
  return { mod, service: mod.qbankSessionService, ls, writes, counters };
}

// QB-10: the EPC impact cache is keyed by session id, so a record must carry
// the bank it belongs to. getLatestEpc used to return the last inserted entry
// no matter which bank asked.
test('QB-10: getLatestEpc returns the newest impact of the requested bank', async () => {
  const EPC = 'qbank_session_epc_impact_cache_anonymous';
  const { mod } = await boot({
    [EPC]: JSON.stringify({
      s1: { value: 3, bank: 'bank-a', platform: 'uworld', examType: 'step1', at: 100 },
      s2: { value: 5, bank: 'bank-b', platform: 'uworld', examType: 'step1', at: 200 },
      s3: { value: 7, bank: 'bank-a', platform: 'uworld', examType: 'step1', at: 300 },
      legacy: 9,
    }),
  });

  // Two banks interleaved: bank-b's newer record must not answer for bank-a.
  assert.deepEqual(await mod.getLatestEpc('step1', { questionBank: 'bank-a', platform: 'uworld' }), { epc_value: 7, question_bank: 'bank-a' });
  assert.deepEqual(await mod.getLatestEpc('step1', { questionBank: 'bank-b', platform: 'uworld' }), { epc_value: 5, question_bank: 'bank-b' });
  // A scope-only call is accepted too.
  assert.deepEqual(await mod.getLatestEpc({ questionBank: 'bank-a' }), { epc_value: 7, question_bank: 'bank-a' });
  // Platform mismatch, legacy numeric entry, unknown bank and no scope.
  assert.equal(await mod.getLatestEpc('step1', { questionBank: 'bank-a', platform: 'amboss' }), null);
  assert.equal(await mod.getLatestEpc('step1', { questionBank: 'legacy', platform: 'uworld' }), null);
  assert.equal(await mod.getLatestEpc('step1', { questionBank: 'bank-c', platform: 'uworld' }), null);
  assert.equal(await mod.getLatestEpc(), null);
});

test('QB-10: saveSessionEpcImpact stores a scoped record, not a bare number', async () => {
  const EPC = 'qbank_session_epc_impact_cache_anonymous';
  const { mod, ls } = await boot({ [EPC]: JSON.stringify({ old: 4 }) });

  await mod.saveSessionEpcImpact('sess-x', 'step1', { questionBank: 'bank-c', platform: 'uworld' }, 50, 62.5);

  const cache = JSON.parse(ls.getItem(EPC));
  assert.equal(cache.old, 4, 'legacy numeric entries are left alone');
  const record = cache['sess-x'];
  assert.equal(record.value, 12.5);
  assert.equal(record.bank, 'bank-c');
  assert.equal(record.platform, 'uworld');
  assert.equal(record.examType, 'step1');
  assert.equal(typeof record.at, 'number');
  assert.deepEqual(await mod.getLatestEpc('step1', { questionBank: 'bank-c', platform: 'uworld' }), { epc_value: 12.5, question_bank: 'bank-c' });
});

test('QB-10: getAllSessions still reports a per-session EPC delta from number or record', async () => {
  const { service: svc } = await boot({
    qbank_session_cache_anonymous: JSON.stringify({
      'sess-x': { id: 'sess-x', completed_at: '2026-01-02T00:00:00.000Z', started_at: '2026-01-02T00:00:00.000Z', question_count: 1 },
      legacy: { id: 'legacy', completed_at: '2026-01-01T00:00:00.000Z', started_at: '2026-01-01T00:00:00.000Z', question_count: 1 },
    }),
    qbank_session_epc_impact_cache_anonymous: JSON.stringify({
      'sess-x': { value: 8, bank: 'bank-a', platform: 'uworld', examType: 'step1', at: 1 },
      legacy: 6,
    }),
  });

  const sessions = await svc.getAllSessions();
  const byId = Object.fromEntries(sessions.map((s) => [s.id, s.epc_delta]));
  assert.equal(byId['sess-x'], 8, 'a record contributes its value');
  assert.equal(byId.legacy, 6, 'a legacy numeric entry still contributes');
});

// ---------------------------------------------------------------------------
// QB-14: getAllSessions used to run one full answer prefix scan per session.
// ---------------------------------------------------------------------------

test('QB-14: groupAnswerRows buckets rows by the session id before "__"', async () => {
  const { groupAnswerRows } = await import(pathToFileURL(path.join(ASSETS, 'qbank-session-core.js')).href);
  const entries = {
    'a__q1': JSON.stringify({ question_id: 'q1' }),
    'b__q1': JSON.stringify({ question_id: 'b1' }),
    'a__q2': JSON.stringify({ question_id: 'q2' }),
    'no-separator': JSON.stringify({ question_id: 'x' }),
    '__leading': JSON.stringify({ question_id: 'x' }),
    'a__q3': 'not json',
    'b__q2': JSON.stringify([1, 2]),
    'b__q3': JSON.stringify(null),
  };

  const grouped = groupAnswerRows(entries);
  assert.deepEqual([...grouped.keys()], ['a', 'b']);
  assert.deepEqual(grouped.get('a').map((answer) => answer.question_id), ['q1', 'q2']);
  assert.deepEqual(grouped.get('b').map((answer) => answer.question_id), ['b1']);

  // A custom parse can reject rows, a throwing parse is contained, and empty
  // input is an empty map.
  const parsed = groupAnswerRows(entries, (raw, key) => (key === 'a__q1' ? { id: raw } : null));
  assert.deepEqual([...parsed.entries()], [['a', [{ id: entries['a__q1'] }]]]);
  assert.doesNotThrow(() => groupAnswerRows(entries, () => {
    throw new Error('bad row');
  }));
  assert.equal(groupAnswerRows(undefined).size, 0);
});

test('QB-14: getAllSessions scans the answer rows once for three sessions', async () => {
  const seed = {
    qbank_session_cache_anonymous: JSON.stringify({
      s1: { id: 's1', completed_at: '2026-01-03T00:00:00.000Z', started_at: '2026-01-03T00:00:00.000Z', question_count: 9 },
      s2: { id: 's2', completed_at: '2026-01-02T00:00:00.000Z', started_at: '2026-01-02T00:00:00.000Z', question_count: 9 },
      s3: { id: 's3', completed_at: '2026-01-01T00:00:00.000Z', started_at: '2026-01-01T00:00:00.000Z', question_count: 9 },
    }),
    'qbank_answers_cache_anonymous_s1__q1': JSON.stringify({ question_id: 'q1', is_correct: true, answered_at: '2026-01-01T00:00:02.000Z', time_spent: 10 }),
    'qbank_answers_cache_anonymous_s1__q2': JSON.stringify({ question_id: 'q2', is_correct: false, answered_at: '2026-01-01T00:00:01.000Z', time_spent: 5 }),
    'qbank_answers_cache_anonymous_s1__q3': JSON.stringify({ question_id: 'q3', is_omitted: true, answered_at: '2026-01-01T00:00:03.000Z', time_spent: 100 }),
    'qbank_answers_cache_anonymous_s2__q1': JSON.stringify({ question_id: 'q1', is_correct: true, answered_at: '2026-01-01T00:00:01.000Z' }),
    'qbank_answers_cache_anonymous_s2__q2': JSON.stringify({ question_id: 'q2', is_correct: true, answered_at: '2026-01-01T00:00:02.000Z' }),
    'qbank_answers_cache_anonymous_s3__q1': JSON.stringify({ question_id: 'q1', is_correct: false, answered_at: '2026-01-01T00:00:01.000Z' }),
  };

  const { service: svc, counters } = await boot(seed, { parsed: false });
  const sessions = await svc.getAllSessions();
  assert.equal(counters.entriesWithPrefix, 1, `one prefix scan for all sessions, got ${counters.entriesWithPrefix}`);

  const byId = Object.fromEntries(sessions.map((s) => [s.id, s]));
  assert.equal(byId.s1.answered_count, 2, 'the omitted answer is not counted');
  assert.equal(byId.s1.correct_count, 1);
  assert.equal(byId.s1.total_time, 115, 'time falls back to the answer rows');
  assert.equal(byId.s2.answered_count, 2);
  assert.equal(byId.s2.correct_count, 2);
  assert.equal(byId.s3.answered_count, 1);
  assert.equal(byId.s3.correct_count, 0);

  // Groups are sorted once, by answered_at.
  assert.deepEqual(svc.getAnswersFromLocalStorage('s1').map((answer) => answer.question_id), ['q2', 'q1', 'q3']);
});

test('QB-14: the parsed snapshot is used once when it is available', async () => {
  const { service: svc, counters } = await boot({
    qbank_session_cache_anonymous: JSON.stringify({
      s1: { id: 's1', completed_at: '2026-01-01T00:00:00.000Z', started_at: '2026-01-01T00:00:00.000Z', question_count: 1 },
    }),
    'qbank_answers_cache_anonymous_s1__q1': JSON.stringify({ question_id: 'q1', is_correct: true, answered_at: '2026-01-01T00:00:01.000Z' }),
  });

  const [session] = await svc.getAllSessions();
  assert.equal(counters.entriesWithPrefixParsed, 1);
  assert.equal(counters.entriesWithPrefix, 0, 'the raw scan is not needed when the snapshot exists');
  assert.equal(session.answered_count, 1);
  assert.equal(session.correct_count, 1);
});

test('QB-14: per-session fallback stays rows -> pending map -> pending blob -> []', async () => {
  const ROW = 'qbank_answers_cache_anonymous_s4__q1';
  const PENDING = 'qbank_pending_answers_anonymous';
  const { service: svc, ls } = await boot({
    qbank_session_cache_anonymous: JSON.stringify({
      s4: { id: 's4', completed_at: '2026-01-01T00:00:00.000Z', started_at: '2026-01-01T00:00:00.000Z', question_count: 0, current_question: -1 },
    }),
    [ROW]: JSON.stringify({ question_id: 'q1', is_correct: false, answered_at: '2026-01-01T00:00:01.000Z' }),
    [PENDING]: JSON.stringify({ p1: { session_id: 's4', question_id: 'q9', is_correct: true } }),
  });
  const readS4 = async () => (await svc.getAllSessions()).find((s) => s.id === 's4');

  assert.equal((await readS4()).correct_count, 0, 'rows win over pending answers');
  ls.removeItem(ROW);
  assert.equal((await readS4()).correct_count, 1, 'the pending map is next');
  svc.pendingAnswers.clear();
  assert.equal((await readS4()).correct_count, 1, 'the pending blob is next');
  ls.removeItem(PENDING);
  assert.equal((await readS4()).answered_count, 0, 'no answers means no count');
});


