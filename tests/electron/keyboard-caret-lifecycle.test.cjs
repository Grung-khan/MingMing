const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const CARET = path.join(process.cwd(), 'public', 'assets', 'keyboard-caret.js');
const src = fs.readFileSync(CARET, 'utf8');

function makeStub() {
  const winListeners = new Map();
  const docListeners = new Map();
  const obs = [];
  const timers = { timeout: new Set(), interval: new Set(), raf: new Set() };
  let timeoutId = 1, intervalId = 1, rafId = 1;

  function add(map, type, fn, capture) {
    const key = `${type}::${!!capture}`;
    if (!map.has(key)) map.set(key, new Set());
    map.get(key).add(fn);
  }
  function del(map, type, fn, capture) {
    const key = `${type}::${!!capture}`;
    map.get(key)?.delete(fn);
  }
  function count(map, type, capture) {
    const key = `${type}::${!!capture}`;
    return map.get(key)?.size || 0;
  }
  function total(map) {
    let n = 0;
    for (const set of map.values()) n += set.size;
    return n;
  }

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.observeCalls = []; this.disconnectCalls = 0; obs.push(this); }
    observe(target, opts) { this.observeCalls.push({ target, opts }); }
    disconnect() { this.disconnectCalls++; }
    takeRecords() { return []; }
  }

  const style = () => new Proxy({ _props: {} }, {
    get(t, p) { if (p === '_props') return t._props; return t._props[p]; },
    set(t, p, v) { t._props[p] = v; return true; }
  });

  const body = {
    nodeType: 1,
    tagName: 'BODY',
    isConnected: true,
    parentElement: null,
    classList: { add() {}, remove() {}, contains() { return false; } },
    style: style(),
    closest() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; },
    appendChild() {},
    remove() {},
    contains() { return false; },
    getBoundingClientRect() { return { top:0,left:0,right:1000,bottom:800,width:1000,height:800 }; },
    getClientRects() { return [{ top:0,left:0,right:1000,bottom:800,width:1000,height:800 }]; },
  };

  const document = {
    body,
    hidden: false,
    activeElement: body,
    addEventListener(type, fn, opts) { add(docListeners, type, fn, !!(opts && opts.capture || opts === true)); },
    removeEventListener(type, fn, opts) { del(docListeners, type, fn, !!(opts && opts.capture || opts === true)); },
    createElement() {
      return {
        nodeType: 1, tagName: 'DIV', isConnected: true, className: '', dataset: {},
        style: style(),
        classList: { _s: new Set(), add(...xs){xs.forEach(x=>this._s.add(x));}, remove(...xs){xs.forEach(x=>this._s.delete(x));}, contains(x){return this._s.has(x);} },
        setAttribute() {}, getAttribute() { return null; },
        remove() { this.isConnected = false; this._removed = true; },
        appendChild() {}, closest() { return null; },
        querySelector() { return null; }, querySelectorAll() { return []; },
      };
    },
    createTreeWalker() { return { nextNode() { return null; }, currentNode: null }; },
    createRange() {
      return {
        setStart() {}, setEnd() {}, collapse() {}, selectNodeContents() {},
        cloneRange() { return this; }, getBoundingClientRect() { return { top:0,left:0,right:0,bottom:0,width:0,height:0 }; },
        getClientRects() { return []; }, toString() { return ''; },
      };
    },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    elementFromPoint() { return null; },
    caretRangeFromPoint() { return null; },
    visibilityState: 'visible',
  };

  const localStorage = (() => {
    const m = new Map();
    return {
      getItem(k) { return m.has(k) ? m.get(k) : null; },
      setItem(k, v) { m.set(k, String(v)); },
      removeItem(k) { m.delete(k); },
      clear() { m.clear(); },
    };
  })();

  const window = {
    innerWidth: 1024,
    innerHeight: 768,
    localStorage,
    document,
    getSelection() { return { rangeCount: 0, isCollapsed: true, focusNode: null, anchorNode: null, focusOffset: 0, anchorOffset: 0, getRangeAt() { throw new Error('no range'); }, removeAllRanges() {}, addRange() {}, setBaseAndExtent() {}, collapse() {}, modify() {} }; },
    getComputedStyle() { return { display: 'block', visibility: 'visible', overflowY: 'visible' }; },
    addEventListener(type, fn, opts) { add(winListeners, type, fn, !!(opts && opts.capture || opts === true)); },
    removeEventListener(type, fn, opts) { del(winListeners, type, fn, !!(opts && opts.capture || opts === true)); },
    dispatchEvent() { return true; },
    matchMedia() { return { matches: false, addEventListener() {}, removeEventListener() {} }; },
    requestAnimationFrame() { const id = rafId++; timers.raf.add(id); return id; },
    cancelAnimationFrame(id) { timers.raf.delete(id); },
    setTimeout(fn) { const id = timeoutId++; timers.timeout.add(id); return id; },
    clearTimeout(id) { timers.timeout.delete(id); },
    setInterval(fn) { const id = intervalId++; timers.interval.add(id); return id; },
    clearInterval(id) { timers.interval.delete(id); },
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

  return { window, document, winListeners, docListeners, obs, timers, count, total, add, del };
}

