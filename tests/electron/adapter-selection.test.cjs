const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Regression guards for the content-DB registry rewrite.
//
// Pre-migration getAdapter() selected by *type first* (library/book -> article),
// and registerLocalDatabase() registered the *computed* type. Two rewrites broke
// this:
//   1. getAdapter was reordered to platform-first, so amboss-library/uworld-library
//      routed to question-bank adapters (no getTOC) -> "Adapter does not support getTOC".
//   2. registerLocalDatabase hardcoded type:"library", so question banks routed to the
//      article adapter (no totalQuestions) -> bank header showed 0 questions.
// Both must stay identical to the legacy JS.

const SETTINGS = path.join(process.cwd(), 'public', 'assets', 'settings-config.js');
const src = fs.readFileSync(SETTINGS, 'utf8');

function extractFn(needle) {
  const start = src.indexOf(needle);
  assert.ok(start > -1, `${needle} not found in settings-config.js`);
  let depth = 0;
  let i = src.indexOf('{', start);
  for (; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') {
      depth -= 1;
      if (depth === 0) { i += 1; break; }
    }
  }
  return src.slice(start, i);
}

function extractGetAdapter() {
  // getAdapter delegates the selection to adapterKeyFor; extract both.
  const body = extractFn('function adapterKeyFor(config) {') + '\n' + extractFn('function getAdapter(config) {');
  const names = ['lexi-drugs', 'access-medicine', 'article', 'uworld', 'nbme', 'amboss'];
  const adapters = new Map(names.map((name) => [name, { key: name }]));
  // getAdapter references the canonical key constants by name; supply them so the
  // extracted function can be evaluated in isolation.
  const PLATFORM = { AMBOSS: 'amboss', NBME: 'nbme', UWORLD: 'uworld',
                     ACCESS_MEDICINE: 'access-medicine', LEXI_DRUGS: 'lexi-drugs' };
  const ADAPTER_KEY = { ARTICLE: 'article', ACCESS_MEDICINE: 'access-medicine',
                        UWORLD: 'uworld', AMBOSS: 'amboss', NBME: 'nbme',
                        LEXI_DRUGS: 'lexi-drugs' };
  const isLibraryType = (type) => type === 'library' || type === 'book';
  const factory = new Function(
    'adapters', 'PLATFORM', 'ADAPTER_KEY', 'isLibraryType',
    `${body}\nreturn getAdapter;`
  );
  return factory(adapters, PLATFORM, ADAPTER_KEY, isLibraryType);
}

test('getAdapter selects library/article before question-bank platforms', () => {
  const getAdapter = extractGetAdapter();
  const pick = (config) => getAdapter(config).key;

  // Question banks -> platform adapter (must have getQuestionIds/totalQuestions).
  assert.equal(pick({ type: 'question-bank', platform: 'uworld' }), 'uworld');
  assert.equal(pick({ type: 'question-bank', platform: 'amboss' }), 'amboss');
  assert.equal(pick({ type: 'question-bank', platform: 'nbme' }), 'nbme');

  // Libraries/books -> article adapter regardless of platform (getTOC support).
  assert.equal(pick({ type: 'library', platform: 'uworld' }), 'article');
  assert.equal(pick({ type: 'library', platform: 'amboss' }), 'article');
  assert.equal(pick({ type: 'library', platform: 'uptodate' }), 'article');
  assert.equal(pick({ type: 'library', platform: 'other' }), 'article');
  assert.equal(pick({ type: 'book', platform: 'uworld' }), 'article');

  // Lexi-drugs / access-medicine platforms win over type, matching legacy order.
  assert.equal(pick({ type: 'library', platform: 'lexi-drugs' }), 'lexi-drugs');
  assert.equal(pick({ type: 'library', platform: 'access-medicine' }), 'access-medicine');
});

test('registerLocalDatabase registers the computed type, not a hardcoded library', () => {
  const start = src.indexOf('const config = {', src.indexOf('async registerLocalDatabase'));
  assert.ok(start > -1, 'registerLocalDatabase config literal not found');
  const block = src.slice(start, src.indexOf('};', start));
  assert.match(block, /[^:]\btype,/, 'config should use computed type shorthand');
  assert.doesNotMatch(block, /type:\s*"library"/, 'config must not hardcode type:"library"');
});

