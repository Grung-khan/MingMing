// toc-paging.test.cjs — the table of contents of a large library must be
// complete, paged and searchable.
//
// The uptodate library has 197 192 TOC rows. The root used to be fetched
// with "ORDER BY id LIMIT 200", which returned the 200 roots with the
// smallest ids - 2 of the 28 categories and 198 of the 20 648 articles. The
// children query had the same limit and 304 nodes hold more than 200
// children, so 46 223 entries were invisible.
//
// The adapter runs against the real database: db_query is routed to a
// node:sqlite connection, exactly like the Rust pool does.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const LOCAL_ROOT = path.join(process.env.HOME || '', '.local/share/MingMing/local-databases');
const UPTODATE_DB = path.join(LOCAL_ROOT, 'uptodate', 'uptodate-medical-library.db');

const installed = fs.existsSync(UPTODATE_DB);

const CONFIG = {
  id: 'local:uptodate',
  path: 'local:uptodate',
  platform: 'uptodate',
  type: 'library',
  name: 'UpToDate',
  schema: {
    tables: { toc: 'TOC', docs: 'Docs', search: 'Search' },
    columns: {
      // The uptodate TOC has no `section` column (the amboss and uworld
      // ones have).
      toc: { id: 'id', name: 'name', docId: 'docId', parentId: 'parentId', leaf: 'leaf' },
      docs: { id: 'id', title: 'title', content: 'doc', path: 'path' },
    },
  },
};

// The command calls the adapter makes, recorded for the assertions.
let calls;
let ftsFails;

function installTauri() {
  calls = [];
  ftsFails = false;
  const db = new DatabaseSync(UPTODATE_DB, { readOnly: true });
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push([cmd, args]);
          if (cmd === 'db_query') {
            const sql = args.req.sql;
            const params = args.req.params || [];
            const stmt = db.prepare(sql);
            const rows = params.length ? stmt.all(...params) : stmt.all();
            return rows.map((r) => {
              const o = {};
              for (const [k, v] of Object.entries(r)) o[k] = v;
              return o;
            });
          }
          if (cmd === 'db_toc_search') {
            if (ftsFails === 'not-an-array') return null;
            if (ftsFails) throw new Error('FTS unavailable');
            const q = args.req.query;
            const rows = db.prepare('SELECT id, name, docId, parentId, leaf, audience FROM TOC WHERE name LIKE ? ORDER BY id LIMIT ?').all(`%${q}%`, args.req.limit);
            return rows.map((r) => ({ ...r }));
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
  return new mod.ArticleDatabaseAdapter();
}

test('the root of the table of contents holds every category', async (t) => {
  if (!installed) return t.skip('uptodate is not installed');
  const adapter = await loadAdapter();

  const page = await adapter.getTOCPage(CONFIG);
  const categories = page.nodes.filter((n) => n.docId === null);
  const articles = page.nodes.filter((n) => n.docId !== null);

  // The old query returned 2 categories out of 28.
  assert.equal(categories.length, 28, 'every category must be in the root');
  assert.ok(articles.length > 0, 'the articles must be there too');
  assert.ok(page.nodes.length <= 500, 'the root page must stay bounded');
});

test('the articles of the root are paged with a keyset cursor', async (t) => {
  if (!installed) return t.skip('uptodate is not installed');
  const adapter = await loadAdapter();

  const first = await adapter.getTOCPage(CONFIG);
  assert.ok(first.nextCursor !== null, 'the first page must have a cursor');
  const second = await adapter.getTOCPage(CONFIG, first.nextCursor);
  assert.ok(second.nextCursor !== null, 'the second page must have a cursor');

  const firstIds = new Set(first.nodes.map((n) => n.id));
  const overlap = second.nodes.filter((n) => firstIds.has(n.id));
  assert.equal(overlap.length, 0, 'the pages must not overlap');
  assert.ok(
    second.nodes.every((n) => n.id > first.nextCursor),
    'the second page must continue after the cursor'
  );
});

test('a level returns all of its children', async (t) => {
  if (!installed) return t.skip('uptodate is not installed');
  const adapter = await loadAdapter();

  // The widest node holds 473 children ("Emergency medicine", id 2213).
  // The old query stopped at 200.
  const children = await adapter.getTOCChildren(CONFIG, 2213);
  assert.equal(children.length, 473, 'every child of the node must be returned');
});

test('the search goes through the FTS command and maps the rows', async (t) => {
  if (!installed) return t.skip('uptodate is not installed');
  const adapter = await loadAdapter();

  const rows = await adapter.searchTOC(CONFIG, 'asthma', 0);
  const call = calls.find((c) => c[0] === 'db_toc_search');
  assert.ok(call, 'the search must use the FTS command');
  assert.equal(call[1].req.db_id, 'local:uptodate');
  assert.equal(call[1].req.query, 'asthma');
  assert.ok(Array.isArray(rows), 'the search must return rows');
  if (rows.length) {
    assert.ok(rows[0].name !== undefined, 'a row must carry a name');
    assert.ok(rows[0].id !== undefined, 'a row must carry an id');
  }
});

test('the search falls back when the FTS command misbehaves', async (t) => {
  if (!installed) return t.skip('uptodate is not installed');
  const adapter = await loadAdapter();
  // A command that answers with something that is not a row array must not
  // turn into "no results" - the search has to degrade to the LIKE scan.
  ftsFails = 'not-an-array';

  const rows = await adapter.searchTOC(CONFIG, 'asthma', 0);
  assert.ok(calls.some((c) => c[0] === 'db_query'), 'the fallback must use db_query');
  assert.ok(Array.isArray(rows), 'the fallback must return rows');
  assert.ok(rows.length > 0, 'the fallback must find something');
});

test('the search falls back to a LIKE scan when the FTS command fails', async (t) => {
  if (!installed) return t.skip('uptodate is not installed');
  const adapter = await loadAdapter();
  ftsFails = true;

  const rows = await adapter.searchTOC(CONFIG, 'asthma', 0);
  assert.ok(calls.some((c) => c[0] === 'db_query'), 'the fallback must use db_query');
  assert.ok(Array.isArray(rows), 'the fallback must return rows');
});
