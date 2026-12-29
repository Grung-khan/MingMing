// quick-resume-routing.test.cjs
//
// WHY: Quick Resume on Home must land on the same screen a manual click would.
// The click path routes a library open through an adapter-aware resolver (a
// drug-reference library opens its drug-search home, a topic-screen library
// opens its topic home, everything else opens the generic article reader).
// Quick Resume used to bypass that resolver and always open the generic reader,
// so resuming into a drug-reference or topic-screen library landed on the wrong
// screen. Both entry points must share one resolver so they can never drift.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const articleMode = read(path.join('public', 'assets', 'ArticleMode.js'));

const count = (src, pattern) => (src.match(pattern) || []).length;

test('click and quick-resume share one adapter-aware open resolver', () => {
  // The resolver is defined once and holds the adapter-aware routing.
  assert.equal(
    count(articleMode, /\bopenReaderFor = e => \{/g),
    1,
    'one shared resolver definition'
  );

  // The library card click path routes through the resolver.
  assert.match(
    articleMode,
    /onOpen:\s*openReaderFor/,
    'click path must route through the shared resolver'
  );

  // Quick Resume routes through the same resolver (no bespoke routing).
  assert.match(
    articleMode,
    /onQuickResumeConsumed && onQuickResumeConsumed\(\);\n\s*openReaderFor\(item\);/,
    'quick-resume must route through the shared resolver'
  );

  // No stale direct call to the old handler name remains.
  assert.doesNotMatch(articleMode, /\bge\(item\)/, 'old bespoke handler call must be gone');
});

test('the shared resolver reaches the drug-reference and article-parts homes', () => {
  // Extract the resolver body so we prove the branches live inside it (and
  // therefore are reachable from any caller, including quick-resume).
  const start = articleMode.indexOf('openReaderFor = e => {');
  assert.notEqual(start, -1, 'resolver must exist');
  // The resolver ends at the next top-level block in this region.
  const end = articleMode.indexOf('    // Quick Resume from Home:', start);
  assert.notEqual(end, -1, 'quick-resume block must follow the resolver');
  const resolver = articleMode.slice(start, end);

  // Drug-reference adapter -> drug-search home.
  assert.match(
    resolver,
    /_adapter === ADAPTER_KEY\.DRUG_REFERENCE\) return void K\(!0\)/,
    'drug-reference adapter must route to its home screen'
  );

  // Article-parts adapter -> topic home.
  assert.match(
    resolver,
    /_adapter === ADAPTER_KEY\.ARTICLE_PARTS\) return void g\(!0\)/,
    'article-parts adapter must route to its topic screen'
  );

  // Clinical workflow is still handled by the same resolver.
  assert.match(
    resolver,
    /e\._isClinicalWorkflow\) re\(!0\)/,
    'clinical workflow resource must still route to its viewer'
  );
});

test('generic library path is unchanged', () => {
  const start = articleMode.indexOf('openReaderFor = e => {');
  const end = articleMode.indexOf('    // Quick Resume from Home:', start);
  const resolver = articleMode.slice(start, end);

  // Non-special libraries fall through to the generic article reader.
  assert.match(
    resolver,
    /h\(!0\);\s*\}\s*\};/,
    'generic path must fall through to the generic reader open'
  );

  // The resolver still selects the item before routing (needed by all screens).
  assert.match(resolver, /y\(e\),/, 'resolver must select the item before routing');
});

test('quick-resume still guards against double-open and missing items', () => {
  // The existing quick-resume invariants remain intact after the routing fix.
  assert.match(articleMode, /if \(quickResumeOpened\.current \|\| !initialLibraryId \|\| !D\.length\) return;/);
  assert.match(articleMode, /quickResumeOpened\.current = !0;/);
  assert.match(articleMode, /onQuickResumeConsumed && onQuickResumeConsumed\(\);/);
});
