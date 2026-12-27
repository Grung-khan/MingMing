// amboss-set-slice.test.cjs — Amboss client-side status filter must not cut a
// linked question set at a page boundary.
//
// Same invariant as the UWorld/MingMing loaders: when the status/marked filter
// slices the over-fetched pool client-side, the slice end must extend past any
// linked set it would split. A shared-context set is one unit (item 1 carries
// the vignette; later items are stem-only), so a mid-set cut produces a
// vignette-less orphan.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const QBANK = path.join(process.cwd(), 'public', 'assets', 'qbank.js');
const ASSETS = path.join(process.cwd(), 'public', 'assets');

async function helpers() {
  const url = pathToFileURL(path.join(ASSETS, 'question-sets.js')).href;
  return import(`${url}?t=${Math.random()}`);
}

test('a page boundary that lands mid-set extends to the set end (the scenario the Amboss slice must handle)', async () => {
  const { extendSlicePastSet } = await helpers();
  // Pool order: standalone, then a 2-item linked set, then standalone.
  // A page of size 2 would end at index 2 (between the two set members) and
  // would drop member 2's partner — the exact mid-set cut.
  const pool = [
    { id: '10', metadata: { parentQId: 0 } },
    { id: '701', metadata: { parentQId: 700 } }, // item 1 of 2 (carries vignette)
    { id: '702', metadata: { parentQId: 700 } }, // item 2 of 2 (stem only)
    { id: '20', metadata: { parentQId: 0 } },
  ];
  const keyOf = (q) => Number(q?.metadata?.parentQId) || 0;

  // Raw slice would cut the set: [10, 701] — orphan 702 loses its vignette.
  const raw = pool.slice(0, 2);
  assert.deepEqual(raw.map((q) => q.id), ['10', '701']);

  // Extended slice keeps the set whole: [10, 701, 702].
  const end = extendSlicePastSet(pool, 2, keyOf);
  assert.equal(end, 3, 'boundary grows past the straddling set member');
  const safe = pool.slice(0, end);
  assert.deepEqual(safe.map((q) => q.id), ['10', '701', '702']);

  // A boundary that already falls between units does not grow.
  assert.equal(extendSlicePastSet(pool, 1, keyOf), 1);
  assert.equal(extendSlicePastSet(pool, 3, keyOf), 3);
  assert.equal(extendSlicePastSet(pool, 4, keyOf), 4);
});

test('Amboss client-side status-filter slice extends past a linked set (same semantics as UWorld/MingMing)', () => {
  const src = fs.readFileSync(QBANK, 'utf8');

  // The two reference branches (UWorld/MingMing) — keep the contract visible.
  const uworld = /v\.slice\(t,\s*extendSlicePastSet\(v,\s*t\s*\+\s*u,\s*qbankSetKey\)\)/;
  const mingming = /w\.slice\(t,\s*extendSlicePastSet\(w,\s*t\s*\+\s*u,\s*qbankSetKey\)\)/;
  assert.match(src, uworld, 'UWorld reference branch must keep set-aware slicing');
  assert.match(src, mingming, 'MingMing reference branch must keep set-aware slicing');

  // Amboss branch uses the same helper/shape (minified names differ: h/e/o).
  const amboss = /h\.slice\(e,\s*extendSlicePastSet\(h,\s*e\s*\+\s*o,\s*qbankSetKey\)\)/;
  assert.match(src, amboss, 'Amboss status-filter slice must extend past a linked set');

  // The old raw mid-set cut must not remain.
  assert.doesNotMatch(src, /h\s*=\s*h\.slice\(e,\s*e\s*\+\s*o\)/, 'Amboss must not use a raw slice that can cut a linked set');
});
