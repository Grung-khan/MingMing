// fs-commands-surface — renderer filesystem command surface is confined.
//
// 2026-12 security pass:
// - Raw read/list/delete primitives (read_file, list_files, remove_temp_file,
//   cleanup_import_temp) were removed from the Tauri command surface. They
//   exposed arbitrary filesystem read/list/delete to the renderer.
// - Reads are confined to explicit content roots: read_local_db_file only names
//   a regular file inside the local-databases root, read_bundled_file only
//   inside the bundled public/ root (sanitized rel, canonicalized base,
//   symlink escapes rejected).
// - Temp-chunk cleanup is filename-scoped (remove_zip_chunks) and startup owns
//   abandoned-chunk sweeping; no raw path delete command is exposed.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('runtime-tauri.js exposes no raw readFile/listFiles methods', () => {
  const src = read('public/assets/runtime-tauri.js');
  assert.doesNotMatch(src, /\basync\s+readFile\s*\(/, 'readFile must not be exposed to the renderer');
  assert.doesNotMatch(src, /\basync\s+listFiles\s*\(/, 'listFiles must not be exposed to the renderer');
  assert.doesNotMatch(src, /invoke\(\s*['"]read_file['"]/, 'read_file command must not be invoked');
  assert.doesNotMatch(src, /invoke\(\s*['"]list_files['"]/, 'list_files command must not be invoked');

  // Confined reads and other kept methods remain.
  for (const name of ['readLocalDbFile', 'readBundledFile', 'openExternalUrl', 'saveTextFile', 'saveBase64File', 'getAppDataPath']) {
    assert.match(src, new RegExp(`\\b${name}\\s*\\(`), `kept method ${name} missing`);
  }
});

test('lib.rs generate_handler drops raw primitives and keeps confined commands', () => {
  const lib = read('src-tauri/src/lib.rs');

  const start = lib.indexOf('tauri::generate_handler![');
  const end = lib.indexOf('])', start);
  assert.ok(start !== -1 && end > start, 'generate_handler block not found');
  const handler = lib.slice(start, end);

  for (const forbidden of [
    'commands::read_file',
    'commands::list_files',
    'commands::remove_temp_file',
    'commands::cleanup_import_temp',
  ]) {
    assert.doesNotMatch(handler, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `${forbidden} must not be registered`);
  }

  for (const required of [
    'commands::read_local_db_file',
    'commands::read_bundled_file',
    'commands::open_external_url',
    'commands::write_text_file',
    'commands::write_base64_file',
    'commands::write_zip_chunk',
    'commands::finalize_zip_chunks',
    'commands::remove_zip_chunks',
  ]) {
    assert.match(handler, new RegExp(required.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
      `${required} must remain registered`);
  }
});

test('startup sweeps abandoned import temp files (command removed)', () => {
  const lib = read('src-tauri/src/lib.rs');
  assert.match(lib, /cleanup_tmp_imports\s*\(/, 'setup must sweep temp imports on startup');
  assert.doesNotMatch(lib, /commands::cleanup_import_temp/, 'cleanup_import_temp command must not be registered');
});

test('unified-resource-manager.js uses filename-scoped chunk cleanup', () => {
  const src = read('public/assets/unified-resource-manager.js');
  assert.match(src, /invoke\(\s*['"]remove_zip_chunks['"]\s*,\s*\{\s*filename\s*:\s*tempFilename\s*\}\s*\)/,
    'chunk cleanup must call remove_zip_chunks with filename');
  assert.doesNotMatch(src, /remove_temp_file/, 'raw remove_temp_file must not be referenced');
});
