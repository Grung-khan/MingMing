// worker-parity.test.cjs -- PWA/WASM worker vs Tauri/Rust DB surface.
//
// Three layers:
//  1. Command inventory (source contract): every command in db-invoke.js
//     REQ_COMMANDS and every Rust-registered db/qbank/ai/anki command in
//     lib.rs must have a case in db-worker.js; the worker's extra cases
//     must be exactly the documented PWA-only set. db_exec is intentional
//     (PWA-only store, S2 removed it from Tauri); qbank_questions is an
//     intentional unsupported-throw (session-services falls back to its
//     JS reader over db_query).
//  2. Behavioral: the new db-worker-queries handlers (db_ai_*) and the
//     qbankSystems port are driven against a real node:sqlite fixture,
//     same wrap as db-worker-queries.test.cjs.
//  3. OPFS surfacing: db-worker stamps storageReason on every reply
//     envelope; wasm-runtime must logger.warn it once per distinct
//     decision. SW: public/sw.js holds no caches (dev source only); the
//     shipped SW is Workbox-generated with content revisions.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = process.cwd();
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const QUERIES_URL = pathToFileURL(path.join(ROOT, 'public/assets/db-worker-queries.js')).href;
const RUNTIME_URL = pathToFileURL(path.join(ROOT, 'public/assets/wasm-runtime.js')).href;
const LOGGER_URL = pathToFileURL(path.join(ROOT, 'public/assets/logger.js')).href;

function wrap(db, options = {}) {
  return {
    selectObjects(sql, params = []) {
      return db.prepare(sql).all(...params).map((row) => ({ ...row }));
    },
    exec(sql) {
      if (options.execThrows) throw new Error('no FTS here');
      db.exec(sql);
    },
  };
}

function fixture(sql, options) {
  const db = new DatabaseSync(':memory:');
  db.exec(sql);
  return wrap(db, options);
}

let queries;
test.before(async () => {
  queries = await import(QUERIES_URL);
});

// --- 1. Command inventory --------------------------------------------------

test('worker implements every REQ_COMMANDS + Rust-registered DB command, plus only the documented PWA extras', () => {
  const invokeSrc = read('public/assets/db-invoke.js');
  const reqBlock = invokeSrc.match(/REQ_COMMANDS = new Set\(\[([^\]]+)\]\)/);
  assert.ok(reqBlock, 'REQ_COMMANDS set found in db-invoke.js');
  const reqCommands = [...reqBlock[1].matchAll(/"([a-z_]+)"/g)].map((m) => m[1]).sort();

  const libSrc = read('src-tauri/src/lib.rs');
  const rustCommands = [...new Set(
    [...libSrc.matchAll(/(?:db_commands|ai_library|qbank|anki)::([a-z_]+)/g)].map((m) => m[1]),
  )].sort();
  // db_ai_cache_* live in ai_cache:: and are Tauri-guarded at the caller
  // (ai-explanation-cache.js returns supported:false without __TAURI__),
  // so they are deliberately not part of the worker contract.
  assert.ok(rustCommands.length >= 20, `rust inventory parsed (${rustCommands.length})`);

  const workerSrc = read('public/assets/db-worker.js');
  const workerCases = [...new Set(
    [...workerSrc.matchAll(/case\s+"([a-z_]+)":/g)].map((m) => m[1]),
  )].sort();

  for (const cmd of reqCommands) assert.ok(workerCases.includes(cmd), `worker missing REQ command ${cmd}`);
  for (const cmd of rustCommands) assert.ok(workerCases.includes(cmd), `worker missing Rust command ${cmd}`);

  const pwaOnlyExtras = ['init', 'ping', 'import_database', 'db_exec', 'delete_database', 'storage_breakdown'];
  const flatBareParam = ['db_close', 'db_list', 'export_anki'];
  assert.deepEqual(
    workerCases,
    [...new Set([...reqCommands, ...rustCommands, ...pwaOnlyExtras, ...flatBareParam])].sort(),
    'worker case set = Rust/REQ contract + documented PWA-only extras, nothing else',
  );
});

