// ccs-manifest-adapter.test.cjs — CCS manifest vocabulary + adapter behaviour.
//
// Synthetic fixture database only (no third-party case content). The adapter's
// SQL is executed for real through node:sqlite by routing dbInvoke's
// db_query command at the renderer's Tauri bridge.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');
const ADAPTER_URL = pathToFileURL(path.join(ASSETS, 'ccs-adapter.js')).href;
const KEYS_URL = pathToFileURL(path.join(ASSETS, 'platform-keys.js')).href;

const CONFIG = {
  id: 'local:ccs-fixture',
  path: 'local:ccs-fixture',
  name: 'Directory Name',
  type: 'ccs',
  platform: 'other',
  manifest: {
    manifestVersion: 1,
    resourceId: 'ccs-fixture',
    displayName: 'CCS Fixture Bank',
    type: 'ccs',
    adapter: 'ccs',
    version: '1',
    primaryDb: 'ccs.db',
  },
};

const FORBIDDEN_SUMMARY_FIELDS = ['dx', 'dxk', 'tp', 'clinicalReview', 'r', 'k', 'bad', 'ev'];

function makeLocalStorage() {
  const map = new Map();
  return {
    get length() {
      return map.size;
    },
    key: i => [...map.keys()][i] ?? null,
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

const envState = { db: null, queries: 0, capturedQueries: [], ftsAttempts: 0, failFtsTimes: 0 };

function installEnv(db, options = {}) {
  envState.db = db;
  envState.capturedQueries = [];
  envState.ftsAttempts = 0;
  envState.failFtsTimes = options.failFtsTimes ?? 0;
  globalThis.localStorage = makeLocalStorage();
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          if (cmd === 'db_query') {
            envState.queries += 1;
            const { sql, params } = args.req;
            envState.capturedQueries.push({ sql, params: params ? [...params] : [] });
            if (sql.includes('CasesFts MATCH')) {
              envState.ftsAttempts += 1;
              if (envState.ftsAttempts <= envState.failFtsTimes) {
                throw new Error('simulated FTS MATCH failure');
              }
            }
            const stmt = envState.db.prepare(sql);
            return params && params.length ? stmt.all(...params) : stmt.all();
          }
          throw new Error(`unexpected command: ${cmd}`);
        },
      },
    },
  };
}

function summaryQuery() {
  const found = envState.capturedQueries.filter(
    q => q.sql.includes('FROM Cases') && q.sql.includes('patient_name')
  );
  return found.at(-1);
}

let adapterModule;
function loadAdapter() {
  adapterModule ||= import(ADAPTER_URL);
  return adapterModule;
}

function casePayload(id, rank, system, diagnosis, teaching) {
  return {
    id,
    rank,
    sys: system,
    loc: 'ed',
    st: 480,
    pt: [`Placeholder Patient ${rank}`, 54, rank === 1 ? 'M' : 'F'],
    vig: `Synthetic vignette ${rank}: placeholder presentation for ${system}.`,
    v: ['37.0', '88', '120/80', '18', '98'],
    hx: 'Synthetic history placeholder.',
    px: { gen: 'Synthetic general exam placeholder.' },
    r: { 'ord-lab-1': 'Synthetic lab result placeholder.' },
    k: [['ord-lab-1', 15, 4, 'Order the synthetic lab']],
    pe: 'gen cv',
    x: '',
    ok: '',
    bad: [],
    dest: ['ward', 30, 4],
    unsafe: 'home',
    ev: [],
    end: 600,
    dx: diagnosis,
    dxk: diagnosis.toLowerCase().split(' ').join('|'),
    tp: teaching,
    clinicalReview: { reasoning: `Synthetic reasoning ${rank}` },
  };
}

