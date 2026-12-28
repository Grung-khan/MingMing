// module-lifecycle.test.cjs — explicit init/dispose handles for the
// barrel (index.js), the classic boot script (bootstrap.js), and the
// unified resource manager. Drives what is drivable headlessly:
// caret destroy/re-init wired through the barrel lifecycle, image
// cache dispose idempotency, URM bridge install/dispose/re-install,
// and bootstrap dispose via a vm sandbox. Source anchors pin the
// barrel/bootstrap wiring that cannot be imported in Node.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const readAsset = (name) => fs.readFileSync(path.join(ASSETS, name), 'utf8');
const indexSrc = readAsset('index.js');
const bootstrapSrc = readAsset('bootstrap.js');
const urmSrc = readAsset('unified-resource-manager.js');
const dataUrl = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

// ── Loader hook: stub only the direct deps of ImageCacheService and
// unified-resource-manager (parent-gated, so caret's real imports are
// untouched). WHY parent-gated: a blanket './constants.js' map would
// also stub the caret chain, which needs the real key vocabulary.
const LOGGER_STUB = dataUrl(`
const noop = () => {};
export const logger = { debug: noop, info: noop, warn: noop, error: noop, action: noop, performance: noop };
`);
const VENDOR_STUB = dataUrl(`export const _ = (fn) => fn();`);
const URM_STUBS = {
  './logger.js': LOGGER_STUB,
  './helpers.js': dataUrl(`
export const safeLocalStorage = { getItem: () => null, setItem: () => true, removeItem: () => true, entriesWithPrefix: () => [] };
`),
  './runtime-bridge.js': dataUrl(`export const getRuntime = () => null;`),
  './constants.js': dataUrl(`
export const LS_KEYS = { resourceManifest: (id) => 'MM_resource_manifest_' + id };
`),
  './local-storage-service.js': dataUrl(`
export const localStorageService = { initialize: async () => {}, deleteQuestions: async () => {} };
`),
  './resource-event-emitter.js': dataUrl(`
const noop = () => {};
export const resourceEventEmitter = { emitCatalogRefreshed: noop, emitResourceDeleted: noop, on: () => () => {}, emit: () => {} };
`),
  './platform-keys.js': dataUrl(`export const legacyPlatformFromName = () => 'other';`),
  './wasm-runtime.js': dataUrl(`
export const importDatabaseFile = async () => {};
export const wasmInvoke = async () => {};
`),
  './zip-utils.js': dataUrl(`export const unzipEntries = async () => [];`),
};
const HOOK = dataUrl(`
const urmStubs = ${JSON.stringify(URM_STUBS)};
const cacheStubs = ${JSON.stringify({ './logger.js': LOGGER_STUB, './vendor.js': VENDOR_STUB })};
export async function resolve(specifier, context, next) {
  const parent = context.parentURL || '';
  if (parent.includes('unified-resource-manager') && urmStubs[specifier]) return { url: urmStubs[specifier], shortCircuit: true };
  if (parent.includes('ImageCacheService') && cacheStubs[specifier]) return { url: cacheStubs[specifier], shortCircuit: true };
  return next(specifier, context);
}
`);
register(HOOK);

// ── Source anchors: barrel ──────────────────────────────────────────
test('source: index.js exports idempotent install/uninstall lifecycle wired to caret + image cache', () => {
  assert.match(indexSrc, /export function installAppLifecycle\(\)/, 'barrel must export install handle');
  assert.match(indexSrc, /export function uninstallAppLifecycle\(\)/, 'barrel must export teardown handle');
  assert.match(indexSrc, /if \(__appLifecycleInstalled\) return;/, 'install must be idempotent');
  assert.match(indexSrc, /__appLifecycleInstalled = false;/, 'uninstall must flip installed state');
  // WHY comments: teardown rationale must stay documented at the site.
  assert.match(indexSrc, /WHY: this barrel auto-installs side effects at import/);
  assert.match(indexSrc, /WHY getInstance\(\) here/);
  // Caret destroy + image-cache dispose are wired into teardown.
  assert.match(indexSrc, /import \{ initKeyboardCaret, destroyKeyboardCaret \} from "\.\/keyboard-caret\.js";/);
  assert.match(indexSrc, /destroyKeyboardCaret\(\);/);
  assert.match(indexSrc, /ImageCacheService\.getInstance\(\)\.dispose\(\);/,
    'teardown must dispose the CURRENT singleton, not the stale imported binding');
  // Card-tilt detach handle is stored, not discarded.
  assert.match(indexSrc, /__detachCardTilt = attachCardTilt\(document\.body\);/);
  assert.match(indexSrc, /__detachCardTilt\(\);/);
  // Auto-init at import stays: boot path unchanged.
  assert.match(indexSrc, /\ninitKeyboardCaret\(\);\n/, 'caret still auto-inits at import');
  assert.match(indexSrc, /let __appLifecycleInstalled = true;/, 'lifecycle starts installed (auto-init)');
});

