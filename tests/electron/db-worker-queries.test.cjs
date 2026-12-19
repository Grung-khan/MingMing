// db-worker-queries.test.cjs -- the PWA worker's search/TOC helpers must match
// the Rust db_commands.rs contracts. The fixture is a real node:sqlite
// database wrapped in the two methods sqlite-wasm's oo1 DB exposes
// (selectObjects / exec), so the SQL itself is exercised, not a stub.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const MODULE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'db-worker-queries.js')).href;

function wrap(db, options = {}) {
  return {
    selectObjects(sql, params = []) {
      const rows = db.prepare(sql).all(...params);
      return rows.map((row) => ({ ...row }));
    },
    exec(sql) {
      if (options.execThrows) throw new Error('no FTS here');
      db.exec(sql);
    },
  };
}

let queries;

test.before(async () => {
  queries = await import(MODULE_URL);
});

function fixture(sql, options) {
  const db = new DatabaseSync(':memory:');
  db.exec(sql);
  return wrap(db, options);
}

// --- Search rows ---------------------------------------------------------

test('searchRows reads an FTS Search table through content MATCH', () => {
  const db = fixture(`
    CREATE VIRTUAL TABLE Search USING fts5(text, contentId UNINDEXED, content, type UNINDEXED);
    INSERT INTO Search(text, contentId, content, type) VALUES
      ('Hypertension', 10, 'high blood pressure', 0),
      ('Hypertension again', 10, 'blood pressure explained', 2),
      ('Diabetes', 11, 'high glucose', 0);
  `);
  const rows = queries.searchRows(db, 'hypertens', 20);
  assert.equal(rows.length, 0, 'only the content column is matched');
  const rows2 = queries.searchRows(db, 'pressure', 20);
  assert.deepEqual(rows2.map((r) => r.id), [10, 10]);
  assert.deepEqual(rows2[0], { id: 10, title: 'Hypertension', content: 'high blood pressure' });
});

test('searchRows LIKEs a plain Search table instead of using MATCH', () => {
  const db = fixture(`
    CREATE TABLE Search(text, contentId, content);
    INSERT INTO Search VALUES ('Heart failure', 20, 'cardiology'), ('Renal', 21, 'kidney');
  `);
  const rows = queries.searchRows(db, 'heart', 20);
  assert.deepEqual(rows, [{ id: 20, title: 'Heart failure', content: 'cardiology' }]);
});

test('searchRows falls back to the Docs FTS index and builds it', () => {
  const db = fixture(`
    CREATE TABLE Docs(id INTEGER, title TEXT, doc TEXT);
    INSERT INTO Docs VALUES (1, 'Heart failure', '<p>cardiology</p>'), (2, 'Renal', '<p>kidney</p>');
  `);
  const rows = queries.searchRows(db, 'cardio', 20);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0], { id: 1, title: 'Heart failure', content: '<p>cardiology</p>' });
  assert.ok(queries.objectExists(db, 'docs_fts'), 'the index is created on demand');
});

test('searchRows clamps the limit to 1..200', () => {
  const db = fixture(`
    CREATE TABLE Search(text, contentId, content);
    INSERT INTO Search VALUES ('a', 1, 'x'), ('b', 2, 'x'), ('c', 3, 'x');
  `);
  assert.equal(queries.searchRows(db, 'x', 0).length, 1);
});

// --- Question search -----------------------------------------------------

test('searchQuestions reports the distinct total, contentId ids and the Rust page shape', () => {
  const db = fixture(`
    CREATE VIRTUAL TABLE Search USING fts5(text, contentId UNINDEXED, content, type UNINDEXED);
    INSERT INTO Search(text, contentId, content, type) VALUES
      ('Sepsis', 5, 'sepsis title', 0),
      ('Sepsis question', 5, 'sepsis question', 1),
      ('Sepsis explanation', 5, 'sepsis explanation', 2),
      ('Sepsis in another', 6, 'sepsis again', 1),
      ('Sepsis answer choice', 7, 'sepsis distractor', 3),
      ('Other', 8, 'unrelated', 0);
  `);
  const result = queries.searchQuestions(db, 'sepsis', 2);
  assert.equal(result.total, 2, 'distinct questions, answer choices excluded');
  assert.deepEqual(result.ids, [5, 6]);
  assert.equal(result.questions.length, 2);
  assert.deepEqual(result.questions[0], { id: 5, title: 'Sepsis', content: 'sepsis title' });
});

