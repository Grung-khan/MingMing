// resource-replay-cap.test.cjs -- behavioral tests for the bounded,
// compacting replay queue wired into the barrel (index.js), plus source
// anchors for that wiring. The queue module is pure, so it loads in Node.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

const QUEUE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'resource-event-queue.js')).href;
const INDEX_SRC = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'index.js'), 'utf8');

async function makeQueue(max) {
  const mod = await import(`${QUEUE_URL}?boot=${Math.random()}`);
  return { mod, queue: new mod.ResourceEventQueue(max) };
}

const deleted = (resourceId, resourceName) => ({ type: 'resourceDeleted', resourceId, data: { resourceName } });

test('enqueue keeps only the latest event per (type, resource) in survivor arrival order', async () => {
  const { queue } = await makeQueue();
  queue.enqueue(deleted('a', 'first a'));
  queue.enqueue(deleted('b', 'b'));
  queue.enqueue(deleted('a', 'latest a'));
  const replayed = queue.replay('resourceDeleted');
  assert.equal(replayed.length, 2);
  assert.equal(replayed[0].resourceId, 'b');
  assert.equal(replayed[1].resourceId, 'a');
  assert.equal(replayed[1].data.resourceName, 'latest a');
});

test('different types for the same resource do not collapse into each other', async () => {
  const { queue } = await makeQueue();
  queue.enqueue(deleted('a', 'gone'));
  queue.enqueue({ type: 'contentUpdated', resourceId: 'a' });
  queue.enqueue({ type: 'contentUpdated', resourceId: 'a', data: { rows: 2 } });
  assert.equal(queue.size, 2);
  assert.equal(queue.replay('contentUpdated').length, 1);
  assert.equal(queue.replay('contentUpdated')[0].data.rows, 2);
  assert.equal(queue.replay('resourceDeleted').length, 1);
});

test('events without a type or resourceId are never queued (replay filter parity)', async () => {
  const { queue } = await makeQueue();
  assert.equal(queue.enqueue({ type: 'resourceDeleted' }), false);
  assert.equal(queue.enqueue({ resourceId: 'a' }), false);
  assert.equal(queue.enqueue(null), false);
  assert.equal(queue.size, 0);
});

test('the queue is hard-capped and evicts the oldest survivors first', async () => {
  const { queue } = await makeQueue(3);
  for (const id of ['a', 'b', 'c', 'd', 'e']) queue.enqueue(deleted(id, id));
  assert.equal(queue.size, 3);
  assert.deepEqual(queue.replay().map((e) => e.resourceId), ['c', 'd', 'e']);
});

test('the default cap bounds a flood of distinct deleted resources', async () => {
  const { mod, queue } = await makeQueue();
  assert.equal(mod.MAX_PENDING_RESOURCE_EVENTS, 128);
  for (let i = 0; i < 200; i++) queue.enqueue(deleted(`r${i}`, `r${i}`));
  assert.equal(queue.size, 128);
  assert.equal(queue.replay()[0].resourceId, 'r72');
});

test('replay does not consume: later listeners still receive the queue', async () => {
  const { queue } = await makeQueue();
  queue.enqueue(deleted('a', 'a'));
  assert.equal(queue.replay('resourceDeleted').length, 1);
  assert.equal(queue.replay('resourceDeleted').length, 1);
  assert.equal(queue.size, 1);
});

test('clearForResource drops every queued type for that resource only', async () => {
  const { queue } = await makeQueue();
  queue.enqueue(deleted('a', 'a'));
  queue.enqueue({ type: 'contentUpdated', resourceId: 'a' });
  queue.enqueue(deleted('b', 'b'));
  queue.clearForResource('a');
  assert.deepEqual(queue.replay().map((e) => e.resourceId), ['b']);
  queue.clear();
  assert.equal(queue.size, 0);
});

test('prunePresent drops queued deletes for resources back in the catalog (re-import)', async () => {
  const { queue } = await makeQueue();
  queue.enqueue(deleted('still-gone', 'x'));
  queue.enqueue(deleted('back-object', 'x'));
  queue.enqueue(deleted('back-string', 'x'));
  queue.enqueue(deleted('back-resourceid', 'x'));
  // Catalog ids are canonical as `id || resourceId` (settings-config pattern).
  queue.prunePresent([{ id: 'back-object' }, 'back-string', { resourceId: 'back-resourceid' }, null, {}]);
  assert.deepEqual(queue.replay().map((e) => e.resourceId), ['still-gone']);
  queue.prunePresent(undefined);
  queue.prunePresent([]);
  assert.equal(queue.size, 1);
});

test('prunePresent ignores non-array payloads without throwing (emit-path safety)', async () => {
  const { queue } = await makeQueue();
  queue.enqueue(deleted('a', 'a'));
  assert.doesNotThrow(() => queue.prunePresent({ id: 'a' }));
  assert.doesNotThrow(() => queue.prunePresent('a'));
  assert.doesNotThrow(() => queue.prunePresent(null));
  assert.equal(queue.size, 1);
});

test('barrel wiring: bounded queue, resourceDeleted-only enqueue, catalogRefreshed prune, replay loop', () => {
  assert.match(INDEX_SRC, /import \{ ResourceEventQueue \} from "\.\/resource-event-queue\.js";/);
  assert.match(INDEX_SRC, /const __pendingEvents = new ResourceEventQueue\(\);/);
  assert.doesNotMatch(INDEX_SRC, /__pendingEvents\.push\(/);
  assert.match(INDEX_SRC, /event\.type === "resourceDeleted"\) \{\s*\n\s*__pendingEvents\.enqueue\(event\);/);
  assert.match(INDEX_SRC, /event\.type === "catalogRefreshed"\) \{\s*\n\s*__pendingEvents\.prunePresent\(event\.data && event\.data\.newResources\);/);
  assert.match(INDEX_SRC, /for \(const event of __pendingEvents\.replay\(type\)\)/);
});
