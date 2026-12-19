// test-harness.test.cjs - smoke test for the shared Node harness.
//
// The harness is:
//   fixtures/module-hook.mjs  generic resolve hook, driven by MM_TEST_STUBS
//   fixtures/index-stub.mjs   the browser-only bits of the app barrel
//   fixtures/dom-stub.cjs     a tiny DOM for reader/highlight code
//
// This test proves the pieces work together without touching a production
// file: a throwaway consumer imports "./index.js", the hook serves the stub,
// and the DOM stub walks and extracts a range.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const FIXTURES = path.join(__dirname, 'fixtures');

function makeLocalStorage(seed = {}) {
  const map = new Map(Object.entries(seed));
  return {
    get length() {
      return map.size;
    },
    key: (i) => [...map.keys()][i] ?? null,
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
}

const workdir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-test-harness-'));
const consumerPath = path.join(workdir, 'consumer.mjs');
fs.writeFileSync(
  consumerPath,
  [
    'import { getUserId, safeLocalStorage } from "./index.js";',
    'export { getUserId, safeLocalStorage };',
    '',
  ].join('\n')
);

process.env.MM_TEST_STUBS = JSON.stringify({ './index.js': 'index-stub.mjs' });
register(pathToFileURL(path.join(FIXTURES, 'module-hook.mjs')));

test.after(() => {
  fs.rmSync(workdir, { recursive: true, force: true });
});

test('the module hook serves a declared stub to a consumer', async () => {
  globalThis.localStorage = makeLocalStorage({ MM_user_id: 'user-1', answer: 'B' });
  const { getUserId, safeLocalStorage } = await import(pathToFileURL(consumerPath).href);

  assert.equal(getUserId(), 'user-1');
  assert.equal(safeLocalStorage.getItem('answer'), 'B');
  assert.equal(safeLocalStorage.getItem('missing', 'fallback'), 'fallback');
  assert.deepEqual(safeLocalStorage.entriesWithPrefix(''), { MM_user_id: 'user-1', answer: 'B' });
});

test('the DOM stub walks text nodes, matches closest(), and extracts a range', () => {
  const { document, Node, NodeFilter } = require(path.join(FIXTURES, 'dom-stub.cjs'));

  const root = document.createElement('div');
  const paragraph = document.createElement('p');
  paragraph.setAttribute('class', 'note');
  const leading = document.createTextNode('hello ');
  const emphasis = document.createElement('em');
  emphasis.appendChild(document.createTextNode('world'));
  paragraph.appendChild(leading);
  paragraph.appendChild(emphasis);
  root.appendChild(paragraph);

  assert.equal(Node.ELEMENT_NODE, 1);
  assert.equal(Node.TEXT_NODE, 3);
  assert.equal(leading.parentElement.closest('.note'), paragraph);
  assert.equal(emphasis.closest('div'), root);

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const seen = [];
  let node;
  while ((node = walker.nextNode())) seen.push(node.data);
  assert.deepEqual(seen, ['hello ', 'world']);

  const range = document.createRange();
  range.setStart(leading, 0);
  range.setEnd(emphasis.firstChild, 'world'.length);
  const extracted = range.extractContents();

  assert.equal(extracted.textContent, 'hello world');
  assert.equal(root.textContent, '');
});
