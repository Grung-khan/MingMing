const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Guard: `adapter` and `platform` are different vocabularies and must stay
// different fields in every discovery path.
//
// Root cause this prevents (docs/superpowers/plans/2026-11-16-publisher-neutral-reader-plan.md §2.1):
// manifest-driven discovery (v0.14.5+) wrote the ADAPTER value into `platform`,
// so every installed library resolved to platform "article" and every
// platform-keyed presentation gate became dead code (isAmboss, isUpToDate,
// qbank `answered-hints`, media dirs, the TOC leaf hack).
//
// Four independent discovery implementations produce the resource record
// (Rust desktop, Vite dev server, static index script, Android bridge). They
// have drifted apart before — that drift is what this test exists for.

const ROOT = process.cwd();
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');

test('Rust discovery emits adapter and keeps platform separate', () => {
  const src = read('src-tauri/src/commands.rs');
  assert.match(src, /last\["adapter"\]\s*=\s*json!\(ad\)/, 'Rust discovery must emit the manifest adapter as `adapter`');
  assert.doesNotMatch(src, /last\["platform"\]\s*=\s*json!\(ad\)/, 'the adapter must never be written into `platform`');
  assert.match(src, /last\["platform"\]\s*=\s*json!\(m\["platform"\]/, '`platform` comes from the manifest platform only');
});

test('Vite dev discovery and the static index script agree', () => {
  for (const file of ['vite.config.js', 'scripts/generate-db-index.cjs']) {
    const src = read(file);
    assert.match(src, /const adapter = \(manifest && manifest\.adapter\) \|\| null;/, `${file} must carry the adapter as its own field`);
    assert.match(src, /\badapter\b\s*[,}]/, `${file} must return the adapter field on the resource record`);
    assert.doesNotMatch(src, /platform = manifest \? \(manifest\.adapter \|\|/, `${file} must not fold the adapter into platform`);
  }
});

test('Android bridge carries a content platform, not the device name', () => {
  const src = read('src-tauri/gen/android/app/src/main/java/com/mingming/app/plugins/FileSystemBridge.kt');
  assert.doesNotMatch(src, /put\("platform",\s*"android"\)/, 'the host device is not a content platform ("android" here conflated two vocabularies)');
  assert.match(src, /put\("platform", manifestPlatform \?: "other"\)/, 'Android must mirror the manifest/platform rule');
  assert.match(src, /put\("adapter", it\)/, 'Android must pass the manifest adapter through as `adapter`');
});

test('renderer resource builder keeps adapter and platform apart', () => {
  const urm = read('public/assets/unified-resource-manager.js');
  assert.match(urm, /const adapter = manifest \? \(manifest\.adapter \|\| null\) : null;/);
  assert.match(urm, /adapter: adapter,/, 'buildImportedResource must expose the adapter on the resource');
  assert.doesNotMatch(urm, /platformFromId\(id, type, manifest\)\) : platformFromId/, 'platformFromId must no longer be fed a manifest-adapter fallback');

  const settings = read('public/assets/settings-config.js');
  assert.match(settings, /config\.adapterKey = adapterKeyFor\(config\)/, 'the registry config must carry a resolved adapterKey');
  assert.doesNotMatch(settings, /platform = manifest \? \(manifest\.adapter \|\|/, 'normalizeResource must not fold the adapter into platform');
});