test('source: index.js resource-event replay region untouched', () => {
  assert.match(indexSrc, /__pendingEvents\.enqueue\(event\)/);
  assert.match(indexSrc, /const originalMsOn = ms\.on\.bind\(ms\);/);
});

// ── Source anchors: bootstrap ───────────────────────────────────────
test('source: bootstrap.js exposes __MM_BOOTSTRAP__ dispose registry', () => {
  assert.match(bootstrapSrc, /window\.__MM_BOOTSTRAP__ = \(function\(\) \{/);
  assert.match(bootstrapSrc, /registerTeardown: function\(fn\)/);
  assert.match(bootstrapSrc, /isDisposed: function\(\)/);
  assert.match(bootstrapSrc, /dispose: function\(\) \{/);
  assert.match(bootstrapSrc, /if \(disposed\) return;/, 'dispose must be idempotent');
  // Every reversible section registers a teardown.
  const registrations = bootstrapSrc.match(/registerTeardown\(function/g) || [];
  assert.ok(registrations.length >= 5, `expected >=5 teardown registrations, got ${registrations.length}`);
  assert.match(bootstrapSrc, /window\.removeEventListener\('load', registerSwOnLoad\)/);
  assert.match(bootstrapSrc, /document\.removeEventListener\('error', onImgBlobError, true\)/);
  assert.match(bootstrapSrc, /if \(window\.fetch === installedFetch\) window\.fetch = originalFetch;/,
    'fetch unwrap must be chain-guarded');
  assert.match(bootstrapSrc, /if \(disposed\) \{ try \{ fn\(\); \}/,
    'teardown registered after dispose must run immediately, not leak');
  assert.match(bootstrapSrc, /document\.documentElement\.removeAttribute\('data-atmosphere'\)/);
  assert.match(bootstrapSrc, /take the loader off screen and stop the watchers\.[\s\S]*?registerTeardown\(function\(\) \{\s*remove\(\);/,
    'boot-loader teardown must remove the element itself on dispose-before-ready');
});

// ── Source anchors: URM ─────────────────────────────────────────────
test('source: URM has named bridge + dispose symmetry with initialize()', () => {
  assert.match(urmSrc, /const onLocalResourcesReady = \(\) => \{/);
  assert.match(urmSrc, /function installCatalogBridge\(\)/);
  assert.match(urmSrc, /function uninstallCatalogBridge\(\)/);
  assert.match(urmSrc, /installCatalogBridge\(\);/, 'bridge still auto-installs at import');
  assert.match(urmSrc, /dispose\(\) \{/, 'class must expose dispose()');
  assert.match(urmSrc, /uninstallCatalogBridge\(\);/);
  assert.match(urmSrc, /catalogLoaderService\.clearCache\(\);/);
  assert.match(urmSrc, /delete window\.__MM_IMPORTED_RESOURCES_HELPERS__;/);
  assert.match(urmSrc, /installCatalogBridge\(\), publishImportedResourceHelpers\(\);/,
    'initialize() must re-install wiring after dispose');
});

// ── Behavioral: keyboard caret destroy/re-init (the wiring the
// barrel teardown now calls). Minimal DOM stub, same shape as the
// caret lifecycle suite. ────────────────────────────────────────────
function makeCaretStub() {
  const winListeners = new Map();
  const docListeners = new Map();
  const obs = [];
  const capOf = (opts) => opts === true || !!(opts && opts.capture);
  const add = (map, type, fn, opts) => {
    const key = `${type}::${capOf(opts)}`;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(fn);
  };
  const del = (map, type, fn, opts) => map.get(`${type}::${capOf(opts)}`)?.delete(fn);
  const count = (map, type, capture) => map.get(`${type}::${!!capture}`)?.size || 0;

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.observeCalls = []; this.disconnectCalls = 0; obs.push(this); }
    observe(target, opts) { this.observeCalls.push({ target, opts }); }
    disconnect() { this.disconnectCalls++; }
    takeRecords() { return []; }
  }
  const style = () => new Proxy({ _props: {} }, {
    get(t, p) { return p === '_props' ? t._props : t._props[p]; },
    set(t, p, v) { t._props[p] = v; return true; },
  });
  const body = {
    nodeType: 1, tagName: 'BODY', isConnected: true, parentElement: null,
    classList: { add() {}, remove() {}, contains() { return false; } },
    style: style(), closest() { return null; }, querySelector() { return null; },
    querySelectorAll() { return []; }, appendChild() {}, remove() {},
    contains() { return false; },
    getBoundingClientRect() { return { top: 0, left: 0, right: 1000, bottom: 800, width: 1000, height: 800 }; },
    getClientRects() { return [{ top: 0, left: 0, right: 1000, bottom: 800, width: 1000, height: 800 }]; },
  };
  const document = {
    body, hidden: false, activeElement: body, visibilityState: 'visible',
    addEventListener(type, fn, opts) { add(docListeners, type, fn, opts); },
    removeEventListener(type, fn, opts) { del(docListeners, type, fn, opts); },
    createElement() {
      return {
        nodeType: 1, tagName: 'DIV', isConnected: true, className: '', dataset: {},
        style: style(),
        classList: { _s: new Set(), add(...xs) { xs.forEach(x => this._s.add(x)); }, remove(...xs) { xs.forEach(x => this._s.delete(x)); }, contains(x) { return this._s.has(x); } },
        setAttribute() {}, getAttribute() { return null; },
        remove() { this.isConnected = false; }, appendChild() {}, closest() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; },
      };
    },
    createTreeWalker() { return { nextNode() { return null; }, currentNode: null }; },
    createRange() {
      return {
        setStart() {}, setEnd() {}, collapse() {}, selectNodeContents() {},
        cloneRange() { return this; }, getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
        getClientRects() { return []; }, toString() { return ''; },
      };
    },
    querySelectorAll() { return []; }, querySelector() { return null; },
    elementFromPoint() { return null; }, caretRangeFromPoint() { return null; },
  };
  const store = new Map();
  const localStorage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
  const intervals = new Set();
  let id = 1;
  const window = {
    innerWidth: 1024, innerHeight: 768, localStorage, document,
    getSelection() { return { rangeCount: 0, isCollapsed: true, focusNode: null, anchorNode: null, focusOffset: 0, anchorOffset: 0, getRangeAt() { throw new Error('no range'); }, removeAllRanges() {}, addRange() {}, setBaseAndExtent() {}, collapse() {}, modify() {} }; },
    getComputedStyle() { return { display: 'block', visibility: 'visible', overflowY: 'visible' }; },
    addEventListener(type, fn, opts) { add(winListeners, type, fn, opts); },
    removeEventListener(type, fn, opts) { del(winListeners, type, fn, opts); },
    dispatchEvent() { return true; },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    requestAnimationFrame() { return id++; },
    cancelAnimationFrame() {},
    setTimeout(fn) { return id++; },
    clearTimeout() {},
    setInterval() { const i = id++; intervals.add(i); return i; },
    clearInterval(i) { intervals.delete(i); },
    scrollBy() {},
  };
  globalThis.window = window;
  globalThis.document = document;
  globalThis.localStorage = localStorage;
  globalThis.MutationObserver = FakeMutationObserver;
  globalThis.Node = { ELEMENT_NODE: 1, TEXT_NODE: 3, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  globalThis.NodeFilter = { SHOW_TEXT: 4, SHOW_ELEMENT: 1, FILTER_ACCEPT: 1, FILTER_REJECT: 2 };
  globalThis.Element = class Element { closest() { return null; } };
  globalThis.HTMLElement = globalThis.Element;
  globalThis.requestAnimationFrame = window.requestAnimationFrame.bind(window);
  globalThis.cancelAnimationFrame = window.cancelAnimationFrame.bind(window);
  globalThis.getComputedStyle = window.getComputedStyle.bind(window);
  return { winListeners, docListeners, obs, intervals, count };
}

test('behavioral: caret destroy (barrel teardown call) is idempotent and re-init restores wiring', async (t) => {
  const s = makeCaretStub();
  t.after(() => {
    delete globalThis.window; delete globalThis.document; delete globalThis.localStorage;
    delete globalThis.MutationObserver; delete globalThis.Node; delete globalThis.NodeFilter;
    delete globalThis.Element; delete globalThis.HTMLElement;
    delete globalThis.requestAnimationFrame; delete globalThis.cancelAnimationFrame;
    delete globalThis.getComputedStyle;
  });
  const caretUrl = pathToFileURL(path.join(ASSETS, 'keyboard-caret.js')).href + `?t=${Date.now()}-${Math.random()}`;
  const mod = await import(caretUrl);
  t.after(() => { try { mod.destroyKeyboardCaret?.(); } catch {} });

  // Double-destroy before init: safe.
  assert.doesNotThrow(() => mod.destroyKeyboardCaret());
  assert.doesNotThrow(() => mod.destroyKeyboardCaret());

  globalThis.localStorage.setItem('MM_qbank_quiz_settings', JSON.stringify({ keyboardCaret: true }));
  mod.initKeyboardCaret();
  assert.equal(s.count(s.winListeners, 'keydown', true), 1, 'caret tracking installed');
  assert.equal(s.obs.length, 1, 'one observer created');

  // The exact call uninstallAppLifecycle() makes:
  mod.destroyKeyboardCaret();
  assert.equal(s.count(s.winListeners, 'keydown', true), 0, 'destroy removes tracking listeners');
  assert.equal(s.count(s.winListeners, 'mm:focus-caret-on-explanation', false), 0);

  // Double-dispose safe:
  assert.doesNotThrow(() => mod.destroyKeyboardCaret());

  // Re-init after dispose restores wiring (installAppLifecycle path):
  mod.initKeyboardCaret();
  assert.equal(s.count(s.winListeners, 'keydown', true), 1, 're-init restores keydown tracking');
  assert.equal(s.count(s.winListeners, 'storage', false), 1, 're-init restores infra listeners');
  assert.ok(s.obs.length >= 2, 're-init creates a fresh observer');
  mod.destroyKeyboardCaret();
});

// ── Behavioral: image cache dispose (barrel teardown call) ─────────
test('behavioral: imageCacheService.dispose() idempotent; getInstance re-inits after dispose', async () => {
  const revoked = [];
  const origRevoke = globalThis.URL.revokeObjectURL;
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);
  const instances = [];
  try {
    const url = pathToFileURL(path.join(ASSETS, 'ImageCacheService.js')).href + `?t=${Date.now()}-${Math.random()}`;
    const mod = await import(url);
    const svc = mod.imageCacheService;
    instances.push(svc);
    svc.cacheImage('a.png', 'blob:a', 5);
    svc.cacheImage('b.png', 'blob:b', 5);

    svc.dispose();
    assert.deepEqual(revoked.slice().sort(), ['blob:a', 'blob:b']);
    assert.equal(svc.disposed, true);
    // Double-dispose: no throw, no double-revoke.
    assert.doesNotThrow(() => svc.dispose());
    assert.deepEqual(revoked.slice().sort(), ['blob:a', 'blob:b'], 'second dispose must not re-revoke');

    // installAppLifecycle's recovery path:
    const fresh = mod.ImageCacheService.getInstance();
    instances.push(fresh);
    assert.notEqual(fresh, svc);
    assert.equal(fresh.disposed, false);
    fresh.cacheImage('c.png', 'blob:c', 1);
    assert.equal(fresh.getCachedImage('c.png'), 'blob:c');
  } finally {
    for (const i of instances) { try { i.dispose(); } catch {} }
    if (origRevoke === undefined) delete globalThis.URL.revokeObjectURL;
    else globalThis.URL.revokeObjectURL = origRevoke;
  }
});

// ── Behavioral: URM dispose / re-initialize ─────────────────────────
test('behavioral: URM dispose removes bridge + helpers; initialize() restores them', async (t) => {
  const listeners = new Map();
  const win = {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    __TAURI__: undefined,
  };
  globalThis.window = win;
  t.after(() => { delete globalThis.window; });

  const urmUrl = pathToFileURL(path.join(ASSETS, 'unified-resource-manager.js')).href + `?t=${Date.now()}-${Math.random()}`;
  const mod = await import(urmUrl);
  const mgr = mod.unifiedResourceManager;
  t.after(() => { try { mgr.dispose(); } catch {} });

  assert.equal(listeners.get('local-resources-ready')?.size, 1, 'bridge installed at import');
  assert.equal(win.__MM_IMPORTED_RESOURCES_HELPERS__, mod.importedResourceHelpers, 'helpers published at import');

  mgr.dispose();
  assert.equal(listeners.get('local-resources-ready')?.size || 0, 0, 'dispose removes bridge listener');
  assert.equal(win.__MM_IMPORTED_RESOURCES_HELPERS__, undefined, 'dispose unpublishes helpers global');
  assert.equal(mgr.isInitialized, false);

  // Double-dispose safe:
  assert.doesNotThrow(() => mgr.dispose());

  // Re-init restores wiring (initialize is the class lifecycle idiom):
  await mgr.initialize();
  assert.equal(mgr.isInitialized, true);
  assert.equal(listeners.get('local-resources-ready')?.size, 1, 'initialize re-installs bridge');
  assert.equal(win.__MM_IMPORTED_RESOURCES_HELPERS__, mod.importedResourceHelpers, 'initialize re-publishes helpers');

  // Bridge handler still functional after re-install:
  win.__LOCAL_RESOURCES__ = [];
  for (const fn of listeners.get('local-resources-ready') || []) fn();
});

// ── Behavioral: bootstrap dispose in a vm sandbox ───────────────────
function runBootstrap() {
  const winListeners = new Map();
  const docListeners = new Map();
  const mqListeners = new Set();
  const observers = [];
  const origFetchCalls = [];
  const origFetch = async (...args) => { origFetchCalls.push(args[0]); return { ok: true }; };

  const mq = {
    matches: false,
    addEventListener(type, fn) { if (type === 'change') mqListeners.add(fn); },
    removeEventListener(type, fn) { if (type === 'change') mqListeners.delete(fn); },
  };
  const navigatorStub = {
    userAgent: 'module-lifecycle-test',
    storage: { persist: async () => true },
    serviceWorker: { getRegistrations: async () => [], register: async () => ({}) },
  };
  const windowStub = {
    fetch: origFetch,
    location: { protocol: 'http:' },
    navigator: navigatorStub,
    matchMedia: () => mq,
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    __TAURI__: undefined,
  };
  const attrRemovals = [];
  const removedLoader = [];
  const loaderEl = { parentNode: { removeChild(el) { removedLoader.push(el); } } };
  const documentStub = {
    documentElement: { setAttribute() {}, removeAttribute(name) { attrRemovals.push(name); } },
    readyState: 'complete',
    addEventListener(type, fn, opts) {
      const capture = opts === true || !!(opts && opts.capture);
      const key = `${type}::${capture}`;
      if (!docListeners.has(key)) docListeners.set(key, new Set());
      docListeners.get(key).add(fn);
    },
    removeEventListener(type, fn, opts) {
      const capture = opts === true || !!(opts && opts.capture);
      docListeners.get(`${type}::${capture}`)?.delete(fn);
    },
    querySelector() { return null; },
    getElementById(id) { return id === 'mm-boot-loader' ? loaderEl : null; },
  };
  class FakeMutationObserver {
    constructor() { this.disconnectCalls = 0; this.observed = 0; observers.push(this); }
    observe() { this.observed++; }
    disconnect() { this.disconnectCalls++; }
  }
  const sandbox = {
    window: windowStub,
    document: documentStub,
    navigator: navigatorStub,
    console,
    indexedDB: { open() { return {}; } },
    MutationObserver: FakeMutationObserver,
    setTimeout, clearTimeout,
    URL, Response,
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  new vm.Script(bootstrapSrc, { filename: 'bootstrap.js' }).runInContext(sandbox);
  return { windowStub, docListeners, winListeners, mqListeners, observers, origFetch, origFetchCalls, attrRemovals, removedLoader, loaderEl };
}

test('behavioral: bootstrap auto-installs, dispose() unwraps fetch + listeners, double-dispose safe', async () => {
  const ctx = runBootstrap();
  const handle = ctx.windowStub.__MM_BOOTSTRAP__;
  assert.ok(handle, '__MM_BOOTSTRAP__ published');
  assert.equal(handle.isDisposed(), false);
  assert.notEqual(ctx.windowStub.fetch, ctx.origFetch, 'fetch interceptor installed at boot');
  assert.equal(ctx.docListeners.get('error::true')?.size, 1, 'img error listener installed');
  assert.equal(ctx.winListeners.get('load')?.size, 1, 'SW load listener installed');
  assert.equal(ctx.mqListeners.size, 1, 'atmosphere change listener installed');

  ctx.attrRemovals.length = 0; // boot-time apply() already removed it once
  handle.dispose();
  assert.equal(handle.isDisposed(), true);
  // Fetch unwrapped back to the pre-bootstrap layer (bound original):
  assert.notEqual(ctx.windowStub.fetch, undefined);
  await ctx.windowStub.fetch('https://example.invalid/x');
  assert.deepEqual(ctx.origFetchCalls, ['https://example.invalid/x'], 'restored fetch delegates to original');
  assert.equal(ctx.docListeners.get('error::true')?.size || 0, 0, 'img error listener removed');
  assert.equal(ctx.winListeners.get('load')?.size || 0, 0, 'SW load listener removed');
  assert.equal(ctx.mqListeners.size, 0, 'atmosphere listener removed');
  assert.ok(ctx.observers[0] && ctx.observers[0].disconnectCalls >= 1, 'boot-loader observer disconnected');
  assert.ok(ctx.removedLoader.includes(ctx.loaderEl), 'dispose-before-ready removes the boot-loader element');
  assert.ok(ctx.attrRemovals.includes('data-atmosphere'), 'dispose clears the atmosphere attribute');

  // Double-dispose: safe no-op.
  assert.doesNotThrow(() => handle.dispose());
  assert.equal(handle.isDisposed(), true);
});

test('behavioral: bootstrap registerTeardown after dispose runs immediately and swallows throws', () => {
  const ctx = runBootstrap();
  const handle = ctx.windowStub.__MM_BOOTSTRAP__;
  handle.dispose();
  let ran = 0;
  handle.registerTeardown(() => { ran++; });
  assert.equal(ran, 1, 'teardown registered after dispose must run now, not leak');
  assert.doesNotThrow(() => handle.registerTeardown(() => { throw new Error('boom'); }));
  assert.doesNotThrow(() => handle.registerTeardown('not-a-function'));
});

test('behavioral: bootstrap dispose does not unwrap a fetch owned by a later layer', () => {
  const ctx = runBootstrap();
  const laterLayer = async () => ({ ok: true });
  ctx.windowStub.fetch = laterLayer; // simulate local-resource-resolver wrapping ours
  ctx.windowStub.__MM_BOOTSTRAP__.dispose();
  assert.equal(ctx.windowStub.fetch, laterLayer, 'later layer keeps head of chain after bootstrap dispose');
});