function buildFixture(options = {}) {
  const db = new DatabaseSync(':memory:');
  const {
    format = 'mingming-ccs',
    schemaVersion = '1',
    includeOrdersTable = true,
    includeCasesTable = true,
    includeFts = true,
    caseCountOverride = null,
    orderCountOverride = null,
    examCaseIds = '["case-2","case-1"]',
    examMinutes = '[10,20]',
    badCaseJson = false,
    badOrderJson = false,
  } = options;

  db.exec(`
    CREATE TABLE Meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
    CREATE TABLE Cases (
      id TEXT PRIMARY KEY,
      rank INTEGER NOT NULL UNIQUE,
      system TEXT NOT NULL,
      location TEXT NOT NULL,
      start_minutes INTEGER NOT NULL,
      duration_minutes INTEGER NOT NULL,
      patient_name TEXT NOT NULL,
      patient_age_years INTEGER NOT NULL,
      patient_age_days INTEGER,
      patient_sex TEXT NOT NULL,
      diagnosis TEXT NOT NULL,
      vignette TEXT NOT NULL,
      search_text TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );
    CREATE TABLE Orders (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL,
      name TEXT NOT NULL,
      aliases TEXT NOT NULL DEFAULT '',
      delay_minutes INTEGER NOT NULL DEFAULT 0,
      is_iv INTEGER NOT NULL DEFAULT 0,
      is_invasive INTEGER NOT NULL DEFAULT 0,
      default_result TEXT NOT NULL DEFAULT '',
      payload_json TEXT NOT NULL
    );
  `);
  if (!includeOrdersTable) db.exec('DROP TABLE Orders');
  if (!includeCasesTable) db.exec('DROP TABLE Cases');
  if (includeFts) {
    db.exec("CREATE VIRTUAL TABLE CasesFts USING fts5(case_id UNINDEXED, search_text, tokenize = 'unicode61')");
  }

  const orders = [
    {
      id: 'ord-lab-1',
      c: 'L',
      n: 'Synthetic Lab Panel',
      al: 'synthetic lab panel',
      d: 15,
      iv: false,
      inv: false,
      def: 'Synthetic default lab result.',
    },
    {
      id: 'ord-med-1',
      c: 'M',
      n: 'Synthetic Medication',
      al: 'synthetic medication',
      d: 0,
      iv: true,
      inv: false,
      def: 'Synthetic medication default.',
    },
  ];
  const cases = [
    { id: 'case-1', rank: 1, system: 'Cardiology', location: 'ed', diagnosis: 'Synthetic Condition Alpha', teaching: 'Synthetic teaching alpha.', search: 'synthetic chest heart presentation' },
    { id: 'case-2', rank: 2, system: 'Pulmonology', location: 'office', diagnosis: 'Synthetic Condition Beta', teaching: 'Synthetic teaching beta.', search: 'synthetic lungs pulmonary presentation' },
  ];

  const setMeta = db.prepare('INSERT INTO Meta (key, value) VALUES (?, ?)');
  setMeta.run('schema_version', schemaVersion);
  setMeta.run('format', format);
  setMeta.run('title', 'Synthetic CCS Bank');
  setMeta.run('case_count', String(caseCountOverride ?? (includeCasesTable ? cases.length : 0)));
  setMeta.run('order_count', String(orderCountOverride ?? (includeOrdersTable ? orders.length : 0)));
  if (examCaseIds != null) setMeta.run('exam_case_ids', examCaseIds);
  if (examMinutes != null) setMeta.run('exam_minutes', examMinutes);

  if (includeOrdersTable) {
    const insertOrder = db.prepare(`
      INSERT INTO Orders (id, category, name, aliases, delay_minutes, is_iv, is_invasive, default_result, payload_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    for (const order of orders) {
      const payload = badOrderJson && order.id === 'ord-med-1' ? '{not-json' : JSON.stringify(order);
      insertOrder.run(
        order.id, order.c, order.n, order.al, order.d,
        order.iv ? 1 : 0, order.inv ? 1 : 0, order.def, payload
      );
    }
  }

  if (includeCasesTable) {
    const insertCase = db.prepare(`
      INSERT INTO Cases (id, rank, system, location, start_minutes, duration_minutes,
        patient_name, patient_age_years, patient_age_days, patient_sex,
        diagnosis, vignette, search_text, payload_json)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insertFts = includeFts
      ? db.prepare('INSERT INTO CasesFts (case_id, search_text) VALUES (?, ?)')
      : null;
    for (const item of cases) {
      const payload = casePayload(item.id, item.rank, item.system, item.diagnosis, item.teaching);
      const payloadText = badCaseJson && item.id === 'case-2' ? '{not-json' : JSON.stringify(payload);
      insertCase.run(
        item.id, item.rank, item.system, item.location, 480, 120,
        payload.pt[0], payload.pt[1], null, payload.pt[2],
        item.diagnosis, payload.vig, item.search, payloadText
      );
      if (insertFts) insertFts.run(item.id, item.search);
    }
  }
  return db;
}

function rustArray(source, name) {
  const re = new RegExp(`pub const ${name}: \\[&str; \\d+\\] = \\[([\\s\\S]*?)\\];`);
  const match = source.match(re);
  assert.ok(match, `${name} not found in resource_manifest.rs`);
  return [...match[1].matchAll(/"([^"]+)"/g)].map(m => m[1]);
}

test('manifest vocabulary parity between platform-keys.js and Rust manifest validation', async () => {
  const keys = await import(KEYS_URL);
  const rust = fs.readFileSync(path.join(ROOT, 'src-tauri', 'src', 'resource_manifest.rs'), 'utf8');

  assert.equal(keys.DB_TYPE.CCS, 'ccs');
  assert.equal(keys.ADAPTER_KEY.CCS, 'ccs');
  assert.equal(keys.ADAPTER_FAMILY.CCS, 'ccs');
  assert.equal(keys.familyForAdapterKey(keys.ADAPTER_KEY.CCS), keys.ADAPTER_FAMILY.CCS);
  assert.ok(keys.MANIFEST_ADAPTER_KEYS.includes('ccs'));
  assert.ok(keys.MANIFEST_TYPES.includes('ccs'));
  // Canonical parity (order-insensitive): the JS canonical sets must exactly
  // match the Rust canonical accepted sets. Legacy aliases are accepted on
  // read on both sides and are asserted separately against explicit lists —
  // they are never canonical members.
  const LEGACY_ADAPTERS = ['amboss', 'nbme', 'uworld', 'access-medicine', 'lexi-drugs', 'uptodate', 'visualdx'];
  const LEGACY_APPEARANCES = ['amboss', 'nbme'];
  const sorted = arr => [...arr].sort();

  assert.deepEqual(sorted(keys.MANIFEST_TYPES), sorted(rustArray(rust, 'MANIFEST_TYPES')));

  const rustAdapters = rustArray(rust, 'MANIFEST_ADAPTERS');
  const rustCanonicalAdapters = rustAdapters.filter(a => !LEGACY_ADAPTERS.includes(a));
  assert.deepEqual(sorted(keys.MANIFEST_ADAPTER_KEYS), sorted(rustCanonicalAdapters));
  assert.deepEqual(sorted(rustAdapters), sorted([...keys.MANIFEST_ADAPTER_KEYS, ...LEGACY_ADAPTERS]));
  for (const legacy of LEGACY_ADAPTERS) {
    assert.ok(rustAdapters.includes(legacy), `Rust accepts legacy adapter alias ${legacy}`);
    const normalized = keys.normalizeAdapterKey(legacy);
    assert.notEqual(normalized, legacy, `legacy adapter ${legacy} must normalize`);
    assert.ok(keys.MANIFEST_ADAPTER_KEYS.includes(normalized), `legacy adapter ${legacy} normalizes to a canonical key`);
    assert.ok(rustCanonicalAdapters.includes(normalized), `legacy adapter ${legacy} normalizes to a Rust canonical adapter`);
  }
  // Every canonical platform (except the platform-only `other`) is a canonical
  // adapter on both sides; legacy platform aliases normalize to canonical members.
  const platformValues = Object.values(keys.PLATFORM);
  for (const legacy of Object.keys(keys.LEGACY_VALUE_ALIASES.PLATFORM)) {
    const normalized = keys.normalizePlatform(legacy);
    assert.ok(platformValues.includes(normalized), `legacy platform ${legacy} normalizes to a canonical PLATFORM member`);
    assert.notEqual(normalized, legacy);
  }
  for (const value of platformValues.filter(v => v !== keys.PLATFORM.OTHER)) {
    assert.ok(keys.MANIFEST_ADAPTER_KEYS.includes(value), `canonical PLATFORM ${value} is a manifest adapter`);
    assert.ok(rustCanonicalAdapters.includes(value), `canonical PLATFORM ${value} is a Rust canonical adapter`);
  }

  const rustAppearances = rustArray(rust, 'APPEARANCES');
  const rustCanonicalAppearances = rustAppearances.filter(a => !LEGACY_APPEARANCES.includes(a));
  assert.deepEqual(sorted(Object.values(keys.APPEARANCE)), sorted(rustCanonicalAppearances));
  assert.deepEqual(sorted(rustAppearances), sorted([...Object.values(keys.APPEARANCE), ...LEGACY_APPEARANCES]));
  for (const legacy of LEGACY_APPEARANCES) {
    assert.ok(rustAppearances.includes(legacy), `Rust accepts legacy appearance alias ${legacy}`);
    const normalized = keys.normalizeAppearance(legacy);
    assert.notEqual(normalized, legacy, `legacy appearance ${legacy} must normalize`);
    assert.ok(Object.values(keys.APPEARANCE).includes(normalized), `legacy appearance ${legacy} normalizes to a canonical APPEARANCE member`);
    assert.ok(rustCanonicalAppearances.includes(normalized), `legacy appearance ${legacy} normalizes to a Rust canonical appearance`);
  }

  assert.match(rust, /\("ccs", "ccs"\) => true/);

  for (const method of ['getCCSCases', 'getCCSCase', 'getCCSOrders', 'getCCSSystems', 'searchCCS']) {
    assert.ok(keys.familiesForMethod(method)?.includes(keys.ADAPTER_FAMILY.CCS), `${method} is CCS-family`);
  }
  assert.ok(keys.familiesForMethod('getMetadata')?.includes(keys.ADAPTER_FAMILY.CCS));
  assert.ok(keys.familiesForMethod('search')?.includes(keys.ADAPTER_FAMILY.CCS));

  // Every discovery/catalog mapping keeps the ccs -> ccs-cases category in lockstep.
  const mappingFiles = [
    path.join(ROOT, 'src-tauri', 'src', 'commands.rs'),
    path.join(ROOT, 'vite.config.js'),
    path.join(ROOT, 'scripts', 'generate-db-index.cjs'),
    path.join(ASSETS, 'unified-resource-manager.js'),
    path.join(ASSETS, 'settings-config.js'),
  ];
  for (const file of mappingFiles) {
    const text = fs.readFileSync(file, 'utf8');
    assert.match(text, /ccs-cases/, `${path.relative(ROOT, file)} maps ccs to ccs-cases`);
  }
  const settings = fs.readFileSync(path.join(ASSETS, 'settings-config.js'), 'utf8');
  assert.match(settings, /manifestAdapter === ADAPTER_KEY\.CCS\) return ADAPTER_KEY\.CCS/);
  assert.match(settings, /ccs: DB_TYPE\.CCS/);
  assert.match(settings, /new CCSAdapter\(\)/);
});

