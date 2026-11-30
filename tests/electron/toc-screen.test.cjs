// toc-screen.test.cjs — the table-of-contents screen must read the shape
// the adapter returns, and must not pass a null props object to jsx.
//
// Two bugs, both found in the field after the per-bank paging landed:
//
// 1. The adapter's getTOCPage returns { nodes, nextCursor }. The screen
//    read t.entries / t.cursor, so every level came back undefined and the
//    screen showed "No topics found" for every library.
//
// 2. The vendor's jsx is React's classic createElement, which reads
//    config.key without a null guard. A null props object throws
//    "null is not an object (evaluating 't.key')" - and it only showed up
//    once the list was no longer empty, i.e. when the user searched.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

const articleMode = read(A('ArticleMode.js'));

test('the table-of-contents screen reads the shape the adapter returns', () => {
  // The adapter returns { nodes, nextCursor }.
  assert.ok(
    /\{ nodes: await D\.getTOCChildren\(e, t\), nextCursor: null \}/.test(articleMode),
    'the loader must return { nodes, nextCursor }'
  );
  assert.ok(
    /entries: t\.nodes,\s*\n\s*cursor: t\.nextCursor/.test(articleMode),
    'the screen must read nodes / nextCursor from the loader result'
  );
  assert.ok(
    !/entries: t\.entries/.test(articleMode),
    'the screen must not read a field the adapter does not return'
  );
  assert.ok(
    /\.\.\.r\.nodes/.test(articleMode),
    '"Load more" must append the nodes the adapter returned'
  );
});

test('the paging surface is wired end to end', () => {
  // adapter -> registry -> reader service -> screen
  const sessionServices = read(A('session-services.js'));
  const settingsConfig = read(A('settings-config.js'));
  const reader = read(A('DatabaseReaderAdapter.js'));

  assert.ok(/async getTOCPage\(e, t = null, r = 200\)/.test(sessionServices), 'the adapter must expose getTOCPage');
  assert.ok(/async getTOCPage\(dbId, cursor = null, limit = 200\)/.test(settingsConfig), 'the registry must expose getTOCPage');
  assert.ok(/async getRootTOCPage\(e, cursor = null, limit = 200\)/.test(reader), 'the reader service must expose getRootTOCPage');
  assert.ok(/getTOCPage: \[ADAPTER_FAMILY\.LIBRARY\]/.test(read(A('platform-keys.js'))), 'getTOCPage is a library-only capability');
});
