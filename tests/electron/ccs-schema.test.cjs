// ccs-schema.test.cjs — Phase 0 CCS schema, validator, packager and manifest tests.
//
// Synthetic, author-owned fixtures only. No third-party case content or
// research-corpus path is referenced here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = require('../../scripts/ccs-schema.cjs');
const PACKAGER = require('../../scripts/build-ccs-db.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const BUILD_SCRIPT = path.join(ROOT, 'scripts', 'build-ccs-db.cjs');
const FIXTURE_DIR = path.join(ROOT, 'tests', 'fixtures', 'ccs');
const FIXTURE_CASES = path.join(FIXTURE_DIR, 'cases.json');
const FIXTURE_ORDERS = path.join(FIXTURE_DIR, 'orders.json');

const EXPECTED_CASE_COLUMNS = [
  'id', 'rank', 'system', 'location', 'start_minutes', 'duration_minutes',
  'patient_name', 'patient_age_years', 'patient_age_days', 'patient_sex',
  'diagnosis', 'vignette', 'search_text', 'payload_json',
];
const EXPECTED_ORDER_COLUMNS = [
  'id', 'category', 'name', 'aliases', 'delay_minutes', 'is_iv',
  'is_invasive', 'default_result', 'payload_json',
];
const EXPECTED_META_COLUMNS = ['key', 'value'];
const ALL_CATEGORIES = ['L', 'I', 'P', 'M', 'C', 'N', 'X', 'F'];

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function loadFixtures() {
  return {
    cases: JSON.parse(fs.readFileSync(FIXTURE_CASES, 'utf8')),
    orders: JSON.parse(fs.readFileSync(FIXTURE_ORDERS, 'utf8')),
  };
}

function makeTempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mingming-ccs-schema-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runCli(args, options = {}) {
  return spawnSync(process.execPath, [BUILD_SCRIPT, ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    ...options,
  });
}

function buildFixture(outDir, id = 'ccs-fixture', extra = []) {
  return runCli([
    '--cases', FIXTURE_CASES,
    '--orders', FIXTURE_ORDERS,
    '--id', id,
    '--name', 'Synthetic CCS Fixture Bank',
    '--out', outDir,
    ...extra,
  ]);
}

function catchSchemaError(fn, message = 'expected CcsSchemaError') {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof SCHEMA.CcsSchemaError, `${message}; got ${error && error.stack}`);
    assert.ok(Array.isArray(error.errors) && error.errors.length > 0);
    return error;
  }
  assert.fail(message);
}

function hasError(error, code, match = {}) {
  return error.errors.some((item) => {
    if (item.code !== code) return false;
    if (match.pathIncludes && !String(item.path || '').includes(match.pathIncludes)) return false;
    if (match.pathEquals && item.path !== match.pathEquals) return false;
    if (match.messageIncludes && !item.message.includes(match.messageIncludes)) return false;
    if (match.caseId && item.caseId !== match.caseId) return false;
    if (match.orderId && item.orderId !== match.orderId) return false;
    return true;
  });
}

function assertDatasetError(cases, orders, code, match = {}) {
  const error = catchSchemaError(() =>
    SCHEMA.validateCcsDataset({ cases, orders, meta: match.meta })
  );
  assert.ok(
    hasError(error, code, match),
    `expected ${code} ${JSON.stringify(match)} in ${JSON.stringify(error.errors, null, 2)}`
  );
  return error;
}

function mutateFixture(mutator) {
  const { cases, orders } = loadFixtures();
  mutator(cases, orders);
  return { cases, orders };
}

function tableColumns(db, table) {
  return db.prepare(`PRAGMA table_info(${table})`).all().map((row) => row.name);
}

function tamperCopy(sourcePath, dir, name, fn) {
  const target = path.join(dir, name);
  fs.copyFileSync(sourcePath, target);
  const db = new DatabaseSync(target);
  try {
    fn(db);
  } finally {
    db.close();
  }
  return target;
}

function validManifest(overrides = {}) {
  return {
    manifestVersion: 1,
    resourceId: 'ccs-fixture',
    displayName: 'Synthetic CCS Fixture Bank',
    type: 'ccs',
    publisher: 'Local',
    adapter: 'ccs',
    version: '1',
    packagedAt: '2026-12-24T00:00:00.000Z',
    sizeBytes: 1234,
    tags: ['USMLE Step 3', 'CCS'],
    primaryDb: 'ccs.db',
    description: 'Imported CCS case bank.',
    ...overrides,
  };
}

test('synthetic fixture dataset validates and covers the schema surface', () => {
  const { cases, orders } = loadFixtures();
  assert.equal(cases.length, 3);
  assert.equal(Object.keys(orders).length, 21);
  assert.deepEqual(
    [...new Set(Object.values(orders).map((order) => order.c))].sort(),
    [...ALL_CATEGORIES].sort()
  );
  assert.equal(orders.med_asa.administration.fluid, undefined); // omitted fluid accepted
  assert.deepEqual(orders.med_heparin.administration, {
    routes: ['IV'],
    fluid: true,
    defaultType: 'continuous',
  });
  assert.deepEqual(orders.lab_trop.equivalents, ['lab_trop_hs']);
  assert.equal(cases[0].dest.length, 4);
  assert.equal(cases[1].dest, null);
  assert.equal(cases[1].unsafe, '');
  assert.equal(cases[2].ageDays, 91);
  assert.equal(cases[2].pt[1], 0.25);
  assert.equal(cases[0].ev[0].v.length, 5);
  assert.equal(cases[0].ev[1].v.length, 4);

  const validated = SCHEMA.validateCcsDataset({
    cases,
    orders,
    meta: {
      title: 'Synthetic CCS Fixture Bank',
      examCaseIds: ['fx_alpha', 'fx_beta'],
      examMinutes: [10, 20],
    },
  });
  assert.equal(validated.cases.length, 3);
  assert.equal(validated.orders.length, 21);

  // Public single-item validators accept object/array/Set/wrapper lookups.
  SCHEMA.validateCcsCase(cases[0], orders);
  SCHEMA.validateCcsCase(cases[0], { orders: Object.values(orders) });
  SCHEMA.validateCcsPayload(cases[1], Object.keys(orders));
  SCHEMA.validateCcsPayload(cases[2], new Set(Object.keys(orders)));
  SCHEMA.validateCcsPayload(cases[1], { orders: orders });
  SCHEMA.validateCcsOrder(orders.med_nitro, orders);
  SCHEMA.validateCcsOrder(orders.med_asa, Object.keys(orders));

  // Case-order normalization shapes.
  const normalized = SCHEMA.validateCcsDataset({
    cases: { cases: clone(cases) },
    orders,
  });
  assert.equal(normalized.cases.length, 3);
  assert.equal(normalized.orders.length, 21);

  const searchText = SCHEMA.deriveSearchText(cases[0]);
  assert.equal(searchText, searchText.toLowerCase());
  assert.ok(searchText.includes('cardiology'));
  assert.ok(searchText.includes('avery lane'));
  assert.ok(searchText.includes('synthetic vignette'));
  assert.ok(searchText.includes('synthetic history'));
  assert.ok(!searchText.includes(cases[0].dx.toLowerCase()));
  assert.ok(!searchText.includes(cases[0].dxk));
});