test('metadata, summaries, systems and full case reads hide answer fields', async () => {
  const db = buildFixture();
  try {
    installEnv(db);
    const { CCSAdapter } = await loadAdapter();
    const adapter = new CCSAdapter();

    const metadata = await adapter.getMetadata(CONFIG);
    assert.equal(metadata.title, 'CCS Fixture Bank', 'manifest displayName wins over Meta.title');
    assert.equal(metadata.caseCount, 2);
    assert.equal(metadata.orderCount, 2);
    assert.equal(metadata.schemaVersion, '1');
    assert.deepEqual(metadata.systems, { Cardiology: 1, Pulmonology: 1 });

    const list = await adapter.getCCSCases(CONFIG);
    assert.equal(list.cases.length, 2);
    assert.deepEqual(list.cases.map(c => c.id), ['case-1', 'case-2']);
    assert.deepEqual(list.systems, [
      { name: 'Cardiology', count: 1 },
      { name: 'Pulmonology', count: 1 },
    ]);
    assert.deepEqual(list.meta.examCaseIds, ['case-2', 'case-1']);
    assert.deepEqual(list.meta.examMinutes, [10, 20]);
    assert.deepEqual(list.meta.exam_case_ids, ['case-2', 'case-1']);
    assert.deepEqual(list.meta.exam_minutes, [10, 20]);
    assert.equal(list.meta.title, 'CCS Fixture Bank');

    for (const summary of list.cases) {
      for (const field of FORBIDDEN_SUMMARY_FIELDS) {
        assert.equal(Object.hasOwn(summary, field), false, `summary must not expose ${field}`);
      }
      assert.equal(Object.hasOwn(summary, 'diagnosis'), false);
      assert.equal(Object.hasOwn(summary, 'payload_json'), false);
      const text = JSON.stringify(summary);
      assert.doesNotMatch(text, /Synthetic Condition (Alpha|Beta)/, 'diagnosis must not leak in summaries');
      assert.doesNotMatch(text, /Synthetic teaching (alpha|beta)/, 'teaching points must not leak in summaries');
      assert.doesNotMatch(text, /Synthetic reasoning/, 'clinical review must not leak in summaries');
      assert.equal(summary.rank, summary.id === 'case-1' ? 1 : 2);
      assert.ok(summary.system && summary.location && summary.vignette);
    }

    assert.deepEqual(await adapter.getCCSSystems(CONFIG), { Cardiology: 1, Pulmonology: 1 });

    const full = await adapter.getCCSCase(CONFIG, 'case-1');
    assert.equal(full.id, 'case-1');
    assert.equal(full.rank, 1);
    assert.equal(full.dx, 'Synthetic Condition Alpha');
    assert.ok(full.tp);
    assert.ok(full.clinicalReview);
    assert.ok(full.r['ord-lab-1']);
    assert.equal(await adapter.getCCSCase(CONFIG, 'missing-case'), null);

    const filtered = await adapter.getCCSCases(CONFIG, { system: 'Pulmonology', location: 'office' });
    assert.deepEqual(filtered.cases.map(c => c.id), ['case-2']);
  } finally {
    db.close();
  }
});

