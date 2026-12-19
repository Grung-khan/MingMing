// session-article-cache.test.cjs — the article cache is shared by every
// library, so its key must name the library too.
//
// One ArticleDatabaseAdapter serves all libraries. The cache used to be keyed
// by docId alone, and two libraries both number their documents from 1, so the
// article of library A was served inside library B for 30 minutes. The key is
// now `${config.id}:${docId}`; a clear drops one library's prefix only.
//
// The adapter runs against a fake database: db_query is answered per library
// (every query is logged, params bound), so a cross-library hit is visible as
// "no query was made" and a stale article is visible as the old content.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

function configFor(name) {
  return {
    id: `local:${name}`,
    path: `local:${name}`,
    platform: 'uptodate',
    type: 'library',
    name,
    schema: { tables: { docs: 'Docs', toc: 'TOC' }, columns: { docs: { id: 'id', title: 'title', content: 'doc' } } },
  };
}

const A = configFor('library-a');
const B = configFor('library-b');

// Per-library fake tables. Doc id 1 exists in BOTH libraries with different
// content - the collision the old key could not tell apart.
const CONTENT = {
  'local:library-a': { 1: '<p>Article one of library A</p>' },
  'local:library-b': { 1: '<p>Article one of library B</p>' },
};

let calls;
let clock;

function installTauri() {
  calls = [];
  clock = 1_000_000;
  Date.now = () => clock;
  const byName = (dbId) => {
    const table = dbId.replace(/^local:/, '');
    return { name: table, id: dbId, rows: CONTENT[dbId] || {} };
  };
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push([cmd, args]);
          if (cmd !== 'db_query') return null;
          const db = byName(args.req.db_id);
          const sql = String(args.req.sql || '');
          const params = args.req.params || [];
          if (/^PRAGMA table_info\('Docs'\)/i.test(sql)) {
            return [
              { cid: 0, name: 'id', type: 'INTEGER' },
              { cid: 1, name: 'title', type: 'TEXT' },
              { cid: 2, name: 'doc', type: 'TEXT' },
            ];
          }
          if (/FROM Docs/i.test(sql) && /WHERE id = \?/i.test(sql)) {
            const id = Number(params[0]);
            if (!(id in db.rows)) return [];
            return [{ id, title: `Doc ${id}`, doc: db.rows[id] }];
          }
          // TOC probes and the DocIdMap lookup: nothing to resolve.
          return [];
        },
      },
    },
  };
  globalThis.location = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible', body: null, getElementById: () => null, querySelectorAll: () => [] };
}

function docQueries() {
  return calls.filter(([cmd, args]) => cmd === 'db_query' && /FROM Docs/i.test(String(args.req.sql || '')));
}

async function loadAdapter() {
  installTauri();
  const url = pathToFileURL(path.join(ASSETS, 'session-services.js')).href;
  const mod = await import(`${url}?t=${Math.random()}`);
  const adapter = new mod.ArticleDatabaseAdapter();
  // The cache is what is under test; the HTML rewrite is covered elsewhere.
  adapter.processHtmlContent = (html) => String(html);
  return adapter;
}

test('two libraries sharing a doc id each get their own article', async () => {
  const adapter = await loadAdapter();

  const fromA = await adapter.getDocument(A, 1);
  const fromB = await adapter.getDocument(B, 1);

  assert.equal(fromA.htmlContent, '<p>Article one of library A</p>');
  assert.equal(fromB.htmlContent, '<p>Article one of library B</p>', 'library B must not be served library A\'s article');
  assert.equal(docQueries().length, 2, 'the second library is a cache miss and must read the database');

  // A repeat read of each is a hit - no further query.
  const againA = await adapter.getDocument(A, 1);
  const againB = await adapter.getDocument(B, 1);
  assert.equal(againA.htmlContent, fromA.htmlContent);
  assert.equal(againB.htmlContent, fromB.htmlContent);
  assert.equal(docQueries().length, 2, 'a repeat read must come from the cache');
});

test('clearing one library keeps the other library\'s cache', async () => {
  const adapter = await loadAdapter();
  await adapter.getDocument(A, 1);
  await adapter.getDocument(B, 1);

  adapter.clearArticleCache(A.id);

  await adapter.getDocument(B, 1);
  assert.equal(docQueries().length, 2, 'library B must still be cached');

  await adapter.getDocument(A, 1);
  assert.equal(docQueries().length, 3, 'library A must have been evicted');
});

test('an article expires after the 30 minute TTL', async () => {
  const adapter = await loadAdapter();
  await adapter.getDocument(A, 1);
  assert.equal(docQueries().length, 1);

  clock += 30 * 60 * 1000 + 1;
  await adapter.getDocument(A, 1);
  assert.equal(docQueries().length, 2, 'an expired article must be re-read');
});

test('the cache still holds at most 8 articles', async () => {
  const adapter = await loadAdapter();
  assert.equal(adapter.maxArticleCache, 8);
  for (let i = 0; i < 20; i++) adapter.cacheArticle(A.id, i, { htmlContent: `doc ${i}` });
  assert.equal(adapter.articleCache.size, 8, 'the global LRU is bounded');
  assert.ok(adapter.getCachedArticle(A.id, 19), 'the newest entry is kept');
  assert.equal(adapter.getCachedArticle(A.id, 0), null, 'the oldest entries are evicted');
});

test('without a config id the key falls back to the doc id', async () => {
  const adapter = await loadAdapter();
  adapter.cacheArticle(undefined, 7, { htmlContent: 'bare' });
  assert.equal(adapter.getCachedArticle(undefined, 7).htmlContent, 'bare');
  assert.ok(adapter.articleCache.has('7'), 'the fallback key is the bare doc id');
});
