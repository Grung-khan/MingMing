const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Regression guard for the v0.15 manifest-driven card attribution.
//
// Library cards render item.author (ArticleMode.js -> mm-tab-card-info). That
// value used to be hardcoded per adapter branch in buildCatalogItems
// ("UpToDate / Wolters Kluwer", "Lexicomp / Wolters Kluwer", "MingMing Library",
// "VisualDX / Logical Images"), so a resource manifest could not change it.
//
// Approved 2026-11-01: `publisher` is the ONE attribution field. It replaces
// both `company` (which also drove the qbank skin) and `author` — the schema
// keeps neither. manifestAttribution() therefore reads:
//   0. manifest.publisher  -> displayed attribution
//   1. fallback            -> legacy hardcoded string (pre-manifest resources)
//   2. ""                  -> nothing to show

const ADAPTER = path.join(process.cwd(), 'public', 'assets', 'DatabaseReaderAdapter.js');
const src = fs.readFileSync(ADAPTER, 'utf8');

function extractFn(needle) {
  const start = src.indexOf(needle);
  assert.ok(start > -1, `${needle} not found in DatabaseReaderAdapter.js`);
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

const manifestAttribution = new Function(
  `${extractFn('function manifestAttribution(manifest, fallback) {')}\nreturn manifestAttribution;`
)();

test('manifest publisher is the attribution line', () => {
  assert.equal(
    manifestAttribution({ publisher: 'UpToDate / Wolters Kluwer' }, 'Medical Library'),
    'UpToDate / Wolters Kluwer'
  );
  assert.equal(manifestAttribution({ publisher: 'UWorld' }, 'UWorld'), 'UWorld');
  assert.equal(manifestAttribution({ publisher: 'AMBOSS' }, 'Medical Library'), 'AMBOSS');
});

test('retired fields are not read any more', () => {
  // `author` and `company` were replaced by `publisher`; a stale manifest that
  // still carries them must not leak them onto the card.
  assert.equal(manifestAttribution({ author: 'UWorld Inc.' }, 'UWorld'), 'UWorld');
  assert.equal(manifestAttribution({ company: 'AMBOSS' }, 'Medical Library'), 'Medical Library');
  assert.equal(
    manifestAttribution({ author: 'UpToDate / Wolters Kluwer', company: 'UpToDate' }, 'Medical Library'),
    'Medical Library'
  );
});

test('no manifest keeps the legacy hardcoded attribution', () => {
  assert.equal(manifestAttribution(undefined, 'Lexicomp / Wolters Kluwer'), 'Lexicomp / Wolters Kluwer');
  assert.equal(manifestAttribution(null, 'MingMing Library'), 'MingMing Library');
  assert.equal(manifestAttribution({}, 'Medical Library'), 'Medical Library');
  assert.equal(manifestAttribution('not-an-object', 'Medical Library'), 'Medical Library');
  assert.equal(manifestAttribution({ publisher: '' }, 'Medical Library'), 'Medical Library');
  assert.equal(manifestAttribution(undefined, undefined), '');
});

test('every catalog card author is resolved through manifestAttribution', () => {
  const calls = src.match(/author: manifestAttribution\(/g) || [];
  // static ARTICLE_DATABASES entry, visualdx card + config, imported config
  // (x2 builders) and the imported card.
  assert.ok(calls.length >= 6, `expected >= 6 manifestAttribution author sites, found ${calls.length}`);
  assert.ok(!/author: "VisualDX \/ Logical Images"/.test(src), 'visualdx author must not be hardcoded');
  assert.ok(!/author: o \?/.test(src), 'lexi/library author must not be hardcoded');
  // The legacy descriptor entry must look its manifest up by resource id (the
  // descriptor is only rendered when the folder is present, so the discovered
  // resource is the manifest source). getDatabaseMetadata's `author: e.author`
  // is a different, non-card path.
  assert.ok(
    /presentById\.get\(e\.id\)/.test(src),
    'legacy descriptor must look up its resource/manifest by resource id'
  );
  assert.ok(
    /const mf = res\.manifest/.test(src),
    'legacy descriptor must read the discovered resource manifest'
  );
  assert.ok(
    /author: manifestAttribution\(mf, /.test(src),
    'legacy descriptor author must consult the manifest first'
  );
});

test('manifest skin is declared, publisher no longer hardcodes a skin', () => {
  assert.ok(!/manifest\.company/.test(src), 'DatabaseReaderAdapter must not read manifest.company');
  assert.ok(!/manifest\.author/.test(src), 'DatabaseReaderAdapter must not read manifest.author');

  const keysPath = path.join(process.cwd(), 'public', 'assets', 'platform-keys.js');
  const keysSrc = fs.readFileSync(keysPath, 'utf8');
  assert.match(keysSrc, /if \(m && isAppearance\(m\.appearance\)\) return m\.appearance;/,
    'appearanceForManifest must prefer a declared manifest.appearance');
  assert.doesNotMatch(keysSrc, /APPEARANCE_BY_PUBLISHER/,
    'the hardcoded publisher→skin table is removed (user chooses per publisher)');
  assert.ok(!/m\.company/.test(keysSrc), 'platform-keys.js must not read manifest.company');
});
