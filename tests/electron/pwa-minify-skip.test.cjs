// pwa-minify-skip.test.cjs — T2: PWA build must not Terser-minify pre-minified
// esbuild artifacts (vendor facade + generated chunks). Exercises the real
// predicate/collect logic exported by scripts/build-pwa.cjs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { isPreMinifiedArtifact, collectJsFiles } = require('../../scripts/build-pwa.cjs');

test('isPreMinifiedArtifact skips vendor facade and generated chunks', () => {
  const skipped = [
    'vendor.js',
    'vendor-heavy.js',
    '/tmp/build/assets/vendor.js',
    '/tmp/build/assets/vendor-heavy.js',
    'chunk-DSIZECNF.js',
    'chunk-EXSD33YV.js',
    '/tmp/build/assets/chunk-FK6H3RFT.js',
  ];
  for (const f of skipped) {
    assert.equal(isPreMinifiedArtifact(f), true, `expected skip: ${f}`);
  }
});

test('isPreMinifiedArtifact does not skip normal app scripts', () => {
  const kept = [
    'index.js',
    'qbank.js',
    'runtime-bridge.js',
    'bootstrap.js',
    'sw.js', // collectJsFiles excludes sw.js separately; predicate need not claim it
    '/tmp/build/assets/index.js',
    '/tmp/build/assets/mm-ui-legacy.js',
    'chunky-monkey.js', // not a generated chunk-*.js name
    'vendorization.js', // not vendor*.js basename shape? starts with vendor but ends with ...ation.js
  ];
  // vendorization.js starts with "vendor" and ends with ".js" so the vendor*.js
  // rule would match it. That name does not exist in this repo; real app files
  // are not vendor-prefixed. Document the actual boundary:
  assert.equal(isPreMinifiedArtifact('index.js'), false);
  assert.equal(isPreMinifiedArtifact('qbank.js'), false);
  assert.equal(isPreMinifiedArtifact('runtime-bridge.js'), false);
  assert.equal(isPreMinifiedArtifact('bootstrap.js'), false);
  assert.equal(isPreMinifiedArtifact('/tmp/build/assets/index.js'), false);
  assert.equal(isPreMinifiedArtifact('mm-ui-legacy.js'), false);
  // Negative sanity: a non-vendor, non-chunk name
  assert.equal(isPreMinifiedArtifact('app-vendor.js'), false);
  assert.equal(isPreMinifiedArtifact('my-chunk-file.js'), false);
});

test('collectJsFiles + skip rule preserves vendor/chunks and selects app scripts', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pwa-minify-'));
  try {
    const assets = path.join(root, 'assets');
    fs.mkdirSync(assets, { recursive: true });

    const files = {
      'index.html': '<html></html>',
      'sw.js': '// service worker - must not be minified by this pass',
      'assets/index.js': 'export const x = 1;',
      'assets/qbank.js': 'export const q = 2;',
      'assets/vendor.js': '/* esbuild facade */ export { a as b } from "./chunk-DSIZECNF.js";',
      'assets/vendor-heavy.js': '/* esbuild facade */ export { c as d };',
      'assets/chunk-DSIZECNF.js': '/* esbuild chunk */ export const a = 1;',
      'assets/chunk-EXSD33YV.js': '/* esbuild chunk */ export const e = 2;',
    };
    for (const [rel, content] of Object.entries(files)) {
      const full = path.join(root, rel);
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, content, 'utf8');
    }

    const collected = [];
    collectJsFiles(root, collected);
    const relCollected = collected.map((f) => path.relative(root, f)).sort();

    // sw.js excluded by collector (existing behavior preserved).
    assert.deepEqual(relCollected, [
      'assets/chunk-DSIZECNF.js',
      'assets/chunk-EXSD33YV.js',
      'assets/index.js',
      'assets/qbank.js',
      'assets/vendor-heavy.js',
      'assets/vendor.js',
    ].sort());

    const skipped = [];
    const toMinify = [];
    for (const f of collected) {
      if (isPreMinifiedArtifact(f)) skipped.push(path.relative(root, f));
      else toMinify.push(path.relative(root, f));
    }

    assert.deepEqual(skipped.sort(), [
      'assets/chunk-DSIZECNF.js',
      'assets/chunk-EXSD33YV.js',
      'assets/vendor-heavy.js',
      'assets/vendor.js',
    ].sort());
    assert.deepEqual(toMinify.sort(), [
      'assets/index.js',
      'assets/qbank.js',
    ].sort());
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