async function loadModule(t) {
  const s = makeStub();
  const url = pathToFileURL(CARET).href + `?t=${Date.now()}-${Math.random()}`;
  const mod = await import(url);
  t.after(() => {
    // best-effort cleanup of globals to avoid leaking across tests
    try { mod.destroyKeyboardCaret?.(); } catch {}
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.localStorage;
    delete globalThis.MutationObserver;
    delete globalThis.Node;
    delete globalThis.NodeFilter;
    delete globalThis.Element;
    delete globalThis.HTMLElement;
    delete globalThis.requestAnimationFrame;
    delete globalThis.cancelAnimationFrame;
    delete globalThis.getComputedStyle;
  });
  return { ...s, mod };
}

test('source: exports init/destroy/disable and lifecycle guards', () => {
  assert.match(src, /export function initKeyboardCaret\(\)/);
  assert.match(src, /export function destroyKeyboardCaret\(\)/);
  assert.match(src, /export function disableKeyboardCaret\(\)/);
  assert.match(src, /if \(started \|\| typeof window === "undefined" \|\| typeof document === "undefined"\) return;/,
    'init must be idempotent');
  assert.match(src, /if \(tracking\) \{\s*schedulePlacement\(0\);\s*return;\s*\}/,
    'startTracking must not double-install');
  assert.match(src, /observer\.disconnect\(\)/, 'destroy/stop must disconnect observer');
  assert.match(src, /window\.removeEventListener\("keydown", onKeyDown, true\)/);
  assert.match(src, /window\.removeEventListener\("mm-keyboard-caret-changed", onPrefChanged\)/);
  assert.match(src, /document\.removeEventListener\("DOMContentLoaded", onDomContentLoaded\)/);
});

test('runtime: init installs observer+listeners once, destroy removes them', async (t) => {
  const { mod, obs, winListeners, docListeners, timers, count } = await loadModule(t);
  // enable pref so tracking starts
  globalThis.localStorage.setItem('MM_qbank_quiz_settings', JSON.stringify({ keyboardCaret: true }));
  mod.initKeyboardCaret();

  assert.equal(obs.length, 1, 'one MutationObserver created');
  assert.equal(obs[0].observeCalls.length, 1, 'observer observes once');
  assert.equal(obs[0].disconnectCalls, 0);
  assert.equal(count(winListeners, 'keydown', true), 1);
  assert.equal(count(winListeners, 'keyup', true), 1);
  assert.equal(count(winListeners, 'resize', false), 1);
  assert.equal(count(winListeners, 'blur', false), 1);
  assert.equal(count(docListeners, 'selectionchange', false), 1);
  assert.equal(count(docListeners, 'scroll', true), 1);
  assert.equal(count(docListeners, 'pointerdown', true), 1);
  assert.equal(count(docListeners, 'pointerup', true), 1);
  assert.equal(count(docListeners, 'pointercancel', true), 1);
  assert.equal(count(docListeners, 'mouseup', true), 1);
  // infra listeners
  assert.equal(count(winListeners, 'focus', false), 1);
  assert.equal(count(docListeners, 'visibilitychange', false), 1);
  assert.equal(count(winListeners, 'storage', false), 1);
  assert.equal(count(winListeners, 'mm-keyboard-caret-changed', false), 1);
  assert.ok(timers.interval.size >= 1, 'blink interval installed');

  // double init: no new observer/listeners
  mod.initKeyboardCaret();
  assert.equal(obs.length, 1, 'double init must not create second observer');
  assert.equal(count(winListeners, 'keydown', true), 1, 'double init must not double-install keydown');

  mod.destroyKeyboardCaret();
  assert.equal(obs[0].disconnectCalls, 1, 'destroy disconnects observer');
  assert.equal(count(winListeners, 'keydown', true), 0);
  assert.equal(count(winListeners, 'keyup', true), 0);
  assert.equal(count(winListeners, 'resize', false), 0);
  assert.equal(count(winListeners, 'blur', false), 0);
  assert.equal(count(docListeners, 'selectionchange', false), 0);
  assert.equal(count(docListeners, 'scroll', true), 0);
  assert.equal(count(docListeners, 'pointerdown', true), 0);
  assert.equal(count(docListeners, 'pointerup', true), 0);
  assert.equal(count(docListeners, 'pointercancel', true), 0);
  assert.equal(count(docListeners, 'mouseup', true), 0);
  assert.equal(count(winListeners, 'focus', false), 0);
  assert.equal(count(docListeners, 'visibilitychange', false), 0);
  assert.equal(count(winListeners, 'storage', false), 0);
  assert.equal(count(winListeners, 'mm-keyboard-caret-changed', false), 0);
  assert.equal(count(winListeners, 'mm:focus-caret-on-explanation', false), 0);
  assert.equal(timers.interval.size, 0, 'blink interval cleared');
});

