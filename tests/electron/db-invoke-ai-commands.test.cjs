const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

// The four read-only AI library commands take a `req` struct like db_query/
// db_search. dbInvoke must send { req: <snake_case args> } for them, keep the
// command name unchanged, and still send bare-parameter commands flat.

const DB_INVOKE_URL = pathToFileURL(
  path.join(process.cwd(), 'public', 'assets', 'db-invoke.js'),
).href;

function stubInvoke(t, resolved) {
  const calls = [];
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: (cmd, args) => {
          calls.push([cmd, args]);
          return Promise.resolve(resolved);
        },
      },
    },
  };
  t.after(() => {
    delete globalThis.window;
  });
  return calls;
}

test('dbInvoke wraps the four AI library commands in req', async (t) => {
  const calls = stubInvoke(t, []);
  const mod = await import(DB_INVOKE_URL);

  await mod.dbInvoke('db_ai_search', { dbId: 'local:x', query: 'sepsis' });
  await mod.dbInvoke('db_ai_toc_search', { dbId: 'local:x', query: 'cardiology' });
  await mod.dbInvoke('db_ai_toc_children', { dbId: 'local:x', parentId: 42 });
  await mod.dbInvoke('db_ai_read_document', { dbId: 'local:x', docId: 'doc-7' });

  assert.deepEqual(calls[0], ['db_ai_search', { req: { db_id: 'local:x', query: 'sepsis' } }]);
  assert.deepEqual(calls[1], ['db_ai_toc_search', { req: { db_id: 'local:x', query: 'cardiology' } }]);
  assert.deepEqual(calls[2], ['db_ai_toc_children', { req: { db_id: 'local:x', parent_id: 42 } }]);
  assert.deepEqual(calls[3], ['db_ai_read_document', { req: { db_id: 'local:x', doc_id: 'doc-7' } }]);
});

test('dbInvoke still sends bare-parameter commands flat', async (t) => {
  const calls = stubInvoke(t, 0);
  const mod = await import(DB_INVOKE_URL);

  await mod.dbInvoke('db_close', { dbId: 'local:x' });

  assert.deepEqual(calls[0], ['db_close', { db_id: 'local:x' }]);
});

test('dbInvoke snake_cases camelCase keys inside req', async (t) => {
  const calls = stubInvoke(t, []);
  const mod = await import(DB_INVOKE_URL);

  await mod.dbInvoke('db_ai_toc_children', { dbId: 'local:x', parentId: 3, someKey: 'v' });

  assert.deepEqual(calls[0][1], { req: { db_id: 'local:x', parent_id: 3, some_key: 'v' } });
});