test('orders are parsed and cached per database; FTS and LIKE search return safe summaries', async () => {
  const db = buildFixture();
  try {
    installEnv(db);
    const { CCSAdapter } = await loadAdapter();
    const adapter = new CCSAdapter();

    const orders = await adapter.getCCSOrders(CONFIG);
    assert.deepEqual(Object.keys(orders).sort(), ['ord-lab-1', 'ord-med-1']);
    assert.equal(orders['ord-lab-1'].n, 'Synthetic Lab Panel');
    assert.equal(orders['ord-med-1'].iv, true);

    const queriesAfterFirst = envState.queries;
    const again = await adapter.getCCSOrders(CONFIG);
    assert.equal(again, orders, 'second read returns the cached catalogue');
    assert.equal(envState.queries, queriesAfterFirst, 'cached orders issue no SQL');

    const ftsHits = await adapter.search(CONFIG, 'heart');
    assert.equal(ftsHits.length, 1);
    assert.equal(ftsHits[0].id, 'case-1');
    for (const field of FORBIDDEN_SUMMARY_FIELDS) {
      assert.equal(Object.hasOwn(ftsHits[0], field), false);
    }

    const aliasHits = await adapter.searchCCS(CONFIG, 'pulmonary', 5);
    assert.equal(aliasHits.length, 1);
    assert.equal(aliasHits[0].id, 'case-2');
  } finally {
    db.close();
  }

  const likeDb = buildFixture({ includeFts: false });
  try {
    installEnv(likeDb);
    const { CCSAdapter } = await loadAdapter();
    const adapter = new CCSAdapter();
    const hits = await adapter.search(CONFIG, 'Pulmonology');
    assert.deepEqual(hits.map(c => c.id), ['case-2']);
  } finally {
    likeDb.close();
  }
});

