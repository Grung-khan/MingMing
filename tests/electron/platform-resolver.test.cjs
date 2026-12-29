// platform-resolver.test.cjs — one canonical platform resolver.
//
// Five modules used to answer "what platform is this resource?" with their
// own substring matchers, and they had drifted: the same imported library
// folder was recorded under platform "other" by the resource manager while
// the registry called it its own family - two components disagreeing about the
// same folder, which is the metadata/selection mismatch shape that caused the
// 0.13.1 regressions.
//
// The resolver is now in platform-keys.js and everything delegates to it. It
// returns canonical members only; legacy persisted spellings normalise on read.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = process.cwd();
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

async function loadKeys() {
  return import(pathToFileURL(A('platform-keys.js')).href);
}

test('the resolver is the single source of truth', async () => {
  const keys = await loadKeys();
  assert.equal(typeof keys.platformFromName, 'function');
  assert.equal(typeof keys.dbTypeFromName, 'function');
  assert.equal(typeof keys.normalizePlatform, 'function');
  assert.equal(typeof keys.normalizeAdapterKey, 'function');
  assert.equal(typeof keys.normalizeAppearance, 'function');
});

test('a known platform is recognised whatever the type is', async () => {
  const { platformFromName, PLATFORM } = await loadKeys();
  // Legacy folder-name patterns still resolve to canonical members.
  assert.equal(platformFromName('uptodate', 'library'), PLATFORM.ARTICLE_PARTS);
  assert.equal(platformFromName('lexi-drugs-2024', 'library'), PLATFORM.DRUG_REFERENCE);
  assert.equal(platformFromName('visualdx-core', 'library'), PLATFORM.CLINICAL_WORKFLOW);
  assert.equal(platformFromName('amboss-library', 'library'), PLATFORM.STUDY_QBANK);
  assert.equal(platformFromName('uworld-step2-2025', 'question-bank'), PLATFORM.QBANK);
  assert.equal(platformFromName('nbme-medicine-form10', 'question-bank'), PLATFORM.EXAM_QBANK);
  assert.equal(platformFromName('access-medicine-library', 'library'), PLATFORM.TEXTBOOK);
  // Canonical folder-name patterns resolve to the same canonical members.
  assert.equal(platformFromName('article-parts-library', 'library'), PLATFORM.ARTICLE_PARTS);
  assert.equal(platformFromName('drug-reference-library', 'library'), PLATFORM.DRUG_REFERENCE);
  assert.equal(platformFromName('clinical-workflow-library', 'library'), PLATFORM.CLINICAL_WORKFLOW);
  assert.equal(platformFromName('study-qbank-2025', 'question-bank'), PLATFORM.STUDY_QBANK);
  assert.equal(platformFromName('exam-qbank-form10', 'question-bank'), PLATFORM.EXAM_QBANK);
  assert.equal(platformFromName('textbook-library', 'library'), PLATFORM.TEXTBOOK);
});

test('an unrecognised library stays "other" and an unrecognised bank is "qbank"', async () => {
  const { platformFromName, PLATFORM } = await loadKeys();
  // A library has no default reader - the "qbank" default is not valid for
  // libraries, which is what mis-routed the drug-reference library.
  assert.equal(platformFromName('some-new-library', 'library'), PLATFORM.OTHER);
  // A question bank follows the generic qbank schema (generic third-party banks).
  assert.equal(platformFromName('passmedicine-step2', 'question-bank'), PLATFORM.QBANK);
  assert.equal(platformFromName('boardvitals-step1', 'question-bank'), PLATFORM.QBANK);
  assert.equal(platformFromName('usmlerx-step1', 'question-bank'), PLATFORM.QBANK);
});

