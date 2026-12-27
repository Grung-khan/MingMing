// ccs-search-id-and-edges.test.cjs — B8: CCS search id match + timer/finish edges.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { DatabaseSync } = require('node:sqlite');

const ROOT = process.cwd();
const ASSETS = path.join(ROOT, 'public', 'assets');
const ADAPTER_URL = pathToFileURL(path.join(ASSETS, 'ccs-adapter.js')).href;
const ENGINE_URL = pathToFileURL(path.join(ASSETS, 'ccs-engine.js')).href;

const CONFIG = {
  id: 'local:ccs-fixture',
  path: 'local:ccs-fixture',
  name: 'CCS Fixture',
  type: 'ccs',
  platform: 'other',
  manifest: { manifestVersion: 1, resourceId: 'ccs-fixture', displayName: 'CCS Fixture', type: 'ccs', adapter: 'ccs', version: '1', primaryDb: 'ccs.db' },
};

function makeLocalStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
  };
}

const envState = { db: null, failFtsTimes: 0, ftsAttempts: 0, queries: [] };
function installEnv(db, options = {}) {
  envState.db = db;
  envState.failFtsTimes = options.failFtsTimes ?? 0;
  envState.ftsAttempts = 0;
  envState.queries = [];
  globalThis.localStorage = makeLocalStorage();
  globalThis.window = {
    __TAURI__: {
      core: {
        invoke: async (cmd, args) => {
          if (cmd !== 'db_query') throw new Error(`unexpected command: ${cmd}`);
          const { sql, params } = args.req;
          envState.queries.push({ sql, params: params ? [...params] : [] });
          if (sql.includes('CasesFts MATCH')) {
            envState.ftsAttempts += 1;
            if (envState.ftsAttempts <= envState.failFtsTimes) throw new Error('simulated FTS MATCH failure');
          }
          const stmt = envState.db.prepare(sql);
          return params && params.length ? stmt.all(...params) : stmt.all();
        },
      },
    },
  };
}

