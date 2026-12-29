// B11: unknown-resource routing fails closed.
//
// registerLocalDatabase() used to default every folder without a recognized
// manifest to the generic qbank type/platform — the wrong adapter for anything
// that was not a genuine question bank. The fix refuses the guess only for
// TRULY unknown resources (no recognized manifest type/adapter AND no
// legacy-recognizable name shape); legacy-recognizable no-manifest folders
// and recognized manifests keep their previous behaviour byte-identical.
//
// The screen grouping is exercised the same way the other routing tests
// extract their subject: pull the pure functions out of the module source
// and drive them with synthetic descriptors.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const A = (...p) => path.join(ROOT, 'public', 'assets', ...p);
const settingsSrc = fs.readFileSync(A('settings-config.js'), 'utf8');
const screenSrc = fs.readFileSync(A('resource-manager-screen.js'), 'utf8');

function extractFn(src, needle) {
  const start = src.indexOf(needle);
  assert.ok(start > -1, `${needle} not found`);
  let depth = 0;
  let i = src.indexOf('{', start);
  for (; i < src.length; i += 1) {
    if (src[i] === '{') depth += 1;
    else if (src[i] === '}') { depth -= 1; if (depth === 0) { i += 1; break; } }
  }
  return src.slice(start, i);
}

async function loadKeys() {
  return import(require('node:url').pathToFileURL(A('platform-keys.js')).href);
}

function makeAdapterKeyFor(keys) {
  const body = extractFn(settingsSrc, 'function adapterKeyFor(config) {');
  const factory = new Function(
    'PLATFORM', 'ADAPTER_KEY', 'isLibraryType', 'normalizeAdapterKey', 'normalizePlatform',
    `${body}\nreturn adapterKeyFor;`
  );
  return factory(keys.PLATFORM, keys.ADAPTER_KEY, keys.isLibraryType, keys.normalizeAdapterKey, keys.normalizePlatform);
}

async function makeRegister() {
  const keys = await loadKeys();
  const adapterKeyFor = makeAdapterKeyFor(keys);
  const normalizeBody = extractFn(settingsSrc, 'function normalizeDeclaredSchema(declared) {');
  const sanitizeSqlIdentifier = (v) => (/^[A-Za-z_][A-Za-z0-9_]*$/.test(String(v || '')) ? String(v) : null);
  const normalizeDeclaredSchema = new Function('sanitizeSqlIdentifier', `${normalizeBody}\nreturn normalizeDeclaredSchema;`)(sanitizeSqlIdentifier);
  const registerBody = extractFn(settingsSrc, 'async registerLocalDatabase(name, manifestHint = null) {');
  const warns = [];
  const Xe = { warn: (m, d, c) => warns.push({ m, d, c }), info: () => {}, error: () => {}, debug: () => {} };
  const databaseConfigs = new Map();
  const factory = new Function(
    'databaseConfigs', 'Xe', 'window', 'readImportedResources', 'dbInvoke',
    'normalizeDeclaredSchema', 'PLATFORM', 'DB_TYPE', 'ADAPTER_KEY', 'adapterKeyFor',
    'legacyPlatformFromName', 'legacyDbTypeFromName', 'normalizeAdapterKey', 'normalizePlatform',
    `return { ${registerBody} };`
  );
  const obj = factory(
    databaseConfigs, Xe, { __LOCAL_RESOURCES__: [] }, () => [], async () => ({}),
    normalizeDeclaredSchema, keys.PLATFORM, keys.DB_TYPE, keys.ADAPTER_KEY, adapterKeyFor,
    keys.legacyPlatformFromName, keys.legacyDbTypeFromName, keys.normalizeAdapterKey, keys.normalizePlatform
  );
  obj.initialize = async () => {};
  return { register: obj.registerLocalDatabase.bind(obj), databaseConfigs, warns };
}

test('unknown no-manifest resource fails closed: warns with id only, throws, registers nothing', async () => {
  const { register, databaseConfigs, warns } = await makeRegister();
  await assert.rejects(
    register('mystery-pack-2024'),
    /Unrecognized resource: local:mystery-pack-2024/
  );
  assert.equal(databaseConfigs.size, 0, 'no guessed qbank config may be registered');
  assert.deepEqual(warns, [{
    m: 'Unrecognized resource: no recognized manifest or legacy shape; refusing to guess its type',
    d: { dbId: 'local:mystery-pack-2024' },
    c: 'databaseRegistry'
  }]);
});

test('manifest with unrecognized type and adapter also fails closed', async () => {
  const { register, databaseConfigs } = await makeRegister();
  await assert.rejects(
    register('mystery-pack-2024', { type: 'video-course', adapter: 'video', primaryDb: 'x.db' }),
    /Unrecognized resource/
  );
  assert.equal(databaseConfigs.size, 0);
});

