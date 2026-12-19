// resource-catalog-merge.test.cjs — behavioural tests for
// unified-resource-manager.js reconcileCatalogSources.
//
// The rule under test (AUDIT_2026-12-19 SEC-5): only a fully resolved live scan
// may prune persisted catalog entries. A failed scan must look like "unknown",
// never like "the user deleted every resource".

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const normId = v =>
  String(v || '')
    .toLowerCase()
    .trim()
    .replace(/\.(zip|db|sqlite|sqlite3|bin)$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function makeLocalStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key(i) {
      return [...map.keys()][i] ?? null;
    },
    getItem(k) {
      return map.has(k) ? map.get(k) : null;
    },
    setItem(k, v) {
      map.set(k, String(v));
    },
    removeItem(k) {
      map.delete(k);
    },
  };
}

async function loadUrm() {
  globalThis.window = globalThis;
  globalThis.addEventListener = () => {};
  globalThis.dispatchEvent = () => {};
  globalThis.localStorage = makeLocalStorage();
  globalThis.document = {
    body: {},
    addEventListener() {},
    getElementById() {
      return null;
    },
    createElement() {
      return { style: {}, setAttribute() {}, appendChild() {}, addEventListener() {}, remove() {} };
    },
  };
  const url = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'unified-resource-manager.js')).href;
  return import(url);
}

const imported = (id, extra = {}) => ({ id, resourceId: id, __source: 'imported', ...extra });
const live = (id, extra = {}) => ({ id, resourceId: id, __source: 'tauri-desktop-local-databases', ...extra });

test('resolved scan with zero live resources prunes stale imported entries', async () => {
  const { reconcileCatalogSources } = await loadUrm();
  const result = reconcileCatalogSources([imported('gone-bank')], {
    liveScanIds: new Set(),
    liveScanOk: true,
    normId,
  });
  assert.deepEqual(result.resources, []);
  assert.deepEqual(result.survivingImported, []);
  assert.equal(result.pruned.length, 1);
  assert.equal(result.pruned[0].id, 'gone-bank');
});

test('failed scan preserves imported entries and prunes nothing', async () => {
  const { reconcileCatalogSources } = await loadUrm();
  const result = reconcileCatalogSources([imported('kept-bank'), imported('also-kept')], {
    liveScanIds: new Set(),
    liveScanOk: false,
    normId,
  });
  assert.deepEqual(result.resources.map(r => r.id).sort(), ['also-kept', 'kept-bank']);
  assert.equal(result.survivingImported.length, 2);
  assert.deepEqual(result.pruned, []);
});

test('resolved scan filters the merged set against live ids', async () => {
  const { reconcileCatalogSources } = await loadUrm();
  const result = reconcileCatalogSources([live('live-bank'), imported('stale-bank')], {
    liveScanIds: new Set(['live-bank']),
    liveScanOk: true,
    normId,
  });
  assert.deepEqual(result.resources.map(r => r.id), ['live-bank']);
  assert.deepEqual(result.survivingImported, []);
  assert.deepEqual(result.pruned.map(r => r.id), ['stale-bank']);
});

test('one of two live sources failed -> nothing is pruned', async () => {
  const { reconcileCatalogSources } = await loadUrm();
  // attempted = 2, resolved = 1 -> liveScanOk is false at the call site.
  const result = reconcileCatalogSources([live('one'), imported('kept')], {
    liveScanIds: new Set(['one']),
    liveScanOk: false,
    normId,
  });
  assert.deepEqual(result.resources.map(r => r.id).sort(), ['kept', 'one']);
  assert.equal(result.survivingImported.length, 1);
  assert.deepEqual(result.pruned, []);
});

test('a live entry wins over an imported copy of the same id', async () => {
  const { reconcileCatalogSources } = await loadUrm();
  const result = reconcileCatalogSources(
    [live('same', { localFile: 'live.db' }), imported('same', { localFile: 'imported.db' })],
    { liveScanIds: new Set(['same']), liveScanOk: true, normId }
  );
  assert.equal(result.resources.length, 1);
  assert.equal(result.resources[0].localFile, 'live.db');
  assert.equal(result.resources[0].__source, 'tauri-desktop-local-databases');
});
