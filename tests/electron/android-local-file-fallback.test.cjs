const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// The DB-path resolution behaviour formerly asserted on SqlJsEngine.js now
// lives in the Rust content-DB resolver (Phase 2: src-tauri/src/db_commands.rs).
test('Rust resolver scans local-databases/{resourceId}/ folders', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'src-tauri', 'src', 'db_commands.rs'),
    'utf8'
  );

  assert.match(src, /resolve_local_databases_dir\(\)/, 'resolver should use the shared local-databases root');
  assert.match(src, /base\.join\(name\)/, 'resolver should probe local-databases/{resourceId}/');
  assert.match(src, /\.db.*\.sqlite|\.db", "\.sqlite/s, 'resolver should accept .db and .sqlite files');
});

test('sql.js WASM engine files are removed (Rust backend)', () => {
  const dir = path.join(process.cwd(), 'public', 'assets');
  assert.ok(!fs.existsSync(path.join(dir, 'SqlJsEngine.js')), 'SqlJsEngine.js should be deleted');
  assert.ok(!fs.existsSync(path.join(dir, 'SqlJsWorker-BR1Eo-oJ.js')), 'sql.js worker should be deleted');
  assert.ok(!fs.existsSync(path.join(dir, 'DatabaseCacheManager.js')), 'DatabaseCacheManager.js should be deleted');
});

test('adapters query through the Rust pool', () => {
  const src = fs.readFileSync(
    path.join(process.cwd(), 'public', 'assets', 'session-services.js'),
    'utf8'
  );

  assert.match(src, /await engineQuery\(/, 'session adapters should call engineQuery');
  assert.doesNotMatch(src, /this\.engine/, 'no adapter should hold a sql.js engine reference');
});