test('bad schema, counts, JSON and payload identity are rejected with a clear error', async () => {
  const { CCSAdapter } = await loadAdapter();
  const expectSchemaError = async (options, method = 'getMetadata') => {
    const db = buildFixture(options);
    try {
      installEnv(db);
      const adapter = new CCSAdapter();
      await assert.rejects(
        () => adapter[method](CONFIG, method === 'getCCSCase' ? 'case-2' : method === 'getCCSOrders' ? undefined : undefined),
        error => {
          assert.match(error.message, /Unsupported CCS database schema \(expected mingming-ccs v1\)/);
          return true;
        }
      );
    } finally {
      db.close();
    }
  };

  await expectSchemaError({ format: 'other-format' });
  await expectSchemaError({ schemaVersion: '2' });
  await expectSchemaError({ includeOrdersTable: false });
  await expectSchemaError({ includeCasesTable: false });
  await expectSchemaError({ caseCountOverride: 99 });
  await expectSchemaError({ orderCountOverride: 99 });
  await expectSchemaError({ examCaseIds: '["ghost"]' });
  await expectSchemaError({ examMinutes: '[]' });
  await expectSchemaError({ badCaseJson: true }, 'getCCSCase');
  await expectSchemaError({ badOrderJson: true }, 'getCCSOrders');
});

