// uptodate-article-perf.test.cjs — the article render path must not redo work
// per render.
//
// UpToDate articles are plain HTML documents read from a 3 GB SQLite library
// through Rust (`db_query`). The database side is fast (an 860 KB article
// reads in ~20 ms); the cost is the renderer transform chain around it, which
// used to run again on every state change. These tests pin the fixes.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const read = f => fs.readFileSync(path.join(ROOT, 'public', 'assets', f), 'utf8');
const reader = read('DatabaseReaderAdapter.js');

test('the article body is transformed once per body, not once per render', () => {
  // `prepareSectionHtml` assigns to innerHTML and reads innerHTML back - a full parse and
  // serialisation. It must not be called from JSX.
  assert.doesNotMatch(reader, /html: prepareSectionHtml\(/, 'render must not call the DOM round-trip transform inline');
  assert.match(reader, /const sectionHtmlCache = r\.useMemo\(\(\) => new Map\(\), \[ prepareSectionHtml, article\.id \]\)/, 'the cache is per article as well as per transform');
  assert.match(reader, /html: htmlFor\(e\.content\)/, 'both the plain and subsection body use the cached HTML');
  const uses = reader.match(/html: htmlFor\(e\.content\)/g) || [];
  assert.equal(uses.length, 2, 'section body and subsection body');
});

test('image passes are skipped for a document with no image, never for a platform', () => {
  // UpToDate has no images in any of its 22 214 documents; uworld-library has
  // them in 1 041 of 1 176. The guard must therefore be per document.
  assert.match(reader, /const hasImg = \/<img\/i\.test\(r\);/, 'the guard tests the document');
  assert.doesNotMatch(reader, /hasImg = [^;]*platform/, 'a platform check would drop real library images');

  // Every image rewrite must still be present and inside the guard.
  const guard = reader.slice(reader.indexOf('const hasImg'), reader.indexOf('r = r.replace(/style\\s*='));
  assert.match(guard, /data-medium-size-url/, 'the access-medicine/medium-size rewrite must stay');
  assert.match(guard, /src=\["'\]Images\\\//, 'relative Images/ paths must still be rewritten');
  assert.match(guard, /src=\["'\]base\\\//, 'base/ paths must still be rewritten');

  // The table index runs for every document; the image index does not.
  assert.match(reader, /r = r\.replace\(\/<table\\b\/gi/);
  assert.match(reader, /hasImg && \(r = r\.replace\(\/<img\\b\/gi/);
});

test('a style attribute is scrubbed once, not twice', () => {
  // max-width / width: Npx / min-width used to run over the whole document and
  // then again per style attribute. Only the per-attribute pass is left.
  assert.doesNotMatch(reader, /r = r\.replace\(\/max-width\\s\*:/, 'the document-wide max-width pass must be gone');
  assert.doesNotMatch(reader, /r = r\.replace\(\/min-width\\s\*:/, 'the document-wide min-width pass must be gone');
  assert.match(reader, /replace\(\/max-width\\s\*:\\s\*\[\^;\]\+;\?\/gi, ""\)\.replace\(\/width/, 'the per-attribute scrub still strips them');
});

test('a re-created graphic loader does not refetch the graphic', () => {
  // The loader is passed as an inline arrow at the call sites; reading it
  // through a latest-ref keeps the fetch keyed on the request inputs only.
  const fmt = read('article-format-support.js');
  assert.match(fmt, /const loadGraphicRef = r\.useRef\(loadGraphic\)/);
  assert.match(fmt, /\}, \[ databaseConfig, graphicId \]\);/);
});

test('the adapter skips its src and <img> passes for a document that has neither', () => {
  const services = read('session-services.js');
  assert.match(services, /const hasSrc = e\.includes\("src="\), hasImg = \/<img\/i\.test\(e\);/);
  assert.match(services, /hasSrc && s\.forEach/);
  assert.match(services, /hasImg && \(e = e\.replace\(\/<img\(\[\^>\]\*\)width=/);
});
