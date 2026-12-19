// session-logger.test.cjs — session-services.js logs through the structured
// logger, not the console.
//
// The three console.warn/error sites (category counts, category map, external
// graphic) now go through logger.js with the "SessionServices" context tag, so
// their messages land in the log buffer (and the console only when the dev
// console is enabled). This drives each error path and checks both sides.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

const CONFIG = {
  id: 'local:broken-bank',
  path: 'local:broken-bank',
  platform: 'uworld',
  type: 'question-bank',
  name: 'Broken Bank',
  schema: { tables: {}, columns: {} },
};

let failCommands;

function installTauri() {
  failCommands = new Set();
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd) => {
          if (failCommands.has(cmd)) throw new Error(`${cmd} is gone`);
          if (cmd === 'db_query') return [];
          return null;
        },
      },
    },
  };
  globalThis.location = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible', body: null, getElementById: () => null, querySelectorAll: () => [] };
}

async function loadModules() {
  installTauri();
  const servicesUrl = pathToFileURL(path.join(ASSETS, 'session-services.js')).href;
  const loggerUrl = pathToFileURL(path.join(ASSETS, 'logger.js')).href;
  const services = await import(`${servicesUrl}?t=${Math.random()}`);
  const { loggerService } = await import(loggerUrl);
  loggerService.flushBuffer();
  return { adapter: new services.QuestionBankAdapter(), article: new services.ArticleDatabaseAdapter(), loggerService };
}

// The console must stay silent while the entries land in the logger buffer.
function withConsoleSpy(fn) {
  const calls = [];
  const originalWarn = console.warn;
  const originalError = console.error;
  console.warn = (...args) => calls.push(['warn', ...args]);
  console.error = (...args) => calls.push(['error', ...args]);
  return Promise.resolve(fn()).finally(() => {
    console.warn = originalWarn;
    console.error = originalError;
  }).then((result) => ({ result, calls }));
}

function entries(loggerService) {
  return loggerService.buffer.map((e) => ({ level: e.level, message: e.message, context: e.context }));
}

test('the category-counts error paths log through the logger', async () => {
  const { adapter, loggerService } = await loadModules();
  // The command fails first: the adapter warns and falls back to the reader.
  failCommands.add('qbank_category_counts');
  const first = await withConsoleSpy(() => adapter.getQuestionCountsByCategory(CONFIG));
  assert.deepEqual(first.result, { bySubject: {}, bySystem: {} }, 'the fallback result is still returned');
  assert.deepEqual(first.calls, [], 'nothing may reach the console');
  const fallbackWarn = entries(loggerService).find((e) => e.message.includes('qbank_category_counts unavailable'));
  assert.ok(fallbackWarn, 'the fallback must be logged');
  assert.equal(fallbackWarn.level, 'warn');
  assert.equal(fallbackWarn.context, 'SessionServices');

  // Now the reader fails too: its own catch logs.
  loggerService.flushBuffer();
  failCommands.add('db_query');
  const second = await withConsoleSpy(() => adapter.getQuestionCountsByCategory(CONFIG));
  assert.deepEqual(second.result, { bySubject: {}, bySystem: {} });
  assert.deepEqual(second.calls, [], 'nothing may reach the console');
  const logged = entries(loggerService).find((e) => e.message === 'Failed to get question counts by category');
  assert.ok(logged, 'the reader failure must be logged');
  assert.equal(logged.level, 'warn');
  assert.equal(logged.context, 'SessionServices');
});

test('the category-map error path logs through the logger', async () => {
  const { adapter, loggerService } = await loadModules();
  // The map's only read is db_query, so failing it reaches the catch.
  failCommands.add('db_query');
  const { calls } = await withConsoleSpy(() => adapter.getQuestionCategoryMap(CONFIG));
  assert.deepEqual(calls, [], 'nothing may reach the console');
  const logged = entries(loggerService).find((e) => e.message === 'Failed to get question category map');
  assert.ok(logged, 'the failure must be logged');
  assert.equal(logged.level, 'warn');
  assert.equal(logged.context, 'SessionServices');
});

test('the external-graphic error path logs through the logger', async () => {
  const { article, loggerService } = await loadModules();
  failCommands.add('db_query');
  const { result, calls } = await withConsoleSpy(() => article.getExternalGraphic(CONFIG, 5));
  assert.equal(result, null, 'a broken graphic read still returns null');
  assert.deepEqual(calls, [], 'nothing may reach the console');
  const logged = entries(loggerService).find((e) => e.message === '[ArticleDatabaseAdapter] getExternalGraphic error');
  assert.ok(logged, 'the failure must be logged');
  assert.equal(logged.level, 'error');
  assert.equal(logged.context, 'SessionServices');
});
