const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// Regression guard: the registry rewrite (e51134e) dropped the initRuntime()
// call that 7dad735 added. Without it runtime-bridge.getRuntime() stays null,
// so imageInterceptor's Tauri readLocalDbFile branch never runs and question
// images fail silently (no console error). settings-config must still init it.

test('runtime-bridge initRuntime wires a Tauri runtime that getRuntime returns', async () => {
  globalThis.window = { __TAURI__: { core: { invoke: () => Promise.resolve(null) } } };
  const url = pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'runtime-bridge.js')).href;
  const mod = await import(url + '?t=' + Date.now());

  assert.equal(mod.getRuntime(), null, 'runtime should start unset');
  await mod.initRuntime();
  const rt = mod.getRuntime();
  assert.ok(rt, 'runtime should be set after initRuntime');
  assert.equal(typeof rt.readLocalDbFile, 'function', 'runtime must expose readLocalDbFile');
  delete globalThis.window;
});

test('settings-config registry initializes the runtime before adapters', () => {
  const src = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'settings-config.js'), 'utf8');
  const start = src.indexOf('async initialize() {');
  assert.ok(start > -1, 'registry initialize() not found');
  const block = src.slice(start, src.indexOf('registerAdapter', start));
  assert.match(block, /initRuntime\(\)/, 'initialize() must call initRuntime()');
  assert.match(block, /!getRuntime\(\)/, 'initialize() must guard on existing runtime');
});
