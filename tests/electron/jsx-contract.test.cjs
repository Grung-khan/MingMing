// jsx-contract.test.cjs — the vendor's jsx is React's AUTOMATIC runtime.
//
// Two traps, both hit in the field while adding the table-of-contents
// paging:
//
// 1. jsx(type, null, child) throws. React 18.3's automatic jsx reads
//    config.key without a null guard, so a null props object is a
//    TypeError: "null is not an object (evaluating 't.key')".
//
// 2. jsx(type, props, X) puts X in the KEY, never in the children. The
//    classic React API (variadic children) does not exist here. Children
//    that are passed as the third argument are silently lost: a Fragment
//    rendered as jsx(Fragment, {}, items) renders an EMPTY fragment, so
//    the list disappears and only its siblings stay visible.
//
// The house style is therefore: children always in props.children, and
// the third argument is the key.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ROOT = process.cwd();
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);

const assetFiles = () =>
  fs.readdirSync(A()).filter((f) => f.endsWith('.js') && f !== 'vendor.js');

test('the runtime puts the third argument in the key, not in the children', async () => {
  const url = pathToFileURL(A('vendor.js')).href;
  const vendor = await import(url);

  const withKey = vendor.b.jsx('div', { children: 'X' }, 'KEY');
  assert.equal(withKey.key, 'KEY');
  assert.deepEqual(withKey.props.children, 'X', 'props.children must survive');

  const lost = vendor.b.jsx('div', {}, 'CHILD');
  assert.equal(lost.key, 'CHILD', 'the third argument is the key');
  assert.equal(lost.props.children, undefined, 'the children are NOT the third argument');
});

test('jsx rejects a null props object', async () => {
  const url = pathToFileURL(A('vendor.js')).href;
  const vendor = await import(url);
  assert.throws(() => vendor.b.jsx('div', null, 'child'), /reading 'key'/);
  assert.doesNotThrow(() => vendor.b.jsx('div', {}, 'child'));
});

test('no module passes a null props object to jsx', () => {
  const offenders = [];
  for (const f of assetFiles()) {
    const src = fs.readFileSync(A(f), 'utf8');
    if (/\.jsx\([A-Za-z_$][A-Za-z0-9_$]*,\s*null\s*,/.test(src)) offenders.push(f);
  }
  assert.deepEqual(offenders, [], 'jsx() must not be called with null props');
});

test('no module passes children as the third argument of jsx', () => {
  // An empty props object plus a third argument is the shape that silently
  // drops the children (jsx(Fragment, {}, items)). The third argument is
  // the key in this runtime.
  const offenders = [];
  for (const f of assetFiles()) {
    const src = fs.readFileSync(A(f), 'utf8');
    if (/\.jsx\([A-Za-z_$][A-Za-z0-9_$]*,\s*\{\s*\}\s*,/.test(src)) offenders.push(f);
  }
  assert.deepEqual(offenders, [], 'jsx() children must live in props.children');
});

test('the table-of-contents list is an array in props.children, not a fragment', () => {
  const articleMode = fs.readFileSync(A('ArticleMode.js'), 'utf8');
  assert.ok(
    /children: \[ A\.map\(e => r\.jsxs\("button"/.test(articleMode),
    'the list must be the array in props.children'
  );
  assert.ok(
    !/r\.jsx\(r\.Fragment, \{\},/.test(articleMode),
    'a fragment with the items as its third argument would render nothing'
  );
  assert.ok(
    /key: "load-more"/.test(articleMode),
    'the load-more button is a sibling of the list and needs a key'
  );
});
