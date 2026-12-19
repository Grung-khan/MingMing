// highlight-anchor-roundtrip.test.cjs -- behavioural tests for the anchor
// module against the shared DOM stub.
//
// highlight-anchor.js is a plain ES module that reads `document`, `Node` and
// `NodeFilter` from the global scope at call time, so the stub can be installed
// before importing it. These tests pin the invariants the old source-grep test
// could only restate: a stored anchor resolves back to the same offsets, a
// repeated phrase is disambiguated by its prefix/suffix, wrapping never nests
// inside an existing mark, and offsets stay absolute with marks in the tree.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createDocument, Node, NodeFilter } = require('./fixtures/dom-stub.cjs');

const ANCHOR_URL = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'highlight-anchor.js')).href;
const doc = createDocument();
globalThis.document = doc;
globalThis.Node = Node;
globalThis.NodeFilter = NodeFilter;

let anchorModule;
async function anchor() {
  if (!anchorModule) anchorModule = await import(ANCHOR_URL);
  return anchorModule;
}

function element(tag, attrs = {}) {
  const node = doc.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  return node;
}

function text(value) {
  return doc.createTextNode(value);
}

function mark(value, attrs = {}) {
  const node = element('mark', { 'data-highlight': 'true', ...attrs });
  node.appendChild(text(value));
  return node;
}

function root(...children) {
  const node = element('div');
  for (const child of children) node.appendChild(typeof child === 'string' ? text(child) : child);
  return node;
}

function range(startNode, startOffset, endNode, endOffset) {
  const r = doc.createRange();
  r.setStart(startNode, startOffset);
  r.setEnd(endNode, endOffset);
  return r;
}

function createMark(color) {
  return element('mark', { 'data-highlight': 'true', 'data-color': color });
}

function marksIn(node) {
  return node.querySelectorAll('mark[data-highlight="true"]');
}

test('anchorForRange -> resolveHighlightAnchor round-trips a repeated phrase split across text nodes and an existing mark', async () => {
  const { anchorForRange, resolveHighlightAnchor } = await anchor();
  const first = text('dose one: 5 mg. ');
  const middle = mark('dose two: 10 mg. ');
  const last = text('dose one: 5 mg. ');
  const tree = root(first, middle, last);
  const phrase = 'dose one: 5 mg.';

  // Select the SECOND occurrence: it starts at the top of the last text node.
  const stored = anchorForRange(tree, range(last, 0, last, phrase.length));
  assert.equal(stored.globalStart, first.nodeValue.length + middle.textContent.length);
  assert.equal(stored.globalEnd, stored.globalStart + phrase.length);

  const resolved = resolveHighlightAnchor(tree, { ...stored, text: phrase });
  assert.deepEqual(resolved, { start: stored.globalStart, end: stored.globalEnd });
});

test('a repeated phrase is disambiguated by prefix/suffix when no offsets are stored', async () => {
  const { resolveHighlightAnchor } = await anchor();
  const tree = root('dose one: 5 mg. ', mark('dose two: 10 mg. '), 'dose one: 5 mg. ');
  const phrase = 'dose one: 5 mg.';

  // No globalStart/globalEnd: the resolver must score both occurrences.
  const resolved = resolveHighlightAnchor(tree, {
    text: phrase,
    prefix: 'dose one: 5 mg. dose two: 10 mg. ',
    suffix: '',
  });
  assert.equal(resolved.start, tree.textContent.lastIndexOf(phrase), 'the later occurrence wins on its prefix');
});

test('wrapHighlightRange across two text nodes returns two marks carrying data-range-idx', async () => {
  const { wrapHighlightRange } = await anchor();
  const left = text('Hello ');
  const right = text('world');
  const tree = root(left, right);
  const before = tree.textContent;

  const marks = wrapHighlightRange(tree, 2, 8, '#ff0', 7, createMark);

  assert.equal(marks.length, 2, 'the range crosses a node boundary, so it wraps twice');
  for (const node of marks) assert.equal(node.getAttribute('data-range-idx'), '7');
  assert.equal(tree.textContent, before, 'wrapping must preserve the text');
  assert.equal(marksIn(tree).length, 2);
});

test('wrapping never nests a new mark inside an existing one', async () => {
  const { wrapHighlightRange } = await anchor();
  const existing = mark('def');
  const tree = root(text('abc'), existing, text('ghi'));
  const before = tree.textContent;

  const marks = wrapHighlightRange(tree, 1, 8, '#0f0', 1, createMark);

  assert.equal(tree.textContent, before);
  assert.equal(marksIn(existing).length, 0, 'the existing mark must stay childless');
  assert.equal(existing.textContent, 'def');
  assert.equal(marks.length, 2, 'only the unmarked text on either side is wrapped');
});

test('offsets stay absolute when marks are present in the tree', async () => {
  const { anchorForRange, resolveHighlightAnchor, wrapHighlightRange } = await anchor();
  const leading = text('abc');
  const existing = mark('def');
  const trailing = text('ghi');
  const tree = root(leading, existing, trailing);

  // "hi" starts after 3 + 3 + 1 characters: the mark's text still counts.
  const stored = anchorForRange(tree, range(trailing, 1, trailing, 3));
  assert.equal(stored.globalStart, 7);
  assert.equal(stored.globalEnd, 9);

  const resolved = resolveHighlightAnchor(tree, { ...stored, text: 'hi' });
  assert.deepEqual(resolved, { start: 7, end: 9 });

  const marks = wrapHighlightRange(tree, resolved.start, resolved.end, '#00f', 2, createMark);
  assert.equal(marks.length, 1);
  assert.equal(marks[0].textContent, 'hi');
});

test('stored offsets are verified against the stored text, whitespace-normalized', async () => {
  const { resolveHighlightAnchor } = await anchor();
  const tree = root('alpha   beta');

  // The offsets are valid but the raw slice differs by whitespace; the
  // normalized comparison must accept them instead of falling back to a
  // literal indexOf("alpha beta"), which would find nothing.
  const resolved = resolveHighlightAnchor(tree, { globalStart: 0, globalEnd: 12, text: 'alpha beta' });
  assert.deepEqual(resolved, { start: 0, end: 12 });
});

test('offsets that point at different text fall back to a text search', async () => {
  const { resolveHighlightAnchor } = await anchor();
  const tree = root('abc target xyz');

  const resolved = resolveHighlightAnchor(tree, { globalStart: 0, globalEnd: 6, text: 'target' });
  assert.deepEqual(resolved, { start: 4, end: 10 }, 'the mismatched offsets must be rejected, not returned');
});

test('unicode offsets round-trip, including an astral code point', async () => {
  const { anchorForRange, resolveHighlightAnchor } = await anchor();
  const value = 'héllo 😀 wörld 😀';
  const split = value.indexOf(' wörld');
  const tree = root(text(value.slice(0, split)), text(value.slice(split)));
  const start = value.lastIndexOf('😀');
  const end = start + '😀'.length;

  const target = tree.childNodes[1];
  const localStart = start - tree.childNodes[0].nodeValue.length;
  const stored = anchorForRange(tree, range(target, localStart, target, localStart + 2));

  assert.equal(stored.globalStart, start);
  assert.equal(stored.globalEnd, end);
  assert.deepEqual(resolveHighlightAnchor(tree, { ...stored, text: '😀' }), { start, end });
});
