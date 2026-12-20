// report-unchecked-storage-writes.test.cjs -- the inventory used to keep
// storage writes from failing silently.
//
// A write whose boolean is discarded is a silent data-loss path when
// localStorage is full or read-only. The scanner has to see through the
// per-file aliases (`safeLocalStorage as at`) and must not flag calls whose
// value is consumed (assignment, return, condition, logical chain).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { findUncheckedStorageWrites, safeStorageAliases } = require('../../scripts/report-unchecked-storage-writes.cjs');

function writeFixture(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-storage-report-'));
  fs.mkdirSync(path.join(root, 'public', 'assets'), { recursive: true });
  for (const [name, source] of Object.entries(files)) {
    fs.writeFileSync(path.join(root, 'public', 'assets', name), source);
  }
  return root;
}

test('flags discarded writes, including aliased safeLocalStorage', () => {
  const root = writeFixture({
    'a.js': [
      'import { safeLocalStorage as at } from "./helpers.js";',
      'function save(k, v) {',
      '  at.setItem(k, v);', // discarded
      '  localStorage.setItem(k, v);', // discarded
      '  const ok = at.setJSON(k, v);', // checked
      '  return localStorage.setItem(k, v);', // checked
      '}',
      'if (at.removeItem("x")) cleanup();', // checked
      'at.removeItem("y");', // discarded
      'theme && (at.setItem("t", "1"), apply());', // discarded comma expression
    ].join('\n'),
  });
  const entries = findUncheckedStorageWrites(root);
  assert.deepEqual(entries.map((e) => [e.file, e.line, e.method]), [
    ['public/assets/a.js', 3, 'at.setItem'],
    ['public/assets/a.js', 4, 'localStorage.setItem'],
    ['public/assets/a.js', 9, 'at.removeItem'],
    ['public/assets/a.js', 10, 'at.setItem'],
  ]);
});

test('ignores writes inside strings and comments', () => {
  const root = writeFixture({
    'b.js': [
      'const message = "localStorage.setItem(k, v)";',
      '// safeLocalStorage.setItem(k, v);',
      '/* at.removeItem(k); */',
    ].join('\n'),
  });
  assert.deepEqual(findUncheckedStorageWrites(root), []);
});

test('honours the best-effort opt-out marker', () => {
  const root = writeFixture({
    'c.js': [
      'import { safeLocalStorage } from "./helpers.js";',
      '// best-effort cache: safe to lose',
      'safeLocalStorage.removeItem("cache_a");',
      'safeLocalStorage.removeItem("cache_b"); // best-effort cache',
      'safeLocalStorage.removeItem("user_data");',
    ].join('\n'),
  });
  assert.deepEqual(findUncheckedStorageWrites(root).map((e) => e.line), [5]);
});

test('resolves the aliases imported from helpers.js', () => {
  assert.deepEqual(
    [...safeStorageAliases('import { safeLocalStorage as at, logger } from "./helpers.js";')],
    ['at']
  );
  assert.deepEqual(
    [...safeStorageAliases('import { safeLocalStorage } from "./helpers.js";')],
    ['safeLocalStorage']
  );
  assert.deepEqual([...safeStorageAliases('import { logger } from "./helpers.js";')], []);
});
