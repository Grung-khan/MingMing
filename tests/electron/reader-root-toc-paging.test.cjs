// reader-root-toc-paging.test.cjs — root TOC must page completely (no fixed
// truncation) and the legacy AccessMedicine adapter must expose the paged/search
// contract without the old LIMIT-50 cap / corrupt label.
//
// (1) A synthetic library with 300 category rows + 5000 article rows at the root
//     is paged by keyset cursor (id > ?) until exhausted. Every row is returned,
//     no page overlaps, and no query uses OFFSET / a full-tree scan.
// (2) AccessMedicineAdapter.getTOCPage pages the flat document table by keyset
//     cursor (no LIMIT 50 truncation), getTOC returns the first page via getTOCPage,
//     searchTOC finds entries by name, and the corrupt merged label is gone.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

function installTauriStub(handler) {
  const calls = [];
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          calls.push([cmd, args]);
          return handler(cmd, args, calls);
        },
      },
    },
  };
  globalThis.location = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible', body: null, getElementById: () => null, querySelectorAll: () => [] };
  return calls;
}

function tocConfig(id = 'local:biglib') {
  return {
    id,
    path: id,
    platform: 'uptodate',
    type: 'library',
    name: 'Big Library',
    schema: {
      tables: { toc: 'TOC', docs: 'Docs', search: 'Search' },
      columns: {
        toc: { id: 'id', name: 'name', docId: 'docId', parentId: 'parentId', leaf: 'leaf' },
        docs: { id: 'id', title: 'title', content: 'doc', path: 'path' },
      },
    },
  };
}

function buildRootRows() {
  const categories = [];
  for (let i = 1; i <= 300; i++) {
    categories.push({ id: i, name: `Category ${i}`, docId: null, parentId: 0, leaf: 1 });
  }
  const articles = [];
  for (let i = 1; i <= 5000; i++) {
    const id = 1000 + i; // after categories
    articles.push({ id, name: `Article ${i}`, docId: id, parentId: 0, leaf: 1 });
  }
  return { categories, articles };
}

async function loadSessionServices() {
  const url = pathToFileURL(path.join(ASSETS, 'session-services.js')).href;
  return await import(`${url}?t=${Math.random()}`);
}

test('generic root TOC pages 300 categories + 5000 articles completely by keyset cursor (no truncation, no OFFSET)', async () => {
  const { categories, articles } = buildRootRows();
  const calls = installTauriStub((cmd, args) => {
    if (cmd !== 'db_query') return null;
    const sql = String(args.req?.sql || '');
    const params = args.req?.params || [];
    // PRAGMA / table_info / index probes: answer minimally.
    if (/PRAGMA table_info/i.test(sql)) {
      return [
        { cid: 0, name: 'id', type: 'INTEGER' },
        { cid: 1, name: 'name', type: 'TEXT' },
        { cid: 2, name: 'docId', type: 'INTEGER' },
        { cid: 3, name: 'parentId', type: 'INTEGER' },
        { cid: 4, name: 'leaf', type: 'INTEGER' },
      ];
    }
    if (/sqlite_master/i.test(sql)) return [];
    // Root categories (no document): returned in full.
    if (/FROM TOC/i.test(sql) && /parentId\s*=\s*0/i.test(sql) && /\(\s*docId\s+IS\s+NULL\s+OR\s+docId\s*=\s*0\s*\)/i.test(sql) && !/docId\s*>\s*\?/i.test(sql) && !/docId\s+IS\s+NOT\s+NULL/i.test(sql)) {
      // categories query (no cursor param in the SQL we emit for categories)
      return categories.map((r) => ({ id: r.id, name: r.name, docId: r.docId, parentId: r.parentId, leaf: r.leaf }));
    }
    // Root articles: keyset cursor page.
    if (/FROM TOC/i.test(sql) && /parentId\s*=\s*0/i.test(sql) && /docId\s+IS\s+NOT\s+NULL/i.test(sql) && /id\s*>\s*\?/i.test(sql)) {
      const cursor = Number(params[0] || 0);
      // extract LIMIT
      const m = sql.match(/LIMIT\s+(\d+)/i);
      const limit = m ? Number(m[1]) : 200;
      const page = articles.filter((r) => r.id > cursor).slice(0, limit);
      return page.map((r) => ({ id: r.id, name: r.name, docId: r.docId, parentId: r.parentId, leaf: r.leaf }));
    }
    // Any children query would indicate an eager full-tree scan — return empty but record.
    if (/FROM TOC/i.test(sql) && /parentId\s*=\s*\?/i.test(sql)) {
      return [];
    }
    return [];
  });

  const mod = await loadSessionServices();
  const adapter = new mod.ArticleDatabaseAdapter();
  const cfg = tocConfig();

  const seen = new Map();
  let cursor = null;
  let pageCount = 0;
  let firstPage = null;
  // Page until exhausted.
  for (;;) {
    const page = await adapter.getTOCPage(cfg, cursor);
    if (!firstPage) firstPage = page;
    pageCount++;
    assert.ok(Array.isArray(page.nodes), 'nodes must be an array');
    for (const n of page.nodes) {
      assert.ok(!seen.has(n.id), `duplicate node id ${n.id} (pages overlapped)`);
      seen.set(n.id, n);
    }
    if (page.nextCursor == null) break;
    assert.equal(typeof page.nextCursor === 'number' || typeof page.nextCursor === 'string', true, 'cursor must be scalar');
    cursor = page.nextCursor;
    assert.ok(pageCount < 100, 'paging must terminate');
  }

  // All 300 categories + 5000 articles present.
  assert.equal(seen.size, 300 + 5000, 'every root row must be returned (nothing truncated)');
  for (let i = 1; i <= 300; i++) {
    const n = seen.get(i);
    assert.ok(n, `category ${i} missing`);
    assert.equal(n.docId, null, `category ${i} must have no docId`);
  }
  for (let i = 1; i <= 5000; i++) {
    const id = 1000 + i;
    const n = seen.get(id);
    assert.ok(n, `article ${id} missing`);
    assert.equal(String(n.docId), String(id));
  }

  // First page must contain all categories (they are always returned in full).
  const firstCats = firstPage.nodes.filter((n) => n.docId === null);
  assert.equal(firstCats.length, 300, 'first page must include every category');

  // No OFFSET-based paging.
  const offsetQueries = calls.filter(([cmd, args]) => cmd === 'db_query' && /OFFSET/i.test(String(args.req?.sql || '')));
  assert.equal(offsetQueries.length, 0, 'root paging must not use OFFSET');

  // No eager full-tree scan: no children queries at all (we never expanded a node).
  const childQueries = calls.filter(([cmd, args]) => cmd === 'db_query' && /parentId\s*=\s*\?/i.test(String(args.req?.sql || '')));
  assert.equal(childQueries.length, 0, 'must not eagerly scan children of the root');

  // Keyset cursor used for article pages.
  const keysetQueries = calls.filter(([cmd, args]) => cmd === 'db_query' && /id\s*>\s*\?/i.test(String(args.req?.sql || '')));
  assert.ok(keysetQueries.length >= 1, 'article pages must use keyset cursor (id > ?)');
});

