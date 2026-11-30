// registry-facade — qbank.js talks to content databases through `ft`
// (`unifiedDatabaseService` from index.js), the registry facade in
// settings-config.js. A method that exists on an adapter class but not on the
// facade is undefined at the call site: the session-create crash reported on
// 2026-10-26 was `ft.getAnswerChoicesBatch is not a function`, because the
// batched read landed on QuestionBankAdapter only.
//
// The first test IMPORTS the real module with DOM stubs and checks every method
// qbank.js calls on `ft` actually exists on the returned facade object, so a
// missing delegate fails here instead of on a user's screen. The rest pin the
// wiring behind the batched read (facade → adapter → Rust command → dbInvoke).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');
const SETTINGS = fs.readFileSync(path.join(ASSETS, 'settings-config.js'), 'utf8');
const QBANK = fs.readFileSync(path.join(ASSETS, 'qbank.js'), 'utf8');

// `ft.<method>` in qbank.js is the facade.
function facadeCalls() {
  const calls = new Set();
  for (const m of QBANK.matchAll(/\bft\.(\w+)\s*\(/g)) calls.add(m[1]);
  return [ ...calls ].sort();
}

// Enough DOM for the module graph (vendor.js pulls React + sonner) to load in
// Node. Nothing here is asserted; it exists so the import can run.
function installDomStubs() {
  const g = globalThis;
  const noop = () => {};
  const store = new Map();
  const storage = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    key: (i) => [ ...store.keys() ][i] ?? null,
    get length() { return store.size; },
    clear: () => store.clear(),
  };
  const element = () => ({
    style: { setProperty: noop, getPropertyValue: () => "" },
    dataset: {},
    classList: { add: noop, remove: noop, contains: () => false, toggle: noop },
    setAttribute: noop,
    removeAttribute: noop,
    appendChild: noop,
    removeChild: noop,
    addEventListener: noop,
    removeEventListener: noop,
    getBoundingClientRect: () => ({ width: 0, height: 0, top: 0, left: 0 }),
    querySelector: () => null,
    querySelectorAll: () => [],
  });
  g.localStorage = storage;
  g.sessionStorage = storage;
  g.window = g;
  g.location = { origin: "http://localhost:5123", href: "http://localhost:5123/", pathname: "/" };
  Object.defineProperty(g, "navigator", {
    configurable: true,
    value: { userAgent: "node", language: "en", platform: "linux", maxTouchPoints: 0 },
  });
  g.document = {
    createElement: element,
    createTextNode: () => ({ textContent: "" }),
    getElementsByTagName: () => [ element() ],
    getElementById: () => null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: noop,
    removeEventListener: noop,
    documentElement: element(),
    body: element(),
    head: element(),
    hidden: false,
  };
  g.matchMedia = () => ({ matches: false, addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop });
  g.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  g.cancelAnimationFrame = noop;
  g.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  g.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
  g.MutationObserver = class { observe() {} disconnect() {} };
  g.addEventListener = noop;
  g.removeEventListener = noop;
  g.dispatchEvent = () => true;
  g.CustomEvent = class { constructor(type, init) { this.type = type; Object.assign(this, init); } };
  g.Image = class { constructor() { this.style = {}; } addEventListener() {} removeEventListener() {} };
  g.URL.createObjectURL = () => "blob:stub";
  g.URL.revokeObjectURL = noop;
}

test('every `ft` method called from qbank.js exists on the registry facade', async () => {
  // Verified against the live module, not its source text: the failure mode
  // was a method the source never mentions on the facade.
  installDomStubs();
  const { unifiedDatabaseService: facade } = await import("file://" + path.join(ASSETS, "settings-config.js"));
  assert.ok(facade, "unifiedDatabaseService is not exported by settings-config.js");
  const called = facadeCalls();
  assert.ok(called.length > 15, `the ft call scan found only ${called.length} methods - the alias moved`);
  const missing = called.filter((name) => typeof facade[name] !== "function");
  assert.deepEqual(missing, [],
    `qbank.js calls ft.${missing.join(", ft.")} - undefined at runtime; add the delegate to settings-config.js`);
});

