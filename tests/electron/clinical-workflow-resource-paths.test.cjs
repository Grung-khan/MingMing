const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Regression guards for the clinical-workflow data path (fixed 2026-11-14).
//
// The clinical workflow ships as a resource FOLDER (visualdx-core/ on disk):
// two SQLite files (VisualDX.db and fcontentsearch.db) plus JSON configs, an
// icon set and the Medium JPEGs. The folder/db names are kept as on-disk values.
//
// Two defects made it unopenable:
//   1. db_register was handed "local-databases/<id>/<file>", but the Rust
//      command joins that onto the local-databases root, so it looked for
//      <root>/local-databases/<id>/<file> and failed. The register also omitted
//      the required `schema` field.
//   2. The configs/icons/images were read through
//      unifiedResourceManager.getResourceFile(), which only reads the retired
//      IndexedDB resource store (1-byte placeholders for local resources), not
//      the disk. They must go through the `local:` fetch bridge, the same way
//      every other library's media is served.
//
// These are source contracts, not behaviour tests: the real proof is opening
// the library in a Tauri build.

const src = fs.readFileSync(
  path.join(process.cwd(), 'public', 'assets', 'ClinicalWorkflow.js'),
  'utf8'
);

const catalogSrc = fs.readFileSync(
  path.join(process.cwd(), 'public', 'assets', 'DatabaseReaderAdapter.js'),
  'utf8'
);

const articleModeSrc = fs.readFileSync(
  path.join(process.cwd(), 'public', 'assets', 'ArticleMode.js'),
  'utf8'
);

