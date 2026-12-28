const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const DB_INVOKE_URL = pathToFileURL(
  path.join(process.cwd(), 'public', 'assets', 'db-invoke.js'),
).href;
const LOGGER_URL = pathToFileURL(
  path.join(process.cwd(), 'public', 'assets', 'logger.js'),
).href;

async function loadModules() {
  const db = await import(DB_INVOKE_URL);
  const logMod = await import(LOGGER_URL);
  return { db, logger: logMod.logger, loggerService: logMod.loggerService };
}

function stubWindow(invokeImpl) {
  const calls = [];
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: (cmd, args) => {
          calls.push([cmd, args]);
          return invokeImpl(cmd, args);
        },
      },
    },
  };
  return calls;
}

test('dbInvoke perf instrumentation', async (t) => {
  const { db, logger, loggerService } = await loadModules();

  await t.test('result and rejection propagate unchanged', async () => {
    db.resetDbInvokePerfStats();
    t.after(() => { delete globalThis.window; });

    const payload = [{ id: 1, name: 'ok' }];
    stubWindow(() => Promise.resolve(payload));
    const out = await db.dbInvoke('db_query', { dbId: 'local:x', sql: 'SELECT 1', params: [] });
    assert.equal(out, payload);

    const boom = new Error('db boom');
    stubWindow(() => Promise.reject(boom));
    await assert.rejects(() => db.dbInvoke('db_query', { dbId: 'local:x', sql: 'SELECT bad', params: [] }), (err) => {
      assert.equal(err, boom);
      return true;
    });
    delete globalThis.window;
  });

  await t.test('counters increment per command and record errors', async () => {
    db.resetDbInvokePerfStats();
    stubWindow((cmd) => {
      if (cmd === 'db_query') return Promise.resolve([{ a: 1 }, { a: 2 }]);
      if (cmd === 'db_toc_search') return Promise.resolve({ rows: [] });
      return Promise.resolve(7);
    });

    await db.dbInvoke('db_query', { dbId: 'local:x', sql: 'SELECT 1', params: [] });
    await db.dbInvoke('db_query', { dbId: 'local:x', sql: 'SELECT 2', params: [] });
    await db.dbInvoke('db_toc_search', { dbId: 'local:x', query: 'heart' });

    const boom = new Error('nope');
    stubWindow(() => Promise.reject(boom));
    await assert.rejects(() => db.dbInvoke('db_search_questions', { dbId: 'local:x', query: 'x' }));

    const snap = db.getDbInvokePerfSnapshot();
    assert.equal(snap.totalCalls, 4);
    assert.equal(snap.totalErrors, 1);
    assert.equal(snap.commands.db_query.count, 2);
    assert.equal(snap.commands.db_query.errors, 0);
    assert.equal(snap.commands.db_query.lastResultCount, 2);
    assert.equal(typeof snap.commands.db_query.totalMs, 'number');
    assert.equal(typeof snap.commands.db_query.maxMs, 'number');
    assert.equal(typeof snap.commands.db_query.lastMs, 'number');
    assert.ok(snap.commands.db_query.totalMs >= 0);
    assert.equal(snap.commands.db_toc_search.count, 1);
    assert.equal(snap.commands.db_search_questions.count, 1);
    assert.equal(snap.commands.db_search_questions.errors, 1);
    delete globalThis.window;
  });

  await t.test('synchronously-throwing invoke is rethrown and counted', async () => {
    db.resetDbInvokePerfStats();
    const boom = new Error('sync throw');
    stubWindow(() => { throw boom; });

    await assert.rejects(() => db.dbInvoke('db_register', { path: 'p', schema: {} }), (err) => {
      assert.equal(err, boom);
      return true;
    });

    const snap = db.getDbInvokePerfSnapshot();
    assert.equal(snap.totalCalls, 1);
    assert.equal(snap.totalErrors, 1);
    assert.equal(snap.commands.db_register.count, 1);
    assert.equal(snap.commands.db_register.errors, 1);
    delete globalThis.window;
  });

  await t.test('debug summary contains no sql/params/content secrets', async () => {
    db.resetDbInvokePerfStats();

    const secretSql = 'SELECT * FROM Secrets WHERE note="TOP_SECRET_SQL"';
    const secretParam = 'TOP_SECRET_PARAM';
    const secretContent = 'TOP_SECRET_CONTENT';
    const secretDbId = 'local:TOP_SECRET_DBID';

    const captured = [];
    const originalDebug = logger.debug;
    const originalConfig = loggerService.getConfig();
    loggerService.updateConfig({ level: 'debug', enableConsole: false });
    logger.debug = (msg, data, context) => {
      captured.push({ msg, data, context });
      return originalDebug(msg, data, context);
    };

    try {
      stubWindow(() => Promise.resolve([{ body: secretContent, id: 1 }]));

      await db.dbInvoke('db_query', {
        dbId: secretDbId,
        sql: secretSql,
        params: [secretParam],
      });
      db.flushDbInvokePerf();

      assert.ok(captured.length >= 1, 'expected a debug log call');
      const serialized = JSON.stringify(captured);
      assert.equal(serialized.includes(secretSql), false, 'sql leaked to log');
      assert.equal(serialized.includes(secretParam), false, 'param leaked to log');
      assert.equal(serialized.includes(secretContent), false, 'result content leaked to log');
      assert.equal(serialized.includes(secretDbId), false, 'db id leaked to log');
      assert.equal(serialized.includes('TOP_SECRET'), false, 'secret marker leaked to log');

      const summary = captured.find((e) => e && e.msg === 'dbInvoke perf summary');
      assert.ok(summary, 'missing perf summary');
      assert.equal(summary.context, 'DbInvoke');
      assert.equal(summary.data.commands.db_query.count, 1);
    } finally {
      logger.debug = originalDebug;
      loggerService.updateConfig(originalConfig);
      delete globalThis.window;
    }
  });
});
