const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// db-invoke must send { req: <snake_case args> } to struct-parameter commands
// (db_query, db_exec, db_register) and flat snake_case args to the rest.
// The bug: settings-config.js / ArticleMode.js had local helpers that sent
// flat args, so db_query/db_register failed with "missing required key req".
test('dbInvoke wraps req-struct commands and snake_cases args', async () => {
  const calls = [];
  globalThis.window = {
    __TAURI__: { core: { invoke: (cmd, args) => { calls.push([cmd, args]); return Promise.resolve([]); } } },
  };
  const url = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'db-invoke.js')).href;
  const mod = await import(url);

  await mod.dbInvoke('db_query', { dbId: 'local:x', sql: 'SELECT 1', params: [] });
  await mod.dbInvoke('db_register', { path: 'p', schema: {} });
  await mod.dbInvoke('db_exec', { dbId: 'local:x', sql: 'DELETE' });
  await mod.dbInvoke('db_search', { dbId: 'local:x', query: 'sepsis', limit: 20 });

  assert.deepEqual(calls[0][1], { req: { db_id: 'local:x', sql: 'SELECT 1', params: [] } });
  assert.deepEqual(calls[1][1], { req: { path: 'p', schema: {} } });
  assert.deepEqual(calls[2][1], { req: { db_id: 'local:x', sql: 'DELETE' } });
  assert.deepEqual(calls[3][1], { req: { db_id: 'local:x', query: 'sepsis', limit: 20 } });

  delete globalThis.window;
});

test('dbInvoke sends flat snake_case args to bare-parameter commands', async () => {
  const calls = [];
  globalThis.window = {
    __TAURI__: { core: { invoke: (cmd, args) => { calls.push([cmd, args]); return Promise.resolve(0); } } },
  };
  const url = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'db-invoke.js')).href;
  const mod = await import(url);

  await mod.dbInvoke('db_close', { dbId: 'local:x' });

  assert.deepEqual(calls[0][1], { db_id: 'local:x' });

  delete globalThis.window;
});