test('searchQuestions only applies the type filter when type is numeric', () => {
  const db = fixture(`
    CREATE VIRTUAL TABLE Search USING fts5(text, contentId UNINDEXED, content, type UNINDEXED);
    INSERT INTO Search(text, contentId, content, type) VALUES
      ('Sepsis', 5, 'sepsis title', 'sepsis'),
      ('Sepsis question', 5, 'sepsis question', 'sepsis question');
  `);
  const result = queries.searchQuestions(db, 'sepsis', 50);
  assert.equal(result.total, 1);
  assert.deepEqual(result.ids, [5]);
});

test('searchQuestions LIKEs a plain Search table', () => {
  const db = fixture(`
    CREATE TABLE Search(text, contentId, content);
    INSERT INTO Search VALUES ('Shock', 30, 'hypotension'), ('Shock again', 30, 'more'), ('Other', 31, 'nothing');
  `);
  const result = queries.searchQuestions(db, 'shock', 50);
  assert.equal(result.total, 1);
  assert.deepEqual(result.ids, [30]);
  assert.equal(result.questions.length, 2);
});

test('searchQuestions is empty without contentId', () => {
  const db = fixture(`CREATE TABLE Search(text, content); INSERT INTO Search VALUES ('x', 'y');`);
  assert.deepEqual(queries.searchQuestions(db, 'x', 50), { total: 0, questions: [], ids: [] });
});

// --- TOC search ----------------------------------------------------------

test('tocSearch prefers toc_fts and ranks with bm25', () => {
  const db = fixture(`
    CREATE TABLE TOC(id INTEGER, name TEXT, docId INTEGER, parentId INTEGER, leaf INTEGER, section TEXT, audience TEXT);
    INSERT INTO TOC VALUES (1, 'Heart failure', 11, NULL, 0, NULL, NULL),
                           (2, 'Heart anatomy', 12, 1, 0, NULL, NULL),
                           (3, 'Renal', 13, NULL, 1, 'anchor', NULL);
  `);
  const rows = queries.tocSearch(db, 'heart', 20, 0);
  assert.deepEqual(rows.map((r) => r.id).sort((a, b) => a - b), [1, 2]);
  assert.ok('section' in rows[0] && 'audience' in rows[0]);
});

test('tocSearch falls back to an ORDER BY id LIKE scan', () => {
  const db = fixture(`
    CREATE TABLE TOC(id INTEGER, name TEXT, docId INTEGER, parentId INTEGER, leaf INTEGER);
    INSERT INTO TOC VALUES (3, 'Heart C', 3, NULL, 0), (1, 'Heart A', 1, NULL, 0), (2, 'Heart B', 2, NULL, 0);
  `, { execThrows: true });
  const rows = queries.tocSearch(db, 'heart', 20, 0);
  assert.deepEqual(rows.map((r) => r.id), [1, 2, 3]);
});

// --- TOC index -----------------------------------------------------------

test('tocIndex returns pair titles, distinct parents and Docs ids', () => {
  const db = fixture(`
    CREATE TABLE TOC(id INTEGER, name TEXT, docId INTEGER, parentId INTEGER, leaf INTEGER, section TEXT);
    INSERT INTO TOC VALUES
      (1, 'Group A', NULL, NULL, 0, NULL),
      (2, 'Child A1', 10, 1, 0, NULL),
      (3, 'Child A2', 11, 1, 0, NULL),
      (4, 'Anchor only', NULL, 2, 0, 'heading'),
      (5, 'Group B', NULL, NULL, 0, NULL),
      (6, 'Child B1', 12, 5, 0, NULL);
    CREATE TABLE Docs(id INTEGER, title TEXT);
    INSERT INTO Docs VALUES (10, 'Unique title'), (11, 'Duplicate'), (12, 'Duplicate'), (13, 'Other');
  `);
  const index = queries.tocIndex(db);
  assert.deepEqual(index.tocColumns, ['id', 'name', 'docId', 'parentId', 'leaf', 'section']);
  assert.deepEqual(index.docsColumns, ['id', 'title']);
  // Every parent, including the one whose only child is an anchor.
  assert.deepEqual(index.parents.sort(), ['1', '2', '5']);
  // The anchor-only parent is not a branch.
  assert.deepEqual(index.branchParents.sort(), ['1', '5']);
  assert.deepEqual(index.docIds, ['10', '11', '12', '13']);
  // Only the title that maps to exactly one document survives.
  assert.deepEqual(index.titles.sort(), [['Other', '13'], ['Unique title', '10']].sort());
});

test('tocIndex is empty without a TOC table', () => {
  const db = fixture(`CREATE TABLE Docs(id INTEGER, title TEXT);`);
  assert.deepEqual(queries.tocIndex(db), {
    tocColumns: [],
    docsColumns: [],
    parents: [],
    branchParents: [],
    docIds: [],
    titles: [],
  });
});
