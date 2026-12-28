// dead-rust-commands — removed dead Tauri command surface stays removed.
//
// Deletion-discipline note (AGENTS.md): removing a binding means removing every
// USE (search the identifier, not the property key). An unbound identifier can
// silently resolve to a DOM/library global instead of throwing. This test pins
// the two commands proven zero-consumer (no invoke/call site, no JS wrapper, no
// test, no Rust caller) so they do not drift back.
//
// Proven-dead (2026-12, this slice): list_font_files, ud_info.
// Kept (live consumers): remove_zip_chunks (chunked-import cleanup +
// remove_zip_chunks_at unit tests) and the rest of the font family
// (write_font_file/read_font_file/delete_font_files used by content-fonts.js).
// cleanup_import_temp was removed earlier (S1); asserted absent here as a guard.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function walkJsFiles(dir) {
  const out = [];
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...walkJsFiles(p));
    else if (/\.(js|cjs|mjs|ts|tsx)$/.test(ent.name)) out.push(p);
  }
  return out;
}

test('list_font_files is fully removed (def, registration, JS refs)', () => {
  const lib = read('src-tauri/src/lib.rs');
  const cmds = read('src-tauri/src/commands.rs');

  const start = lib.indexOf('tauri::generate_handler![');
  const end = lib.indexOf('])', start);
  assert.ok(start !== -1 && end > start, 'generate_handler block not found');
  const handler = lib.slice(start, end);

  assert.doesNotMatch(handler, /commands::list_font_files\b/, 'list_font_files must not be registered');
  assert.doesNotMatch(cmds, /\bfn\s+list_font_files\b/, 'list_font_files fn must not exist');

  // No JS invoke/wrapper/feature-detect reference.
  const js = walkJsFiles(path.join(ROOT, 'public', 'assets'))
    .map((f) => ({ f, src: fs.readFileSync(f, 'utf8') }))
    .filter(({ src }) => /list_font_files|listFontFiles/.test(src))
    .map(({ f }) => path.relative(ROOT, f));
  assert.deepEqual(js, [], `no JS reference to list_font_files expected, found: ${js.join(', ')}`);
});

test('ud_info is fully removed (def, registration, JS refs)', () => {
  const lib = read('src-tauri/src/lib.rs');
  const ud = read('src-tauri/src/user_data.rs');

  const start = lib.indexOf('tauri::generate_handler![');
  const end = lib.indexOf('])', start);
  const handler = lib.slice(start, end);

  assert.doesNotMatch(handler, /user_data::ud_info\b/, 'ud_info must not be registered');
  assert.doesNotMatch(ud, /\bfn\s+ud_info\b/, 'ud_info fn must not exist');

  const js = walkJsFiles(path.join(ROOT, 'public', 'assets'))
    .map((f) => ({ f, src: fs.readFileSync(f, 'utf8') }))
    .filter(({ src }) => /\bud_info\b|udInfo\b/.test(src))
    .map(({ f }) => path.relative(ROOT, f));
  assert.deepEqual(js, [], `no JS reference to ud_info expected, found: ${js.join(', ')}`);
});

test('font family siblings remain registered and consumed (only list_font_files was dead)', () => {
  const lib = read('src-tauri/src/lib.rs');
  const start = lib.indexOf('tauri::generate_handler![');
  const end = lib.indexOf('])', start);
  const handler = lib.slice(start, end);

  for (const cmd of ['write_font_file', 'read_font_file', 'delete_font_files']) {
    assert.match(handler, new RegExp(`commands::${cmd}\\b`), `${cmd} must remain registered`);
  }
  // Live JS consumers (content-fonts.js uses the tauriInvoke helper).
  const cf = read('public/assets/content-fonts.js');
  assert.match(cf, /tauriInvoke\("write_font_file"/, 'content-fonts.js must keep write_font_file invoke');
  assert.match(cf, /tauriInvoke\("read_font_file"/, 'content-fonts.js must keep read_font_file invoke');
  assert.match(cf, /tauriInvoke\("delete_font_files"/, 'content-fonts.js must keep delete_font_files invoke');
});

test('remove_zip_chunks stays live (kept candidate) and cleanup_import_temp stays absent', () => {
  const lib = read('src-tauri/src/lib.rs');
  const start = lib.indexOf('tauri::generate_handler![');
  const end = lib.indexOf('])', start);
  const handler = lib.slice(start, end);

  assert.match(handler, /commands::remove_zip_chunks\b/, 'remove_zip_chunks must remain registered');
  assert.doesNotMatch(handler, /commands::cleanup_import_temp\b/, 'cleanup_import_temp must stay unregistered');

  const urm = read('public/assets/unified-resource-manager.js');
  assert.match(urm, /invoke\(\s*['"]remove_zip_chunks['"]\s*,\s*\{\s*filename\s*:\s*tempFilename\s*\}\s*\)/,
    'chunk cleanup must call remove_zip_chunks with filename');

  const cmds = read('src-tauri/src/commands.rs');
  assert.match(cmds, /\bfn\s+remove_zip_chunks\b/, 'remove_zip_chunks fn must exist');
  assert.match(cmds, /\bfn\s+remove_zip_chunks_at\b/, 'remove_zip_chunks_at helper must exist');
});
