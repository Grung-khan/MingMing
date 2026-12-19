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
  assert.match(adapterSource, /import \{ DRUG_STRUCTURE_DEFAULTS, imageFilenameSql, chapterLabel \} from "\.\/lexi-structure\.js";/);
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