test('CLI packages fixture into ccs.db + manifest with derived read-model columns', (t) => {
  const tmp = makeTempDir(t);
  const outDir = path.join(tmp, 'out');
  const id = 'ccs-fixture';
  const result = buildFixture(outDir, id, [
    '--exam-case-ids', 'fx_alpha,fx_beta',
    '--exam-minutes', '10,20',
  ]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Built CCS bank "ccs-fixture"/);
  assert.match(result.stdout, /cases: 3 \(systems: 3, locations: 2\)/);
  assert.match(result.stdout, /orders: 21 \(L:4 I:2 P:2 M:4 C:2 N:2 X:2 F:3\)/);
  assert.match(result.stdout, /Zip the folder "ccs-fixture" and import it via Resources/);

  const targetDir = path.join(outDir, id);
  const dbPath = path.join(targetDir, 'ccs.db');
  const manifestPath = path.join(targetDir, 'manifest.json');
  assert.ok(fs.existsSync(dbPath));
  assert.ok(fs.existsSync(manifestPath));
  assert.deepEqual(fs.readdirSync(targetDir).sort(), ['ccs.db', 'manifest.json']);

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  SCHEMA.validateCcsManifest(manifest, { resourceId: id });
  assert.equal(manifest.manifestVersion, 1);
  assert.equal(manifest.resourceId, id);
  assert.equal(manifest.displayName, 'Synthetic CCS Fixture Bank');
  assert.equal(manifest.type, 'ccs');
  assert.equal(manifest.adapter, 'ccs');
  assert.equal(manifest.primaryDb, 'ccs.db');
  assert.equal(manifest.publisher, 'Local');
  assert.equal(manifest.version, '1');
  assert.deepEqual(manifest.tags, ['USMLE Step 3', 'CCS']);
  assert.ok(Number.isFinite(Date.parse(manifest.packagedAt)));
  assert.equal(manifest.sizeBytes, fs.statSync(dbPath).size);

  const fixtures = loadFixtures();
  const casesById = new Map(fixtures.cases.map((item) => [item.id, item]));
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    assert.equal(db.prepare('PRAGMA user_version').get().user_version, 1);

    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.name);
    for (const required of ['Meta', 'Cases', 'Orders', 'CasesFts']) {
      assert.ok(tables.includes(required), `missing table ${required}`);
    }

    assert.deepEqual(tableColumns(db, 'Meta'), EXPECTED_META_COLUMNS);
    assert.deepEqual(tableColumns(db, 'Cases'), EXPECTED_CASE_COLUMNS);
    assert.deepEqual(tableColumns(db, 'Orders'), EXPECTED_ORDER_COLUMNS);

    const caseIndexes = db.prepare('PRAGMA index_list(Cases)').all().map((row) => row.name);
    for (const indexName of ['idx_cases_rank', 'idx_cases_system', 'idx_cases_location']) {
      assert.ok(caseIndexes.includes(indexName), `missing index ${indexName}`);
    }
    const orderIndexes = db.prepare('PRAGMA index_list(Orders)').all().map((row) => row.name);
    assert.ok(orderIndexes.includes('idx_orders_category'));

    const metaRows = Object.fromEntries(
      db.prepare('SELECT key, value FROM Meta').all().map((row) => [row.key, row.value])
    );
    assert.equal(metaRows.schema_version, '1');
    assert.equal(metaRows.format, 'mingming-ccs');
    assert.equal(metaRows.case_count, '3');
    assert.equal(metaRows.order_count, '21');
    assert.equal(metaRows.title, 'Synthetic CCS Fixture Bank');
    assert.deepEqual(JSON.parse(metaRows.exam_case_ids), ['fx_alpha', 'fx_beta']);
    assert.deepEqual(JSON.parse(metaRows.exam_minutes), [10, 20]);
    assert.ok(Number.isFinite(Date.parse(metaRows.created_at)));
    assert.match(metaRows.generator, /build-ccs-db/);

    const caseRows = db
      .prepare(
        `SELECT id, rank, system, location, start_minutes, duration_minutes,
                patient_name, patient_age_years, patient_age_days, patient_sex,
                diagnosis, vignette, search_text, payload_json
         FROM Cases ORDER BY rank`
      )
      .all();
    assert.deepEqual(caseRows.map((row) => row.id), ['fx_alpha', 'fx_beta', 'fx_gamma']);
    assert.deepEqual(caseRows.map((row) => row.rank), [1, 2, 3]);
    for (const row of caseRows) {
      const payload = casesById.get(row.id);
      assert.equal(row.system, payload.sys);
      assert.equal(row.location, payload.loc);
      assert.equal(row.start_minutes, payload.st);
      assert.equal(row.duration_minutes, payload.end);
      assert.equal(row.patient_name, payload.pt[0]);
      assert.equal(row.patient_age_years, payload.pt[1]);
      assert.equal(row.patient_age_days, payload.ageDays === undefined ? null : payload.ageDays);
      assert.equal(row.patient_sex, payload.pt[2]);
      assert.equal(row.diagnosis, payload.dx);
      assert.equal(row.vignette, payload.vig);
      assert.equal(row.search_text, SCHEMA.deriveSearchText(payload));
      assert.deepEqual(JSON.parse(row.payload_json), payload);
    }
    const gammaRow = caseRows.find((row) => row.id === 'fx_gamma');
    assert.equal(gammaRow.patient_age_years, 0.25);
    assert.equal(gammaRow.patient_age_days, 91);

    const orderRows = db
      .prepare(
        `SELECT id, category, name, aliases, delay_minutes, is_iv, is_invasive,
                default_result, payload_json
         FROM Orders ORDER BY id`
      )
      .all();
    assert.equal(orderRows.length, 21);
    assert.deepEqual(
      [...new Set(orderRows.map((row) => row.category))].sort(),
      [...ALL_CATEGORIES].sort()
    );
    const heparinRow = orderRows.find((row) => row.id === 'med_heparin');
    assert.equal(heparinRow.category, 'M');
    assert.equal(heparinRow.name, 'Heparin infusion');
    assert.equal(heparinRow.delay_minutes, 0);
    assert.equal(heparinRow.is_iv, 1);
    assert.equal(heparinRow.is_invasive, 0);
    assert.equal(heparinRow.default_result, 'Synthetic heparin infusion result.');
    assert.equal(JSON.parse(heparinRow.payload_json).id, 'med_heparin');
    const cathRow = orderRows.find((row) => row.id === 'proc_iv_line');
    assert.equal(cathRow.is_iv, 0);
    assert.equal(cathRow.is_invasive, 1);

    const ftsRows = db
      .prepare('SELECT case_id FROM CasesFts WHERE CasesFts MATCH ? ORDER BY case_id')
      .all('cardiology');
    assert.deepEqual(ftsRows.map((row) => row.case_id), ['fx_alpha']);
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM CasesFts').get().n, 3);
  } finally {
    db.close();
  }

  const validated = SCHEMA.validateCcsDatabase(dbPath);
  assert.equal(validated.schemaVersion, 1);
  assert.equal(validated.format, 'mingming-ccs');
  assert.equal(validated.meta.title, 'Synthetic CCS Fixture Bank');
  assert.deepEqual(validated.meta.examCaseIds, ['fx_alpha', 'fx_beta']);
  assert.deepEqual(validated.meta.examMinutes, [10, 20]);
  assert.deepEqual(validated.cases.map((item) => item.id), ['fx_alpha', 'fx_beta', 'fx_gamma']);
  assert.equal(validated.orders.length, 21);
});