function buildDb({ withFts = true, includeIdInSearchText = false } = {}) {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE Meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE Cases (
      id INTEGER PRIMARY KEY, rank INTEGER NOT NULL, system TEXT NOT NULL, location TEXT NOT NULL,
      start_minutes INTEGER NOT NULL, duration_minutes INTEGER NOT NULL, patient_name TEXT NOT NULL,
      patient_age_years INTEGER NOT NULL, patient_age_days INTEGER, patient_sex TEXT NOT NULL,
      diagnosis TEXT NOT NULL, vignette TEXT NOT NULL, search_text TEXT NOT NULL, payload_json TEXT NOT NULL
    );
    CREATE TABLE Orders (
      id TEXT PRIMARY KEY, category TEXT NOT NULL, name TEXT NOT NULL, aliases TEXT NOT NULL,
      delay_minutes INTEGER NOT NULL, is_iv INTEGER NOT NULL, is_invasive INTEGER NOT NULL,
      default_result TEXT NOT NULL, payload_json TEXT NOT NULL
    );
  `);
  if (withFts) {
    db.exec(`CREATE VIRTUAL TABLE CasesFts USING fts5(search_text, content='Cases', content_rowid='id');`);
  }
  const meta = [
    ['schema', 'mingming-ccs'], ['schema_version', '1'], ['format', 'mingming-ccs'],
    ['title', 'Fixture'], ['case_count', '2'], ['order_count', '0']
  ];
  const insMeta = db.prepare('INSERT INTO Meta(key,value) VALUES (?,?)');
  for (const [k, v] of meta) insMeta.run(k, v);

  const cases = [
    { id: 101, rank: 1, sys: 'Cardio', loc: 'er', st: 480, dur: 20, name: 'Alpha Patient', age: 40, ageDays: null, sex: 'F', dx: 'Hidden Dx', vig: 'Chest pain vignette', hx: 'history text' },
    { id: 202, rank: 2, sys: 'Neuro', loc: 'ward', st: 480, dur: 10, name: 'Beta Patient', age: 30, ageDays: null, sex: 'M', dx: 'Hidden Dx 2', vig: 'Headache vignette', hx: 'neuro history' },
  ];
  const ins = db.prepare(`INSERT INTO Cases(id,rank,system,location,start_minutes,duration_minutes,patient_name,patient_age_years,patient_age_days,patient_sex,diagnosis,vignette,search_text,payload_json)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`);
  const insFts = withFts ? db.prepare('INSERT INTO CasesFts(rowid, search_text) VALUES (?,?)') : null;
  for (const c of cases) {
    // "Today's schema script output" shape: search_text derived from sys/loc/pt/vig/hx (no id).
    // includeIdInSearchText simulates a newly built bank where id is also indexed.
    const searchText = [includeIdInSearchText ? String(c.id) : '', c.sys, c.loc, c.name, c.vig, c.hx].filter(Boolean).join(' ').toLowerCase();
    const payload = JSON.stringify({ id: c.id, rank: c.rank, sys: c.sys, loc: c.loc, st: c.st, end: c.dur, pt: [c.name, c.age, c.sex], vig: c.vig, dx: c.dx, hx: c.hx });
    ins.run(c.id, c.rank, c.sys, c.loc, c.st, c.dur, c.name, c.age, c.ageDays, c.sex, c.dx, c.vig, searchText, payload);
    if (insFts) insFts.run(c.id, searchText);
  }
  return db;
}

let adapterMod;
let engineMod;
async function getAdapter() { if (!adapterMod) adapterMod = await import(ADAPTER_URL); return adapterMod; }
async function getEngine() { if (!engineMod) engineMod = await import(ENGINE_URL); return engineMod; }

async function searchIds(db, query, options = {}) {
  installEnv(db, options);
  const { CCSAdapter } = await getAdapter();
  const adapter = new CCSAdapter();
  const rows = await adapter.search(CONFIG, query, 20);
  return rows.map(r => r.id);
}

test('search finds case by numeric id (FTS path, today-shaped bank without id in index)', async () => {
  const db = buildDb({ withFts: true, includeIdInSearchText: false });
  const ids = await searchIds(db, '101');
  assert.deepEqual(ids, ['101']);
});

test('search finds case by numeric id (LIKE path / no FTS table, today-shaped bank)', async () => {
  const db = buildDb({ withFts: false, includeIdInSearchText: false });
  const ids = await searchIds(db, '202');
  assert.deepEqual(ids, ['202']);
});

test('search finds case by numeric id when FTS MATCH fails (fallback to LIKE)', async () => {
  const db = buildDb({ withFts: true, includeIdInSearchText: false });
  const ids = await searchIds(db, '202', { failFtsTimes: 1 });
  assert.deepEqual(ids, ['202']);
  assert.ok(envState.ftsAttempts >= 1, 'FTS was attempted');
});

test('search finds case by numeric id on newly built bank with id in search_text', async () => {
  const db = buildDb({ withFts: true, includeIdInSearchText: true });
  const ids = await searchIds(db, '101');
  assert.deepEqual(ids, ['101']);
});

test('search still finds by text (no regression)', async () => {
  const db = buildDb({ withFts: true, includeIdInSearchText: false });
  const ids = await searchIds(db, 'Headache');
  assert.deepEqual(ids, ['202']);
});

function makeCase(overrides = {}) {
  return {
    id: 'case-edge',
    rank: 1,
    sys: 'Test',
    loc: 'ed',
    st: 480,
    // no finite end => open-ended
    pt: ['Test Patient', 40, 'F'],
    vig: 'Synthetic vignette.',
    v: ['37.0', '80', '120/80', '16', '98%'],
    hx: 'History.',
    px: {},
    r: {},
    k: [],
    pe: '',
    x: '',
    ok: '',
    bad: [],
    ...overrides,
  };
}

function cloneState(s) {
  return JSON.parse(JSON.stringify(s));
}

test('open-ended case with nothing pending: advanceToNextResult is a true no-op', async () => {
  const mod = await getEngine();
  const engine = mod.createCCSEngine({ orders: {}, cases: [] });
  const s = engine.start(makeCase({ end: undefined }), { now: 1000 });
  const before = cloneState(s);
  const ret = engine.advanceToNextResult(s);
  assert.equal(ret, false);
  assert.equal(s.t, before.t);
  assert.deepEqual(s.log, before.log);
  assert.deepEqual(s.orders, before.orders);
  assert.deepEqual(s.fired, before.fired);
  assert.equal(s.phase, before.phase);
});

test('open-ended case with nothing pending: advanceAsNeeded is a no-op', async () => {
  const mod = await getEngine();
  const engine = mod.createCCSEngine({ orders: {}, cases: [] });
  const s = engine.start(makeCase({ end: undefined }), { now: 1000 });
  const beforeT = s.t;
  const beforeLogLen = s.log.length;
  const out = engine.advanceAsNeeded(s);
  assert.equal(s.t, beforeT);
  assert.equal(s.log.length, beforeLogLen);
  assert.equal(out.moved, false);
  assert.equal(out.advancedTo, beforeT);
});

test('finite-end case still advances to end (regression guard)', async () => {
  const mod = await getEngine();
  const engine = mod.createCCSEngine({ orders: {}, cases: [] });
  const s = engine.start(makeCase({ end: 485 }), { now: 1000 }); // 5 min case
  const beforeT = s.t;
  engine.advanceToNextResult(s);
  assert.ok(s.t > beforeT, 'clock should advance toward finite end');
  assert.equal(s.t, 485);
});

test('double finish is idempotent (engine.finish twice => same outcome, no duplicate log)', async () => {
  const mod = await getEngine();
  const engine = mod.createCCSEngine({ orders: {}, cases: [] });
  const s = engine.start(makeCase({ end: 485, dx: 'Test dx', k: [] }), { now: 1000 });
  const score1 = engine.finish(s, 'Test dx');
  const logLenAfterFirst = s.log.length;
  const dxAfterFirst = s.dx;
  const score2 = engine.finish(s, 'Different dx');
  assert.equal(s.phase, 'done');
  assert.equal(s.log.length, logLenAfterFirst, 'no duplicate finish log entry');
  assert.equal(s.dx, dxAfterFirst, 'diagnosis not overwritten by second finish');
  assert.deepEqual(score2, score1);
});

test('double finish via expireFinalPhase path is idempotent', async () => {
  const mod = await getEngine();
  const engine = mod.createCCSEngine({ orders: {}, cases: [] });
  const now = 1000000;
  const s = engine.start(makeCase({ end: 485, dx: 'Test dx', k: [] }), { now, durationMinutes: 10 });
  // force into final phase then expire
  s.phase = 'final';
  s.finalDeadline = now - 1000; // already expired
  const score1 = engine.expireFinalPhase(s, now);
  assert.ok(score1, 'first expiry returns score');
  const logLen = s.log.length;
  const score2 = engine.expireFinalPhase(s, now);
  assert.equal(score2, null, 'second expiry returns null (already done)');
  assert.equal(s.log.length, logLen, 'no duplicate log');
});

test('summary retention: starting a new exam run confirms before replacing a completed exam summary (source guard)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'ccs-screen.js'), 'utf8');
  // Completed exam run (has results) must not be replaced without user confirmation.
  assert.match(
    src,
    /examRun\s*&&\s*Object\.keys\(examRun\.results\s*\|\|\s*\{\}\)\.length\s*>\s*0/,
    'startExamRun must detect a completed exam run with results'
  );
  assert.match(
    src,
    /completed exam summary will be replaced/,
    'startExamRun must confirm before replacing completed exam summary'
  );
  // The in-progress exam confirm must still exist (do not regress the other guard).
  assert.match(src, /Start a new exam run\? Your in-progress exam will be replaced\./);
});