test('intentional divergences are documented in the worker source', () => {
  const workerSrc = read('public/assets/db-worker.js');
  assert.match(workerSrc, /PWA-only by design: S2 removed db_exec/, 'db_exec kept intentionally');
  assert.match(workerSrc, /unsupported wasm command: qbank_questions/, 'qbank_questions intentional unsupported');
  // AI library tools unwrap { req: { db_id, parent_id, doc_id } } before
  // dbInvoke, so snake_case keys reach the worker; both spellings accepted.
  for (const [snake, camel] of [['db_id', 'dbId'], ['parent_id', 'parentId'], ['doc_id', 'docId'], ['question_ids', 'questionIds'], ['media_dir', 'mediaDir'], ['is_local', 'isLocal']]) {
    assert.ok(workerSrc.includes(`["${snake}", "${camel}"]`), `snake->camel normalization for ${snake}`);
  }
  // OPFS fallback/lock reasons are stable codes carried on the envelope.
  for (const reason of ['opfs-sahpool-unavailable', 'opfs-sahpool-unsupported', 'web-lock-unavailable', 'web-lock-held-by-other-tab', 'web-lock-request-failed']) {
    assert.ok(workerSrc.includes(`"${reason}"`), `worker reason code ${reason}`);
  }
  assert.match(workerSrc, /storageMode, storageReason, storageErrorName/, 'reply envelope carries storage decision');
});

// --- 2. Behavioral: db_ai_* handlers ---------------------------------------

test('aiSearchRows uses the Search index when one exists', () => {
  const db = fixture(`
    CREATE VIRTUAL TABLE Search USING fts5(text, contentId UNINDEXED, content, type UNINDEXED);
    INSERT INTO Search(text, contentId, content, type) VALUES ('Heart failure', 10, 'cardiology text', 0);
  `);
  const result = queries.aiSearchRows(db, 'cardio', 20);
  assert.equal(result.available, true);
  assert.deepEqual(result.results, [{ id: 10, title: 'Heart failure', content: 'cardiology text' }]);
});

test('aiSearchRows falls back to a bounded text scan with an excerpt around the match', () => {
  const body = 'a'.repeat(300) + 'needle' + 'b'.repeat(300);
  const db = fixture(`
    CREATE TABLE Docs(id INTEGER, title TEXT, doc TEXT);
    INSERT INTO Docs VALUES (1, 'One', '${body}'), (2, 'Two', 'nothing here');
  `);
  const result = queries.aiSearchRows(db, 'needle', 20);
  assert.equal(result.available, true);
  assert.equal(result.reason, 'text scan');
  assert.equal(result.results.length, 1);
  assert.equal(result.results[0].id, 1);
  assert.ok(result.results[0].content.includes('needle'));
  assert.ok(result.results[0].content.length < body.length, 'excerpt, not the whole document');

  // LIKE wildcards in the query are data, not pattern.
  const pct = fixture(`
    CREATE TABLE Docs(id INTEGER, title TEXT, doc TEXT);
    INSERT INTO Docs VALUES (1, 'Pct', '100% guaranteed'), (2, 'Num', '1000x value');
  `);
  assert.deepEqual(queries.aiSearchRows(pct, '100%', 20).results.map((r) => r.id), [1]);
});

test('aiSearchRows reports unavailable without Docs and refuses an oversized text scan', () => {
  const noDocs = fixture(`CREATE TABLE Other(id INTEGER);`);
  assert.deepEqual(queries.aiSearchRows(noDocs, 'x', 20), {
    available: false,
    results: [],
    reason: 'search index not available',
  });

  const big = fixture(`
    CREATE TABLE Docs(id INTEGER, title TEXT, doc TEXT);
    WITH RECURSIVE c(x) AS (SELECT 1 UNION ALL SELECT x+1 FROM c WHERE x < 20001)
    INSERT INTO Docs SELECT x, 't' || x, 'body needle' FROM c;
  `);
  const result = queries.aiSearchRows(big, 'needle', 20);
  assert.equal(result.available, false);
  assert.match(result.reason, /too large for a text scan \(20001 documents\)/);
});

test('aiTocSearchRows errors without a TOC and searches one with it', () => {
  const noToc = fixture(`CREATE TABLE Docs(id INTEGER);`);
  assert.throws(() => queries.aiTocSearchRows(noToc, 'heart', 20, 0), /TOC table missing/);

  const db = fixture(`
    CREATE TABLE TOC(id INTEGER, name TEXT, docId INTEGER, parentId INTEGER, leaf INTEGER);
    INSERT INTO TOC VALUES (1, 'Heart failure', 11, NULL, 0), (2, 'Renal', 12, NULL, 1);
  `, { execThrows: true });
  const rows = queries.aiTocSearchRows(db, 'heart', 20, 0);
  assert.deepEqual(rows.map((r) => r.id), [1]);
});