test('packager accepts a directory of per-case files and sorts by rank', (t) => {
  const tmp = makeTempDir(t);
  const { cases } = loadFixtures();
  const caseDir = path.join(tmp, 'case-dir');
  fs.mkdirSync(caseDir);
  // File names intentionally sort opposite to rank.
  fs.writeFileSync(path.join(caseDir, 'a.json'), JSON.stringify(cases[2], null, 2));
  fs.writeFileSync(path.join(caseDir, 'b.json'), JSON.stringify(cases[0], null, 2));
  fs.writeFileSync(path.join(caseDir, 'c.json'), JSON.stringify(cases[1], null, 2));

  const outDir = path.join(tmp, 'out');
  const id = 'ccs-directory';
  const result = runCli([
    '--cases', caseDir,
    '--orders', FIXTURE_ORDERS,
    '--id', id,
    '--name', 'Synthetic Directory Bank',
    '--out', outDir,
  ]);
  assert.equal(result.status, 0, result.stderr);
  const db = new DatabaseSync(path.join(outDir, id, 'ccs.db'), { readOnly: true });
  try {
    assert.deepEqual(
      db.prepare('SELECT id FROM Cases ORDER BY rank').all().map((row) => row.id),
      ['fx_alpha', 'fx_beta', 'fx_gamma']
    );
  } finally {
    db.close();
  }
  const validated = SCHEMA.validateCcsDatabase(path.join(outDir, id, 'ccs.db'));
  assert.equal(validated.cases.length, 3);
  const manifest = SCHEMA.validateCcsManifest(
    JSON.parse(fs.readFileSync(path.join(outDir, id, 'manifest.json'), 'utf8')),
    { resourceId: id }
  );
  assert.equal(manifest.displayName, 'Synthetic Directory Bank');

  // Aggregate wrapper file + omitted --name falls back to resource id.
  const aggregate = path.join(tmp, 'aggregate-cases.json');
  fs.writeFileSync(aggregate, JSON.stringify({ cases }, null, 2));
  const secondId = 'ccs-aggregate';
  const secondOut = path.join(tmp, 'out-2');
  const second = runCli([
    '--cases', aggregate,
    '--orders', FIXTURE_ORDERS,
    '--id', secondId,
    '--out', secondOut,
  ]);
  assert.equal(second.status, 0, second.stderr);
  const secondManifest = JSON.parse(
    fs.readFileSync(path.join(secondOut, secondId, 'manifest.json'), 'utf8')
  );
  SCHEMA.validateCcsManifest(secondManifest, { resourceId: secondId });
  assert.equal(secondManifest.displayName, secondId);
});

test('duplicate case ids/ranks and duplicate order ids are rejected', () => {
  let mutated = mutateFixture((cases) => {
    const copy = clone(cases[0]);
    copy.rank = 99;
    cases.push(copy);
  });
  let error = assertDatasetError(mutated.cases, mutated.orders, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'cases.fx_alpha.id',
    messageIncludes: 'duplicate case id',
    caseId: 'fx_alpha',
  });

  mutated = mutateFixture((cases) => {
    const copy = clone(cases[1]);
    copy.id = 'fx_duplicate_rank';
    copy.rank = 1;
    cases.push(copy);
  });
  error = assertDatasetError(mutated.cases, mutated.orders, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: '.rank',
    messageIncludes: 'duplicate case rank 1',
    caseId: 'fx_duplicate_rank',
  });

  mutated = mutateFixture((cases, orders) => {
    orders.z_duplicate = { ...clone(orders.lab_cbc), n: 'Duplicate order' };
  });
  error = assertDatasetError(mutated.cases, mutated.orders, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'orders.lab_cbc.id',
    messageIncludes: 'duplicate order id "lab_cbc"',
    orderId: 'lab_cbc',
  });
});

test('CLI duplicate ids/ranks fail readably and write no output', (t) => {
  const tmp = makeTempDir(t);
  const { cases, orders } = loadFixtures();
  const copy = clone(cases[1]);
  copy.id = 'fx_duplicate_rank';
  copy.rank = 1;
  cases.push(copy);
  const badCases = path.join(tmp, 'dup-cases.json');
  fs.writeFileSync(badCases, JSON.stringify(cases, null, 2));
  const outDir = path.join(tmp, 'dup-out');
  const result = runCli([
    '--cases', badCases,
    '--orders', FIXTURE_ORDERS,
    '--id', 'ccs-duplicate',
    '--name', 'Duplicate Bank',
    '--out', outDir,
  ]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CCS_SCHEMA_FIELD/);
  assert.match(result.stderr, /duplicate case rank 1/);
  assert.match(result.stderr, /fx_duplicate_rank/);
  assert.match(result.stderr, /dup-cases\.json/);
  assert.equal(fs.existsSync(path.join(outDir, 'ccs-duplicate')), false);
  assert.equal(fs.existsSync(outDir), false);
  // Orders object on disk is still untouched and valid.
  assert.equal(Object.keys(JSON.parse(fs.readFileSync(FIXTURE_ORDERS, 'utf8'))).length, 21);
  assert.equal(orders.lab_cbc.id, 'lab_cbc');
});

