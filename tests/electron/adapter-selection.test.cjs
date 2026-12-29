const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// Regression guards for the content-DB registry rewrite.
//
// Pre-migration getAdapter() selected by *type first* (library/book -> article),
// and registerLocalDatabase() registered the *computed* type. Two rewrites broke
// this:
//   1. getAdapter was reordered to platform-first, so a library folder routed to
//      a question-bank adapter (no getTOC) -> "Adapter does not support getTOC".
//   2. registerLocalDatabase hardcoded type:"library", so question banks routed to
//      the article adapter (no totalQuestions) -> bank header showed 0 questions.
// Both must stay identical to the legacy JS. Platform values are canonical
// tokens; legacy persisted spellings are normalised on read.

const SETTINGS = path.join(process.cwd(), 'public', 'assets', 'settings-config.js');
const KEYS = path.join(process.cwd(), 'public', 'assets', 'platform-keys.js');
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

async function loadKeys() {
  return import(pathToFileURL(KEYS).href);
}

async function makeGetAdapter() {
  // getAdapter delegates the selection to adapterKeyFor; extract both.
  const keys = await loadKeys();
  const body = extractFn('function adapterKeyFor(config) {') + '\n' + extractFn('function getAdapter(config) {');
  const adapters = new Map(Object.values(keys.ADAPTER_KEY).map((key) => [key, { key }]));
  const factory = new Function(
    'adapters', 'PLATFORM', 'ADAPTER_KEY', 'isLibraryType', 'normalizeAdapterKey', 'normalizePlatform',
    `${body}\nreturn getAdapter;`
  );
  return factory(
    adapters, keys.PLATFORM, keys.ADAPTER_KEY, keys.isLibraryType,
    keys.normalizeAdapterKey, keys.normalizePlatform
  );
}

