// session-references.test.cjs — getReferences probes the Refs table, not
// Questions.
//
// The old guard asked whether Questions had an `id` column - always true -
// and then selected refTitle, refLink and refType unconditionally, so a bank
// whose Refs table lacks one of them threw at prepare time (swallowed into an
// empty list). The guard now reads the Refs column set and selects only what
// exists.
//
// Runs against a temp node:sqlite database with the params bound.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

const CONFIG = {
  id: 'local:refs-bank',
  path: 'local:refs-bank',
  platform: 'uworld',
  type: 'question-bank',
  name: 'Refs Bank',
  schema: { tables: {}, columns: {} },
};

let tmpRoot;
let db;
let queries;

function openDb(schemaSql) {
  const file = path.join(tmpRoot, `bank-${Math.random().toString(36).slice(2)}.db`);
  db = new DatabaseSync(file);
  db.exec('CREATE TABLE Questions (id INTEGER PRIMARY KEY, question TEXT)');
  db.exec("INSERT INTO Questions (id, question) VALUES (1, 'q1')");
  if (schemaSql) db.exec(schemaSql);
}

async function loadAdapter(schemaSql) {
  openDb(schemaSql);
  queries = [];
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          if (cmd !== 'db_query') return null;
          const sql = String(args.req.sql || '');
          const params = args.req.params || [];
          queries.push({ sql, params });
          const stmt = db.prepare(sql);
          return params.length ? stmt.all(...params) : stmt.all();
        },
      },
    },
  };
  globalThis.location = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible', body: null, getElementById: () => null, querySelectorAll: () => [] };
  const url = pathToFileURL(path.join(ASSETS, 'session-services.js')).href;
  const mod = await import(`${url}?t=${Math.random()}`);
  return new mod.QuestionBankAdapter();
}

test.beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-refs-'));
});

test.afterEach(() => {
  try { db?.close(); } catch {}
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test('a Refs table without refType is read, not rejected', async () => {
  const adapter = await loadAdapter(`
    CREATE TABLE Refs (id INTEGER PRIMARY KEY, qId INTEGER, refTitle TEXT, refLink TEXT);
    INSERT INTO Refs VALUES (1, 1, 'First ref', 'https://example.org/1');
    INSERT INTO Refs VALUES (2, 1, 'Second ref', 'https://example.org/2');
  `);

  const refs = await adapter.getReferences(CONFIG, 1);
  assert.equal(refs.length, 2);
  // Values map by column NAME, never by position.
  assert.deepEqual(refs[0], { title: 'First ref', link: 'https://example.org/1', type: 0 });
  assert.deepEqual(refs[1], { title: 'Second ref', link: 'https://example.org/2', type: 0 });
  const select = queries.find((q) => /FROM Refs/i.test(q.sql));
  assert.ok(select, 'Refs must be queried');
  assert.ok(!/refType/.test(select.sql), 'a missing column must not be selected');
  assert.deepEqual(select.params, [1], 'the question id is bound');
});

test('a full Refs table keeps every column', async () => {
  const adapter = await loadAdapter(`
    CREATE TABLE Refs (id INTEGER PRIMARY KEY, qId INTEGER, refTitle TEXT, refLink TEXT, refType INTEGER);
    INSERT INTO Refs VALUES (1, 1, 'First ref', 'https://example.org/1', 2);
  `);

  const refs = await adapter.getReferences(CONFIG, 1);
  assert.deepEqual(refs, [{ title: 'First ref', link: 'https://example.org/1', type: 2 }]);
});

test('a bank with no Refs table returns no refs', async () => {
  const adapter = await loadAdapter(null);
  assert.deepEqual(await adapter.getReferences(CONFIG, 1), []);
});