test('unknown order refs, PE systems and event indices fail with CCS_SCHEMA_REF', () => {
  const refCases = [
    ['k order group', (cases) => { cases[0].k[0][0] = 'missing_order'; }, 'k[0][0]'],
    ['x token', (cases) => { cases[0].x = 'counsel_diet missing_order'; }, 'x[1]'],
    ['ok token', (cases) => { cases[0].ok = 'missing_order'; }, 'ok[0]'],
    ['bad order group', (cases) => { cases[0].bad[0][0] = 'missing_order'; }, 'bad[0][0]'],
    ['r result key', (cases) => { cases[0].r.missing_order = 'Synthetic result.'; }, 'r.missing_order'],
    ['variant condition', (cases) => { cases[0].r.lab_trop[0].un = 'missing_order'; }, 'r.lab_trop[0].un'],
    ['bad condition', (cases) => { cases[1].bad = [['img_cxr', 1, 'Synthetic bad.', { un: 'missing_order' }]]; }, 'bad[0][3].un'],
    ['px system key', (cases) => { cases[0].px.bogus = 'Synthetic finding.'; }, 'px.bogus'],
    ['pe token', (cases) => { cases[0].pe = 'gen bogus'; }, 'pe[1]'],
    ['reassessment system', (cases) => { cases[0].reassessment.system = 'bogus'; }, 'reassessment.system'],
    ['pxAfter system', (cases) => { cases[0].pxAfter.bogus = [{ x: 'Synthetic.' }]; }, 'pxAfter.bogus'],
    ['event afterEvent', (cases) => { cases[0].ev[3].afterEvent = 99; }, 'ev[3].afterEvent'],
    ['variant unlessEvent', (cases) => { cases[0].r.img_cxr[1].unlessEvent = 99; }, 'r.img_cxr[1].unlessEvent'],
    ['repeat afterEvent', (cases) => { cases[0].r.proc_ecg[15].repeat.afterEvent = 99; }, 'repeat.afterEvent'],
    ['startedBy id', (cases) => { cases[0].r.proc_ecg[16].startedBy.id = 'missing_order'; }, 'startedBy.id'],
    ['unlessStartedBy id', (cases) => { cases[0].r.proc_ecg[17].unlessStartedBy.id = 'missing_order'; }, 'unlessStartedBy.id'],
    ['beforeElapsed id', (cases) => { cases[0].r.proc_ecg[18].beforeElapsed.id = 'missing_order'; }, 'beforeElapsed.id'],
    ['requiresSequence ref', (cases) => { cases[0].r.proc_ecg[9].requiresSequence.second = 'missing_order'; }, 'requiresSequence.second'],
    ['requiresReviewedSequence afterEvent', (cases) => { cases[0].r.proc_ecg[10].requiresReviewedSequence.afterEvent = 99; }, 'requiresReviewedSequence.afterEvent'],
    ['dest event index', (cases) => { cases[0].dest[3] = 999; }, 'dest[3]'],
    ['responseEvent index', (cases) => { cases[0].responseEvent = 99; }, 'responseEvent'],
    ['dischargeAfter index', (cases) => { cases[0].dischargeAfter = 99; }, 'dischargeAfter'],
    ['resultBefore afterEvent', (cases) => { cases[0].resultBefore[1].afterEvent = 99; }, 'resultBefore[1].afterEvent'],
    ['repeatRules afterEvent', (cases) => { cases[0].repeatRules[0].afterEvent = 99; }, 'repeatRules[0].afterEvent'],
    ['repeatPenalties afterEvent', (cases) => { cases[0].repeatPenalties[0].afterEvent = 99; }, 'repeatPenalties[0].afterEvent'],
    ['monitoring after', (cases) => { cases[0].monitoringRules[0].after = ['missing_order']; }, 'monitoringRules[0].after'],
    ['combination alternative', (cases) => { cases[0].combinationRules[1].alternative = 'missing_order'; }, 'combinationRules[1].alternative'],
    ['expectedRoutes key', (cases) => { cases[0].expectedRoutes.missing_order = ['IV']; }, 'expectedRoutes.missing_order'],
    ['stopRules id', (cases) => { cases[0].stopRules[0].id = 'missing_order'; }, 'stopRules[0].id'],
    ['stopOrderMap key', (cases) => { cases[0].stopOrderMap.missing_order = 'med_asa'; }, 'stopOrderMap.missing_order'],
    ['stopOrderMap value', (cases) => { cases[0].stopOrderMap.med_heparin = 'missing_order'; }, 'stopOrderMap.med_heparin'],
    ['initialMeds id', (cases) => { cases[0].initialMeds[0].id = 'missing_order'; }, 'initialMeds[0].id'],
    ['serialTests id', (cases) => { cases[0].serialTests = ['missing_order']; }, 'serialTests[0]'],
  ];

  for (const [label, mutate, pathPart] of refCases) {
    const { cases, orders } = mutateFixture((c, o) => mutate(c, o));
    const error = assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_REF, {
      pathIncludes: pathPart,
    });
    assert.ok(error.errors.some((item) => item.code === SCHEMA.CCS_SCHEMA_REF), label);
  }

  let mutated = mutateFixture((cases, orders) => {
    orders.med_nitro.equivalents = ['missing_order'];
  });
  assertDatasetError(mutated.cases, mutated.orders, SCHEMA.CCS_SCHEMA_REF, {
    pathIncludes: 'orders.med_nitro.equivalents[0]',
    orderId: 'med_nitro',
  });

  mutated = mutateFixture((cases, orders) => {
    orders.med_nitro.equivalents = ['ghost_equivalent'];
  });
  const standalone = catchSchemaError(() =>
    SCHEMA.validateCcsOrder(mutated.orders.med_nitro, Object.keys(mutated.orders))
  );
  assert.ok(hasError(standalone, SCHEMA.CCS_SCHEMA_REF, {
    pathIncludes: 'equivalents[0]',
    messageIncludes: 'ghost_equivalent',
  }));
});

