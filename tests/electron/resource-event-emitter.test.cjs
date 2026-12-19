// resource-event-emitter.test.cjs -- the emitter is a plain listener Map, so
// its contract is exercised directly in Node: payloads, unsubscribe, a
// throwing listener, double off, removeAll and counts.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const MODULE_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'resource-event-emitter.js')).href;

async function makeEmitter() {
  const { ResourceEventEmitter } = await import(`${MODULE_URL}?boot=${Math.random()}`);
  return new ResourceEventEmitter();
}

test('emit passes the event payload to every listener', async () => {
  const emitter = await makeEmitter();
  const seen = [];
  emitter.on('contentUpdated', (event) => seen.push(event));
  emitter.on('contentUpdated', (event) => seen.push(event));
  const event = { type: 'contentUpdated', resourceId: 'bank-1', data: { rows: 2 } };
  emitter.emit(event);
  assert.equal(seen.length, 2);
  assert.equal(seen[0], event);
});

test('the unsubscribe returned by on stops delivery', async () => {
  const emitter = await makeEmitter();
  let calls = 0;
  const off = emitter.on('x', () => calls++);
  emitter.emit({ type: 'x' });
  off();
  emitter.emit({ type: 'x' });
  assert.equal(calls, 1);
  assert.equal(emitter.getListenerCount('x'), 0);
});

test('a throwing listener does not stop the others', async () => {
  const emitter = await makeEmitter();
  const seen = [];
  emitter.on('x', () => {
    throw new Error('boom');
  });
  emitter.on('x', () => seen.push('second'));
  assert.doesNotThrow(() => emitter.emit({ type: 'x' }));
  assert.deepEqual(seen, ['second']);
});

test('off twice is harmless and drops the empty Set', async () => {
  const emitter = await makeEmitter();
  const fn = () => {};
  emitter.on('x', fn);
  emitter.off('x', fn);
  emitter.off('x', fn);
  assert.equal(emitter.getListenerCount('x'), 0);
  assert.equal(emitter.listeners.has('x'), false);
});

test('removeAllListeners clears one type or everything', async () => {
  const emitter = await makeEmitter();
  emitter.on('a', () => {});
  emitter.on('a', () => {});
  emitter.on('b', () => {});
  emitter.removeAllListeners('a');
  assert.equal(emitter.getListenerCount('a'), 0);
  assert.equal(emitter.getListenerCount('b'), 1);
  emitter.removeAllListeners();
  assert.equal(emitter.getListenerCount('b'), 0);
});

test('the singleton is shared through getInstance', async () => {
  const { ResourceEventEmitter } = await import(`${MODULE_URL}?boot=${Math.random()}`);
  assert.equal(ResourceEventEmitter.getInstance(), ResourceEventEmitter.getInstance());
});
