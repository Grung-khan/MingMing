// anki-export.test.cjs — the Anki export must not need sql.js any more.
//
// The export used to build the Anki collection with the sql.js WASM SQLite
// build and zip it with JSZip: 643 KB of wasm plus ~127 KB of JS for one
// feature. The collection is built in Rust now (rusqlite + the zip crate).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

const wrapper = read(A('FlashcardModeWrapper.js'));
const pkg = JSON.parse(read(path.join(ROOT, 'package.json')));
const vendorMap = JSON.parse(read(path.join(ROOT, 'scripts', 'vendor-map.json')));
const libRs = read(path.join(ROOT, 'src-tauri', 'src', 'lib.rs'));

test('the export calls the Rust command', () => {
  assert.ok(
    /invoke\("export_anki"/.test(wrapper),
    'FlashcardModeWrapper.js must call the export_anki command'
  );
  assert.ok(
    /deckName: t/.test(wrapper) && /cards:/.test(wrapper),
    'the deck name and the cards must be passed to the command'
  );
  // A struct parameter is deserialized by serde, so the field names have to
  // match exactly. A bare parameter is matched by Tauri, which has its own
  // camelCase/snake_case rules - the struct form removes the ambiguity.
  assert.ok(
    /invoke\("export_anki", \{\s*req:/.test(wrapper),
    'the command must take a struct parameter'
  );
});

test('card images are exported into the note fields', () => {
  // Images live beside the HTML (frontImages/backImages); a note that only
  // carries the HTML loses them in Anki.
  assert.match(wrapper, /function imagesToHtml\(images\)/);
  assert.match(wrapper, /frontHtml: \(e\.frontHtml \|\| ""\) \+ imagesToHtml\(e\.frontImages\)/);
  assert.match(wrapper, /backHtml: \(e\.backHtml \|\| ""\) \+ imagesToHtml\(e\.backImages\)/);
});

test('the deck save goes through the native dialog on desktop', () => {
  // Same dead path as the backup export: no webview download handler on
  // WebKitGTK, so a blob anchor clicks into nothing.
  assert.ok(
    /rt\?\.name === "tauri" && rt\.hasSaveDialog/.test(wrapper),
    'the deck save must branch on the save-dialog capability, not on a method'
  );
  assert.ok(
    /saveBase64File\(t, e,/.test(wrapper),
    'desktop must save through the dialog + the Rust write_base64_file command'
  );
  assert.ok(
    /commands::write_base64_file/.test(libRs),
    'write_base64_file must be registered in generate_handler!'
  );
  // Cancel must not report success: `q` skips the toast on false.
  assert.ok(
    /!1 !== saved && S\.success\("Exported to Anki/.test(wrapper),
    'a cancelled save must not show the exported toast'
  );
  // The three call sites return le() so that value reaches `q`.
  const returned = wrapper.match(/return le\(await ne\(/g) || [];
  assert.equal(returned.length, 3, `expected all three export sites to return le(), found ${returned.length}`);
});

test('the export does not touch sql.js or JSZip', () => {
  const code = wrapper.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  assert.ok(!/sql-wasm/.test(code), 'no sql-wasm reference may remain');
  assert.ok(!/initSqlJs/.test(code), 'no sql.js factory may remain');
  assert.ok(
    /new Blob\(\[\s*n\s*\]/.test(code),
    'the web/PWA fallback must still turn the bytes into a blob for the download'
  );
});

test('the app ships no wasm', () => {
  assert.ok(
    !fs.existsSync(path.join(ROOT, 'public', 'sql-wasm')),
    'public/sql-wasm must be gone - the app has no wasm payload left'
  );
  assert.ok(
    !pkg.dependencies['sql.js'],
    'sql.js must be out of package.json'
  );
  assert.ok(
    !pkg.dependencies.jszip,
    'jszip must be out of package.json'
  );
  assert.ok(
    !vendorMap['sql.js'] && !vendorMap.jszip,
    'the vendor facade must not map sql.js or jszip any more'
  );
});

test('the Rust side registers the command', () => {
  assert.ok(/mod anki;/.test(libRs), 'the anki module must be declared');
  assert.ok(/anki::export_anki/.test(libRs), 'the export_anki command must be registered');
  assert.ok(
    fs.existsSync(path.join(ROOT, 'src-tauri', 'src', 'anki.rs')),
    'src-tauri/src/anki.rs must exist'
  );
});

test('the build scripts no longer stage a wasm payload', () => {
  const prepare = read(path.join(ROOT, 'scripts', 'prepare-tauri-build.cjs'));
  const vendor = read(path.join(ROOT, 'scripts', 'build-vendor.cjs'));
  assert.ok(!/sql-wasm/.test(prepare), 'the Tauri staging must not copy a wasm payload');
  assert.ok(!/sql-wasm/.test(vendor), 'build-vendor must not sync a wasm payload');
  assert.ok(
    !fs.existsSync(path.join(ROOT, 'scripts', 'check-staging-vendor.cjs')),
    'the sql.js staging gate is obsolete and must be gone'
  );
});