test('unknown payload/order/condition/rule fields and wrong types fail with CCS_SCHEMA_FIELD', () => {
  const fieldCases = [
    ['unknown payload key', (cases) => { cases[0].unexpectedField = true; }, 'unexpectedField'],
    ['missing required field', (cases) => { delete cases[1].hx; }, '.hx'],
    ['invalid starting location', (cases) => { cases[0].loc = 'ward'; }, '.loc'],
    ['invalid patient sex', (cases) => { cases[0].pt[2] = 'X'; }, 'pt[2]'],
    ['negative patient age', (cases) => { cases[0].pt[1] = -1; }, 'pt[1]'],
    ['initial vitals length', (cases) => { cases[0].v = ['1', '2']; }, '.v'],
    ['event vitals length', (cases) => { cases[0].ev[0].v = ['1', '2', '3']; }, 'ev[0].v'],
    ['event missing trigger', (cases) => { cases[1].ev = [{ m: 'Synthetic invalid event.' }]; }, 'ev[0]'],
    ['unknown event key', (cases) => { cases[0].ev[0].bogus = true; }, 'ev[0].bogus'],
    ['variant missing x', (cases) => { cases[0].r.lab_trop[0] = { t: 5 }; }, 'r.lab_trop[0].x'],
    ['variant unknown condition', (cases) => { cases[0].r.lab_trop[0].bogus = 1; }, 'r.lab_trop[0].bogus'],
    ['empty variant array', (cases) => { cases[0].r.lab_trop = []; }, 'r.lab_trop'],
    ['unknown nested condition key', (cases) => { cases[0].r.proc_ecg[9].requiresSequence.bogus = 1; }, 'requiresSequence.bogus'],
    ['bad row shape', (cases) => { cases[0].bad[0] = ['med_insulin', 2]; }, 'bad[0]'],
    ['dest unknown location', (cases) => { cases[0].dest = ['clinic', 10, 1]; }, 'dest[0]'],
    ['dest bad shape', (cases) => { cases[0].dest = ['ward']; }, 'dest'],
    ['seq row too short', (cases) => { cases[0].seq[0] = ['proc_ecg']; }, 'seq[0]'],
    ['monitoring missing label', (cases) => { delete cases[0].monitoringRules[0].label; }, 'monitoringRules[0].label'],
    ['repeat rule count', (cases) => { cases[0].repeatRules[0].count = 0; }, 'repeatRules[0].count'],
    ['combination minimum', (cases) => { cases[0].combinationRules[0].minimum = 0; }, 'combinationRules[0].minimum'],
    ['initialMeds route', (cases) => { cases[0].initialMeds[0].route = 'XX'; }, 'initialMeds[0].route'],
    ['initialMeds administration', (cases) => { cases[0].initialMeds[0].administration = 'sometimes'; }, 'initialMeds[0].administration'],
    ['clinicalReview missing endpoint', (cases) => { delete cases[0].clinicalReview.endpoint; }, 'clinicalReview.endpoint'],
    ['clinicalSources missing url', (cases) => { delete cases[0].clinicalSources[0].url; }, 'clinicalSources[0].url'],
    ['caseCoverage non-boolean', (cases) => { cases[0].caseCoverage.history = 'yes'; }, 'caseCoverage.history'],
    ['hintSteps length', (cases) => { cases[0].hintSteps = ['Synthetic only one.']; }, 'hintSteps'],
    ['negative ageDays', (cases) => { cases[2].ageDays = -1; }, 'ageDays'],
    ['focused type', (cases) => { cases[2].focused = 'no'; }, 'focused'],
    ['unsigned result type', (cases) => { cases[1].r.img_cxr = 7; }, 'r.img_cxr'],
    ['unknown px finding type', (cases) => { cases[1].px.chest = 7; }, 'px.chest'],
    ['unknown order field', (cases, orders) => { orders.med_asa.unexpectedField = true; }, 'orders.med_asa.unexpectedField'],
    ['invalid order category', (cases, orders) => { orders.med_asa.c = 'Z'; }, 'orders.med_asa.c'],
    ['invalid order delay', (cases, orders) => { orders.med_asa.d = -1; }, 'orders.med_asa.d'],
    ['invalid order iv type', (cases, orders) => { orders.med_asa.iv = 1; }, 'orders.med_asa.iv'],
    ['invalid administration route', (cases, orders) => { orders.med_nitro.administration.routes = ['XX']; }, 'administration.routes[0]'],
    ['invalid administration field', (cases, orders) => { orders.med_nitro.administration.extra = true; }, 'administration.extra'],
    ['fluid requires continuous', (cases, orders) => { orders.med_nitro.administration.fluid = true; }, 'administration.defaultType'],
    ['fluid must be boolean', (cases, orders) => { orders.med_nitro.administration.fluid = 'no'; }, 'administration.fluid'],
    ['unknown administration type', (cases, orders) => { orders.med_nitro.administration.defaultType = 'prn'; }, 'administration.defaultType'],
    ['self equivalent', (cases, orders) => { orders.med_nitro.equivalents = ['med_nitro']; }, 'orders.med_nitro.equivalents[0]'],
    ['duplicate equivalent', (cases, orders) => { orders.med_nitro.equivalents = ['med_asa', 'med_asa']; }, 'orders.med_nitro.equivalents[1]'],
  ];

  for (const [label, mutate, pathPart] of fieldCases) {
    const { cases, orders } = mutateFixture((c, o) => mutate(c, o));
    const error = assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_FIELD, {
      pathIncludes: pathPart,
    });
    assert.ok(error.errors.some((item) => item.code === SCHEMA.CCS_SCHEMA_FIELD), label);
  }

  const single = catchSchemaError(() =>
    SCHEMA.validateCcsPayload(
      { ...clone(loadFixtures().cases[0]), unexpectedField: true },
      loadFixtures().orders
    )
  );
  assert.equal(single.code, 'CCS_SCHEMA_FIELD');
  assert.ok(hasError(single, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'unexpectedField',
    messageIncludes: 'unknown payload field',
    caseId: 'fx_alpha',
  }));

  const aggregated = assertDatasetError(
    mutateFixture((cases) => {
      cases[0].extraA = true;
      cases[0].k[0][0] = 'missing_order';
    }).cases,
    loadFixtures().orders,
    SCHEMA.CCS_SCHEMA_FIELD,
    { pathIncludes: 'extraA' }
  );
  assert.ok(hasError(aggregated, SCHEMA.CCS_SCHEMA_REF, { pathIncludes: 'k[0][0]' }));

  const singleOrder = catchSchemaError(() =>
    SCHEMA.validateCcsOrder({
      ...clone(loadFixtures().orders.med_nitro),
      administration: { routes: ['IV'], fluid: true, defaultType: 'once' },
    })
  );
  assert.equal(singleOrder.code, 'CCS_SCHEMA_FIELD');
  assert.ok(hasError(singleOrder, SCHEMA.CCS_SCHEMA_FIELD, {
    messageIncludes: 'continuous',
  }));
});

