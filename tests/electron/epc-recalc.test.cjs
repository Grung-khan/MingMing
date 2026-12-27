// epc-recalc.test.cjs — B1: session completion must actually trigger EPC
// recalculation and must log (not swallow) failures.
//
// The old code destructured the function off the function itself
// (.then(e => e.triggerEPCRecalculation) -> then took .triggerEPCRecalculation
// off that function reference -> undefined) so the call always threw and the
// empty catch hid it. These tests drive the real qbankSessionService module
// with a stubbed crossBankAnalysisService and a capturing logger.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const dataUrl = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

const INDEX_STUB = dataUrl(`
const rec = (level) => (...args) => { (globalThis.__MM_LOGS__ ||= []).push({ level, args }); };
export const logger = { debug: rec("debug"), info: rec("info"), warn: rec("warn"), error: rec("error"), action: rec("action"), performance: rec("perf") };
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
const CROSSBANK_STUB = dataUrl(`
export async function triggerEPCRecalculation(...args) {
  (globalThis.__MM_EPC_CALLS__ ||= []).push(args);
  const fn = globalThis.__MM_EPC_IMPL__;
  if (typeof fn === "function") return fn(...args);
}
`);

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
  globalThis.__MM_LOGS__ = [];
  globalThis.__MM_EPC_CALLS__ = [];
  globalThis.__MM_EPC_IMPL__ = null;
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

test('B1: session completion invokes EPC recalculation with bank/platform/session args', async () => {
  const { service } = await boot();
  const sessionId = await service.startSession({
    title: 'S1', platform: 'uworld', questionBank: 'bank-123', mode: 'tutor',
    questionCount: 10, filters: {}
  });
  await service.completeSession(sessionId, 321);

  assert.equal(globalThis.__MM_EPC_CALLS__.length, 1, 'recalculation must be invoked once');
  const [bankId, bankName, platform, sid] = globalThis.__MM_EPC_CALLS__[0];
  assert.equal(bankId, 'bank-123');
  assert.equal(bankName, 'bank-123');
  assert.equal(platform, 'uworld');
  assert.equal(sid, sessionId, 'fourth arg must be the completed session id');
});

test('B1: EPC recalculation failure is logged, not swallowed', async () => {
  const { service } = await boot();
  globalThis.__MM_EPC_IMPL__ = () => { throw new Error('boom'); };
  const sessionId = await service.startSession({
    title: 'S2', platform: 'amboss', questionBank: 'bank-err', mode: 'tutor',
    questionCount: 5, filters: {}
  });

  await assert.doesNotReject(() => service.completeSession(sessionId, 10));

  assert.equal(globalThis.__MM_EPC_CALLS__.length, 1, 'recalculation was attempted');
  const errLogs = (globalThis.__MM_LOGS__ || []).filter((e) => e.level === 'error');
  assert.ok(errLogs.length >= 1, 'failure must be logged');
  const msg = errLogs.map((e) => String(e.args[0] || '')).join('\n');
  assert.match(msg, /EPC recalculation/, 'log mentions EPC recalculation');
  const ctx = errLogs.find((e) => e.args[2] === 'qbankSessionService');
  assert.ok(ctx, 'log uses qbankSessionService context tag');
});