test('runtime: disable stops tracking but keeps infra; re-enable works', async (t) => {
  const { mod, obs, winListeners, docListeners, timers, count } = await loadModule(t);
  globalThis.localStorage.setItem('MM_qbank_quiz_settings', JSON.stringify({ keyboardCaret: true }));
  mod.initKeyboardCaret();
  assert.equal(obs.length, 1);
  assert.equal(count(winListeners, 'keydown', true), 1);

  mod.disableKeyboardCaret();
  assert.equal(obs[0].disconnectCalls, 1, 'disable disconnects observer');
  assert.equal(count(winListeners, 'keydown', true), 0, 'disable removes tracking keydown');
  assert.equal(count(docListeners, 'selectionchange', false), 0);
  assert.equal(timers.interval.size, 0, 'disable clears blink interval');
  // infra still present so pref changes can re-enable
  assert.equal(count(winListeners, 'storage', false), 1, 'infra storage listener kept');
  assert.equal(count(winListeners, 'mm-keyboard-caret-changed', false), 1, 'infra pref listener kept');

  // re-enable via pref event path (simulated by calling start path through storage handler)
  // easiest: set pref true and call init again? init is idempotent and won't restart tracking.
  // So simulate pref change by dispatching handler manually: call the stored handler.
  globalThis.localStorage.setItem('MM_qbank_quiz_settings', JSON.stringify({ keyboardCaret: true }));
  // find the pref-changed handler and invoke it
  const prefHandlers = [...winListeners.get('mm-keyboard-caret-changed::false') || []];
  assert.equal(prefHandlers.length, 1);
  prefHandlers[0]();
  assert.equal(count(winListeners, 'keydown', true), 1, 're-enabled after disable');
  assert.ok(timers.interval.size >= 1, 'blink restarted');
  // observer was disconnected and nulled; startTracking creates a new one
  assert.equal(obs.length, 2, 'new observer created on re-enable');
  assert.equal(obs[1].observeCalls.length, 1);
});

test('runtime: re-init after destroy works', async (t) => {
  const { mod, obs, winListeners, count } = await loadModule(t);
  globalThis.localStorage.setItem('MM_qbank_quiz_settings', JSON.stringify({ keyboardCaret: true }));
  mod.initKeyboardCaret();
  mod.destroyKeyboardCaret();
  assert.equal(count(winListeners, 'keydown', true), 0);

  mod.initKeyboardCaret();
  assert.equal(count(winListeners, 'keydown', true), 1, 'keydown reinstalled after re-init');
  assert.equal(count(winListeners, 'storage', false), 1, 'infra reinstalled after re-init');
  // new observer created
  const last = obs[obs.length - 1];
  assert.equal(last.observeCalls.length, 1);
  assert.equal(last.disconnectCalls, 0);
});

test('runtime: destroy is safe before init / double destroy', async (t) => {
  const { mod } = await loadModule(t);
  assert.doesNotThrow(() => mod.destroyKeyboardCaret());
  assert.doesNotThrow(() => mod.destroyKeyboardCaret());
  assert.doesNotThrow(() => mod.disableKeyboardCaret());
});