test('tocChildrenRows returns ordered children, caps the limit, and omits absent optional columns', () => {
  const db = fixture(`
    CREATE TABLE TOC(id INTEGER, name TEXT, parentId INTEGER);
    INSERT INTO TOC VALUES (3, 'C', 1), (1, 'A', 1), (2, 'B', 1), (4, 'Other parent', 9);
  `);
  const rows = queries.tocChildrenRows(db, 1, 500);
  assert.deepEqual(rows.map((r) => r.id), [1, 2, 3]);
  assert.ok(!('docId' in rows[0]) && !('leaf' in rows[0]), 'no docId/leaf keys when columns absent');
  assert.deepEqual(rows[0], { id: 1, name: 'A', parentId: 1 });
  assert.equal(queries.tocChildrenRows(db, 1, 2).length, 2);
});

test('readDocumentRows resolves role columns, validates ids like Rust, and errors on missing docs', () => {
  const rich = fixture(`
    CREATE TABLE Docs(id INTEGER, title TEXT, content TEXT);
    INSERT INTO Docs VALUES (5, 'Rich', 'rich body');
  `);
  assert.deepEqual(queries.readDocumentRows(rich, '5'), { id: 5, title: 'Rich', content: 'rich body' });

  const generic = fixture(`
    CREATE TABLE Docs(id TEXT, name TEXT, doc TEXT);
    INSERT INTO Docs VALUES ('abc-1', 'Generic', 'generic body');
  `);
  assert.deepEqual(queries.readDocumentRows(generic, 'abc-1'), { id: 'abc-1', title: 'Generic', content: 'generic body' });

  for (const bad of ['', '   ', '0', '-3']) {
    assert.throws(() => queries.readDocumentRows(rich, bad), /invalid doc id/, `rejects ${JSON.stringify(bad)}`);
  }
  assert.throws(() => queries.readDocumentRows(rich, '999'), /document not found: 999/);
});

// --- 2b. Behavioral: qbankSystems port -------------------------------------

test('qbankSystems resolves subjects, takes first CSV components, and orders by Systems name', () => {
  const db = fixture(`
    CREATE TABLE Subjects(id INTEGER, name TEXT);
    INSERT INTO Subjects VALUES (1, 'Cardio'), (2, 'Renal');
    CREATE TABLE Systems(id INTEGER, name TEXT);
    INSERT INTO Systems VALUES (10, 'Zebra'), (11, 'Alpha'), (12, 'Unused');
    CREATE TABLE Questions(subId TEXT, sysId TEXT);
    INSERT INTO Questions VALUES ('1', '10'), ('2', '11'), ('1,2', '10,11');
  `);
  assert.deepEqual(queries.qbankSystems(db, []), ['Alpha', 'Zebra']);
  // Cardio (id 1): rows with first subId 1 carry first sysId 10 only --
  // the '10,11' row contributes 10 (first component), never 11.
  assert.deepEqual(queries.qbankSystems(db, ['Cardio']), ['Zebra']);
  assert.deepEqual(queries.qbankSystems(db, ['Nope']), []);

  const split = fixture(`
    CREATE TABLE Subjects(id INTEGER, name TEXT);
    INSERT INTO Subjects VALUES (1, 'Cardio'), (2, 'Renal');
    CREATE TABLE Systems(id INTEGER, name TEXT);
    INSERT INTO Systems VALUES (10, 'Heart'), (11, 'Kidney');
    CREATE TABLE Questions(subId TEXT, sysId TEXT);
    INSERT INTO Questions VALUES ('1', '10'), ('2', '11');
  `);
  assert.deepEqual(queries.qbankSystems(split, ['Renal']), ['Kidney']);
});

test('qbankSystems drops non-integer subject ids (Rust to_i64) and emits "" for a null system name', () => {
  const textIds = fixture(`
    CREATE TABLE Subjects(id TEXT, name TEXT);
    INSERT INTO Subjects VALUES ('abc', 'Weird'), ('7', 'Cardio');
    CREATE TABLE Systems(id INTEGER, name TEXT);
    INSERT INTO Systems VALUES (10, 'Heart'), (11, 'Kidney');
    CREATE TABLE Questions(subId TEXT, sysId TEXT);
    INSERT INTO Questions VALUES ('abc', '10'), ('7', '11');
  `);
  assert.deepEqual(queries.qbankSystems(textIds, ['Weird']), [], 'TEXT subject id cannot resolve in Rust either');
  assert.deepEqual(queries.qbankSystems(textIds, ['Cardio']), ['Kidney']);

  const nullName = fixture(`
    CREATE TABLE Subjects(id INTEGER, name TEXT);
    INSERT INTO Subjects VALUES (1, 'Cardio');
    CREATE TABLE Systems(id INTEGER, name TEXT);
    INSERT INTO Systems VALUES (10, NULL), (11, 'Kidney');
    CREATE TABLE Questions(subId TEXT, sysId TEXT);
    INSERT INTO Questions VALUES ('1', '10'), ('1', '11');
  `);
  assert.deepEqual(queries.qbankSystems(nullName, []), ['', 'Kidney']);
});