test('getCCSCases pushes system/location/query/limit into bound summary SQL', async () => {
  const db = buildFixture();
  try {
    installEnv(db);
    const { CCSAdapter } = await loadAdapter();
    const adapter = new CCSAdapter();

    envState.capturedQueries.length = 0;
    const combined = await adapter.getCCSCases(CONFIG, {
      system: 'cardiology',
      location: 'ED',
      query: 'Placeholder Patient 1',
      limit: 5,
    });
    assert.deepEqual(combined.cases.map(c => c.id), ['case-1']);

    let q = summaryQuery();
    assert.ok(q, 'summary query captured');
    assert.match(q.sql, /WHERE system = \? COLLATE NOCASE/);
    assert.match(q.sql, /location = \? COLLATE NOCASE/);
    assert.match(
      q.sql,
      /\(id LIKE \? COLLATE NOCASE OR patient_name LIKE \? COLLATE NOCASE OR system LIKE \? COLLATE NOCASE OR location LIKE \? COLLATE NOCASE OR vignette LIKE \? COLLATE NOCASE\)/
    );
    assert.match(q.sql, /ORDER BY rank ASC, id ASC LIMIT \?/);
    const like = '%Placeholder Patient 1%';
    assert.deepEqual(q.params, ['cardiology', 'ED', like, like, like, like, like, 5]);

    const selectList = q.sql.slice(q.sql.indexOf('SELECT') + 'SELECT'.length, q.sql.indexOf(' FROM Cases'));
    for (const forbidden of ['diagnosis', 'payload_json', 'search_text']) {
      assert.doesNotMatch(selectList, new RegExp(forbidden), `summary SELECT must not include ${forbidden}`);
      assert.doesNotMatch(q.sql, new RegExp(forbidden), `summary query must not reference ${forbidden}`);
    }

    envState.capturedQueries.length = 0;
    const alias = await adapter.getCCSCases(CONFIG, { loc: 'office', search: 'synthetic', limit: 1.9 });
    assert.deepEqual(alias.cases.map(c => c.id), ['case-2']);
    q = summaryQuery();
    assert.ok(q, 'alias summary query captured');
    assert.match(q.sql, /WHERE location = \? COLLATE NOCASE/);
    assert.doesNotMatch(q.sql, /system = \?/);
    assert.match(q.sql, /LIMIT \?/);
    assert.deepEqual(q.params, ['office', '%synthetic%', '%synthetic%', '%synthetic%', '%synthetic%', '%synthetic%', 1]);

    envState.capturedQueries.length = 0;
    const limited = await adapter.getCCSCases(CONFIG, { query: 'Synthetic vignette', limit: 1 });
    assert.deepEqual(limited.cases.map(c => c.id), ['case-1']);
    q = summaryQuery();
    assert.ok(q, 'limited summary query captured');
    assert.match(q.sql, /ORDER BY rank ASC, id ASC LIMIT \?/);
    assert.equal(q.params.at(-1), 1);

    envState.capturedQueries.length = 0;
    const all = await adapter.getCCSCases(CONFIG);
    assert.deepEqual(all.cases.map(c => c.id), ['case-1', 'case-2']);
    q = summaryQuery();
    assert.ok(q, 'unfiltered summary query captured');
    assert.doesNotMatch(q.sql, /WHERE/);
    assert.doesNotMatch(q.sql, /LIMIT/);
    assert.deepEqual(q.params, []);
  } finally {
    db.close();
  }
});

test('FTS MATCH failure falls back to LIKE for that call without flipping cached hasFts', async () => {
  const db = buildFixture();
  try {
    installEnv(db, { failFtsTimes: 1 });
    const { CCSAdapter } = await loadAdapter();
    const adapter = new CCSAdapter();

    const first = await adapter.search(CONFIG, 'heart');
    assert.deepEqual(first.map(c => c.id), ['case-1'], 'LIKE fallback serves the failed FTS call');
    assert.equal(envState.ftsAttempts, 1);
    assert.ok(
      envState.capturedQueries.some(q => q.sql.includes('search_text LIKE')),
      'LIKE fallback query ran for the failed call'
    );

    const info = await adapter._validateSchema(CONFIG);
    assert.equal(info.hasFts, true, 'cached schema info must not be mutated by an FTS failure');

    const second = await adapter.search(CONFIG, 'heart');
    assert.deepEqual(second.map(c => c.id), ['case-1']);
    assert.equal(envState.ftsAttempts, 2, 'second call retries the FTS path');

    const infoAfter = await adapter._validateSchema(CONFIG);
    assert.equal(infoAfter, info, 'second search reuses the same cached schema info');
    assert.equal(infoAfter.hasFts, true);
  } finally {
    db.close();
  }
});

