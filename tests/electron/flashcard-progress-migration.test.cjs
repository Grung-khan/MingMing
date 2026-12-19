// flashcard-progress-migration.test.cjs — the copy -> verify -> delete
// matrix behind the flashcard progress scope migration (SEC-7).
//
// The rule is never lose progress: a source row may only be removed after
// the target row is readable. These tests drive the pure planner with a
// plain map store, so every branch (target absent, target present, write
// lost, no source) is exercised without booting the app.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const LEAF = pathToFileURL(
  path.join(process.cwd(), 'public', 'assets', 'flashcardProgressMigration.js')
).href;

function memoryStore(seed = {}) {
  const map = new Map(Object.entries(seed));
  const ops = [];
  return {
    map,
    ops,
    get(key) {
      return map.has(key) ? map.get(key) : null;
    },
    put(key, value) {
      ops.push(['put', key]);
      map.set(key, value);
    },
    remove(key) {
      ops.push(['remove', key]);
      map.delete(key);
    },
  };
}

test('no source row: nothing is written or removed', async () => {
  const { migrateKey } = await import(LEAF);
  const store = memoryStore();
  assert.equal(migrateKey(store, 'legacy', 'scoped'), 'absent');
  assert.deepEqual(store.ops, []);
});

test('target absent: the row is copied, read back, then the source is removed', async () => {
  const { migrateKey } = await import(LEAF);
  const store = memoryStore({ legacy: '{"card":1}' });
  assert.equal(migrateKey(store, 'legacy', 'scoped'), 'migrated');
  assert.equal(store.get('scoped'), '{"card":1}');
  assert.equal(store.get('legacy'), null);
  assert.deepEqual(store.ops, [['put', 'scoped'], ['remove', 'legacy']], 'put must precede remove');
});

test('target present: the scoped value wins and is left byte-identical', async () => {
  const { migrateKey } = await import(LEAF);
  const store = memoryStore({ legacy: 'old', scoped: 'new' });
  assert.equal(migrateKey(store, 'legacy', 'scoped'), 'target-wins');
  assert.equal(store.get('scoped'), 'new');
  assert.equal(store.get('legacy'), null);
  assert.deepEqual(store.ops, [['remove', 'legacy']], 'the target must not be rewritten');
});

test('a write that cannot be read back keeps the source row', async () => {
  const { migrateKey } = await import(LEAF);
  const store = memoryStore({ legacy: 'precious' });
  store.put = (key) => store.ops.push(['put', key]); // silently drops the value
  assert.equal(migrateKey(store, 'legacy', 'scoped'), 'kept');
  assert.equal(store.get('legacy'), 'precious', 'the only copy must survive');
  assert.equal(store.get('scoped'), null);
  assert.ok(!store.ops.some(([op]) => op === 'remove'), 'nothing may be removed after a failed verify');
});

test('card rows are planned only for suffixes with no scope', async () => {
  const { planCardRowMigrations } = await import(LEAF);
  const plans = planCardRowMigrations(
    {
      'bank-a_card-1': '{"box":1}',
      'anonymous_bank-a_card-2': '{"box":2}',
      '11111111-2222-3333-4444-555555555555_bank-a_card-3': '{"box":3}',
    },
    'anonymous',
    'flashcard_progress_card',
    ['another-user']
  );
  assert.deepEqual(plans, [
    {
      fromKey: 'flashcard_progress_card_bank-a_card-1',
      toKey: 'flashcard_progress_card_anonymous_bank-a_card-1',
      value: '{"box":1}',
    },
  ]);
});

test('a known user scope is never re-scoped into anonymous', async () => {
  const { planCardRowMigrations } = await import(LEAF);
  const plans = planCardRowMigrations(
    { 'another-user_bank-a_card-1': '{"box":1}' },
    'anonymous',
    'flashcard_progress_card',
    ['another-user']
  );
  assert.deepEqual(plans, []);
});