test('engine order literals vs/pef/home_* are exempt from order lookup', () => {
  const { cases, orders } = loadFixtures();
  cases[1].r.vs = 'Synthetic vitals literal result.';
  cases[1].ok = 'img_cxr vs pef home_med';
  cases[1].x = 'counsel_diet pef';
  cases[1].k = [['home_med|img_cxr', 10, 1, 'Synthetic literal key action.']];
  cases[1].bad = [['vs', 1, 'Synthetic literal bad order.']];
  const validated = SCHEMA.validateCcsDataset({ cases, orders });
  assert.equal(validated.cases.length, 3);
});

test('malformed JSON fails with stable CCS_SCHEMA_JSON and no output', (t) => {
  const tmp = makeTempDir(t);
  const badCases = path.join(tmp, 'broken-cases.json');
  fs.writeFileSync(badCases, '{ "id": "broken", ');
  const outDir = path.join(tmp, 'bad-json-out');
  const result = runCli([
    '--cases', badCases,
    '--orders', FIXTURE_ORDERS,
    '--id', 'ccs-bad-json',
    '--name', 'Bad JSON Bank',
    '--out', outDir,
  ]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CCS_SCHEMA_JSON/);
  assert.match(result.stderr, /broken-cases\.json/);
  assert.match(result.stderr, /invalid JSON/);
  assert.equal(fs.existsSync(outDir), false);

  const badOrders = path.join(tmp, 'broken-orders.json');
  fs.writeFileSync(badOrders, '{ not valid json');
  const resultOrders = runCli([
    '--cases', FIXTURE_CASES,
    '--orders', badOrders,
    '--id', 'ccs-bad-orders',
    '--name', 'Bad Orders Bank',
    '--out', outDir,
  ]);
  assert.equal(resultOrders.status, 1);
  assert.match(resultOrders.stderr, /CCS_SCHEMA_JSON/);
  assert.match(resultOrders.stderr, /broken-orders\.json/);
  assert.equal(fs.existsSync(outDir), false);
});

test('exam metadata validation rejects unknown/duplicate ids and bad minutes', () => {
  const { cases, orders } = loadFixtures();

  assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_REF, {
    meta: { examCaseIds: ['fx_alpha', 'ghost_case'], examMinutes: [10] },
    pathIncludes: 'meta.examCaseIds[1]',
    messageIncludes: 'ghost_case',
  });
  assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_FIELD, {
    meta: { examCaseIds: ['fx_alpha', 'fx_alpha'] },
    pathIncludes: 'meta.examCaseIds[1]',
    messageIncludes: 'duplicate exam case id',
  });
  assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_FIELD, {
    meta: { examCaseIds: [] },
    pathIncludes: 'meta.examCaseIds',
  });
  assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_FIELD, {
    meta: { examMinutes: [0, 20] },
    pathIncludes: 'meta.examMinutes[0]',
  });
  assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_FIELD, {
    meta: { examMinutes: [10, 10] },
    pathIncludes: 'meta.examMinutes[1]',
    messageIncludes: 'duplicate exam minutes',
  });
  assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_FIELD, {
    meta: { examMinutes: [10.5] },
    pathIncludes: 'meta.examMinutes[0]',
  });
  assertDatasetError(cases, orders, SCHEMA.CCS_SCHEMA_FIELD, {
    meta: { title: '   ' },
    pathIncludes: 'meta.title',
  });

  const valid = SCHEMA.validateCcsDataset({
    cases,
    orders,
    meta: {
      title: 'Exam Fixture',
      examCaseIds: ['fx_gamma', 'fx_alpha'],
      examMinutes: [20, 10],
    },
  });
  assert.deepEqual(valid.meta.examCaseIds, ['fx_gamma', 'fx_alpha']);
  assert.deepEqual(valid.meta.examMinutes, [20, 10]);
});

test('CLI rejects unknown exam ids, invalid minutes and unsafe ids without output', (t) => {
  const tmp = makeTempDir(t);
  const outDir = path.join(tmp, 'meta-out');

  let result = buildFixture(outDir, 'ccs-meta-bad', ['--exam-case-ids', 'fx_alpha,ghost']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CCS_SCHEMA_REF/);
  assert.match(result.stderr, /ghost/);
  assert.equal(fs.existsSync(outDir), false);

  result = buildFixture(outDir, 'ccs-meta-minutes', ['--exam-minutes', '0']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CCS_SCHEMA_FIELD/);
  assert.match(result.stderr, /examMinutes/);
  assert.equal(fs.existsSync(outDir), false);

  result = buildFixture(outDir, '../escape');
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CCS_SCHEMA_FIELD/);
  assert.match(result.stderr, /--id must be a folder-safe resource id/);
  assert.equal(fs.existsSync(outDir), false);
});