test('normalizePlatform / normalizeAdapterKey map legacy values to canonical members', async () => {
  const {
    normalizePlatform, normalizeAdapterKey, PLATFORM, ADAPTER_KEY,
  } = await loadKeys();

  const legacyPlatforms = [
    ['amboss', PLATFORM.STUDY_QBANK],
    ['nbme', PLATFORM.EXAM_QBANK],
    ['uworld', PLATFORM.QBANK],
    ['access-medicine', PLATFORM.TEXTBOOK],
    ['lexi-drugs', PLATFORM.DRUG_REFERENCE],
    ['uptodate', PLATFORM.ARTICLE_PARTS],
    ['visualdx', PLATFORM.CLINICAL_WORKFLOW],
  ];
  for (const [legacy, canonical] of legacyPlatforms) {
    assert.equal(normalizePlatform(legacy), canonical, `platform ${legacy}`);
    assert.equal(normalizePlatform(`  ${legacy.toUpperCase()}  `), canonical, `platform caseless ${legacy}`);
    assert.equal(normalizeAdapterKey(legacy), canonical, `adapter ${legacy}`);
  }
  // Canonical members pass through unchanged; unknown values pass through.
  assert.equal(normalizePlatform(PLATFORM.STUDY_QBANK), PLATFORM.STUDY_QBANK);
  assert.equal(normalizePlatform(PLATFORM.DRUG_REFERENCE), PLATFORM.DRUG_REFERENCE);
  assert.equal(normalizePlatform('mystery'), 'mystery');
  assert.equal(normalizeAdapterKey(ADAPTER_KEY.QBANK), ADAPTER_KEY.QBANK);
  assert.equal(normalizeAdapterKey('mystery'), 'mystery');
  assert.equal(normalizePlatform(null), null);
});

test('loading logic is manifest-key-driven (no name-sniff fallbacks)', () => {
  // Resource loading/routing/typing must follow manifest keys (type, adapter),
  // not name/id sniffing. No-manifest resources fall back to qbank by policy.
  const sc = read(A('settings-config.js'));
  assert.match(sc, /manifest\s*&&\s*MANIFEST_TYPE_TO_DB_TYPE\[manifest\.type\]/, 'settings-config: type from manifest.type');
  assert.match(sc, /PLATFORM_BY_ADAPTER\[manifestAdapterKey\]/, 'settings-config: platform from manifest.adapter');
  assert.match(sc, /normalizePlatform\(manifest\.platform \|\| PLATFORM_BY_ADAPTER\[manifestAdapterKey\]/, 'settings-config: manifest platform normalised to canonical');
  assert.doesNotMatch(sc, /platformFromName\(/, 'settings-config: must not name-sniff platform in loading logic');
  assert.doesNotMatch(sc, /dbTypeFromName\(/, 'settings-config: must not name-sniff type in loading logic');

  const dra = read(A('DatabaseReaderAdapter.js'));
  assert.match(dra, /manifest\.adapter|manifest\s*&&\s*s\.manifest\.adapter|_madapter/, 'DatabaseReaderAdapter: routing from manifest.adapter');
  assert.doesNotMatch(dra, /platformFromName\(/, 'DatabaseReaderAdapter: must not name-sniff platform');

  const am = read(A('ArticleMode.js'));
  assert.match(am, /manifest\.adapter|_adapter\s*=\s*\(t\.manifest/, 'ArticleMode: open route from manifest.adapter');
});

test('no module keeps a private platform matcher any more', () => {
  // The old shape: a local function with its own if-chain over the name.
  // A local wrapper is fine only when it delegates to the canonical resolver
  // (and is manifest-first); a private name-sniffing chain is not.
  const offenders = [];
  for (const f of fs.readdirSync(A()).filter((x) => x.endsWith('.js') && x !== 'vendor.js' && x !== 'platform-keys.js')) {
    const src = read(A(f));
    if (!/function\s+\w*[Pp]latformFrom\w*\s*\(/.test(src)) continue;
    const delegates = /from ['"]\.\/platform-keys\.js['"]/.test(src);
    if (!delegates) offenders.push(f);
  }
  assert.deepEqual(offenders, [], 'no module may keep its own platform matcher');
});
