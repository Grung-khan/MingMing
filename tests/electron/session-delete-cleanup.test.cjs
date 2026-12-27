// session-delete-cleanup.test.cjs — B3: deleting sessions for a bank must
// remove every per-session key family (answers, qorder, time, USMLE state,
// pending answers) and clear the active-session reference when it pointed
// into the deleted bank. No orphaned state may remain.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const dataUrl = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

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
const CROSSBANK_STUB = dataUrl(`export async function triggerEPCRecalculation() {}`);

const HOOK = dataUrl(`
const map = ${JSON.stringify({
  './index.js': INDEX_STUB,
  './logger.js': INDEX_STUB,
  './helpers.js': HELPERS_STUB,
  './platform.js': PLATFORM_STUB,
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
  const proxy = new Proxy({}, {
    get(target, prop) {
      if (prop === 'getItem') return (k) => (data.has(k) ? data.get(k) : null);
      if (prop === 'setItem') return (k, v) => { data.set(k, String(v)); return true; };
      if (prop === 'removeItem') return (k) => { data.delete(k); return true; };
      if (prop === 'key') return (i) => [...data.keys()][i] ?? null;
      if (prop === 'length') return data.size;
      if (prop === 'clear') return () => data.clear();
      if (prop in target) return target[prop];
      return data.has(prop) ? data.get(prop) : undefined;
    },
    set(target, prop, value) { data.set(prop, String(value)); return true; },
    has(target, prop) { return data.has(prop) || prop in target; },
    ownKeys() { return [...data.keys()]; },
    getOwnPropertyDescriptor(target, prop) {
      if (data.has(prop)) return { enumerable: true, configurable: true, value: data.get(prop), writable: true };
      return Reflect.getOwnPropertyDescriptor(target, prop);
    },
    deleteProperty(target, prop) { data.delete(prop); return true; },
  });
  return proxy;
}

let generation = 0;
async function boot(seed = {}) {
  generation += 1;
  const ls = makeLocalStorage(seed);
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
        try { out[k.slice(prefix.length)] = JSON.parse(ls.getItem(k)); } catch {}
      }
      return out;
    },
  };
  const url = `${pathToFileURL(path.join(ASSETS, 'qbankSessionService.js')).href}?case=${generation}`;
  const mod = await import(url);
  return { mod, service: mod.qbankSessionService, ls };
}

function keysContaining(ls, needle) {
  return Object.keys(ls).filter((k) => k.includes(needle));
}

test('B3: deleteSessionsForBank removes every per-session key family and clears active reference', async () => {
  const { service, ls } = await boot();

  // Seed a session that belongs to the bank we will delete.
  const doomed = await service.startSession({
    title: 'Doomed', platform: 'uworld', questionBank: 'bank-x', mode: 'tutor',
    questionCount: 10, filters: {}
  });
  await service.recordAnswer(doomed, 101, 'A', 'B', 12, false, false, false, 'subj', 'sys');
  service.saveSessionQuestionOrder(doomed, [101, 102, 103]);
  service.saveSessionTime(doomed, 55);
  service.saveUSMLEExamState(doomed, { block: 1, q: 2 });
  // Pending answer for this session.
  service.pendingAnswers.set(`${doomed}_101`, { session_id: doomed, question_id: 101, selected_answer_key: 'A' });
  service.savePendingAnswers();
  // Mark it as the active session (in-memory + active-sessions list).
  service.setActiveSessionId(doomed);
  const activeKey = service.scopedKey(service.ACTIVE_SESSIONS_KEY);
  ls.setItem(activeKey, JSON.stringify([{ id: doomed, platform: 'uworld', question_bank: 'bank-x' }]));

  // Seed a second session in a different bank that must survive.
  const keep = await service.startSession({
    title: 'Keep', platform: 'uworld', questionBank: 'bank-y', mode: 'tutor',
    questionCount: 5, filters: {}
  });
  await service.recordAnswer(keep, 201, 'C', 'C', 5, false, false, false, 's', 's2');
  service.saveSessionQuestionOrder(keep, [201]);
  service.saveSessionTime(keep, 9);
  service.saveUSMLEExamState(keep, { block: 0 });
  service.pendingAnswers.set(`${keep}_201`, { session_id: keep, question_id: 201, selected_answer_key: 'C' });
  service.savePendingAnswers();
  // startSession() set activeSessionId to `keep`; point it back at doomed.
  service.setActiveSessionId(doomed);

  // Sanity: doomed state exists before deletion.
  assert.ok(keysContaining(ls, doomed).length > 0, 'doomed session must have stored keys before delete');
  assert.ok(service.getSessionFromLocalStorage(doomed), 'doomed session cache entry exists');

  await service.deleteSessionsForBank('uworld', 'bank-x');

  // No orphaned keys for the deleted session.
  const leftovers = keysContaining(ls, doomed);
  assert.deepEqual(leftovers, [], `no keys should remain for deleted session, got: ${leftovers.join(', ')}`);

  // In-memory/persisted pending answers for deleted session are gone.
  for (const [k, v] of service.pendingAnswers) {
    assert.notEqual(v && v.session_id, doomed, `in-memory pending answer leaked: ${k}`);
  }
  const pendingRaw = ls.getItem(service.scopedKey(service.PENDING_ANSWERS_KEY));
  if (pendingRaw) {
    const pending = JSON.parse(pendingRaw);
    for (const [k, v] of Object.entries(pending)) {
      assert.notEqual(v && v.session_id, doomed, `persisted pending answer leaked: ${k}`);
    }
  }

  // Active-session reference cleared (pointed into deleted bank).
  assert.notEqual(service.getActiveSessionId(), doomed, 'activeSessionId must be cleared');
  const activeList = JSON.parse(ls.getItem(activeKey) || '[]');
  assert.ok(!activeList.some((s) => s.id === doomed), 'active sessions list must not keep deleted session');

  // Other bank's session remains intact.
  assert.ok(service.getSessionFromLocalStorage(keep), 'other bank session must remain');
  assert.ok(keysContaining(ls, keep).length > 0, 'other bank keys must remain');
  const keepAnswers = service.getAnswersFromLocalStorage(keep);
  assert.equal(keepAnswers.length, 1, 'other bank answer must remain');
});