test('database validator rejects version/meta/read-model tampering', (t) => {
  const tmp = makeTempDir(t);
  const outDir = path.join(tmp, 'out');
  const id = 'ccs-db-check';
  const built = buildFixture(outDir, id, [
    '--exam-case-ids', 'fx_alpha,fx_beta',
    '--exam-minutes', '10,20',
  ]);
  assert.equal(built.status, 0, built.stderr);
  const dbPath = path.join(outDir, id, 'ccs.db');

  let copy = tamperCopy(dbPath, tmp, 'user-version.db', (db) => {
    db.exec('PRAGMA user_version = 2');
  });
  let error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_VERSION, { pathIncludes: 'user_version' }));
  assert.equal(error.code, 'CCS_SCHEMA_VERSION');

  copy = tamperCopy(dbPath, tmp, 'bad-format.db', (db) => {
    db.prepare("UPDATE Meta SET value = 'other-format' WHERE key = 'format'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_VERSION, { pathIncludes: 'Meta.format' }));

  copy = tamperCopy(dbPath, tmp, 'bad-schema-version.db', (db) => {
    db.prepare("UPDATE Meta SET value = '2' WHERE key = 'schema_version'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_VERSION, { pathIncludes: 'Meta.schema_version' }));

  copy = tamperCopy(dbPath, tmp, 'bad-case-count.db', (db) => {
    db.prepare("UPDATE Meta SET value = '99' WHERE key = 'case_count'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'Meta.case_count',
    messageIncludes: 'does not match Cases row count',
  }));

  copy = tamperCopy(dbPath, tmp, 'bad-order-count.db', (db) => {
    db.prepare("UPDATE Meta SET value = '99' WHERE key = 'order_count'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'Meta.order_count',
    messageIncludes: 'does not match Orders row count',
  }));

  copy = tamperCopy(dbPath, tmp, 'unknown-meta-key.db', (db) => {
    db.prepare('INSERT INTO Meta (key, value) VALUES (?, ?)').run('bogus_meta', 'x');
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, { pathIncludes: 'Meta.bogus_meta' }));

  copy = tamperCopy(dbPath, tmp, 'bad-exam-json.db', (db) => {
    db.prepare("UPDATE Meta SET value = '{not-json' WHERE key = 'exam_case_ids'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_JSON, { pathIncludes: 'Meta.exam_case_ids' }));

  copy = tamperCopy(dbPath, tmp, 'unknown-exam-id.db', (db) => {
    db.prepare("UPDATE Meta SET value = ? WHERE key = 'exam_case_ids'").run(
      JSON.stringify(['fx_alpha', 'ghost_case'])
    );
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_REF, { messageIncludes: 'ghost_case' }));

  copy = tamperCopy(dbPath, tmp, 'vignette-mismatch.db', (db) => {
    db.prepare("UPDATE Cases SET vignette = 'Tampered vignette' WHERE id = 'fx_alpha'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'Cases.fx_alpha.vig',
    caseId: 'fx_alpha',
  }));

  copy = tamperCopy(dbPath, tmp, 'search-mismatch.db', (db) => {
    db.prepare("UPDATE Cases SET search_text = 'tampered search' WHERE id = 'fx_beta'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'Cases.fx_beta.search_text',
    caseId: 'fx_beta',
  }));

  copy = tamperCopy(dbPath, tmp, 'order-column-mismatch.db', (db) => {
    db.prepare("UPDATE Orders SET default_result = 'Tampered' WHERE id = 'lab_cbc'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'Orders.lab_cbc.def',
    orderId: 'lab_cbc',
  }));

  copy = tamperCopy(dbPath, tmp, 'order-json.db', (db) => {
    db.exec('PRAGMA ignore_check_constraints = ON');
    db.prepare("UPDATE Orders SET payload_json = '{bad' WHERE id = 'lab_cbc'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_JSON, {
    pathIncludes: 'Orders.lab_cbc.payload_json',
    orderId: 'lab_cbc',
  }));

  copy = tamperCopy(dbPath, tmp, 'fts-content-mismatch.db', (db) => {
    db.prepare("UPDATE CasesFts SET search_text = 'tampered fts text' WHERE case_id = 'fx_alpha'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'CasesFts.fx_alpha.search_text',
    caseId: 'fx_alpha',
  }));

  copy = tamperCopy(dbPath, tmp, 'fts-missing-row.db', (db) => {
    db.prepare("DELETE FROM CasesFts WHERE case_id = 'fx_beta'").run();
  });
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(copy));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'CasesFts',
    messageIncludes: 'do not match Cases ids/count',
  }));

  copy = tamperCopy(dbPath, tmp, 'missing-fts.db', (db) => {
    db.exec('DROP TABLE CasesFts');
  });
  const noFts = SCHEMA.validateCcsDatabase(copy);
  assert.equal(noFts.cases.length, 3);

  const incomplete = path.join(tmp, 'incomplete.db');
  const incompleteDb = new DatabaseSync(incomplete);
  try {
    incompleteDb.exec('PRAGMA user_version = 1; CREATE TABLE Something (x TEXT);');
  } finally {
    incompleteDb.close();
  }
  error = catchSchemaError(() => SCHEMA.validateCcsDatabase(incomplete));
  assert.ok(hasError(error, SCHEMA.CCS_SCHEMA_VERSION, { pathIncludes: 'Meta' }));
});

test('manifest pairing guard rejects mismatches and refresh updates metadata only', (t) => {
  SCHEMA.validateCcsManifest(validManifest(), { resourceId: 'ccs-fixture' });

  const invalidManifests = [
    ['wrong type', validManifest({ type: 'qbank' }), 'type'],
    ['wrong adapter', validManifest({ adapter: 'qbank' }), 'adapter'],
    ['wrong primaryDb', validManifest({ primaryDb: 'other.db' }), 'primaryDb'],
    ['path traversal id', validManifest({ resourceId: '../escape' }), 'resourceId'],
    ['wrong manifest version', validManifest({ manifestVersion: 2 }), 'manifestVersion'],
    ['unknown key', validManifest({ extraKey: true }), 'extraKey'],
    ['bad size', validManifest({ sizeBytes: -1 }), 'sizeBytes'],
    ['bad time', validManifest({ packagedAt: 'not-a-date' }), 'packagedAt'],
    ['bad tags', validManifest({ tags: 'CCS' }), 'tags'],
    ['empty displayName', validManifest({ displayName: '  ' }), 'displayName'],
    ['missing version', validManifest({ version: '' }), 'version'],
  ];
  for (const [label, manifest, pathPart] of invalidManifests) {
    const error = catchSchemaError(() => SCHEMA.validateCcsManifest(manifest), label);
    assert.ok(
      hasError(error, SCHEMA.CCS_SCHEMA_FIELD, { pathIncludes: pathPart }),
      `${label}: ${JSON.stringify(error.errors)}`
    );
  }
  const mismatch = catchSchemaError(() =>
    SCHEMA.validateCcsManifest(validManifest(), { resourceId: 'other-id' })
  );
  assert.ok(hasError(mismatch, SCHEMA.CCS_SCHEMA_FIELD, {
    pathIncludes: 'resourceId',
    messageIncludes: 'must match requested id',
  }));
  const pairing = catchSchemaError(() =>
    SCHEMA.validateCcsManifest(validManifest({ type: 'ccs', adapter: 'qbank' }))
  );
  assert.ok(hasError(pairing, SCHEMA.CCS_SCHEMA_FIELD, {
    messageIncludes: 'invalid manifest type/adapter pairing',
  }));

  const tmp = makeTempDir(t);
  const outDir = path.join(tmp, 'out');
  const id = 'ccs-refresh';
  const built = buildFixture(outDir, id);
  assert.equal(built.status, 0, built.stderr);
  const targetDir = path.join(outDir, id);
  const dbPath = path.join(targetDir, 'ccs.db');
  const manifestPath = path.join(targetDir, 'manifest.json');
  const dbBytesBefore = fs.readFileSync(dbPath);
  const originalManifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  // Pairing guard runs before touching anything.
  const tamperedText = `${JSON.stringify({ ...originalManifest, type: 'qbank' }, null, 2)}\n`;
  fs.writeFileSync(manifestPath, tamperedText);
  let result = runCli(['--refresh-manifest', '--out', outDir, '--id', id]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CCS_SCHEMA_FIELD/);
  assert.match(result.stderr, /invalid manifest type\/adapter pairing/);
  assert.equal(fs.readFileSync(manifestPath, 'utf8'), tamperedText);

  // Refresh recomputes sizeBytes/packagedAt and restores displayName from DB.
  const stale = {
    ...originalManifest,
    displayName: 'Stale Display Name',
    packagedAt: '2000-01-01T00:00:00.000Z',
    sizeBytes: 1,
    description: 'Keep this synthetic description.',
  };
  fs.writeFileSync(manifestPath, JSON.stringify(stale, null, 2));
  result = runCli(['--refresh-manifest', '--out', outDir, '--id', id]);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Refreshed manifest/);
  const refreshed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  SCHEMA.validateCcsManifest(refreshed, { resourceId: id });
  assert.equal(refreshed.sizeBytes, fs.statSync(dbPath).size);
  assert.notEqual(refreshed.packagedAt, stale.packagedAt);
  assert.ok(Number.isFinite(Date.parse(refreshed.packagedAt)));
  assert.equal(refreshed.displayName, 'Synthetic CCS Fixture Bank');
  assert.equal(refreshed.description, 'Keep this synthetic description.');
  assert.equal(refreshed.type, 'ccs');
  assert.equal(refreshed.adapter, 'ccs');
  assert.equal(refreshed.primaryDb, 'ccs.db');
  assert.deepEqual(fs.readFileSync(dbPath), dbBytesBefore);

  result = runCli([
    '--refresh-manifest', '--out', outDir, '--id', id,
    '--name', 'Renamed CCS Fixture Bank',
  ]);
  assert.equal(result.status, 0, result.stderr);
  const renamed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.equal(renamed.displayName, 'Renamed CCS Fixture Bank');
  assert.deepEqual(fs.readFileSync(dbPath), dbBytesBefore);

  // Missing manifest is rejected without creating anything.
  const missingOut = path.join(tmp, 'missing-out');
  result = runCli(['--refresh-manifest', '--out', missingOut, '--id', 'nope']);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /cannot refresh manifest/);
  assert.equal(fs.existsSync(missingOut), false);
});

test('failed builds write no partial output and leave an existing bank untouched', (t) => {
  const tmp = makeTempDir(t);
  const outDir = path.join(tmp, 'out');

  // First build a valid bank that must survive a later failed rebuild.
  const existingId = 'ccs-existing';
  const first = buildFixture(outDir, existingId);
  assert.equal(first.status, 0, first.stderr);
  const targetDir = path.join(outDir, existingId);
  const dbPath = path.join(targetDir, 'ccs.db');
  const manifestPath = path.join(targetDir, 'manifest.json');
  const dbBytes = fs.readFileSync(dbPath);
  const manifestBytes = fs.readFileSync(manifestPath);

  const { cases, orders } = loadFixtures();
  cases[0].x = 'counsel_diet missing_order';
  cases[1].unexpectedField = true;
  const badCases = path.join(tmp, 'invalid-cases.json');
  fs.writeFileSync(badCases, JSON.stringify(cases, null, 2));

  const rebuild = runCli([
    '--cases', badCases,
    '--orders', FIXTURE_ORDERS,
    '--id', existingId,
    '--name', 'Changed Name That Must Not Land',
    '--out', outDir,
  ]);
  assert.equal(rebuild.status, 1);
  assert.match(rebuild.stderr, /CCS_SCHEMA_FIELD/);
  assert.match(rebuild.stderr, /CCS_SCHEMA_REF/);
  assert.match(rebuild.stderr, /unexpectedField/);
  assert.match(rebuild.stderr, /missing_order/);
  assert.match(rebuild.stderr, /invalid-cases\.json/);
  assert.match(rebuild.stderr, /fx_alpha/);
  assert.match(rebuild.stderr, /fx_beta/);

  assert.deepEqual(fs.readFileSync(dbPath), dbBytes);
  assert.deepEqual(fs.readFileSync(manifestPath), manifestBytes);
  assert.deepEqual(fs.readdirSync(targetDir).sort(), ['ccs.db', 'manifest.json']);
  assert.equal(orders.lab_cbc.id, 'lab_cbc');

  const freshOut = path.join(tmp, 'fresh-out');
  const fresh = runCli([
    '--cases', badCases,
    '--orders', FIXTURE_ORDERS,
    '--id', 'ccs-fresh',
    '--name', 'Fresh Bank',
    '--out', freshOut,
  ]);
  assert.equal(fresh.status, 1);
  assert.equal(fs.existsSync(freshOut), false);

  // Direct library API throws the same structured error, not a partial build.
  const directError = catchSchemaError(() =>
    PACKAGER.buildCcsDb({
      casesPath: badCases,
      ordersPath: FIXTURE_ORDERS,
      id: 'ccs-direct',
      name: 'Direct Bank',
      outDir: path.join(tmp, 'direct-out'),
    })
  );
  assert.ok(hasError(directError, SCHEMA.CCS_SCHEMA_FIELD));
  assert.ok(hasError(directError, SCHEMA.CCS_SCHEMA_REF));
  assert.equal(fs.existsSync(path.join(tmp, 'direct-out')), false);
});

test('CLI help and stable error-code constructors are exported', () => {
  const help = runCli(['--help']);
  assert.equal(help.status, 0);
  assert.match(help.stdout, /Usage:/);
  assert.match(help.stdout, /--refresh-manifest/);

  assert.equal(SCHEMA.CCS_ERROR_CODES.VERSION, 'CCS_SCHEMA_VERSION');
  assert.equal(SCHEMA.CCS_ERROR_CODES.FIELD, 'CCS_SCHEMA_FIELD');
  assert.equal(SCHEMA.CCS_ERROR_CODES.REF, 'CCS_SCHEMA_REF');
  assert.equal(SCHEMA.CCS_ERROR_CODES.JSON, 'CCS_SCHEMA_JSON');

  for (const factory of [
    SCHEMA.schemaVersionError,
    SCHEMA.schemaFieldError,
    SCHEMA.schemaRefError,
    SCHEMA.schemaJsonError,
  ]) {
    const item = factory('Synthetic message', { path: 'Synthetic.path' });
    assert.equal(item.message, 'Synthetic message');
    assert.equal(item.path, 'Synthetic.path');
  }
  const created = SCHEMA.createCcsSchemaError([
    SCHEMA.schemaFieldError('Synthetic field issue', { path: 'cases.demo.rank' }),
  ]);
  assert.ok(created instanceof SCHEMA.CcsSchemaError);
  assert.equal(created.code, 'CCS_SCHEMA_FIELD');
  assert.match(created.message, /CCS_SCHEMA_FIELD: cases\.demo\.rank: Synthetic field issue/);
});
