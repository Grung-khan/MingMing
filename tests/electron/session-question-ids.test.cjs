// session-question-ids.test.cjs — getQuestionIds must guard optional columns
// exactly like getQuestionsFallback does.
//
// SQLite rejects a query at prepare time when it names a column the table does
// not have, so an active filter over a missing column used to throw instead of
// returning a set. The guards make a missing column mean "nothing matches":
// the reader and the fallback reader must agree on every filter shape a bank
// can actually serve.
//
// Runs against a temp node:sqlite database: db_query is routed to it with the
// params BOUND, so a hand-rolled stub cannot hide a broken WHERE clause.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

const CONFIG = {
  id: 'local:temp-bank',
  path: 'local:temp-bank',
  platform: 'uworld',
  type: 'question-bank',
  name: 'Temp Bank',
  schema: { tables: {}, columns: {} },
};

// The full Questions schema the shipped banks carry.
const FULL_QUESTIONS = `
  CREATE TABLE Questions (
    id INTEGER PRIMARY KEY, question TEXT, explanation TEXT, corrAns INTEGER,
    subId TEXT, sysId TEXT, pplTaken INTEGER, corrTaken INTEGER,
    title TEXT, mediaName TEXT, otherMedias TEXT, parentQId INTEGER, questionType INTEGER
  )`;

const SEED_ROWS = [
  { id: 1, question: 'q1', explanation: 'e1', corrAns: 1, subId: '1', sysId: '1', pplTaken: 100, corrTaken: 90, title: 'topic-a', mediaName: 'img.png', otherMedias: null, parentQId: 0, questionType: 0 },
  { id: 2, question: 'q2', explanation: 'e2', corrAns: 2, subId: '2', sysId: '2', pplTaken: 100, corrTaken: 50, title: 'topic-b', mediaName: null, otherMedias: null, parentQId: 0, questionType: 0 },
  { id: 3, question: 'q3', explanation: 'e3', corrAns: 1, subId: '1,2', sysId: '1,2', pplTaken: 100, corrTaken: 20, title: 'topic-a', mediaName: null, otherMedias: 'm2.png', parentQId: 0, questionType: 0 },
  { id: 4, question: 'q4', explanation: 'e4', corrAns: 3, subId: null, sysId: null, pplTaken: 0, corrTaken: 0, title: 'topic-c', mediaName: null, otherMedias: null, parentQId: 0, questionType: 0 },
];

function seed(db) {
  db.exec('CREATE TABLE Subjects (id INTEGER PRIMARY KEY, name TEXT)');
  db.exec('CREATE TABLE Systems (id INTEGER PRIMARY KEY, name TEXT)');
  db.exec("INSERT INTO Subjects VALUES (1, 'Cardiology'), (2, 'Pulmonology')");
  db.exec("INSERT INTO Systems VALUES (1, 'Cardiovascular'), (2, 'Respiratory')");
  // Insert only the columns the fixture's Questions table really has, so the
  // same rows seed the full schema and the minimal ones.
  const present = new Set(db.prepare("PRAGMA table_info('Questions')").all().map((c) => c.name));
  for (const row of SEED_ROWS) {
    const keys = Object.keys(row).filter((k) => present.has(k));
    const sql = `INSERT INTO Questions (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`;
    db.prepare(sql).run(...keys.map((k) => row[k]));
  }
}

let tmpRoot;
let db;
let calls;

function openDb(questionsSql) {
  const file = path.join(tmpRoot, `bank-${Math.random().toString(36).slice(2)}.db`);
  db = new DatabaseSync(file);
  db.exec(questionsSql);
  seed(db);
}

function installTauri() {
  calls = [];
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push([cmd, args]);
          if (cmd !== 'db_query') return null;
          const sql = String(args.req.sql || '');
          const params = args.req.params || [];
          // Bind every param - a stub that ignores them would make every
          // filter look empty and pass by accident.
          const stmt = db.prepare(sql);
          return params.length ? stmt.all(...params) : stmt.all();
        },
      },
    },
  };
  globalThis.location = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible', body: null, getElementById: () => null, querySelectorAll: () => [] };
}

