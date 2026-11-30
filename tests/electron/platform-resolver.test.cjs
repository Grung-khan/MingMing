// platform-resolver.test.cjs — one canonical platform resolver.
//
// Five modules used to answer "what platform is this resource?" with their
// own substring matchers, and they had drifted:
//
//   | name contains | registerLocalDatabase | platformFromId | vite.config |
//   |-----------------|-----------------------|---------------|-------------|
//   | uptodate        | uptodate              | other         | other       |
//   | usmlerx         | uworld                | usmlerx       | usmlerx     |
//   | unrecognised    | uworld                | other         | other       |
//
// An imported UpToDate folder was recorded as platform "other" by the
// resource manager while the registry called it "uptodate" - two components
// disagreeing about the same folder, which is the metadata/selection
// mismatch shape that caused the 0.13.1 regressions.
//
// The resolver is now in platform-keys.js and everything delegates to it.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

test('the resolver is the single source of truth', async () => {
  const url = require('node:url').pathToFileURL(A('platform-keys.js')).href;
  const keys = await import(url);
  assert.equal(typeof keys.platformFromName, 'function');
  assert.equal(typeof keys.dbTypeFromName, 'function');
});

test('a known platform is recognised whatever the type is', async () => {
  const { platformFromName, PLATFORM } = await import(require('node:url').pathToFileURL(A('platform-keys.js')).href);
  assert.equal(platformFromName('uptodate', 'library'), PLATFORM.UPTODATE);
  assert.equal(platformFromName('lexi-drugs-2024', 'library'), PLATFORM.LEXI_DRUGS);
  assert.equal(platformFromName('visualdx-core', 'library'), PLATFORM.VISUALDX);
  assert.equal(platformFromName('amboss-library', 'library'), PLATFORM.AMBOSS);
  assert.equal(platformFromName('uworld-step2-2025', 'question-bank'), PLATFORM.UWORLD);
  assert.equal(platformFromName('nbme-medicine-form10', 'question-bank'), PLATFORM.NBME);
});

test('an unrecognised library stays "other" and an unrecognised bank is "uworld"', async () => {
  const { platformFromName, PLATFORM } = await import(require('node:url').pathToFileURL(A('platform-keys.js')).href);
  // A library has no default reader - the "uworld" default is not valid
  // for libraries, which is what mis-routed Lexi.
  assert.equal(platformFromName('some-new-library', 'library'), PLATFORM.OTHER);
  // A question bank follows UWorld's schema (PassMedicine, BoardVitals, ...).
  assert.equal(platformFromName('passmedicine-step2', 'question-bank'), PLATFORM.UWORLD);
  assert.equal(platformFromName('boardvitals-step1', 'question-bank'), PLATFORM.UWORLD);
  // USMLE-Rx ships a UWorld-schema bank.
  assert.equal(platformFromName('usmlerx-step1', 'question-bank'), PLATFORM.UWORLD);
});

test('loading logic is manifest-key-driven (no name-sniff fallbacks)', () => {
  // Resource loading/routing/typing must follow manifest keys (type, adapter),
  // not name/id sniffing. No-manifest resources fall back to qbank by policy.
  const sc = read(A('settings-config.js'));
  assert.match(sc, /manifest\s*&&\s*MANIFEST_TYPE_TO_DB_TYPE\[manifest\.type\]/, 'settings-config: type from manifest.type');
  assert.match(sc, /PLATFORM_BY_ADAPTER\[manifest\.adapter\]/, 'settings-config: platform from manifest.adapter');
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
