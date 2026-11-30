// linked-question-sets.test.cjs — a shared-context set is ONE unit.
//
// UWorld-family banks (and MCC) export a shared vignette as rows that carry the
// same `parentQId`:
//   * the first item repeats the vignette (and, for `questionType` 6, the
//     "items must be answered in sequential order" banner),
//   * every following item is only "Item N of M" + its stem, with NO vignette.
//
// Two invariants follow, and both are load-bearing:
//   1. If ANY member of a set is picked for a session, EVERY member comes
//      along — a status / marked / difficulty filter that drops member 2 must
//      not produce a vignette-less orphan. Set integrity beats filtering.
//   2. The members keep their marker order ("Item 2 of 2" after "Item 1 of
//      2"). The id order is NOT the item order: three sets in the live
//      uworld-step2-2025 bank are numbered in reverse of their ids, and one
//      set's parent id has no row in `Questions` at all.
//
// The first half of this file exercises the pure helpers; the second half runs
// the real JS fallback reader against the installed bank.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const LOCAL_ROOT = path.join(process.env.HOME || '', '.local/share/MingMing/local-databases');
const BANK = path.join(LOCAL_ROOT, 'uworld-step2-2025', 'uworldSTEP2-2025.db');
const installed = fs.existsSync(BANK);

async function helpers() {
  const url = pathToFileURL(path.join(ASSETS, 'question-sets.js')).href;
  return import(`${url}?t=${Math.random()}`);
}

// A miniature bank: two linked sets and three standalones.
//
//   set 700: 701 (item 1), 702 (item 2) — ids ascending, marker ascending
//   set 800: 806 (item 1), 805 (item 2) — marker order REVERSES the id order
function rows() {
  return [
    { id: '100', parentQId: 0, questionType: 0, itemIndex: 0 },
    { id: '701', parentQId: 700, questionType: 6, itemIndex: 1 },
    { id: '702', parentQId: 700, questionType: 6, itemIndex: 2 },
    { id: '200', parentQId: 0, questionType: 1, itemIndex: 0 },
    { id: '806', parentQId: 800, questionType: 3, itemIndex: 1 },
    { id: '805', parentQId: 800, questionType: 3, itemIndex: 2 },
    { id: '300', parentQId: 0, questionType: 0, itemIndex: 0 },
  ];
}

test('the item marker is read from both bank flavours', async () => {
  const { parseQuestionItemIndex } = await helpers();

  assert.equal(parseQuestionItemIndex('<p><strong>Item 2 of 2</strong></p>'), 2);
  assert.equal(parseQuestionItemIndex('<h4>Question 3 of 3</h4>'), 3);
  assert.equal(parseQuestionItemIndex('ITEM 1 OF 4'), 1);
  // A bank with no marker (AMBOSS / NBME / PassMedicine) must read 0 so the
  // caller falls back to id order.
  assert.equal(parseQuestionItemIndex('<p>no marker</p>'), 0);
  assert.equal(parseQuestionItemIndex('Item 2'), 0);
  assert.equal(parseQuestionItemIndex(null), 0);
  assert.equal(parseQuestionItemIndex(undefined), 0);
});

test('groups are keyed on parentQId and ordered by the marker, not the id', async () => {
  const { buildLinkedSetIndex } = await helpers();
  const index = buildLinkedSetIndex(rows());

  assert.deepEqual([...index.groups.keys()].sort(), [700, 800]);
  // id order would be 805 then 806 — the markers say otherwise.
  assert.deepEqual(index.groups.get(800), ['806', '805']);
  assert.deepEqual(index.groups.get(700), ['701', '702']);
  assert.equal(index.groupOf.get('701'), 700);
  assert.equal(index.groupOf.get('100'), undefined, 'a standalone has no group');
  // Every member, in item order, across every set.
  assert.deepEqual(index.ordered, ['701', '702', '806', '805']);
  assert.equal(index.meta.get('702').questionType, 6);
});

test('a parentQId with no siblings is a standalone, not a set', async () => {
  const { buildLinkedSetIndex } = await helpers();
  // MCC exports single-question cases with parentQId = the row's own id.
  const index = buildLinkedSetIndex([
    { id: '11', parentQId: 11, questionType: 0, itemIndex: 0 },
    { id: '12', parentQId: 0, questionType: 0, itemIndex: 0 },
  ]);
  assert.equal(index.groups.size, 0);
  assert.equal(index.groupOf.size, 0);
  assert.equal(index.ordered.length, 0);
});

test('a filtered-out member is pulled back in, whole set, at first appearance', async () => {
  const { buildLinkedSetIndex, expandQuestionIdUnits } = await helpers();
  const index = buildLinkedSetIndex(rows());

  // A status filter kept item 2 of set 700 and item 1 of set 800 only.
  const units = expandQuestionIdUnits(['100', '702', '806', '300'], index);
  assert.deepEqual(units, [
    ['100'],
    ['701', '702'], // 701 was filtered out — it still comes along
    ['806', '805'],
    ['300'],
  ]);
});

test('a set is emitted once even when several members are in the pool', async () => {
  const { buildLinkedSetIndex, expandQuestionIdUnits } = await helpers();
  const index = buildLinkedSetIndex(rows());

  const units = expandQuestionIdUnits(['702', '701', '806'], index);
  assert.deepEqual(units, [
    ['701', '702'],
    ['806', '805'],
  ]);
});