test('the batched answer-choice read delegates, and falls back without one', async () => {
  installDomStubs();
  const { unifiedDatabaseService: facade } = await import("file://" + path.join(ASSETS, "settings-config.js"));
  const { ADAPTER_KEY } = await import("file://" + path.join(ASSETS, "platform-keys.js"));
  // Skip initialize(): it dynamically imports every adapter, which mounts the
  // app shell. The fake adapter is registered directly instead.
  facade.engineInitialized = true;
  facade.registerDatabase({ id: "fake-bank", name: "Fake", platform: "uworld", type: "qbank", path: "local:fake-bank" });

  const calls = [];
  facade.registerAdapter(ADAPTER_KEY.UWORLD, {
    async getAnswerChoices(config, id) {
      calls.push([ "single", config.name, id ]);
      return [ { id: Number(id), label: "A", text: "t", isCorrect: true, answerPercent: 50 } ];
    },
    async getAnswerChoicesBatch(config, ids) {
      calls.push([ "batch", config.name, ids ]);
      return new Map(ids.map((id) => [ id, [ { id: Number(id), label: "A", text: "t", isCorrect: true, answerPercent: 50 } ] ]));
    },
  });
  const batched = await facade.getAnswerChoicesBatch("fake-bank", [ 7, "8" ]);
  // Config first (never a dbId), and the ids travel unchanged.
  assert.deepEqual(calls, [ [ "batch", "Fake", [ 7, "8" ] ] ]);
  // The map is keyed by the id the caller asked for - a string id must not
  // become a number key, or `map.get(question.id)` misses at the call site.
  assert.deepEqual([ ...batched.keys() ], [ 7, "8" ]);
  assert.equal(batched.get("8")[0].id, 8);

  // A reader that predates the batch method (or a JS fallback runtime) still
  // answers, through the per-question read.
  facade.registerAdapter(ADAPTER_KEY.UWORLD, {
    async getAnswerChoices(config, id) {
      return [ { id: Number(id), picked: true } ];
    },
  });
  const fallback = await facade.getAnswerChoicesBatch("fake-bank", [ 7, "8" ]);
  assert.deepEqual([ ...fallback.keys() ], [ 7, "8" ]);
  assert.equal(fallback.get("8")[0].id, 8);
});

test('the batched answer-choice read is wired end to end', () => {
  // Facade delegate → adapter method → Rust command → dbInvoke allowlist.
  assert.match(
    SETTINGS,
    /getAnswerChoicesBatch\(dbId, questionIds\) \{\n {12}await this\.initialize\(\);\n {12}const \{ config, adapter \} = resolveAdapter\(dbId, "getAnswerChoices"\);/,
    "the facade must gate on getAnswerChoices (question-bank family) and pass config first"
  );
  const SRC = fs.readFileSync(path.join(ASSETS, 'session-services.js'), 'utf8');
  assert.match(SRC, /async getAnswerChoicesBatch\(e, t = \[\]\) \{/,
    "QuestionBankAdapter must own getAnswerChoicesBatch");
  assert.match(SRC, /dbInvoke\("qbank_answer_choices"/,
    "the adapter must call the Rust command, not rebuild the SQL in JS");
  // Both the batched and the per-question fallback key by the requested id.
  const body = SRC.slice(SRC.indexOf("async getAnswerChoicesBatch(e, t = []) {"));
  const fn = body.slice(0, body.indexOf("\n    }\n"));
  assert.doesNotMatch(fn, /\[ Number\(id\),/, "the batch map must keep the caller's id as the key");
  const INVOKE = fs.readFileSync(path.join(ASSETS, 'db-invoke.js'), 'utf8');
  assert.match(INVOKE, /"qbank_answer_choices"/,
    "the command must be in REQ_COMMANDS so its struct argument is wrapped in req");
  const RUST = fs.readFileSync(path.join(ROOT, 'src-tauri', 'src', 'lib.rs'), 'utf8');
  assert.match(RUST, /qbank::qbank_answer_choices,/, "the command must be registered in generate_handler!");

  // The three storms the batch replaced must stay batched - a reintroduced
  // per-question `ft.getAnswerChoices` inside a `.map(` is the 200-round-trip
  // regression this command exists to prevent.
  const batched = [ ...QBANK.matchAll(/ft\.getAnswerChoicesBatch\(/g) ];
  assert.ok(batched.length >= 3, `expected the three batched sites, found ${batched.length}`);
  assert.doesNotMatch(QBANK, /ft\.getAnswerChoices\([^)]*\)\.then\(/,
    "no call site may fan out getAnswerChoices per question again");
});