test('every registry method passes the config object to the adapter, never the dbId', () => {
  // The adapters dereference e.path / e.schema.tables / e.id / e.name, so they
  // must receive the config. Passing dbId (a string) made e.schema undefined and
  // threw "Cannot read properties of undefined (reading 'tables')" for the
  // article adapter (uworld-library / amboss-library).
  const calls = [...src.matchAll(/adapter\.([a-zA-Z]+)\(\s*([A-Za-z_$][\w$]*)/g)]
    .filter(([, name]) => name !== 'getAdapter')
    .map(([, name, firstArg]) => ({ name, firstArg }));

  assert.ok(calls.length >= 10, `expected many adapter calls, found ${calls.length}`);
  const bad = calls.filter((c) => c.firstArg !== 'config');
  assert.deepEqual(bad, [], `these adapter calls must receive "config", not something else: ${bad.map((b) => `${b.name}(${b.firstArg})`).join(', ')}`);
});

test('lexi-drugs adapter is resolved from manifest keys (not name sniffing)', () => {
  // Regression (manifest-driven): a Lexi-shaped library (e.g. Lexi, Micromedex
  // restructured to Lexi schema) must route to the lexi-drugs adapter via its
  // manifest, regardless of folder/name. Name/id sniffing must not decide it.
  const body = extractFn('function adapterKeyFor(config) {') + '\n' + extractFn('function getAdapter(config) {');
  const names = ['lexi-drugs', 'access-medicine', 'article', 'uworld', 'nbme', 'amboss', 'uptodate', 'qbank'];
  const adapters = new Map(names.map((name) => [name, { key: name }]));
  const PLATFORM = { AMBOSS: 'amboss', NBME: 'nbme', UWORLD: 'uworld',
                     ACCESS_MEDICINE: 'access-medicine', LEXI_DRUGS: 'lexi-drugs' };
  const ADAPTER_KEY = { ARTICLE: 'article', ACCESS_MEDICINE: 'access-medicine',
                        UWORLD: 'uworld', AMBOSS: 'amboss', NBME: 'nbme',
                        LEXI_DRUGS: 'lexi-drugs', UPTODATE: 'uptodate', QBANK: 'qbank' };
  const isLibraryType = (type) => type === 'library' || type === 'book';
  const getAdapter = new Function('adapters','PLATFORM','ADAPTER_KEY','isLibraryType', `${body}\nreturn getAdapter;`)(adapters,PLATFORM,ADAPTER_KEY,isLibraryType);

  // manifest adapter drives routing even when name/platform do not say "lexi"
  assert.equal(getAdapter({ type: 'library', platform: 'other', manifest: { adapter: 'lexi-drugs', type: 'library' } }).key, 'lexi-drugs');
  assert.equal(getAdapter({ type: 'qbank', platform: 'uworld', manifest: { adapter: 'lexi-drugs', type: 'library' } }).key, 'lexi-drugs');
  // qbank manifest still resolves to qbank
  assert.equal(getAdapter({ type: 'library', platform: 'other', manifest: { adapter: 'qbank', type: 'qbank' } }).key, 'qbank');

  // registerLocalDatabase derives type/platform from manifest keys (no name sniffing)
  assert.match(src, /MANIFEST_TYPE_TO_DB_TYPE/, 'type must come from manifest.type');
  // `platform` is display metadata; a manifest may name it, the adapter mapping
  // is only a default. It must never BE the adapter key: that conflation made
  // every platform-keyed reader gate dead (plan 2026-11-16 §2.1).
  assert.match(src, /manifest\.platform \|\| PLATFORM_BY_ADAPTER\[manifest\.adapter\]/, 'manifest.platform must win; adapter mapping is only a default');
  assert.match(src, /config\.adapterKey = adapterKeyFor\(config\)/, 'the adapter key must be resolved once and stored on the config');
  assert.doesNotMatch(src, /platformFromName\(name, type\)/, 'loading logic must not name-sniff platform');
  assert.doesNotMatch(src, /dbTypeFromName\(name\)/, 'loading logic must not name-sniff type');
});