test('the expanded pool reports both counts for the setup screen', async () => {
  const { buildLinkedSetIndex, expandSessionPool } = await helpers();
  const index = buildLinkedSetIndex(rows());

  const pool = expandSessionPool(['100', '702'], index);
  assert.equal(pool.matchedCount, 2, 'what the filters matched');
  assert.equal(pool.expandedCount, 3, 'what the session will actually hold');
  assert.deepEqual(pool.expandedIds, ['100', '701', '702']);
});

test('session ordering is deterministic — chaos happens at build time only', async () => {
  const { orderLinkedQuestionSets } = await helpers();
  const list = [
    { id: '701', parentQId: 700, item: 1 },
    { id: '100', parentQId: 0, item: 0 },
    { id: '702', parentQId: 700, item: 2 },
    { id: '200', parentQId: 0, item: 0 },
  ];
  const keyOf = (q) => q.parentQId;
  const indexOf = (q) => q.item;

  const first = orderLinkedQuestionSets(list, keyOf, indexOf).map((q) => q.id);
  const second = orderLinkedQuestionSets(list, keyOf, indexOf).map((q) => q.id);
  assert.deepEqual(first, second, 'loading twice must not shuffle');
  // The set is pulled together at the position of its first member and its
  // members follow item order; standalones keep their incoming order.
  assert.deepEqual(first, ['701', '702', '100', '200']);
});

test('a set given in reverse member order is reordered on load', async () => {
  const { orderLinkedQuestionSets } = await helpers();
  const list = [
    { id: '702', parentQId: 700, item: 2 },
    { id: '701', parentQId: 700, item: 1 },
  ];
  const out = orderLinkedQuestionSets(list, (q) => q.parentQId, (q) => q.item);
  assert.deepEqual(out.map((q) => q.id), ['701', '702']);
});

test('a batch boundary never cuts a set in half', async () => {
  const { extendSlicePastSet } = await helpers();
  const list = ['701', '702', '703', '100'];
  const keyOf = (id) => (id === '100' ? 0 : 700);

  assert.equal(extendSlicePastSet(list, 1, keyOf), 3, 'cut inside the set grows to its end');
  assert.equal(extendSlicePastSet(list, 3, keyOf), 3, 'a cut on the boundary is untouched');
  assert.equal(extendSlicePastSet(list, 4, keyOf), 4);
  assert.equal(extendSlicePastSet(list, 9, keyOf), 4, 'past the end clamps to the end');
});

test('a block runs over rather than splitting a set', async () => {
  const { partitionBlocksBySets } = await helpers();
  const list = ['701', '702', '703', '100', '200'];
  const keyOf = (id) => (id === '100' ? 0 : 700);

  const blocks = partitionBlocksBySets(list, [2, 2, 2], keyOf);
  // The first block would end between 702 and 703; it runs to 3 instead, so
  // block sizes become 3/2 rather than 2/2/1.
  assert.deepEqual(blocks, [
    [0, 3],
    [3, 5],
  ]);
  assert.equal(
    blocks.reduce((n, [s, e]) => n + (e - s), 0),
    list.length,
    'every question lands in exactly one block'
  );
});

test('the real bank exposes its sets through the JS fallback reader', async (t) => {
  if (!installed) return t.skip('uworld-step2-2025 is not installed');
  const adapter = await loadAdapter();
  const config = {
    id: 'local:uworld-step2-2025',
    path: 'local:uworld-step2-2025',
    platform: 'uworld',
    type: 'qbank',
    name: 'uworld-step2-2025',
  };

  const setRows = await adapter.getQuestionSetsFallback(config);
  assert.ok(setRows.length > 0, 'the fallback must read the bank');

  const { buildLinkedSetIndex, expandSessionPool } = await helpers();
  const index = buildLinkedSetIndex(setRows);

  // 46 shared-context sets holding 92 items — verified with a raw
  // GROUP BY parentQId HAVING COUNT(*) >= 2.
  assert.equal(index.groups.size, 46);
  assert.equal(index.ordered.length, 92);

  // Every member of every set is in `groupOf`: a filter that keeps one member
  // still yields the whole set.
  const firstOfEachSet = [...index.groups.values()].map((members) => members[0]);
  const pool = expandSessionPool(firstOfEachSet, index);
  assert.equal(pool.matchedCount, 46);
  assert.equal(pool.expandedCount, 92, 'one member in the pool brings the whole set');

  // The marker, not the id, decides the order: at least one set is reversed.
  const reversed = [...index.groups.values()].filter((members) => {
    const byId = [...members].sort((a, b) => Number(a) - Number(b));
    return members.join(',') !== byId.join(',');
  });
  assert.ok(reversed.length > 0, 'id order is not the item order in this bank');

  // One set is a journal abstract pair with no marker at all; it still groups.
  const unmarked = [...index.groups.values()].filter(
    (members) => !members.some((id) => (index.meta.get(id)?.itemIndex || 0) > 0)
  );
  assert.equal(unmarked.length, 1);
  assert.deepEqual(unmarked[0], ['7711', '7712'], 'id order is the fallback');

  // The locked/sequential variant is carried through, not acted on.
  const locked = setRows.filter((row) => row.questionType === 6).length;
  assert.equal(locked, 60);
});

async function loadAdapter() {
  const db = new DatabaseSync(BANK, { readOnly: true });
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          if (cmd !== 'db_query') throw new Error(`unexpected command ${cmd}`);
          const stmt = db.prepare(args.req.sql);
          const params = args.req.params || [];
          const out = params.length ? stmt.all(...params) : stmt.all();
          return out.map((row) => {
            const o = {};
            for (const [k, v] of Object.entries(row)) o[k] = v;
            return o;
          });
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