test('legacy-shaped no-manifest folders still resolve (deliberate legacy path preserved)', async () => {
  const { register, databaseConfigs, warns } = await makeRegister();
  // Name token the legacy platform sniffer explicitly recognizes.
  const id = await register('uworld-step2-2025');
  assert.equal(id, 'local:uworld-step2-2025');
  const cfg = databaseConfigs.get(id);
  assert.ok(cfg, 'legacy qbank-shaped folder must register');
  assert.equal(cfg.type, 'question-bank');
  assert.equal(cfg.platform, 'qbank');
  assert.equal(cfg.adapterKey, 'qbank');

  // Name token the legacy type sniffer explicitly recognizes.
  const libId = await register('some-new-library');
  assert.ok(databaseConfigs.get(libId), 'legacy library-shaped folder must register');
  assert.deepEqual(warns, [], 'recognized legacy shapes must not warn');
});

test('recognized manifests on generic names are unchanged', async () => {
  const { register, databaseConfigs } = await makeRegister();
  const bankId = await register('mystery-pack-2024', { type: 'qbank', adapter: 'qbank', primaryDb: 'bank.db' });
  const bank = databaseConfigs.get(bankId);
  assert.equal(bank.type, 'question-bank');
  assert.equal(bank.adapterKey, 'qbank');

  const libId = await register('mystery-lib-2024', { type: 'library', adapter: 'article', primaryDb: 'lib.db' });
  const lib = databaseConfigs.get(libId);
  assert.equal(lib.type, 'library');
  assert.equal(lib.adapterKey, 'article');
});

test('adapterKeyFor recognized paths return canonical keys (fix lives at registration)', async () => {
  const keys = await loadKeys();
  const adapterKeyFor = makeAdapterKeyFor(keys);
  assert.equal(adapterKeyFor({ type: 'question-bank', platform: 'qbank' }), 'qbank');
  // Legacy persisted values are accepted on read and normalize to canonical.
  assert.equal(adapterKeyFor({ type: 'question-bank', platform: 'uworld' }), 'qbank');
  assert.equal(adapterKeyFor({ type: 'library', platform: 'other', manifest: { adapter: 'article', type: 'library' } }), 'article');
  // Documented shims, unchanged: flashcard has no registry row (bypass path),
  // clinical-workflow manifest adapter maps to article in the registry key table.
  assert.equal(adapterKeyFor({ type: 'flashcard', platform: 'qbank', manifest: { adapter: 'flashcard' } }), 'qbank');
  assert.equal(adapterKeyFor({ type: 'library', platform: 'other', manifest: { adapter: 'clinical-workflow', type: 'library' } }), 'article');
  assert.equal(adapterKeyFor({ type: 'library', platform: 'other', manifest: { adapter: 'visualdx', type: 'library' } }), 'article');
});

async function makeScreenGrouping() {
  const keys = await loadKeys();
  const start = screenSrc.indexOf('const NOTEBOOK_ID');
  const end = screenSrc.indexOf('\nfunction ResourceRow');
  assert.ok(start > -1 && end > start, 'grouping block not found in resource-manager-screen.js');
  const slice = screenSrc.slice(start, end);
  const icon = () => null;
  const factory = new Function(
    'LibraryBookIcon', 'BrainIcon', 'LayersIcon', 'NotebookIcon', 'AlertIcon',
    'ADAPTER_KEY', 'normalizeAdapterKey',
    `${slice}\nreturn { groupFor, GROUPS };`
  );
  return factory(icon, icon, icon, icon, icon, keys.ADAPTER_KEY, keys.normalizeAdapterKey);
}

test('screen grouping puts unknown descriptors in the Other bucket', async () => {
  const { groupFor, GROUPS } = await makeScreenGrouping();
  assert.ok(GROUPS.some(g => g.id === 'other' && g.label === 'Unknown / Other'), 'explicit Other bucket must exist');
  assert.equal(groupFor({ id: 'mystery-pack-2024' }), 'other');
  assert.equal(groupFor({ id: 'mystery-pack-2024', manifest: { type: 'video-course' } }), 'other');
  assert.equal(groupFor({}), 'other');
});

test('screen grouping keeps recognized kinds (and bypass kinds) out of Other', async () => {
  const { groupFor } = await makeScreenGrouping();
  assert.equal(groupFor({ id: 'x', manifest: { type: 'library' } }), 'libraries');
  assert.equal(groupFor({ id: 'x', manifest: { type: 'qbank' } }), 'banks');
  assert.equal(groupFor({ id: 'x', manifest: { type: 'flashcard' } }), 'flashcards');
  // Flashcards are served by their bypass adapter, grouped by adapter too.
  assert.equal(groupFor({ id: 'x', manifest: { adapter: 'flashcard' } }), 'flashcards');
  // Declared-type clinical-workflow-shaped library groups as a library via its type;
  // the bare adapter token alone claims no registry library adapter.
  assert.equal(groupFor({ id: 'x', manifest: { type: 'library', adapter: 'clinical-workflow' } }), 'libraries');
  assert.equal(groupFor({ id: 'x', manifest: { adapter: 'clinical-workflow' } }), 'other');
  // Legacy alias inputs normalize to the same canonical grouping.
  assert.equal(groupFor({ id: 'x', manifest: { type: 'library', adapter: 'visualdx' } }), 'libraries');
  assert.equal(groupFor({ id: 'x', manifest: { adapter: 'visualdx' } }), 'other');
  assert.equal(groupFor({ id: 'notebook' }), 'notebook');
});
