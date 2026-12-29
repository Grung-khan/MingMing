// bank-search.test.cjs — the in-bank search.
//
// Every question bank ships an FTS4 `Search` table with FOUR rows per
// question (title, question, explanation, one per answer choice). The
// library search (`db_search`) returns those rows as they are, so the same
// question comes back up to four times and the 200-row page covers a
// fraction of the matches. The bank search groups them by question
// (`db_search_questions`) and reports the real number of matches.
//
// The adapter runs against the real database: the command is answered by a
// node:sqlite connection with the same SQL the Rust runs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const LOCAL_ROOT = path.join(process.env.HOME || '', '.local/share/MingMing/local-databases');
const BANK_DB = path.join(LOCAL_ROOT, 'uworld-step2-2025', 'uworldSTEP2-2025.db');

const installed = fs.existsSync(BANK_DB);

const CONFIG = {
  id: 'local:uworld-step2-2025',
  path: 'local:uworld-step2-2025',
  platform: 'qbank',
  type: 'question-bank',
  name: 'qbank-step2-2025',
  schema: { tables: {}, columns: {} },
};

// The command calls the adapter makes, recorded for the assertions.
let calls;

function installTauri() {
  calls = [];
  const db = new DatabaseSync(BANK_DB, { readOnly: true });
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push([cmd, args]);
          if (cmd === 'db_search_questions') {
            const { query, limit } = args.req;
            const pattern = `"${String(query).replace(/"/g, '""')}"`;
            const rows = db.prepare(
              `SELECT s.contentId, s.text, s.content
               FROM Search s
               JOIN (SELECT contentId, MIN(rowid) AS first_row
                     FROM Search WHERE content MATCH ?1 AND type IN (0,1,2)
                     GROUP BY contentId) g ON s.rowid = g.first_row
               ORDER BY g.first_row LIMIT ?2`
            ).all(pattern, limit);
            const total = db.prepare(
              'SELECT COUNT(DISTINCT contentId) c FROM Search WHERE content MATCH ?1 AND type IN (0,1,2)'
            ).get(pattern).c;
            const ids = db.prepare(
              'SELECT DISTINCT contentId id FROM Search WHERE content MATCH ?1 AND type IN (0,1,2) LIMIT 5000'
            ).all(pattern).map((r) => r.id);
            return {
              total,
              questions: rows.map((r) => ({ id: r.contentId, title: r.text, content: r.content })),
              ids,
            };
          }
          return null;
        },
      },
    },
  };
  globalThis.location = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible', body: null, getElementById: () => null, querySelectorAll: () => [] };
}

async function loadAdapter() {
  installTauri();
  const url = pathToFileURL(path.join(ASSETS, 'session-services.js')).href;
  const mod = await import(`${url}?t=${Math.random()}`);
  return new mod.QuestionBankAdapter();
}

test('search is a capability of both families', async () => {
  const url = pathToFileURL(path.join(ASSETS, 'platform-keys.js')).href;
  const keys = await import(url);
  const families = keys.familiesForMethod('search');
  assert.ok(families.includes(keys.ADAPTER_FAMILY.LIBRARY), 'a library searches its documents');
  assert.ok(families.includes(keys.ADAPTER_FAMILY.QUESTION_BANK), 'a question bank searches its questions');
});

test('the bank search returns one row per question', async (t) => {
  if (!installed) return t.skip('the qbank fixture is not installed');
  const adapter = await loadAdapter();

  const rows = await adapter.search(CONFIG, 'sepsis', 50);
  const call = calls.find((c) => c[0] === 'db_search_questions');
  assert.ok(call, 'the search must use the bank search command');
  assert.equal(call[1].req.db_id, 'local:uworld-step2-2025');
  assert.equal(call[1].req.query, 'sepsis');

  assert.ok(rows.length > 0, 'the search must find something');
  const ids = rows.map((r) => String(r.id));
  assert.equal(new Set(ids).size, ids.length, 'the same question must not come back twice');

  for (const r of rows) {
    assert.ok(r.id > 0, 'a row must carry the question id');
    assert.equal(typeof r.title, 'string', 'a row must carry the topic title');
    assert.equal(typeof r.snippet, 'string', 'a row must carry a snippet');
    assert.equal(r.type, 'question', 'a row must be typed as a question');
  }
});

test('the bank search reports the whole match count, not just the page', async (t) => {
  if (!installed) return t.skip('the qbank fixture is not installed');
  const adapter = await loadAdapter();

  const page = await adapter.search(CONFIG, 'sepsis', 5);
  assert.equal(page.length, 5, 'the page must hold the requested rows');
  assert.ok(page.total > page.length, 'the bank has more matches than the page');
  // The ids of every match ride along, so the whole set can be selected.
  assert.equal(page.ids.length, page.total, 'the ids of every match must be reported');
});

test('a bank search for a term nothing matches returns nothing', async (t) => {
  if (!installed) return t.skip('the qbank fixture is not installed');
  const adapter = await loadAdapter();

  const rows = await adapter.search(CONFIG, 'zzzqqqxxx', 50);
  assert.equal(rows.length, 0);
  assert.equal(rows.total, 0);
});

test('a failing search command returns an empty list, not a throw', async (t) => {
  if (!installed) return t.skip('the qbank fixture is not installed');
  installTauri();
  globalThis.window.__TAURI__.core.invoke = async () => {
    throw new Error('db is gone');
  };
  const url = pathToFileURL(path.join(ASSETS, 'session-services.js')).href;
  const mod = await import(`${url}?t=${Math.random()}`);
  const adapter = new mod.QuestionBankAdapter();
  const rows = await adapter.search(CONFIG, 'sepsis', 50);
  assert.deepEqual(rows, [], 'a broken search must not break the screen');
});