test('getAdapter selects library/article before question-bank platforms', async () => {
  const keys = await loadKeys();
  const getAdapter = await makeGetAdapter();
  const pick = (config) => getAdapter(config).key;

  // Canonical question-bank platforms -> their platform adapter
  // (must have getQuestionIds/totalQuestions).
  assert.equal(pick({ type: 'question-bank', platform: keys.PLATFORM.QBANK }), keys.ADAPTER_KEY.QBANK);
  assert.equal(pick({ type: 'question-bank', platform: keys.PLATFORM.STUDY_QBANK }), keys.ADAPTER_KEY.STUDY_QBANK);
  assert.equal(pick({ type: 'question-bank', platform: keys.PLATFORM.EXAM_QBANK }), keys.ADAPTER_KEY.EXAM_QBANK);

  // Legacy persisted platform spellings normalise to the canonical adapter key.
  assert.equal(pick({ type: 'question-bank', platform: 'uworld' }), keys.ADAPTER_KEY.QBANK);
  assert.equal(pick({ type: 'question-bank', platform: 'amboss' }), keys.ADAPTER_KEY.STUDY_QBANK);
  assert.equal(pick({ type: 'question-bank', platform: 'nbme' }), keys.ADAPTER_KEY.EXAM_QBANK);

  // Libraries/books -> article adapter regardless of platform (getTOC support).
  for (const platform of [
    keys.PLATFORM.QBANK, keys.PLATFORM.STUDY_QBANK, keys.PLATFORM.ARTICLE_PARTS,
    keys.PLATFORM.OTHER, 'uworld', 'amboss',
  ]) {
    assert.equal(pick({ type: 'library', platform }), keys.ADAPTER_KEY.ARTICLE, `library platform ${platform}`);
  }
  assert.equal(pick({ type: 'book', platform: keys.PLATFORM.QBANK }), keys.ADAPTER_KEY.ARTICLE);

  // Drug-reference / textbook platforms win over type, matching legacy order.
  assert.equal(pick({ type: 'library', platform: keys.PLATFORM.DRUG_REFERENCE }), keys.ADAPTER_KEY.DRUG_REFERENCE);
  assert.equal(pick({ type: 'library', platform: keys.PLATFORM.TEXTBOOK }), keys.ADAPTER_KEY.TEXTBOOK);
  assert.equal(pick({ type: 'library', platform: 'lexi-drugs' }), keys.ADAPTER_KEY.DRUG_REFERENCE);
  assert.equal(pick({ type: 'library', platform: 'access-medicine' }), keys.ADAPTER_KEY.TEXTBOOK);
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
  // article adapter.
  const calls = [...src.matchAll(/adapter\.([a-zA-Z]+)\(\s*([A-Za-z_$][\w$]*)/g)]
    .filter(([, name]) => name !== 'getAdapter')
    .map(([, name, firstArg]) => ({ name, firstArg }));

  assert.ok(calls.length >= 10, `expected many adapter calls, found ${calls.length}`);
  const bad = calls.filter((c) => c.firstArg !== 'config');
  assert.deepEqual(bad, [], `these adapter calls must receive "config", not something else: ${bad.map((b) => `${b.name}(${b.firstArg})`).join(', ')}`);
});

test('the registry keeps three separate QuestionBankAdapter instances under the canonical keys', () => {
  const rows = [...src.matchAll(/adapters\.set\(ADAPTER_KEY\.(QBANK|STUDY_QBANK|EXAM_QBANK), (new [A-Za-z]+\(\))\);/g)];
  assert.deepEqual(rows.map((r) => r[1]), ['QBANK', 'STUDY_QBANK', 'EXAM_QBANK']);
  assert.deepEqual(rows.map((r) => r[2]), ['new Pn()', 'new Pn()', 'new Pn()'],
    'each qbank key must get its own instance so cached column maps never leak across banks');
  assert.match(src, /import\("\.\/DrugReferenceAdapter\.js"\)/);
  assert.match(src, /adapters\.set\(ADAPTER_KEY\.DRUG_REFERENCE, new DrugReferenceAdapter\(\)\)/);
  assert.doesNotMatch(src, /LexiDrugsDatabaseAdapter/);
});

test('legacy descriptor ids/paths are unchanged while platform fields are canonical', async () => {
  const keys = await loadKeys();
  const expected = [
    ['lexi-drugs-2024', 'library', keys.PLATFORM.DRUG_REFERENCE],
    ['uworld-library', 'library', keys.PLATFORM.QBANK],
    ['uptodate', 'library', keys.PLATFORM.ARTICLE_PARTS],
    ['uworld-step1', 'question-bank', keys.PLATFORM.QBANK],
    ['amboss-step1', 'question-bank', keys.PLATFORM.STUDY_QBANK],
    ['uworld-step2', 'question-bank', keys.PLATFORM.QBANK],
    ['uworld-step3', 'question-bank', keys.PLATFORM.QBANK],
    ['uworld-ukmla', 'question-bank', keys.PLATFORM.QBANK],
    ['nbme-cbssa-form31', 'question-bank', keys.PLATFORM.EXAM_QBANK],
    ['step1-flashcards', 'flashcard', keys.PLATFORM.QBANK],
    ['step2-flashcards', 'flashcard', keys.PLATFORM.QBANK],
  ];
  for (const [id, type, platform] of expected) {
    const re = new RegExp(
      `id: "${id}",\\s*path: "local:${id}",\\s*type: "${type}",\\s*platform: "${platform}"`
    );
    assert.match(src, re, `${id} keeps its id/path and carries the canonical platform ${platform}`);
  }
});

test('drug-reference adapter is resolved from manifest keys (not name sniffing)', async () => {
  // Regression (manifest-driven): a drug-reference-shaped library must route
  // to the drug-reference adapter via its manifest, regardless of folder/name.
  // Legacy manifest adapter aliases normalise to the canonical registry key.
  const keys = await loadKeys();
  const getAdapter = await makeGetAdapter();

  assert.equal(
    getAdapter({ type: 'library', platform: keys.PLATFORM.OTHER, manifest: { adapter: keys.ADAPTER_KEY.DRUG_REFERENCE, type: 'library' } }).key,
    keys.ADAPTER_KEY.DRUG_REFERENCE
  );
  assert.equal(
    getAdapter({ type: 'library', platform: keys.PLATFORM.OTHER, manifest: { adapter: 'lexi-drugs', type: 'library' } }).key,
    keys.ADAPTER_KEY.DRUG_REFERENCE
  );
  assert.equal(
    getAdapter({ type: 'question-bank', platform: keys.PLATFORM.QBANK, manifest: { adapter: keys.ADAPTER_KEY.DRUG_REFERENCE, type: 'library' } }).key,
    keys.ADAPTER_KEY.DRUG_REFERENCE
  );
  // qbank manifest still resolves to qbank; legacy aliases resolve canonical.
  assert.equal(
    getAdapter({ type: 'library', platform: keys.PLATFORM.OTHER, manifest: { adapter: keys.ADAPTER_KEY.QBANK, type: 'qbank' } }).key,
    keys.ADAPTER_KEY.QBANK
  );
  assert.equal(
    getAdapter({ type: 'question-bank', platform: keys.PLATFORM.OTHER, manifest: { adapter: 'amboss', type: 'qbank' } }).key,
    keys.ADAPTER_KEY.STUDY_QBANK
  );
  assert.equal(
    getAdapter({ type: 'question-bank', platform: keys.PLATFORM.OTHER, manifest: { adapter: 'nbme', type: 'qbank' } }).key,
    keys.ADAPTER_KEY.EXAM_QBANK
  );

  // registerLocalDatabase derives type/platform from manifest keys (no name sniffing)
  assert.match(src, /MANIFEST_TYPE_TO_DB_TYPE/, 'type must come from manifest.type');
  // `platform` is display metadata; a manifest may name it, the adapter mapping
  // is only a default. It must never BE the adapter key: that conflation made
  // every platform-keyed reader gate dead (plan 2026-11-16 §2.1).
  assert.match(src, /manifest\.platform \|\| PLATFORM_BY_ADAPTER\[manifestAdapterKey\]/, 'manifest.platform must win; adapter mapping is only a default');
  assert.match(src, /config\.adapterKey = adapterKeyFor\(config\)/, 'the adapter key must be resolved once and stored on the config');
  assert.doesNotMatch(src, /platformFromName\(name, type\)/, 'loading logic must not name-sniff platform');
  assert.doesNotMatch(src, /dbTypeFromName\(name\)/, 'loading logic must not name-sniff type');
});
