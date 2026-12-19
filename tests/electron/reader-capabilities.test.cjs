const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// v0.14.10 — capability model regression guard.
//
// Reader behaviour is keyed on a content FORMAT capability, never on a
// publisher name. Three tiers, first hit wins per capability:
//   1. manifest.reader.capabilities  (declared by the resource author)
//   2. schema probe                  (config.schema.tables)
//   3. legacy alias                  (pre-manifest adapter/platform identity)
//
// A manifest that declares `reader.capabilities` (even an empty array) is
// authoritative: the legacy alias must not add anything on top.

const CAPS = path.join(process.cwd(), 'public', 'assets', 'reader-capabilities.js');
const MANIFEST_RS = path.join(process.cwd(), 'src-tauri', 'src', 'resource_manifest.rs');

test('capability model resolves declared, probed and legacy tiers', async () => {
  const mod = await import(pathToFileURL(CAPS).href);
  const { resolveReaderCapabilities, resolveQbankCapabilities, dataOriginalDir } = mod;
  const R = mod.READER_CAPABILITY;
  const Q = mod.QBANK_CAPABILITY;

  // tier 3 — legacy adapter identity (pre-manifest library)
  const legacy = resolveReaderCapabilities({ platform: 'uptodate', adapterKey: 'uptodate' });
  assert.equal(legacy.has(R.EXTERNAL_GRAPHICS), true);
  assert.equal(legacy.has(R.TOC_DRILLDOWN), true);
  assert.equal(legacy.has('inline-data-cards'), false, 'inline rich blocks are recognized by presence, not a flag');

  // a legacy catalog descriptor may carry only the platform string
  const legacyByPlatform = resolveReaderCapabilities({ platform: 'uptodate' });
  assert.equal(legacyByPlatform.has(R.EXTERNAL_GRAPHICS), true);
  assert.equal(legacyByPlatform.has(R.TOC_DRILLDOWN), true);

  // tier 1 — declared by an arbitrary, unknown publisher
  const declared = resolveReaderCapabilities({
    platform: 'mylib',
    manifest: { reader: { capabilities: ['external-graphics', 'toc-drilldown'] } },
  });
  assert.equal(declared.has(R.EXTERNAL_GRAPHICS), true);
  assert.equal(declared.has(R.TOC_DRILLDOWN), true);
  assert.equal(declared.has(R.EMBEDDED_SHELL), false);

  // tier 2 — schema probe (folder without capabilities)
  const probed = resolveReaderCapabilities({
    platform: 'other',
    schema: { tables: { graphics: 'Graphics', docs: 'Docs' } },
  });
  assert.equal(probed.has(R.EXTERNAL_GRAPHICS), true);
  assert.equal(probed.has(R.APP_ACTION_LINKS), true);

  // nothing behavioural for an unknown library
  assert.deepEqual(resolveReaderCapabilities({ platform: 'other' }).list(), []);

  // legacy alias is off once a manifest declares the capability list
  const optedOut = resolveReaderCapabilities({
    adapterKey: 'uptodate',
    manifest: { reader: { capabilities: [] } },
  });
  assert.equal(optedOut.has(R.EXTERNAL_GRAPHICS), false);

  // a declared list replaces the schema probe too, even when it is empty
  const declaredBeatsProbe = resolveReaderCapabilities({
    platform: 'other',
    schema: { tables: { graphics: 'Graphics' } },
    manifest: { reader: { capabilities: [] } },
  });
  assert.deepEqual(declaredBeatsProbe.list(), []);

  // ...but assets.originalSrcDir is its own declaration and still applies
  const declaredWithAssets = resolveReaderCapabilities({
    schema: { tables: { graphics: 'Graphics' } },
    manifest: { reader: { capabilities: [], assets: { originalSrcDir: 'assets-orig' } } },
  });
  assert.deepEqual(declaredWithAssets.list(), [R.DATA_ORIGINAL_SRC]);

  // qbank tier 3 keys on the platform a pre-manifest bank was discovered with
  assert.equal(resolveQbankCapabilities({ platform: 'uworld' }).has(Q.REFERENCE_RECOMMENDATIONS), true);
  assert.equal(resolveQbankCapabilities({ platform: 'amboss' }).has(Q.LEARNING_CARD_RECOMMENDATIONS), true);
  assert.deepEqual(resolveQbankCapabilities({ platform: 'kmu' }).list(), []);
  assert.equal(
    resolveQbankCapabilities({ platform: 'kmu', manifest: { reader: { capabilities: ['learning-card-recommendations'] } } })
      .has(Q.LEARNING_CARD_RECOMMENDATIONS),
    true
  );

  // asset directory for `<img data-original>` is declared, never publisher-keyed
  assert.equal(dataOriginalDir({ adapterKey: 'access-medicine' }), 'Resources-E');
  assert.equal(dataOriginalDir({ manifest: { reader: { assets: { originalSrcDir: 'assets-orig' } } } }), 'assets-orig');
  assert.equal(dataOriginalDir({ platform: 'uptodate' }), null);
});

test('the capability vocabulary matches the Rust manifest validator', async () => {
  const mod = await import(pathToFileURL(CAPS).href);
  const rs = fs.readFileSync(MANIFEST_RS, 'utf8');
  const block = rs.slice(rs.indexOf('pub const READER_CAPABILITIES'), rs.indexOf('];', rs.indexOf('pub const READER_CAPABILITIES')));
  const rustTokens = [...block.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]).sort();
  const jsTokens = mod.ALL_CAPABILITY_TOKENS.slice().sort();
  assert.deepEqual(rustTokens, jsTokens);
});