test('the clinical-workflow catalog card uses the folder manifest icon', () => {
  // A resource card draws item.icon when it is set and a text fallback when it
  // is not. The clinical-workflow branch of buildCatalogItems() used to push
  // `icon: void 0` unconditionally, so a manifest-declared icon.png never
  // reached the card no matter what the folder shipped.
  assert.match(catalogSrc, /function manifestIconUrl\(resourceId, iconPath\) \{/,
    'one helper must build the manifest icon URL');
  assert.match(catalogSrc, /const needsHttpMapping = \/Windows\|Android\/i\.test\(navigator\.userAgent\)/,
    'WebView2/Android cannot fetch a custom scheme, so they need the localhost mapping');
  assert.match(catalogSrc, /icon: manifestIconUrl\(s\.id, s\.manifest && s\.manifest\.icon\)/,
    'the installed-resource branches must read the manifest icon');
  assert.doesNotMatch(catalogSrc, /icon: void 0/,
    'a hardcoded empty icon hides every manifest icon in that branch');
  assert.doesNotMatch(catalogSrc, /window\.__TAURI__ \? \( \( \/Windows\|Android\//,
    'the scheme/mapping logic must live in manifestIconUrl, not be copied per branch');
});

test('clinical-workflow logic lives in its own module, not in ArticleMode', () => {
  assert.match(articleModeSrc, /import \{ ClinicalWorkflowScreen \} from "\.\/ClinicalWorkflow\.js";/,
    'ArticleMode must render the clinical workflow through the dedicated workflow module');
  assert.doesNotMatch(articleModeSrc, /const CORE_RESOURCE_ID/,
    'clinical-workflow data/constants must not live in ArticleMode');
  assert.doesNotMatch(articleModeSrc, /function readClinicalWorkflowFile/,
    'clinical-workflow asset loading must not live in ArticleMode');
  assert.doesNotMatch(articleModeSrc, /dbInvoke\("db_register"/,
    'clinical-workflow DB registration must not live in ArticleMode');
});

test('the clinical-workflow DB register paths are relative to the local-databases root', () => {
  assert.match(src, /const CORE_RESOURCE_ID = "visualdx-core";/,
    'the resource id must be declared once, before the data service');
  assert.match(src, /withoutRoot = pathValue => String\(pathValue \|\| ""\)\.replace\(\/\^local-databases\\\/\/, ""\)/,
    'any "local-databases/" prefix must be stripped before db_register joins the root');
  assert.match(src, /dbInvoke\("db_register", \{ path: mainPath, db_id: "VisualDX", schema: \{\} \}\)/,
    'the main DB must register with the required schema field');
  assert.match(src, /dbInvoke\("db_register", \{ path: searchPath, db_id: "fcontentsearch", schema: \{\} \}\)/,
    'the search DB must register with the required schema field');
  assert.doesNotMatch(src, /`local-databases\/\$\{CORE_RESOURCE_ID\}/,
    'a path carrying the local-databases prefix double-nests and never resolves');
  assert.match(src, /\{ path: `\$\{CORE_RESOURCE_ID\}\/VisualDX\.db`, resourceId: CORE_RESOURCE_ID \}/,
    'the workflow must pass the folder-relative main DB path');
  assert.match(src, /\{ path: `\$\{CORE_RESOURCE_ID\}\/fcontentsearch\.db`, resourceId: CORE_RESOURCE_ID \}/,
    'the workflow must pass the folder-relative search DB path');
});

test('module configs use the .json extension', () => {
  // Publisher shipped modules/*.JS; we normalize to modules/*.json and the
  // loader must ask for that path. (Installed folder files renamed to match.)
  assert.match(src, /Be\(`modules\/\$\{e\}\.json`\)/,
    'module configs must be loaded as modules/<id>.json');
  assert.doesNotMatch(src, /modules\/\$\{e\}\.JS/,
    'do not request the legacy .JS module extension');
});

test('clinical-workflow assets are read off disk, never from the IndexedDB resource store', () => {
  assert.doesNotMatch(src, /z\.getResourceFile/,
    'getResourceFile only reads the retired IndexedDB store; assets must come from disk');
  assert.match(src, /async function readClinicalWorkflowFile\(resourceId, relPath\) \{[\s\S]*?await fetch\(`local:\$\{id\}\/\$\{rel\}`\)/,
    'assets must go through the `local:` fetch bridge (Tauri desktop/Android + PWA)');
  assert.match(src, /readClinicalWorkflowFile\(this\.resourceId, s\)/,
    'condition images (Medium/<id>.jpg) must be read from disk');
  assert.match(src, /readClinicalWorkflowFile\(this\.resourceId, r\)/,
    'finding icons must be read from disk');
  assert.match(src, /readClinicalWorkflowFile\(CORE_RESOURCE_ID, e\)/,
    'module/body-location/search configs must be read from disk');
});

test('every data-service query is awaited before it is mapped', () => {
  // `this.query()` is async: it returns a Promise of rows, so `.map()` called
  // straight onto the call throws a TypeError and the caller's catch turns it
  // into an empty list. That is what made the differential read "No matching
  // diagnoses found for the selected findings." while the SQL itself was
  // sound. Each mapped query must therefore read `(await this.query(...)).map`.
  const offenders = src.split('\n').filter(line =>
    /await this\.query\(/.test(line) && /[^)]\)\.map\(/.test(line));
  assert.deepEqual(offenders, [],
    'this.query(...).map(...) maps the Promise, not the rows');
  assert.doesNotMatch(src, /return await this\.query\(/,
    'a mapped query must await the rows first');
  assert.equal((src.match(/\(await this\.query\(/g) || []).length, 6,
    'all six mapped queries (differential, images, both searches, all diagnoses, category findings) must await first');
});

test('the finding-category filter awaits the category lookup', () => {
  // getCategoryFindings() is async, so `.length` on the bare call is
  // `undefined > 0` -> always false and every category was reported empty.
  assert.match(src, /\(await this\.getCategoryFindings\(t, a\)\)\.length > 0/,
    'the category must be awaited before its length is tested');
  assert.doesNotMatch(src, /this\.getCategoryFindings\(t, a\)\.length/,
    'an unawaited lookup is always undefined');
});

test('re-initialising or leaving the library closes the pooled connections', () => {
  assert.match(src, /dbInvoke\("db_close", \{ dbId \}\)/,
    'dispose must hand the registered ids back to the pool (flat db_id arg)');
  assert.doesNotMatch(src, /this\.db\?\.close\(\)/,
    'the ids are strings; a .close() call on them is a no-op');
});