async function loadAdapter(questionsSql = FULL_QUESTIONS) {
  openDb(questionsSql);
  installTauri();
  const url = pathToFileURL(path.join(ASSETS, 'session-services.js')).href;
  const mod = await import(`${url}?t=${Math.random()}`);
  return new mod.QuestionBankAdapter();
}

test.beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-question-ids-'));
});

test.afterEach(() => {
  try { db?.close(); } catch {}
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

test('every filter shape returns the same set from the id reader and the fallback reader', async () => {
  const adapter = await loadAdapter();
  const shapes = [
    {},
    { disciplines: ['Cardiology'] },
    { systems: ['Respiratory'] },
    { topics: ['topic-a'] },
    { difficulty: [1] },
    { difficulty: [2, 5] },
    { imagesOnly: true },
    { disciplines: ['Cardiology'], systems: ['Cardiovascular'], difficulty: [1] },
    { disciplines: ['Cardiology'], imagesOnly: true, topics: ['topic-a'] },
    { difficulty: [3], imagesOnly: true },
  ];
  for (const shape of shapes) {
    const ids = (await adapter.getQuestionIds(CONFIG, shape)).map(Number).sort((x, y) => x - y);
    const fallback = (await adapter.getQuestionsFallback(CONFIG, shape)).map((q) => Number(q.id)).sort((x, y) => x - y);
    assert.deepEqual(ids, fallback, `filter ${JSON.stringify(shape)} must match the fallback reader`);
  }
});

test('the full schema filters really narrow the set', async () => {
  const adapter = await loadAdapter();
  assert.deepEqual((await adapter.getQuestionIds(CONFIG, {})).map(Number).sort((x, y) => x - y), [1, 2, 3, 4]);
  assert.deepEqual((await adapter.getQuestionIds(CONFIG, { disciplines: ['Cardiology'] })).map(Number).sort((x, y) => x - y), [1, 3]);
  // A CSV field matches on any member, not just the first.
  assert.deepEqual((await adapter.getQuestionIds(CONFIG, { systems: ['Respiratory'] })).map(Number).sort((x, y) => x - y), [2, 3]);
});

test('a bank without the difficulty columns ignores the difficulty filter instead of throwing', async () => {
  const adapter = await loadAdapter(`
    CREATE TABLE Questions (id INTEGER PRIMARY KEY, question TEXT, explanation TEXT, corrAns INTEGER,
      subId TEXT, sysId TEXT, title TEXT, mediaName TEXT, otherMedias TEXT)`);
  const ids = (await adapter.getQuestionIds(CONFIG, { difficulty: [1] })).map(Number).sort((x, y) => x - y);
  const fallback = (await adapter.getQuestionsFallback(CONFIG, { difficulty: [1] })).map((q) => Number(q.id)).sort((x, y) => x - y);
  assert.deepEqual(ids, fallback);
  assert.deepEqual(ids, [1, 2, 3, 4], 'the filter cannot be evaluated, so it narrows nothing');
});

test('a bank without the media columns ignores the images-only filter instead of throwing', async () => {
  const adapter = await loadAdapter(`
    CREATE TABLE Questions (id INTEGER PRIMARY KEY, question TEXT, explanation TEXT, corrAns INTEGER,
      subId TEXT, sysId TEXT, pplTaken INTEGER, corrTaken INTEGER, title TEXT)`);
  const ids = (await adapter.getQuestionIds(CONFIG, { imagesOnly: true })).map(Number).sort((x, y) => x - y);
  const fallback = (await adapter.getQuestionsFallback(CONFIG, { imagesOnly: true })).map((q) => Number(q.id)).sort((x, y) => x - y);
  assert.deepEqual(ids, fallback);
  assert.deepEqual(ids, [1, 2, 3, 4]);
});

test('a topic filter on a bank without a title column returns an empty set', async () => {
  const adapter = await loadAdapter('CREATE TABLE Questions (id INTEGER PRIMARY KEY, question TEXT)');
  const ids = await adapter.getQuestionIds(CONFIG, { topics: ['topic-a'] });
  assert.deepEqual(ids, [], 'the column is missing, so nothing can match the filter');
});

test('a bank without a Questions id column returns an empty set', async () => {
  const adapter = await loadAdapter('CREATE TABLE Questions (question TEXT)');
  const ids = await adapter.getQuestionIds(CONFIG, {});
  assert.deepEqual(ids, []);
});