test('concurrent _validateSchema and getCCSCases calls share one validation round', async () => {
  const db = buildFixture();
  try {
    installEnv(db);
    const { CCSAdapter } = await loadAdapter();
    const adapter = new CCSAdapter();

    envState.capturedQueries.length = 0;
    const [info, listA, listB] = await Promise.all([
      adapter._validateSchema(CONFIG),
      adapter.getCCSCases(CONFIG, {}),
      adapter.getCCSCases(CONFIG, {}),
    ]);

    assert.equal(info.caseCount, 2);
    assert.equal(listA.cases.length, 2);
    assert.equal(listB.cases.length, 2);
    assert.equal(listA.cases[0].id, 'case-1');
    assert.equal(listB.cases[1].id, 'case-2');

    const schemaQueries = envState.capturedQueries.filter(q => q.sql.includes('sqlite_master'));
    assert.equal(schemaQueries.length, 1, 'parallel calls share a single sqlite_master validation query');

    // _systemsList in-flight dedup, isolated on a fresh adapter so the
    // systems cache is empty when the parallel pair starts.
    installEnv(db);
    const fresh = new CCSAdapter();
    const freshInfo = await fresh._validateSchema(CONFIG);
    envState.capturedQueries.length = 0;
    const [systemsA, systemsB] = await Promise.all([
      fresh._systemsList(freshInfo),
      fresh._systemsList(freshInfo),
    ]);
    const groupByQueries = envState.capturedQueries.filter(q => q.sql.includes('GROUP BY system'));
    assert.equal(groupByQueries.length, 1, 'parallel _systemsList calls share a single GROUP BY query');
    assert.equal(systemsA, systemsB, 'joined in-flight systems call returns the same list');
    assert.deepEqual(systemsA, [
      { name: 'Cardiology', count: 1 },
      { name: 'Pulmonology', count: 1 },
    ]);
  } finally {
    db.close();
  }
});

test('ccs-screen sets loading before selecting a bank, uses the stethoscope empty state and fetches cases once', () => {
  const src = fs.readFileSync(path.join(ASSETS, 'ccs-screen.js'), 'utf8');

  const onOpenIdx = src.indexOf('onOpen: (b)');
  assert.ok(onOpenIdx > 0, 'resource onOpen handler found');
  const onOpenBlock = src.slice(onOpenIdx, onOpenIdx + 500);
  const loadingIdx = onOpenBlock.indexOf('setLoadingCases(true)');
  const selectIdx = onOpenBlock.indexOf('setSelectedBankId(b.id)');
  assert.ok(loadingIdx > 0, 'onOpen handler sets loadingCases true');
  assert.ok(selectIdx > loadingIdx, 'onOpen sets loadingCases before selectedBankId so the first case-list render is loading, not empty');

  const backLine = src.split('\n').find(line => line.includes('setSelectedBankId("")'));
  assert.ok(backLine, 'back-to-banks handler found');
  assert.match(backLine, /setLoadingCases\(false\)/, 'back-to-banks handler clears loadingCases');

  const emptyLine = src.split('\n').find(line => line.includes('No cases found'));
  assert.ok(emptyLine, 'cases empty-state line found');
  assert.match(emptyLine, /StethoscopeIcon/, 'cases empty state uses StethoscopeIcon');
  assert.doesNotMatch(emptyLine, /BrainIcon/, 'cases empty state must not use BrainIcon');

  assert.doesNotMatch(src, /getCCSSystems/, 'screen must not call getCCSSystems (getCCSCases already returns systems)');
  assert.match(src, /const list = await db\.getCCSCases\(selectedBankId, \{\}\);/, 'cases-load effect makes a single getCCSCases call');
});