// --- 3. OPFS surfacing through wasm-runtime --------------------------------

class FakeWorker {
  constructor() {
    this.listeners = new Map();
    this.posted = [];
    this.terminated = false;
    this.onPost = null;
    FakeWorker.last = this;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  postMessage(message) {
    this.posted.push(message);
    this.onPost?.(message);
  }
  terminate() {
    this.terminated = true;
  }
  dispatch(type, event = {}) {
    for (const fn of this.listeners.get(type) || []) fn(event);
  }
}

async function bootRuntime(reply) {
  globalThis.Worker = class extends FakeWorker {
    constructor() {
      super();
      this.onPost = (message) => {
        queueMicrotask(() => this.dispatch('message', reply(message)));
      };
    }
  };
  return import(`${RUNTIME_URL}?boot=${Math.random()}`);
}

function storageWarns(loggerService, reason) {
  return loggerService.buffer.filter(
    (e) => e.level === 'warn' && e.context === 'WasmRuntime' && e.data && e.data.storageReason === reason,
  );
}

test('wasm-runtime logger.warns a worker storage fallback once per distinct decision', async () => {
  const { loggerService } = await import(LOGGER_URL);
  loggerService.flushBuffer();
  const reply = (message) => ({
    data: {
      id: message.id,
      ok: true,
      result: { pong: 1 },
      storageMode: 'idb',
      storageReason: 'opfs-sahpool-unavailable',
      storageErrorName: 'UnknownError',
    },
  });
  const { wasmInvoke } = await bootRuntime(reply);
  await wasmInvoke('ping');
  await wasmInvoke('db_query', { dbId: 'local:x', sql: 'SELECT 1' });

  const warns = storageWarns(loggerService, 'opfs-sahpool-unavailable');
  assert.equal(warns.length, 1, 'second envelope with the same decision does not re-warn');
  assert.deepEqual(Object.keys(warns[0].data).sort(), ['storageErrorName', 'storageMode', 'storageReason']);
  assert.equal(warns[0].data.storageErrorName, 'UnknownError');
});

test('wasm-runtime surfaces the storage decision even on an error envelope', async () => {
  const { loggerService } = await import(LOGGER_URL);
  loggerService.flushBuffer();
  const reply = (message) => ({
    data: {
      id: message.id,
      ok: false,
      error: 'database not open: local:x',
      stack: '',
      storageMode: 'opfs',
      storageReason: 'web-lock-held-by-other-tab',
      storageErrorName: null,
    },
  });
  const { wasmInvoke } = await bootRuntime(reply);
  await assert.rejects(wasmInvoke('db_query', { dbId: 'local:x' }), /database not open/);
  assert.equal(storageWarns(loggerService, 'web-lock-held-by-other-tab').length, 1);
});

// --- 4. Service worker ------------------------------------------------------

test('public/sw.js caches nothing; the shipped SW is the Workbox-generated precache', () => {
  const swSrc = read('public/sw.js');
  assert.ok(!/caches\.(open|match|put|delete|keys)|CacheStorage|precacheAndRoute|addAll\(/.test(swSrc), 'source SW calls no CacheStorage API');
  assert.match(swSrc, /self\.skipWaiting\(\)/);
  assert.match(swSrc, /clients\.claim\(\)/);
  assert.match(swSrc, /\/local-databases\//);
  assert.match(swSrc, /Workbox generateSW/, 'header documents where versioning actually lives');

  const buildSrc = read('scripts/build-pwa.cjs');
  assert.match(buildSrc, /generateSW\(/, 'build generates the shipped SW');
  assert.match(buildSrc, /swDest: path\.join\(DEST, 'sw\.js'\)/, 'generated SW overwrites the copied source SW');
  assert.match(buildSrc, /fs\.writeFileSync\(path\.join\(DEST, 'version\.json'\)/, 'build writes version.json');
  assert.match(buildSrc, /globIgnores: \['local-databases\/\*\*', 'version\.json'\]/, 'version.json stays out of the precache');
});