test('legacy AccessMedicineAdapter pages TOC by keyset cursor (no fixed LIMIT 50 truncation) and exposes search', async () => {
  // 120 flat docs — old code returned only 50.
  const docs = [];
  for (let i = 1; i <= 120; i++) docs.push({ id: i, title: `Chapter ${i}: Topic ${i}` });
  const calls = installTauriStub((cmd, args) => {
    if (cmd !== 'db_query') return null;
    const sql = String(args.req?.sql || '');
    const params = args.req?.params || [];
    // Keyset page over document table.
    if (/FROM document/i.test(sql) && /id\s*>\s*\?/i.test(sql) && /ORDER BY/i.test(sql)) {
      const cursor = Number(params[0] || 0);
      const m = sql.match(/LIMIT\s+(\d+)/i);
      const limit = m ? Number(m[1]) : 200;
      const page = docs.filter((r) => r.id > cursor).slice(0, limit);
      return page.map((r) => ({ id: r.id, title: r.title }));
    }
    // searchTOC LIKE
    if (/FROM document/i.test(sql) && /LIKE\s*\?/i.test(sql)) {
      const needle = String(params[0] || '').replace(/%/g, '').toLowerCase();
      const m = sql.match(/LIMIT\s+(\d+)/i);
      const limit = m ? Number(m[1]) : 200;
      const hits = docs.filter((r) => r.title.toLowerCase().includes(needle)).slice(0, limit);
      return hits.map((r) => ({ id: r.id, title: r.title }));
    }
    // count
    if (/COUNT\(\*\)/i.test(sql)) return [{ count: docs.length }];
    return [];
  });

  const mod = await loadSessionServices();
  const Adapter = mod.AccessMedicineAdapter;
  assert.equal(typeof Adapter, 'function', 'AccessMedicineAdapter must be exported');
  const adapter = new Adapter();
  const cfg = {
    id: 'accessmed',
    path: 'local:accessmed',
    platform: 'accessmedicine',
    type: 'library',
    name: 'AccessMedicine',
    schema: { tables: { docs: 'document' }, columns: { docs: { id: 'id', title: 'title' } } },
  };

  // getTOCPage must page by keyset cursor and return all 120 (not 50).
  const seen = new Map();
  let cursor = null;
  let pages = 0;
  for (;;) {
    const page = await adapter.getTOCPage(cfg, cursor, 40);
    pages++;
    assert.ok(Array.isArray(page.nodes), 'nodes array');
    for (const n of page.nodes) {
      assert.ok(!seen.has(String(n.id)), `duplicate id ${n.id}`);
      seen.set(String(n.id), n);
    }
    if (page.nextCursor == null) break;
    cursor = page.nextCursor;
    assert.ok(pages < 20, 'must terminate');
  }
  assert.equal(seen.size, 120, 'all 120 docs must be returned (no 50-row truncation)');
  assert.ok(pages >= 3, '120 docs with page size 40 requires multiple pages');

  // No OFFSET paging.
  const offsetQueries = calls.filter(([cmd, args]) => cmd === 'db_query' && /OFFSET/i.test(String(args.req?.sql || '')));
  assert.equal(offsetQueries.length, 0, 'must not use OFFSET');

  // getTOC returns nodes (first page) via the paged contract.
  const first = await adapter.getTOC(cfg);
  assert.ok(Array.isArray(first));
  assert.equal(first.length, 40);
  assert.equal(String(first[0].id), '1');

  // searchTOC finds matching entries.
  const hits = await adapter.searchTOC(cfg, 'Topic 12');
  assert.ok(hits.length >= 1, 'searchTOC must find matching entries');
  assert.ok(hits.some((h) => String(h.name).includes('Topic 12')));
  assert.ok(hits.every((h) => h.docId != null), 'search hits must carry docId');

  // The corrupt merged label is gone from the hardcoded parts.
  const parts = await adapter.getHarrisonsParts(cfg);
  assert.ok(Array.isArray(parts) && parts.length >= 9);
  const part4 = parts.find((p) => p.id === 4);
  assert.ok(part4, 'part 4 exists');
  assert.equal(part4.name, 'Part 4: Oncology and Hematology');
  assert.ok(!/decodeHtmlEntities/i.test(part4.name), 'corrupt merged identifier/label must not appear');
});
