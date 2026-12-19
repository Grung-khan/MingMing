const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = process.cwd();
const STRUCTURE = path.join(ROOT, 'public', 'assets', 'lexi-structure.js');
const ADAPTER = path.join(ROOT, 'public', 'assets', 'LexiDrugsDatabaseAdapter.js');
const adapterSource = fs.readFileSync(ADAPTER, 'utf8');

test('structure defaults have a single source', () => {
  assert.match(adapterSource, /import \{[^}]*DRUG_STRUCTURE_DEFAULTS[^}]*\} from "\.\/lexi-structure\.js";/);
  assert.doesNotMatch(adapterSource, /22731/, 'the view id must come from the defaults module');
  assert.doesNotMatch(adapterSource, /chapterId === 2\b/, 'the primary chapter id must come from the defaults module');
  assert.doesNotMatch(adapterSource, /\[2, 3, 5\]/, 'the search chapters must come from the defaults module');
});

test('every image extension counts, not only one', async () => {
  const mod = await import(pathToFileURL(STRUCTURE).href);
  for (const ext of [ 'jpg', 'jpeg', 'png', 'gif', 'webp', 'svg' ]) {
    assert.ok(mod.IMAGE_EXTENSIONS.includes(ext), `${ext} is an image extension`);
  }
  const sql = mod.imageFilenameSql();
  for (const ext of mod.IMAGE_EXTENSIONS) assert.ok(sql.includes(`'%.${ext}'`), `SQL covers ${ext}`);
  assert.match(adapterSource, /SELECT COUNT\(\*\) FROM media WHERE \$\{imageFilenameSql\(\)\}/,
    'the metadata probe uses the shared extension list');
});

test('chapter labels resolve from the real chapter list', async () => {
  const mod = await import(pathToFileURL(STRUCTURE).href);
  const chapters = [ { id: 7, title: 'Real title' } ];
  assert.equal(mod.chapterLabel(chapters, 7), 'Real title');
  assert.equal(mod.chapterLabel(chapters, 99), 'Chapter 99');
  assert.equal(mod.chapterLabel(null, 3), 'Chapter 3');
});

test('search builders page and count distinct matches', async () => {
  const mod = await import(pathToFileURL(STRUCTURE).href);
  const page = mod.buildSearchQuery({ chapterIds: [ 1, 2 ], query: ' abc ', limit: 20, offset: 40 });
  assert.match(page.sql, /LIMIT \? OFFSET \?/);
  assert.match(page.sql, /DISTINCT d\.id/);
  assert.deepEqual(page.params.slice(0, 4), [ 1, 2, '%abc%', '%abc%' ]);
  assert.deepEqual(page.params.slice(-3), [ 'abc%', 20, 40 ]);

  const count = mod.buildSearchCountQuery({ chapterIds: [ 1, 2 ], query: 'abc' });
  assert.match(count.sql, /COUNT\(DISTINCT d\.id\)/);
  assert.deepEqual(count.params, [ 1, 2, '%abc%', '%abc%' ]);

  assert.match(adapterSource, /async searchPage\(resource, query/);
  assert.match(adapterSource, /async countSearch\(resource, query\)/);
  assert.match(adapterSource, /async search\(resource, query, limit = 50\)/,
    'the original search stays as a cached first page');
});
