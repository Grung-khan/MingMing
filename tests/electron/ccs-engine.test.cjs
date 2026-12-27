const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('url');

const ENGINE_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs-engine.js');

// Synthetic, author-owned catalogue. No third-party case content.
function buildOrders() {
  const O = {
    cbc: { id: 'cbc', c: 'L', n: 'Complete blood count', al: 'complete blood count cbc hemoglobin hgb', d: 30, iv: false, inv: false, def: 'WBC 7.4, Hgb 13.5, Plt 250.' },
    cmp: { id: 'cmp', c: 'L', n: 'Metabolic panel', al: 'metabolic panel cmp electrolytes', d: 30, iv: false, inv: false, def: 'Na 140, K 4.0, Cr 0.9.' },
    chem7: { id: 'chem7', c: 'L', n: 'Chem-7 panel', al: 'chem 7 chemistry seven', d: 30, iv: false, inv: false, def: 'Chem7 result.', equivalents: ['cmp'] },
    lab_a: { id: 'lab_a', c: 'L', n: 'Lab alpha', al: 'lab alpha first marker', d: 10, iv: false, inv: false, def: 'Lab alpha result.' },
    lab_b: { id: 'lab_b', c: 'L', n: 'Lab beta', al: 'lab beta second marker', d: 10, iv: false, inv: false, def: 'Lab beta result.' },
    lab_c: { id: 'lab_c', c: 'L', n: 'Lab gamma', al: 'lab gamma third marker', d: 10, iv: false, inv: false, def: 'Lab gamma result.' },
    serial_lab: { id: 'serial_lab', c: 'L', n: 'Serial marker', al: 'serial marker repeat lab', d: 10, iv: false, inv: false, def: 'Serial marker result.' },
    ecg: { id: 'ecg', c: 'I', n: 'Electrocardiogram', al: 'ecg electrocardiogram ekg', d: 10, iv: false, inv: false, def: 'Sinus rhythm.' },
    xray: { id: 'xray', c: 'I', n: 'Chest radiograph', al: 'chest x-ray radiograph cxr', d: 20, iv: false, inv: false, def: 'No acute cardiopulmonary process.' },
    pef: { id: 'pef', c: 'I', n: 'Peak expiratory flow', al: 'peak expiratory flow peak flow pef', d: 5, iv: false, inv: false, def: 'PEF 90% of predicted.' },
    ivfluid: { id: 'ivfluid', c: 'M', n: 'IV fluids normal saline bolus', al: 'iv fluids normal saline bolus', d: 0, iv: true, inv: false, def: 'Intravenous fluid therapy started.', administration: { routes: ['IV'], fluid: true, defaultType: 'continuous' } },
    abx: { id: 'abx', c: 'M', n: 'Ceftriaxone', al: 'ceftriaxone antibiotic', d: 5, iv: true, inv: false, def: 'Antibiotic given.', administration: { routes: ['IV', 'IM'], fluid: false, defaultType: 'once' } },
    oralmed: { id: 'oralmed', c: 'M', n: 'Aspirin', al: 'aspirin asa', d: 0, iv: false, inv: false, def: 'Aspirin given.', administration: { routes: ['PO'], fluid: false, defaultType: 'once' } },
    pseudo_iv: { id: 'pseudo_iv', c: 'M', n: 'Pseudo IV agent', al: 'pseudo iv agent', d: 0, iv: false, inv: false, def: 'Given.', administration: { routes: ['IV'], fluid: false, defaultType: 'once' } },
    home_drug: { id: 'home_drug', c: 'M', n: 'Home glipizide', al: 'home glipizide', d: 0, iv: false, inv: false, def: 'Home medication active.', administration: { routes: ['PO'], fluid: false, defaultType: 'continuous' } },
    stop_drug: { id: 'stop_drug', c: 'M', n: 'Stop glipizide', al: 'stop glipizide', d: 0, iv: false, inv: false, def: 'Stop order placed.', administration: { routes: ['PO'], fluid: false, defaultType: 'once' } },
    monitor: { id: 'monitor', c: 'N', n: 'Continuous telemetry', al: 'continuous telemetry monitor', d: 0, iv: false, inv: false, def: 'Monitoring active.', administration: { routes: ['IN'], fluid: false, defaultType: 'continuous' } },
    consult: { id: 'consult', c: 'C', n: 'Cardiology consult', al: 'cardiology consult', d: 45, iv: false, inv: false, def: 'Consult reviewed.' },
    bad_med: { id: 'bad_med', c: 'M', n: 'Harmful agent', al: 'harmful agent', d: 0, iv: false, inv: true, def: 'Agent given.', administration: { routes: ['PO'], fluid: false, defaultType: 'once' } },
    x_smoke: { id: 'x_smoke', c: 'X', n: 'Counsel: smoking cessation', al: 'smoking cessation counseling', d: 0, iv: false, inv: false, def: 'Counseling completed.' },
    x_diet: { id: 'x_diet', c: 'X', n: 'Counsel: diet', al: 'diet counseling', d: 0, iv: false, inv: false, def: 'Counseling completed.' },
    act_a: { id: 'act_a', c: 'M', n: 'Action A', al: 'action a', d: 0, iv: false, inv: false, def: 'A done.' },
    act_b: { id: 'act_b', c: 'M', n: 'Action B', al: 'action b', d: 20, iv: false, inv: false, def: 'B done.' },
    act_c: { id: 'act_c', c: 'M', n: 'Action C', al: 'action c', d: 0, iv: false, inv: false, def: 'C done.', equivalents: ['act_c_eq'] },
    act_c_eq: { id: 'act_c_eq', c: 'M', n: 'Action C equivalent', al: 'action c equivalent', d: 0, iv: false, inv: false, def: 'C eq done.' },
    act_missing: { id: 'act_missing', c: 'M', n: 'Action missing', al: 'action missing', d: 0, iv: false, inv: false, def: 'Missed.' },
    first: { id: 'first', c: 'M', n: 'First drug', al: 'first drug', d: 0, iv: false, inv: false, def: 'First done.' },
    second: { id: 'second', c: 'M', n: 'Second drug', al: 'second drug', d: 0, iv: false, inv: false, def: 'Second done.' },
    withgap: { id: 'withgap', c: 'M', n: 'Gap drug', al: 'gap drug', d: 0, iv: false, inv: false, def: 'Gap done.' },
    late2: { id: 'late2', c: 'M', n: 'Follow-up drug', al: 'follow-up drug', d: 0, iv: false, inv: false, def: 'Follow-up done.' },
    rep_med: { id: 'rep_med', c: 'M', n: 'Repeated treatment', al: 'repeated treatment', d: 5, iv: false, inv: false, def: 'Repeated treatment given.' },
    inv1: { id: 'inv1', c: 'P', n: 'Invasive one', al: 'invasive one', d: 5, iv: false, inv: true, def: 'One.' },
    inv2: { id: 'inv2', c: 'P', n: 'Invasive two', al: 'invasive two', d: 5, iv: false, inv: true, def: 'Two.' },
    inv3: { id: 'inv3', c: 'P', n: 'Invasive three', al: 'invasive three', d: 5, iv: false, inv: true, def: 'Three.' },
    inv4: { id: 'inv4', c: 'P', n: 'Invasive four', al: 'invasive four', d: 5, iv: false, inv: true, def: 'Four.' },
    inv_ok: { id: 'inv_ok', c: 'P', n: 'Allowed invasive', al: 'allowed invasive', d: 5, iv: false, inv: true, def: 'Allowed.' },
    inv_key: { id: 'inv_key', c: 'P', n: 'Key invasive', al: 'key invasive', d: 5, iv: false, inv: true, def: 'Key.' },
    inv_bad: { id: 'inv_bad', c: 'P', n: 'Bad invasive', al: 'bad invasive', d: 5, iv: false, inv: true, def: 'Bad.' },
    r_done: { id: 'r_done', c: 'L', n: 'Response lab one', al: 'response lab one', d: 5, iv: false, inv: false, def: 'Done.' },
    r_pending: { id: 'r_pending', c: 'L', n: 'Response lab two', al: 'response lab two', d: 30, iv: false, inv: false, def: 'Pending.' },
    r_missed: { id: 'r_missed', c: 'L', n: 'Response lab three', al: 'response lab three', d: 5, iv: false, inv: false, def: 'Missed.' },
    albut: { id: 'albut', c: 'M', n: 'Nebulized bronchodilator', al: 'nebulized bronchodilator albuterol', d: 0, iv: false, inv: false, def: 'Nebulizer given.' },
    ipra: { id: 'ipra', c: 'M', n: 'Inhaled anticholinergic', al: 'inhaled anticholinergic ipratropium', d: 0, iv: false, inv: false, def: 'Inhaled given.' }
  };
  // Add extra generic orders for search ranking/limit checks.
  for (let i = 1; i <= 14; i++) {
    O['search_' + i] = {
      id: 'search_' + i,
      c: 'L',
      n: 'Synthetic token order ' + String(i).padStart(2, '0'),
      al: 'sharedtoken unique' + i + ' extra',
      d: 5,
      iv: false,
      inv: false,
      def: 'Result ' + i
    };
  }
  return O;
}

const ORDERS = buildOrders();

function makeCase(overrides = {}) {
  return {
    id: 'synthetic-case',
    rank: 1,
    sys: 'Synthetic system',
    loc: 'ed',
    st: 480,
    pt: ['Synthetic Patient', 40, 'F'],
    vig: 'Synthetic vignette for deterministic tests.',
    v: ['37.0', '80', '120/80', '16', '98%'],
    hx: 'Synthetic initial history.',
    px: {},
    r: {},
    k: [],
    pe: '',
    x: '',
    ok: '',
    bad: [],
    dest: null,
    unsafe: '',
    ev: [],
    end: 10000,
    dx: 'Synthetic diagnosis',
    dxk: 'synthetic|diagnosis',
    tp: 'Synthetic teaching point.',
    ...overrides
  };
}

let ENGINE = null;
let MOD = null;

test.before(async () => {
  MOD = await import(pathToFileURL(ENGINE_PATH).href);
  ENGINE = MOD.createCCSEngine({ cases: [], orders: ORDERS });
  for (const k of ['cbc', 'cmp', 'chem7', 'lab_a', 'lab_b', 'lab_c', 'serial_lab', 'ecg', 'xray', 'pef', 'ivfluid', 'abx', 'oralmed', 'pseudo_iv', 'home_drug', 'stop_drug', 'monitor', 'consult', 'bad_med', 'x_smoke', 'x_diet', 'act_a', 'act_b', 'act_c', 'act_c_eq', 'act_missing', 'first', 'second', 'withgap', 'late2', 'rep_med', 'inv1', 'inv2', 'inv3', 'inv4', 'inv_ok', 'inv_key', 'inv_bad', 'r_done', 'r_pending', 'r_missed', 'albut', 'ipra']) {
    assert.ok(ORDERS[k], 'fixture order missing: ' + k);
  }
});

test('constants match the required vocabulary and PE minute costs', () => {
  assert.deepEqual(MOD.LOCATIONS, {
    office: 'Office · Outpatient clinic',
    ed: 'Emergency Dept',
    ward: 'Hospital · Inpatient Ward',
    icu: 'Hospital · ICU',
    home: 'Home'
  });
  assert.deepEqual(MOD.MOVES, {
    office: ['ed', 'ward', 'icu', 'home'],
    ed: ['office', 'ward', 'icu', 'home'],
    ward: ['office', 'ed', 'icu', 'home'],
    icu: ['office', 'ed', 'ward', 'home'],
    home: ['office', 'ed', 'ward', 'icu']
  });
  assert.deepEqual(MOD.MOVE_COST, { office: 30, ed: 30, ward: 30, icu: 20, home: 60 });
  assert.deepEqual(MOD.CATEGORY_LABELS, { L: 'Lab', I: 'Diagnostic', P: 'Procedure', M: 'Therapy', C: 'Consult', N: 'Nursing', X: 'Counseling', F: 'Disposition' });
  assert.deepEqual(Object.keys(MOD.ROUTES), ['EP', 'IA', 'IM', 'IN', 'IV', 'OP', 'OT', 'PO', 'RE', 'SL', 'SQ', 'TP', 'VA']);
  assert.equal(MOD.FINAL_PHASE_MINUTES, 120);
  assert.equal(MOD.PE_SYSTEMS.length, 15);
  assert.deepEqual(MOD.PE_SYSTEMS.map((p) => [p[0], p[2]]), [
    ['gen', 1], ['skin', 1], ['heent', 2], ['neck', 1], ['lymph', 1], ['chest', 2], ['cv', 2], ['breast', 3], ['abd', 3], ['gu', 5], ['rectal', 3], ['ext', 1], ['msk', 2], ['neuro', 5], ['psych', 3]
  ]);
  assert.equal(MOD.PE_SYSTEMS.reduce((a, p) => a + p[2], 0), 35);
  for (const p of MOD.PE_SYSTEMS) assert.ok(p[1] && p[3], 'PE entry needs label + default text');
  assert.equal(typeof MOD.createCCSEngine, 'function');
  assert.equal(typeof MOD.dxMatch, 'function');
  assert.equal(typeof MOD.clock, 'function');
  assert.equal(typeof MOD.vitalsString, 'function');
  assert.equal(typeof MOD.remainingSeconds, 'function');
  assert.equal(typeof MOD.enterFinalPhase, 'function');
  assert.equal(typeof MOD.expireFinalPhase, 'function');
  assert.equal(typeof MOD.ensureFinalDeadline, 'function');
  assert.equal(typeof MOD.advanceAsNeeded, 'function');
  assert.equal(typeof ENGINE.ensureFinalDeadline, 'function');
  assert.equal(typeof ENGINE.advanceAsNeeded, 'function');
});

test('start builds the documented state shape and initial meds', () => {
  const c = makeCase({
    loc: 'office',
    vx: 'Glucose 40 mg/dL.',
    initialMeds: [{ id: 'home_drug', route: 'PO', administration: 'continuous' }]
  });
  const s = ENGINE.start(c);
  assert.deepEqual(Object.keys(s).sort(), [
    'c', 't', 'loc', 'orders', 'pe', 'log', 'v', 'extraV', 'vitalsHistory', 'examHistory', 'historyReviews', 'fired', 'moves', 'status', 'phase', 'dx', 'interrupt', 'completedActions', 'learningMode', 'hints', 'hintOpen', 'startedAt', 'durationMinutes', 'realDeadline', 'finalDeadline'
  ].sort());
  assert.equal(s.t, 0);
  assert.equal(s.loc, 'office');
  assert.equal(s.phase, 'run');
  assert.equal(s.learningMode, 'practice');
  assert.equal(s.hints, 0);
  assert.equal(s.durationMinutes, 0);
  assert.equal(s.startedAt, null);
  assert.equal(s.extraV, 'Glucose 40 mg/dL.');
  assert.deepEqual(s.v, { T: '37.0', HR: '80', BP: '120/80', RR: '16', SpO2: '98%' });
  assert.deepEqual(s.vitalsHistory, [{ t: 0, v: { T: '37.0', HR: '80', BP: '120/80', RR: '16', SpO2: '98%' }, extraV: 'Glucose 40 mg/dL.' }]);
  assert.deepEqual(s.moves, [{ t: 0, to: 'office' }]);
  assert.deepEqual(s.log[0], { t: 0, k: 'intro', m: c.vig });
  assert.equal(s.orders.length, 1);
  assert.deepEqual(s.orders[0], {
    id: 'home_drug', at: 0, ready: 0, x: false, seen: true,
    text: 'Medication active at case opening.', route: 'PO', administration: 'continuous',
    preexisting: true, effective: true
  });
  assert.deepEqual(s.completedActions, []);
  // JSON-serialisable state (non-enumerable context symbol does not leak).
  assert.deepEqual(JSON.parse(JSON.stringify(s)).orders, s.orders);
  const examStart = ENGINE.start(makeCase(), { learningMode: 'exam', durationMinutes: 20, now: 5000 });
  assert.equal(examStart.learningMode, 'exam');
  assert.equal(examStart.startedAt, 5000);
  assert.equal(examStart.realDeadline, 5000 + 20 * 60000);
});

test('clock, vitalsString and dxMatch helpers', () => {
  const s = ENGINE.start(makeCase({ st: 480, v: ['37.0', '80', '120/80', '16', '98%'], vx: 'Glucose 40.' }));
  assert.equal(ENGINE.clock(s), 'Day 1 08:00');
  assert.equal(ENGINE.clock(s, 90), 'Day 1 09:30');
  assert.equal(MOD.clock(s, 90), 'Day 1 09:30');
  assert.equal(ENGINE.clock(ENGINE.start(makeCase({ st: 1380 })), 120), 'Day 2 01:00');
  assert.equal(ENGINE.vitalsString(s), 'T 37.0 °C · HR 80 · BP 120/80 · RR 16 · SpO2 98% · Glucose 40.');
  s.extraV = null;
  assert.equal(MOD.vitalsString(s), 'T 37.0 °C · HR 80 · BP 120/80 · RR 16 · SpO2 98%');
  assert.equal(ENGINE.dxMatch('DKA', { dxk: 'diabetic ketoacidosis|dka' }), true);
  assert.equal(ENGINE.dxMatch('diabetic ketoacidosis', { dxk: 'diabetic ketoacidosis|dka' }), true);
  assert.equal(ENGINE.dxMatch('diabetes', { dxk: 'diabetic ketoacidosis|dka' }), false);
  assert.equal(ENGINE.dxMatch('', { dxk: 'dka' }), false);
  assert.equal(ENGINE.dxMatch('Mild DKA now', { dxk: 'dka' }), true);
  assert.equal(ENGINE.dxMatch('I think dka', { dxk: 'dka' }), true);
  assert.equal(ENGINE.dxMatch('myocardial infarction', { dx: 'MI' }), false);
  assert.equal(ENGINE.dxMatch('anterior MI', { dx: 'MI' }), true);
  assert.equal(MOD.dxMatch('asthma exacerbation', { dx: 'Asthma exacerbation' }), true);
});

test('searchOrders scores tokens, requires 3 chars, limits 12 and sorts by score then name', () => {
  assert.deepEqual(ENGINE.searchOrders('ab', 'ed'), []);
  const shared = ENGINE.searchOrders('sharedtoken', 'ed');
  assert.equal(shared.length, 12, 'top 12 cap');
  assert.deepEqual(shared.map((o) => o.n), Array.from({ length: 12 }, (_, i) => 'Synthetic token order ' + String(i + 1).padStart(2, '0')));
  const ranked = ENGINE.searchOrders('metabolic', 'office');
  assert.equal(ranked[0].id, 'cmp');
  assert.equal(ENGINE.searchOrders('complete blood', 'home')[0].id, 'cbc');
  // AND over tokens; boundary vs mid scoring
  const both = ENGINE.searchOrders('metabolic electrolytes', 'ed');
  assert.equal(both[0].id, 'cmp');
  // Location argument is accepted for API symmetry; matching stays catalogue-wide.
  assert.equal(ENGINE.searchOrders('ceftriaxone', 'home')[0].id, 'abx');
  assert.equal(ENGINE.searchOrders('ceftriaxone', 'ed')[0].id, 'abx');
});

test('alts expands pipes and equivalents transitively without looping', () => {
  const orders = {
    a: { id: 'a', equivalents: ['b'] },
    b: { id: 'b', equivalents: ['c'] },
    c: { id: 'c', equivalents: ['a'] }
  };
  const e = MOD.createCCSEngine({ orders });
  assert.deepEqual(e.alts('a|x').sort(), ['a', 'b', 'c', 'x']);
  assert.deepEqual(e.alts(['a', 'y']).sort(), ['a', 'b', 'c', 'y']);
  assert.deepEqual(MOD.alts('a|x', orders).sort(), ['a', 'b', 'c', 'x']);
  assert.deepEqual(MOD.alts('a|x').sort(), ['a', 'x']);
  assert.deepEqual(ENGINE.alts('chem7'), ['chem7', 'cmp']);
});

test('canOrder enforces unknown, IV location and home consult rules', () => {
  const ed = ENGINE.start(makeCase({ loc: 'ed' }));
  assert.equal(ENGINE.canOrder(ed, 'nope'), 'Unknown order.');
  assert.equal(ENGINE.canOrder(ed, 'ivfluid'), '');
  assert.equal(ENGINE.canOrder(ed, 'consult'), '');
  const office = ENGINE.start(makeCase({ loc: 'office' }));
  assert.equal(ENGINE.canOrder(office, 'ivfluid'), 'This order is not available in the office · outpatient clinic. Move the patient to a hospital setting first.');
  const home = ENGINE.start(makeCase({ loc: 'home' }));
  assert.equal(ENGINE.canOrder(home, 'ivfluid'), 'This order is not available in the home. Move the patient to a hospital setting first.');
  assert.equal(ENGINE.canOrder(home, 'consult'), "Consults can't be requested while the patient is at home.");
  const ward = ENGINE.start(makeCase({ loc: 'ward' }));
  assert.equal(ENGINE.canOrder(ward, 'consult'), '');
});

test('order validates administration profile, routes, fluid, IV location and duplicates', () => {
  const s = ENGINE.start(makeCase({ loc: 'ed' }));
  // Profile with options present but incomplete is rejected.
  assert.deepEqual(ENGINE.order(s, 'abx', {}), { err: 'Select a route and administration type.' });
  assert.deepEqual(ENGINE.order(s, 'abx', { route: 'XX', administration: 'once' }), { err: 'Select a listed route.' });
  assert.deepEqual(ENGINE.order(s, 'abx', { route: 'IM', administration: 'sometimes' }), { err: 'Select one-time or continuous administration.' });
  // Defaults from profile when options are omitted.
  const ok = ENGINE.order(s, 'abx');
  assert.equal(ok.ok, true);
  assert.equal(ok.rec.route, 'IV');
  assert.equal(ok.rec.administration, 'once');
  assert.equal(ok.rec.ready, 5);
  assert.equal(ok.rec.effective, true);
  assert.equal(ok.rec.routeIssue, '');
  assert.deepEqual(s.log[s.log.length - 1], { t: 0, k: 'order', m: 'Ceftriaxone · IV · once' });
  // Duplicate pending rejection.
  assert.deepEqual(ENGINE.order(s, 'abx', { route: 'IV', administration: 'once' }), { err: 'Already ordered — result pending.' });
  // Cancel pending then re-order.
  ENGINE.cancel(s, ok.rec);
  assert.equal(ok.rec.x, true);
  assert.equal(ENGINE.order(s, 'abx', { route: 'IM', administration: 'once' }).ok, true);
  // Once result is ready and once-only, re-order is allowed again.
  const s2 = ENGINE.start(makeCase({ loc: 'ed' }));
  const firstRec = ENGINE.order(s2, 'abx', { route: 'IM', administration: 'once' }).rec;
  ENGINE.advance(s2, 5, true);
  assert.ok(firstRec.text);
  assert.equal(ENGINE.order(s2, 'abx', { route: 'IM', administration: 'once' }).ok, true);
  // Fluid requires continuous and active continuous duplicates are rejected.
  const s3 = ENGINE.start(makeCase({ loc: 'ed' }));
  assert.deepEqual(ENGINE.order(s3, 'ivfluid', { route: 'IV', administration: 'once' }), { err: 'IV fluids use continuous administration in this CCS-style workflow.' });
  const fluidRec = ENGINE.order(s3, 'ivfluid', { route: 'IV', administration: 'continuous' });
  assert.equal(fluidRec.ok, true);
  assert.equal(fluidRec.rec.administration, 'continuous');
  assert.equal(fluidRec.rec.text, 'Intravenous fluid therapy started.');
  assert.deepEqual(ENGINE.order(s3, 'ivfluid', { route: 'IV', administration: 'continuous' }), { err: 'Already ordered — result pending.' });
  // IV route rejected in office even if the order itself is not flagged iv.
  const office = ENGINE.start(makeCase({ loc: 'office' }));
  assert.deepEqual(ENGINE.order(office, 'pseudo_iv', { route: 'IV', administration: 'once' }), { err: 'Move the patient to a hospital setting for IV treatment.' });
  // Oral default without options.
  const oral = ENGINE.order(office, 'oralmed');
  assert.equal(oral.ok, true);
  assert.equal(oral.rec.route, 'PO');
  assert.equal(oral.rec.administration, 'once');
  assert.equal(oral.rec.text, 'Aspirin given.');
  // Unknown, done and missing profile edge cases.
  assert.deepEqual(ENGINE.order(office, 'nope'), { err: 'Unknown order.' });
  office.phase = 'done';
  assert.deepEqual(ENGINE.order(office, 'oralmed'), { err: 'The case is over.' });
});

test('order route mismatch marks effective false, placeholder result and 4-point penalty', () => {
  const c = makeCase({ expectedRoutes: { abx: ['IM'] } });
  const s = ENGINE.start(c);
  const res = ENGINE.order(s, 'abx', { route: 'IV', administration: 'once' });
  assert.equal(res.ok, true);
  assert.equal(res.rec.effective, false);
  assert.equal(res.rec.routeIssue, 'Route does not match the modeled treatment in this scenario.');
  assert.equal(res.rec.text, undefined, 'delayed result not revealed yet');
  ENGINE.advance(s, 5, true);
  assert.equal(res.rec.text, 'Order recorded. Assess the patient response.');
  const sc = ENGINE.score(s);
  assert.equal(sc.pen.length, 1);
  assert.deepEqual(sc.pen[0], ['Ceftriaxone: Route does not match the modeled treatment in this scenario. Selected IV.', 4]);
  assert.equal(sc.penalty, 4);
  // Effective order has no route issue penalty.
  const s2 = ENGINE.start(c);
  ENGINE.order(s2, 'abx', { route: 'IM', administration: 'once' });
  assert.equal(ENGINE.score(s2).pen.length, 0);
});

test('order supports delayed results, equivalents and immediate reveal logging', () => {
  const c = makeCase({ r: { cmp: 'Case-specific metabolic panel.' } });
  const s = ENGINE.start(c);
  const rec = ENGINE.order(s, 'cbc').rec;
  assert.equal(rec.ready, 30);
  assert.equal(rec.text, undefined);
  assert.equal(s.log.filter((l) => l.k === 'result').length, 0);
  const rec2 = ENGINE.order(s, 'chem7').rec;
  assert.equal(rec2.ready, 30);
  assert.equal(rec2.text, undefined);
  ENGINE.advance(s, 30, true);
  assert.equal(rec.text, 'This result is not modeled for this case. Do not interpret it as normal or use it to exclude disease.');
  assert.equal(rec2.text, 'Case-specific metabolic panel.', 'equivalent case result resolved from chem7 -> cmp');
  assert.equal(s.log.filter((l) => l.k === 'result').length, 2);
  // Immediate order logs a result entry for L/I/P/C and case-specific results.
  const s2 = ENGINE.start(makeCase({ r: { oralmed: 'Special oral note.' } }));
  const oral = ENGINE.order(s2, 'oralmed');
  assert.equal(oral.rec.text, 'Special oral note.');
  assert.equal(s2.log.some((l) => l.k === 'result' && l.id === 'oralmed' && l.t === 0), true);
  // Immediate result in final phase is not revealed (no clock advance in final).
  const s3 = ENGINE.start(makeCase());
  ENGINE.endNow(s3);
  const finalRec = ENGINE.order(s3, 'oralmed');
  assert.equal(finalRec.ok, true);
  assert.equal(finalRec.rec.text, undefined);
});

test('stopOrderMap stops active meds, records completed action and supports stopRules', () => {
  const c = makeCase({
    initialMeds: [{ id: 'home_drug', route: 'PO', administration: 'continuous' }],
    stopOrderMap: { stop_drug: 'home_drug' },
    stopRules: [{ id: 'home_drug', why: 'Stop the culprit agent.' }],
    k: [['stop_drug', 5, 4, 'Discontinue culprit']]
  });
  const s = ENGINE.start(c);
  const med = s.orders[0];
  const res = ENGINE.order(s, 'stop_drug', { route: 'PO', administration: 'once' });
  assert.equal(res.ok, true);
  assert.equal(med.stoppedAt, 0);
  assert.equal(s.log.some((l) => l.k === 'cancel' && l.m === 'Discontinued: Home glipizide'), true);
  assert.deepEqual(s.completedActions, [{ id: 'stop_drug', at: 0 }]);
  const sc = ENGINE.score(s);
  const key = sc.items.find((i) => i.grp === 'Management');
  assert.equal(key.st, 'on time');
  assert.equal(key.got, 4);
  const stopItem = sc.items.find((i) => i.grp === 'Medication reconciliation');
  assert.equal(stopItem.st, 'done');
  assert.equal(stopItem.got, 4);
  assert.equal(stopItem.label, 'Discontinue Home glipizide: Stop the culprit agent.');
  // Missing stop rule is scored as missed when not stopped.
  const sMiss = ENGINE.start({ ...c, stopOrderMap: undefined, k: [] });
  const miss = ENGINE.score(sMiss).items.find((i) => i.grp === 'Medication reconciliation');
  assert.equal(miss.st, 'missed');
  assert.equal(miss.got, 0);
  // Reference quirk: stopping the target directly also satisfies the stop map key action.
  const sDirect = ENGINE.start({ ...c, k: [['stop_drug', 5, 4, 'Stop direct']] });
  ENGINE.cancel(sDirect, sDirect.orders[0]);
  assert.deepEqual(sDirect.completedActions, [{ id: 'stop_drug', at: 0 }]);
  assert.equal(ENGINE.score(sDirect).items.find((i) => i.grp === 'Management').st, 'on time');
});

test('cancel handles pending, continuous discontinuation, completed once/non-MN and index input', () => {
  const s = ENGINE.start(makeCase());
  const pending = ENGINE.order(s, 'cbc').rec;
  ENGINE.cancel(s, 0);
  assert.equal(pending.x, true);
  assert.deepEqual(s.log[s.log.length - 1], { t: 0, k: 'cancel', m: 'Cancelled: Complete blood count' });
  // Cancelling again is a no-op.
  const logLen = s.log.length;
  ENGINE.cancel(s, pending);
  assert.equal(s.log.length, logLen);
  // Completed once treatment cannot be discontinued.
  const once = ENGINE.order(s, 'abx', { route: 'IM', administration: 'once' }).rec;
  ENGINE.advance(s, 5, true);
  assert.ok(once.text);
  ENGINE.cancel(s, once);
  assert.equal(once.stoppedAt, undefined);
  assert.equal(once.x, false);
  // Completed non-M/N result cannot be cancelled.
  const lab = ENGINE.order(s, 'lab_a').rec;
  ENGINE.advance(s, 10, true);
  assert.ok(lab.text);
  ENGINE.cancel(s, lab);
  assert.equal(lab.x, false);
  assert.equal(lab.stoppedAt, undefined);
  // Continuous nursing order can be discontinued after result.
  const mon = ENGINE.order(s, 'monitor').rec;
  assert.equal(mon.text, 'Monitoring active.');
  ENGINE.cancel(s, mon);
  assert.equal(mon.stoppedAt, s.t);
  assert.equal(s.log.some((l) => l.m === 'Discontinued: Continuous telemetry'), true);
  // Phase done is a no-op.
  s.phase = 'done';
  const before = s.orders.length;
  ENGINE.cancel(s, pending);
  assert.equal(s.orders.length, before);
});

test('resultText covers strings, variants, fallbacks, not-modeled and pef', () => {
  const cA = makeCase({
    pef: 'PEF 170 L/min.',
    r: {
      source: 'Fixed source result.',
      variants: [
        { x: 'Variant default' },
        { t: 10, x: 'Variant after ten' },
        { un: 'consult', x: 'Variant unless consult placed' },
        { afterEvent: 0, dt: 3, x: 'Variant after event zero plus three' }
      ]
    },
    ev: [{ at: 18 }]
  });
  const s = ENGINE.start(cA);
  assert.equal(ENGINE.resultText(s, 'source'), 'Fixed source result.');
  assert.equal(ENGINE.resultText(s, 'pef'), 'PEF 170 L/min.');
  assert.equal(ENGINE.resultText(s, 'cbc'), 'This result is not modeled for this case. Do not interpret it as normal or use it to exclude disease.');
  assert.equal(ENGINE.resultText(s, 'oralmed'), 'Aspirin given.');
  assert.equal(ENGINE.resultText(s, 'nope'), '');
  assert.equal(ENGINE.resultText(s, 'vs'), 'T 37.0 °C · HR 80 · BP 120/80 · RR 16 · SpO2 98%');
  // t=0: default then un-variant (consult absent) -> un variant wins.
  assert.equal(ENGINE.resultText(s, 'variants', 0), 'Variant unless consult placed');
  assert.equal(ENGINE.resultText(s, 'variants', 10), 'Variant unless consult placed');
  // Place consult -> un fails; t variant wins at 10.
  ENGINE.order(s, 'consult');
  assert.equal(ENGINE.resultText(s, 'variants', 9), 'Variant default');
  assert.equal(ENGINE.resultText(s, 'variants', 10), 'Variant after ten');
  // Event fires at 18 but afterEvent dt=3 requires t>=21.
  ENGINE.advance(s, 18, true);
  assert.equal(s.fired[0], 18);
  assert.equal(ENGINE.resultText(s, 'variants', 18), 'Variant after ten');
  assert.equal(ENGINE.resultText(s, 'variants', 20), 'Variant after ten');
  assert.equal(ENGINE.resultText(s, 'variants', 21), 'Variant after event zero plus three');

  // all + dt and af + dt variants.
  const cB = makeCase({
    r: {
      source: [
        { x: 'Variant default' },
        { all: ['cbc'], dt: 5, x: 'Variant after cbc plus five' },
        { af: 'ecg', dt: 2, x: 'Variant after ecg placed plus two' }
      ]
    }
  });
  const sB = ENGINE.start(cB);
  assert.equal(ENGINE.resultText(sB, 'source', 0), 'Variant default');
  ENGINE.order(sB, 'cbc'); // ready 30
  const ecgRec = ENGINE.order(sB, 'ecg').rec; // placed at 0, ready 10
  assert.equal(ENGINE.resultText(sB, 'source', 1), 'Variant default');
  assert.equal(ENGINE.resultText(sB, 'source', 30), 'Variant after ecg placed plus two');
  ENGINE.cancel(sB, ecgRec);
  assert.equal(ENGINE.resultText(sB, 'source', 34), 'Variant default');
  assert.equal(ENGINE.resultText(sB, 'source', 35), 'Variant after cbc plus five');
  const sB2 = ENGINE.start(cB);
  ENGINE.order(sB2, 'ecg');
  assert.equal(ENGINE.resultText(sB2, 'source', 2), 'Variant after ecg placed plus two');

  // pef fallback when case pef absent follows the I-category not-modeled branch.
  const s2 = ENGINE.start(makeCase());
  assert.equal(ENGINE.resultText(s2, 'pef'), 'This result is not modeled for this case. Do not interpret it as normal or use it to exclude disease.');
  // Equivalent fallback from case r.
  const s3 = ENGINE.start(makeCase({ r: { cmp: 'Panel result.' } }));
  assert.equal(ENGINE.resultText(s3, 'chem7'), 'Panel result.');
  // Last matching variant wins.
  const s4 = ENGINE.start(makeCase({ r: { source: [{ x: 'one' }, { x: 'two' }] } }));
  assert.equal(ENGINE.resultText(s4, 'source'), 'two');
});

test('condition grammar covers timing and dependency keys', () => {
  const c = makeCase({
    ev: [{ at: 10, m: 'Response happened' }, { at: 60, m: 'Later event' }],
    r: { lab_a: [{ x: 'base' }, { requiresSequence: { first: 'lab_a', second: 'ecg', gap: 2 }, dt: 1, x: 'seq ok' }] }
  });
  const s = ENGINE.start(c);
  const cbc = ENGINE.order(s, 'cbc').rec; // at 0, ready 10
  ENGINE.order(s, 'lab_a');
  ENGINE.advance(s, 10, true); // cbc ready 10, event 0 at 10 fires
  assert.equal(s.fired[0], 10);
  ENGINE.advance(s, 2, true); // t = 12 so ecg is placed at/after the seenAt below
  const ecg = ENGINE.order(s, 'ecg');
  assert.equal(ecg.ok, true);
  // sequenceTime: lab_a completed at 10, ecg ready 22 >= 10+2 -> sequenceTime=22.
  assert.equal(ENGINE.condition(s, { requiresSequence: { first: 'lab_a', second: 'ecg', gap: 2 } }, 21), false);
  assert.equal(ENGINE.condition(s, { requiresSequence: { first: 'lab_a', second: 'ecg', gap: 2 } }, 22), true);
  // beforeElapsed: anchor placedAt cbc=0, allowed before 50 minutes.
  assert.equal(ENGINE.condition(s, { beforeElapsed: { id: 'cbc', minutes: 50 } }, 49), true);
  assert.equal(ENGINE.condition(s, { beforeElapsed: { id: 'cbc', minutes: 50 } }, 50), false);
  // startedBy/unlessStartedBy.
  assert.equal(ENGINE.condition(s, { startedBy: { id: 'cbc', time: 5 } }, 60), true);
  assert.equal(ENGINE.condition(s, { startedBy: { id: 'cbc', time: -1 } }, 60), false);
  assert.equal(ENGINE.condition(s, { unlessStartedBy: { id: 'cbc', time: 5 } }, 60), false);
  // unlessEvent: event 0 fired at 10, suppressed at/after 10.
  assert.equal(ENGINE.condition(s, { unlessEvent: 0 }, 9), true);
  assert.equal(ENGINE.condition(s, { unlessEvent: 0 }, 10), false);
  // afterEvent + dt.
  assert.equal(ENGINE.condition(s, { afterEvent: 0, dt: 5 }, 14), false);
  assert.equal(ENGINE.condition(s, { afterEvent: 0, dt: 5 }, 15), true);
  // all + dt (cbc ready 30, so completed + 5 = 35).
  assert.equal(ENGINE.condition(s, { all: ['cbc'], dt: 5 }, 34), false);
  assert.equal(ENGINE.condition(s, { all: ['cbc'], dt: 5 }, 35), true);
  // requiresReviewedSequence: mark seenAt on cbc=12, ecg placed 12 ready 22.
  cbc.seenAt = 12;
  assert.equal(ENGINE.condition(s, { requiresReviewedSequence: { test: 'cbc', treatment: 'ecg' } }, 21), false);
  assert.equal(ENGINE.condition(s, { requiresReviewedSequence: { test: 'cbc', treatment: 'ecg' } }, 22), true);
  assert.equal(ENGINE.condition(s, { requiresReviewedSequence: { test: 'cbc', treatment: 'ecg' }, dt: 2 }, 23), false);
  assert.equal(ENGINE.condition(s, { requiresReviewedSequence: { test: 'cbc', treatment: 'ecg' }, dt: 2 }, 24), true);
  // repeat / unlessRepeat: two doses at t=12 (ready 17) and t=17 (ready 22).
  ENGINE.order(s, 'rep_med');
  ENGINE.advance(s, 5, true);
  ENGINE.order(s, 'rep_med');
  assert.equal(ENGINE.condition(s, { repeat: { id: 'rep_med', count: 2, gap: 5 } }, 21), false);
  assert.equal(ENGINE.condition(s, { repeat: { id: 'rep_med', count: 2, gap: 5 } }, 22), true);
  assert.equal(ENGINE.condition(s, { unlessRepeat: { id: 'rep_med', count: 1, gap: 0 } }, 16), true);
  assert.equal(ENGINE.condition(s, { unlessRepeat: { id: 'rep_med', count: 1, gap: 0 } }, 17), false);
  // ifActive.
  const active = ENGINE.order(s, 'monitor').rec;
  assert.equal(ENGINE.condition(s, { ifActive: 'monitor' }, 17), true);
  ENGINE.cancel(s, active);
  assert.equal(ENGINE.condition(s, { ifActive: 'monitor' }, 18), false);
  // Combined condition keys AND together.
  assert.equal(ENGINE.condition(s, { afterEvent: 0, beforeElapsed: { id: 'cbc', minutes: 50 }, ifActive: 'cbc' }, 15), true);
  // Result variant uses condition grammar through resultText.
  assert.equal(ENGINE.resultText(s, 'lab_a', 22), 'base');
  assert.equal(ENGINE.resultText(s, 'lab_a', 23), 'seq ok');
});

test('exam charges PE minutes, returns findings, applies px/focused/pxAfter and keeps first-exam time', () => {
  const c = makeCase({
    px: { gen: 'Ill-appearing but interactive.', heent: '{Dry mucous membranes.}' }
  });
  const s = ENGINE.start(c);
  const out = ENGINE.exam(s, ['gen', 'heent', 'neuro', 'bogus']);
  assert.equal(s.t, 1 + 2 + 5);
  assert.equal(out.length, 3);
  assert.equal(out[0][0], 'General appearance');
  assert.equal(out[0][1], 'Ill-appearing but interactive.');
  assert.equal(out[1][0], 'HEENT');
  assert.equal(out[1][1], '{Dry mucous membranes.}');
  assert.equal(out[2][0], 'Neurologic');
  assert.equal(out[2][1], MOD.PE_SYSTEMS.find((p) => p[0] === 'neuro')[3]);
  assert.deepEqual(s.pe, { gen: 0, heent: 0, neuro: 0 });
  assert.deepEqual(s.examHistory, [{ system: 'gen', t: 0 }, { system: 'heent', t: 0 }, { system: 'neuro', t: 0 }]);
  const examLog = s.log.find((l) => l.k === 'exam');
  assert.ok(examLog.m.includes('HEENT: {Dry mucous membranes.}'));
  // Repeat exam keeps the first examination timestamp.
  const out2 = ENGINE.exam(s, ['gen']);
  assert.equal(s.t, 9);
  assert.equal(s.pe.gen, 0);
  assert.equal(s.examHistory.length, 4);
  assert.deepEqual(s.examHistory[3], { system: 'gen', t: 8 });

  const focused = ENGINE.start(makeCase({ focused: true, px: {} }));
  const fout = ENGINE.exam(focused, ['skin']);
  assert.equal(fout[0][1], 'No case-specific finding modeled for this system; do not use this to exclude disease.');
  assert.equal(focused.t, 1);

  // pxAfter variant uses condition grammar (all + dt) and applies after treatment interval.
  const after = ENGINE.start(makeCase({
    px: { chest: 'Baseline wheeze.' },
    pxAfter: { chest: [{ all: ['albut', 'ipra'], dt: 5, x: 'Improved air entry.' }, { x: 'Later default applied' }] }
  }));
  assert.equal(ENGINE.exam(after, ['chest'])[0][1], 'Later default applied', 'unqualified pxAfter variant matches immediately');
  const after2 = ENGINE.start(makeCase({
    px: { chest: 'Baseline wheeze.' },
    pxAfter: { chest: [{ all: ['albut', 'ipra'], dt: 5, x: 'Improved air entry.' }] }
  }));
  assert.equal(ENGINE.exam(after2, ['chest'])[0][1], 'Baseline wheeze.');
  ENGINE.order(after2, 'albut');
  ENGINE.order(after2, 'ipra');
  ENGINE.advance(after2, 5, true); // t = 2 (exam) + 5 = 7, all group completed at 0
  assert.equal(ENGINE.exam(after2, ['chest'])[0][1], 'Improved air entry.');
  // Final phase exam returns [].
  after2.phase = 'final';
  assert.deepEqual(ENGINE.exam(after2, ['gen']), []);
});

test('intervalHx uses status/hx2/default, records history review and advances 2 minutes', () => {
  const s = ENGINE.start(makeCase({ hx2: 'Follow-up history from case.' }));
  const m = ENGINE.intervalHx(s);
  assert.equal(m, 'Follow-up history from case.');
  assert.equal(s.t, 2);
  assert.deepEqual(s.historyReviews, [0]);
  assert.deepEqual(s.log[s.log.length - 1], { t: 0, k: 'hx', m: 'Interval history: Follow-up history from case.' });
  s.status = 'Event status message.';
  assert.equal(ENGINE.intervalHx(s), 'Event status message.');
  assert.equal(s.t, 4);
  assert.deepEqual(s.historyReviews, [0, 2]);
  const plain = ENGINE.start(makeCase());
  assert.equal(ENGINE.intervalHx(plain), 'The patient reports no change since the last evaluation.');
  assert.equal(plain.t, 2);
  plain.phase = 'final';
  assert.equal(ENGINE.intervalHx(plain), '');
  assert.equal(plain.t, 2);
});

test('advance reveals due results, fires timed events with interrupts/quiet/force and enters final phase', () => {
  const c = makeCase({
    ev: [
      { at: 5, m: 'Patient worsens', v: ['38.5', '120!', '', '', ''] },
      { at: 12, m: 'Quiet update', quiet: true },
      { at: 25, crit: true, m: 'Critical turn' }
    ],
    end: 50
  });
  const s = ENGINE.start(c);
  ENGINE.advance(s, 10, false);
  assert.equal(s.t, 5, 'interrupted at first event');
  assert.deepEqual(s.interrupt, { t: 5, m: 'Patient worsens', crit: false });
  assert.equal(s.fired[0], 5);
  assert.equal(s.status, 'Patient worsens');
  assert.equal(s.v.T, '38.5');
  assert.equal(s.v.HR, '120!');
  assert.equal(s.v.BP, '120/80', 'empty event vitals leave prior value unchanged');
  assert.equal(s.log.filter((l) => l.k === 'update').length, 1);
  // Continue from t=5 to t=10: cleared interrupt, no more events in range.
  ENGINE.advance(s, 5, false);
  assert.equal(s.t, 10);
  assert.equal(s.interrupt, null);
  // Quiet event fires without setting interrupt.
  ENGINE.advance(s, 2, false);
  assert.equal(s.t, 12);
  assert.equal(s.fired[1], 12);
  assert.equal(s.interrupt, null);
  assert.equal(s.log.filter((l) => l.k === 'update').length, 2);
  // Forced advance crosses critical event, keeps banner set, keeps going to target.
  ENGINE.advance(s, 15, true);
  assert.equal(s.t, 27);
  assert.equal(s.fired[2], 25);
  assert.deepEqual(s.interrupt, { t: 25, m: 'Critical turn', crit: true });
  assert.equal(s.log.filter((l) => l.k === 'crit').length, 1);
  // End of simulated case enters final phase without further advance.
  ENGINE.advance(s, 100, true);
  assert.equal(s.t, 50);
  assert.equal(s.phase, 'final');
  assert.ok(s.log.some((l) => l.k === 'sys' && l.m === 'The case is ending. You may add or cancel final orders, then enter your diagnosis.'));
  const before = s.t;
  ENGINE.advance(s, 10, true);
  assert.equal(s.t, before, 'advance is a no-op in final phase');

  // Event timing keys: af+dt, all+dt, afterEvent+dt, un/ifn, unlessEvent, unlessAll, repeat.
  const timing = makeCase({
    ev: [
      { af: 'cbc', dt: 5, m: 'After cbc' },
      { all: ['ecg', 'lab_a'], dt: 2, m: 'After both' },
      { afterEvent: 0, dt: 3, m: 'After event zero' },
      { at: 20, un: 'abx', m: 'Only if abx not placed early' },
      { at: 30, ifn: 'consult', m: 'Only if consult placed' },
      { at: 40, unlessAll: 'lab_b', m: 'Unless lab_b done before 40' },
      { at: 60, unlessEvent: 0, m: 'Suppressed after event zero' }
    ],
    end: 100
  });
  const t1 = ENGINE.start(timing);
  ENGINE.order(t1, 'cbc'); // ready 30
  ENGINE.advance(t1, 40, true);
  assert.equal(t1.fired[0], 35, 'af + dt');
  assert.equal(t1.t, 40);
  assert.equal(t1.fired[3], 20, 'at event fires when un earlier order not placed');
  assert.equal(t1.fired[2], 38, 'afterEvent 0 fires at 35 + 3');
  assert.equal(t1.fired[4], undefined, 'ifn event waits for consult');
  assert.equal(t1.fired[5], 40, 'unlessAll event fires when lab_b absent');
  const t2 = ENGINE.start(timing);
  ENGINE.order(t2, 'ecg'); // ready 10
  ENGINE.order(t2, 'lab_a'); // ready 10
  ENGINE.order(t2, 'abx', { route: 'IM', administration: 'once' }); // placed 0 < 20
  ENGINE.order(t2, 'consult'); // placed 0, delayed result 45
  ENGINE.advance(t2, 19, true);
  assert.equal(t2.fired[0], undefined, 'cbc missing so af event never fires');
  assert.equal(t2.fired[1], 12, 'all group ready 10 + dt 2');
  assert.equal(t2.fired[3], undefined, 'un gate suppressed');
  assert.equal(t2.fired[4], undefined, 'ifn event at 30 not reached yet');
  assert.equal(t2.fired[2], undefined, 'afterEvent depends on missing event zero');
  ENGINE.advance(t2, 30, true); // t=49
  assert.equal(t2.fired[4], 30, 'ifn gate satisfied (consult placed at 0)');
  assert.equal(t2.fired[5], 40, 'unlessAll lab_b absent');
  assert.equal(t2.fired[6], undefined, 'unlessEvent 0 suppressed because event 0 never fired');

  // unlessEvent suppresses once event 0 has fired.
  const t3 = ENGINE.start(timing);
  t3.fired[0] = 1;
  ENGINE.order(t3, 'cbc');
  ENGINE.order(t3, 'ecg');
  ENGINE.order(t3, 'lab_a');
  ENGINE.advance(t3, 60, true);
  assert.equal(t3.fired[6], undefined);

  // repeat event timing and quiet flag omission of m.
  const t4 = ENGINE.start(makeCase({
    ev: [{ at: 7, vx: 'Extra note' }],
    end: 100
  }));
  ENGINE.advance(t4, 10, true);
  assert.equal(t4.fired[0], 7);
  assert.equal(t4.extraV, 'Extra note');
  assert.equal(t4.interrupt, null, 'event without message never interrupts');
  const repEv = ENGINE.start(makeCase({
    ev: [{ repeat: { id: 'rep_med', count: 2, gap: 5 }, m: 'After second dose' }],
    end: 100
  }));
  ENGINE.order(repEv, 'rep_med'); // ready 5
  ENGINE.advance(repEv, 5, true);
  ENGINE.order(repEv, 'rep_med'); // ready 10
  assert.equal(ENGINE.condition(repEv, { repeat: { id: 'rep_med', count: 2, gap: 5 } }, 10), true);
  // evTime repeat returns max(rt, all?) + dt; rt=10
  ENGINE.advance(repEv, 20, true);
  assert.equal(repEv.fired[0], 10);
});

test('nextResultTime and advanceToNextResult jump to results then events/end', () => {
  const c = makeCase({ ev: [{ at: 40, m: 'Event at forty' }], end: 100 });
  const s = ENGINE.start(c);
  ENGINE.order(s, 'cbc'); // ready 30
  ENGINE.order(s, 'lab_a'); // ready 10
  assert.equal(ENGINE.nextResultTime(s), 10);
  ENGINE.advanceToNextResult(s);
  assert.equal(s.t, 10);
  assert.ok(s.orders.find((o) => o.id === 'lab_a').text);
  assert.equal(s.orders.find((o) => o.id === 'cbc').text, undefined);
  assert.equal(ENGINE.nextResultTime(s), 30);
  ENGINE.advanceToNextResult(s);
  assert.equal(s.t, 30);
  assert.ok(s.orders.find((o) => o.id === 'cbc').text);
  assert.equal(ENGINE.nextResultTime(s), null);
  ENGINE.advanceToNextResult(s); // jumps to event at 40
  assert.equal(s.t, 40);
  assert.equal(s.fired[0], 40);
  assert.deepEqual(s.interrupt, { t: 40, m: 'Event at forty', crit: false });
  // No pending and no further event: jumps to case end and enters final.
  ENGINE.advanceToNextResult(s);
  assert.equal(s.t, 100);
  assert.equal(s.phase, 'final');
});

test('move validates transitions, charges destination cost and logs home state', () => {
  const s = ENGINE.start(makeCase({ loc: 'ed', end: 500 }));
  assert.deepEqual(ENGINE.move(s, 'ed'), { err: "Can't move from Emergency Dept to Emergency Dept." });
  assert.deepEqual(ENGINE.move(s, 'bogus'), { err: "Can't move from Emergency Dept to bogus." });
  assert.deepEqual(ENGINE.move(s, 'icu'), { ok: true });
  assert.equal(s.loc, 'icu');
  assert.equal(s.t, 20, 'icu destination cost');
  assert.deepEqual(s.moves, [{ t: 0, to: 'ed' }, { t: 0, to: 'icu' }]);
  assert.equal(s.log.some((l) => l.k === 'move' && l.m === 'Patient moved: Emergency Dept → Hospital · ICU.'), true);
  assert.deepEqual(ENGINE.move(s, 'home'), { ok: true });
  assert.equal(s.loc, 'home');
  assert.equal(s.t, 80, 'home destination cost');
  assert.equal(s.log.some((l) => l.k === 'sys' && l.m.includes('Patient is at home')), true);
  assert.deepEqual(ENGINE.move(s, 'office'), { ok: true });
  assert.equal(s.t, 110);
  ENGINE.endNow(s);
  assert.deepEqual(ENGINE.move(s, 'ed'), { err: 'The case is ending.' });
});

test('endNow, finish and timed final-phase helpers', () => {
  const s = ENGINE.start(makeCase({ k: [['act_a', 0, 10, 'Action A']] }));
  ENGINE.order(s, 'act_a');
  ENGINE.endNow(s);
  assert.equal(s.phase, 'final');
  assert.equal(s.finalDeadline, 0, 'untimed endNow leaves finalDeadline unset');
  assert.equal(s.log[s.log.length - 1].m, 'You ended the case. Add or cancel final orders, then enter your diagnosis.');
  const sc = ENGINE.finish(s, 'Synthetic diagnosis');
  assert.equal(s.phase, 'done');
  assert.equal(s.dx, 'Synthetic diagnosis');
  assert.equal(sc.total, 100);
  assert.equal(sc.dxOk, true);
  assert.equal(s.log[s.log.length - 1].m, 'Case ended. Your diagnosis: Synthetic diagnosis');
  const sc2 = ENGINE.finish(s, '');
  assert.equal(s.dx, 'Synthetic diagnosis', 'double finish must not overwrite diagnosis');
  assert.equal(s.log[s.log.length - 1].m, 'Case ended. Your diagnosis: Synthetic diagnosis');
  assert.deepEqual(sc2, sc, 'double finish returns same score');

  // Timed case: 10 minute window, final phase starts inside last 120 seconds.
  const timed = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000, learningMode: 'exam' });
  assert.equal(timed.realDeadline, 1600000);
  assert.equal(ENGINE.remainingSeconds(timed, 1000000), 600);
  assert.equal(ENGINE.remainingSeconds(timed, 1479000), 121);
  assert.equal(ENGINE.remainingSeconds(timed, 1480000), 120);
  assert.equal(ENGINE.enterFinalPhase(timed, 1479000), false);
  assert.equal(timed.phase, 'run');
  assert.equal(ENGINE.enterFinalPhase(timed, 1480000), true);
  assert.equal(timed.phase, 'final');
  assert.equal(timed.finalDeadline, 1600000);
  assert.equal(ENGINE.enterFinalPhase(timed, 1480001), false);
  assert.equal(ENGINE.remainingSeconds(timed, 1599999), 1);
  assert.equal(ENGINE.expireFinalPhase(timed, 1599999), null);
  const scored = ENGINE.expireFinalPhase(timed, 1600000);
  assert.equal(timed.phase, 'done');
  assert.equal(scored.total, 0);
  assert.equal(timed.log[timed.log.length - 1].m, 'Case ended. Your diagnosis: (none)');
  // Untimed cases never enter/expire final via timer helpers.
  const untimed = ENGINE.start(makeCase());
  assert.equal(ENGINE.remainingSeconds(untimed, 1), 0);
  assert.equal(ENGINE.enterFinalPhase(untimed, 1), false);
  assert.equal(ENGINE.expireFinalPhase(untimed, 1), null);
  assert.equal(untimed.phase, 'run');
  // Named timed helpers work on states created by the factory too.
  const named = ENGINE.start(makeCase(), { durationMinutes: 10, now: 2000000 });
  assert.equal(MOD.remainingSeconds(named, 2000000), 600);
  assert.equal(MOD.enterFinalPhase(named, 2480000), true);
  assert.equal(named.phase, 'final');
  assert.equal(MOD.expireFinalPhase(named, 2600000).total, 0);
});

test('timed endNow sets finalDeadline and expiry, untimed leaves 0, ensureFinalDeadline is idempotent', () => {
  const timed = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000, learningMode: 'exam' });
  assert.equal(timed.realDeadline, 1600000);
  ENGINE.endNow(timed, 1100000);
  assert.equal(timed.phase, 'final');
  assert.equal(timed.finalDeadline, 1220000, 'min(realDeadline, now + 120s)');
  assert.equal(timed.log[timed.log.length - 1].m, 'You ended the case. Add or cancel final orders, then enter your diagnosis.');
  const logLen = timed.log.length;
  ENGINE.endNow(timed, 1300000);
  assert.equal(timed.finalDeadline, 1220000, 'second endNow in final phase is a no-op');
  assert.equal(timed.log.length, logLen);
  assert.equal(ENGINE.remainingSeconds(timed, 1100000), 120);
  assert.equal(ENGINE.expireFinalPhase(timed, 1219999), null);
  assert.equal(timed.phase, 'final');
  const scored = ENGINE.expireFinalPhase(timed, 1220000);
  assert.equal(timed.phase, 'done');
  assert.equal(scored.total, 0);

  // When the real deadline is sooner, it caps the final window.
  const capped = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000 });
  ENGINE.endNow(capped, 1550000);
  assert.equal(capped.finalDeadline, 1600000);
  assert.equal(MOD.expireFinalPhase(capped, 1600000).total, 0);
  assert.equal(capped.phase, 'done');

  // No real deadline: window runs from the explicit now.
  const noReal = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000 });
  noReal.realDeadline = 0;
  ENGINE.endNow(noReal, 5000);
  assert.equal(noReal.finalDeadline, 125000);

  // Untimed endNow leaves finalDeadline at 0 and never timer-expires.
  const untimed = ENGINE.start(makeCase());
  ENGINE.endNow(untimed, 1100000);
  assert.equal(untimed.phase, 'final');
  assert.equal(untimed.finalDeadline, 0);
  assert.equal(ENGINE.expireFinalPhase(untimed, 999999999), null);
  assert.equal(untimed.phase, 'final');

  // ensureFinalDeadline is a no-op outside final phase / without a duration.
  const runState = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000 });
  assert.equal(ENGINE.ensureFinalDeadline(runState, 1100000), 0);
  assert.equal(runState.finalDeadline, 0);
  assert.equal(runState.phase, 'run');
  assert.equal(MOD.ensureFinalDeadline(runState, 1100000), 0);
  assert.equal(runState.finalDeadline, 0);
  assert.equal(ENGINE.ensureFinalDeadline(untimed, 1100000), 0);
  assert.equal(untimed.finalDeadline, 0);

  // Unset final deadline in final phase: set once, then idempotent (both surfaces).
  const restored = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000 });
  restored.phase = 'final';
  assert.equal(ENGINE.ensureFinalDeadline(restored, 1100000), 1220000);
  assert.equal(ENGINE.ensureFinalDeadline(restored, 1400000), 1220000);
  assert.equal(MOD.ensureFinalDeadline(restored, 1500000), 1220000);
  assert.equal(restored.finalDeadline, 1220000);
  assert.equal(ENGINE.expireFinalPhase(restored, 1220000).total, 0);

  const restoredNoReal = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000 });
  restoredNoReal.phase = 'final';
  restoredNoReal.realDeadline = 0;
  assert.equal(MOD.ensureFinalDeadline(restoredNoReal, 5000), 125000);
  assert.equal(MOD.ensureFinalDeadline(restoredNoReal, 6000), 125000);
  assert.equal(MOD.ensureFinalDeadline(null, 5000), 0);
});

test('vitalsHistory seeds at start and records only actual vital changes from events', () => {
  const seeded = ENGINE.start(makeCase({ vx: 'Glucose 40 mg/dL.' }));
  assert.deepEqual(seeded.vitalsHistory, [{ t: 0, v: { T: '37.0', HR: '80', BP: '120/80', RR: '16', SpO2: '98%' }, extraV: 'Glucose 40 mg/dL.' }]);
  const plain = ENGINE.start(makeCase());
  assert.deepEqual(plain.vitalsHistory, [{ t: 0, v: { T: '37.0', HR: '80', BP: '120/80', RR: '16', SpO2: '98%' }, extraV: null }]);
  seeded.v.HR = '999';
  assert.equal(seeded.vitalsHistory[0].v.HR, '80', 'seed entry is a copy, not an alias of state.v');

  const c = makeCase({
    ev: [
      { at: 5, v: ['38.5', '120', '', '', ''], vx: 'Lactate 2.' },
      { at: 10, v: ['38.5', '120', '', '', ''] },
      { at: 15, m: 'Interval update' },
      { at: 20, vx: 'Lactate 2.' },
      { at: 25, vx: 'Lactate 3.' }
    ],
    end: 100
  });
  const s = ENGINE.start(c);
  ENGINE.advance(s, 5, true);
  assert.equal(s.vitalsHistory.length, 2);
  assert.deepEqual(s.vitalsHistory[1], { t: 5, v: { T: '38.5', HR: '120', BP: '120/80', RR: '16', SpO2: '98%' }, extraV: 'Lactate 2.' });
  ENGINE.advance(s, 5, true); // t=10: same vitals values
  assert.equal(s.vitalsHistory.length, 2, 'unchanged vitals do not push');
  ENGINE.advance(s, 5, true); // t=15: message only, no vitals
  assert.equal(s.vitalsHistory.length, 2, 'message-only event does not push');
  ENGINE.advance(s, 5, true); // t=20: same extra vitals string
  assert.equal(s.vitalsHistory.length, 2, 'unchanged extra vitals do not push');
  ENGINE.advance(s, 5, true); // t=25: extra vitals change only
  assert.equal(s.vitalsHistory.length, 3);
  assert.deepEqual(s.vitalsHistory[2], { t: 25, v: { T: '38.5', HR: '120', BP: '120/80', RR: '16', SpO2: '98%' }, extraV: 'Lactate 3.' });
  assert.deepEqual(JSON.parse(JSON.stringify(s.vitalsHistory)), s.vitalsHistory, 'history stays JSON-serialisable');

  // Restored pre-history state: array is lazily initialised on first change.
  const restored = ENGINE.start(c);
  delete restored.vitalsHistory;
  ENGINE.advance(restored, 10, true); // change at 5 pushes; unchanged at 10 does not
  assert.ok(Array.isArray(restored.vitalsHistory));
  assert.equal(restored.vitalsHistory.length, 1);
  assert.deepEqual(restored.vitalsHistory[0], { t: 5, v: { T: '38.5', HR: '120', BP: '120/80', RR: '16', SpO2: '98%' }, extraV: 'Lactate 2.' });
});

test('advanceAsNeeded with finite end advances to end with force=false interrupt semantics, never past end', () => {
  const c = makeCase({ ev: [{ at: 40, m: 'Event at forty' }], end: 100 });
  const s = ENGINE.start(c);
  ENGINE.order(s, 'lab_a'); // ready 10, revealed en route to the interrupt
  assert.deepEqual(ENGINE.advanceAsNeeded(s), { advancedTo: 40, moved: true });
  assert.ok(s.orders.find((o) => o.id === 'lab_a').text);
  assert.equal(s.fired[0], 40);
  assert.equal(s.phase, 'run');
  assert.deepEqual(ENGINE.advanceAsNeeded(s), { advancedTo: 100, moved: true });
  assert.equal(s.phase, 'final');
  assert.deepEqual(ENGINE.advanceAsNeeded(s), { advancedTo: 100, moved: false });
  assert.equal(s.t, 100, 'never advances past c.end');

  // Named export works on engine-created state (attached context).
  const named = ENGINE.start(c);
  assert.deepEqual(MOD.advanceAsNeeded(named), { advancedTo: 40, moved: true });
  assert.deepEqual(MOD.advanceAsNeeded(null), { advancedTo: 0, moved: false });

  // Already at a finite end: clock does not move (and does not go past it).
  const atEnd = ENGINE.start(makeCase({ end: 50 }));
  atEnd.t = 50;
  const res = ENGINE.advanceAsNeeded(atEnd);
  assert.equal(res.moved, false);
  assert.equal(res.advancedTo, 50);
  assert.equal(atEnd.t, 50);
  assert.equal(atEnd.phase, 'final');
});

test('advanceAsNeeded without finite end advances to next result/event', () => {
  const c = makeCase({ end: undefined, ev: [{ at: 40, m: 'Event at forty' }] });
  const s = ENGINE.start(c);
  ENGINE.order(s, 'cbc'); // ready 30
  ENGINE.order(s, 'lab_a'); // ready 10
  assert.deepEqual(ENGINE.advanceAsNeeded(s), { advancedTo: 10, moved: true });
  assert.deepEqual(ENGINE.advanceAsNeeded(s), { advancedTo: 30, moved: true });
  assert.deepEqual(ENGINE.advanceAsNeeded(s), { advancedTo: 40, moved: true });
  assert.equal(s.fired[0], 40);
  assert.equal(s.phase, 'run', 'no finite end, so reaching an event does not enter final phase');
  // Nothing pending and no further event: open-ended case is a true no-op (B8).
  assert.deepEqual(ENGINE.advanceAsNeeded(s), { advancedTo: 40, moved: false });
  assert.equal(s.t, 40);
});

test('malformed / missing optional case data never throws', () => {
  const bare = {
    id: 'bare', loc: 'ed', v: [], vig: 'Bare vignette.', st: 0,
    pe: 'gen cv', pxAfter: { cv: 'bogus non-array' },
    k: [null, ['missing_order', 5, 2]],
    x: 'x_smoke',
    bad: [['missing_order', 3, 'Bad missing order']],
    serialTests: ['serial_lab'],
    monitoringRules: [{ ids: 'lab_a', after: ['cbc'], delay: 5, label: 'Malformed anchor' }],
    repeatRules: [null, { id: 'rep_med' }],
    combinationRules: [null],
    reassessment: { test: 'ecg', system: 'cv' },
    responseCore: ['r_done'],
    end: 100
  };
  const s = ENGINE.start(bare);
  assert.equal(s.t, 0);
  assert.deepEqual(s.v, {});
  assert.equal(ENGINE.resultText(s, 'missing_order'), '');
  assert.doesNotThrow(() => ENGINE.exam(s, ['gen', 'cv', 'bogus']));
  assert.equal(ENGINE.intervalHx(s), 'The patient reports no change since the last evaluation.');
  assert.doesNotThrow(() => ENGINE.advance(s, 200, true));
  assert.equal(s.phase, 'final');
  assert.doesNotThrow(() => ENGINE.order(s, 'cbc'));
  assert.doesNotThrow(() => ENGINE.cancel(s, 0));
  assert.doesNotThrow(() => ENGINE.move(s, 'home'));
  assert.doesNotThrow(() => ENGINE.endNow(s));
  let sc;
  assert.doesNotThrow(() => { sc = ENGINE.finish(s, 'dx'); });
  assert.ok(Number.isFinite(sc.total));
  assert.ok(Array.isArray(sc.items));
  assert.ok(Array.isArray(sc.pen));
  assert.doesNotThrow(() => ENGINE.review(s));
  const malformed = { id: 'm' };
  const s2 = ENGINE.start(malformed);
  assert.equal(ENGINE.clock(s2), 'Day 1 08:00');
  assert.equal(ENGINE.vitalsString(s2), 'T undefined °C · HR undefined · BP undefined · RR undefined · SpO2 undefined');
  assert.doesNotThrow(() => ENGINE.score(s2));
  assert.doesNotThrow(() => ENGINE.finish(s2, ''));
  assert.equal(ENGINE.review(s2).response.reached, false);
});

test('score key actions on time/late/missed with aliases, PE, counseling and dx match', () => {
  const c = makeCase({
    k: [
      ['act_a', 10, 10, 'Key A'],
      ['act_b', 10, 6, 'Key B'],
      ['act_c', 10, 4, 'Key C'],
      ['act_missing', 10, 2]
    ],
    pe: 'gen cv',
    x: 'x_smoke'
  });
  const s = ENGINE.start(c);
  ENGINE.order(s, 'act_a');
  ENGINE.order(s, 'act_c_eq'); // equivalent of act_c
  ENGINE.order(s, 'x_smoke');
  ENGINE.advance(s, 15, true);
  ENGINE.order(s, 'act_b');
  ENGINE.exam(s, ['gen', 'cv']);
  const sc = ENGINE.finish(s, 'Synthetic diagnosis');
  assert.equal(sc.base, 82); // earned 23 / possible 28 -> 82.14
  assert.equal(sc.penalty, 0);
  assert.equal(sc.total, 82);
  assert.equal(sc.dxOk, true);
  assert.equal(sc.pen.length, 0);
  const mgmt = sc.items.filter((i) => i.grp === 'Management');
  assert.deepEqual(mgmt.map((i) => [i.label, i.st, i.at, i.by, i.w, i.got]), [
    ['Key A', 'on time', 0, 10, 10, 10],
    ['Key B', 'late', 15, 10, 6, 3],
    ['Key C', 'on time', 0, 10, 4, 4],
    ['Action missing', 'missed', null, 10, 2, 0]
  ]);
  const peItems = sc.items.filter((i) => i.grp === 'Physical exam');
  assert.deepEqual(peItems.map((i) => [i.label, i.st, i.at, i.w, i.got]), [
    ['General appearance', 'done', 15, 2, 2],
    ['Cardiovascular', 'done', 15, 2, 2]
  ]);
  const xItem = sc.items.find((i) => i.grp === 'Counseling');
  assert.equal(xItem.label, 'smoking cessation');
  assert.equal(xItem.st, 'done');
  assert.equal(xItem.got, 2);
  // Missed PE and counseling items.
  const sc2 = ENGINE.score(ENGINE.start(c));
  assert.deepEqual(sc2.items.filter((i) => i.grp === 'Physical exam').map((i) => i.st), ['missed', 'missed']);
  assert.equal(sc2.items.find((i) => i.grp === 'Counseling').got, 0);
  assert.equal(sc2.dxOk, false);
  // Rounding and penalty clamp.
  const roundCase = makeCase({
    k: [
      ['act_a', 10, 1, 'A'],
      ['act_b', 10, 1, 'B'],
      ['act_missing', 10, 1, 'C']
    ]
  });
  const rs = ENGINE.start(roundCase);
  ENGINE.order(rs, 'act_a');
  ENGINE.order(rs, 'act_b');
  const rsc = ENGINE.finish(rs, '');
  assert.equal(rsc.base, 67); // 2/3 -> 66.67 rounds to 67
  assert.equal(rsc.total, 67);
  const clampCase = makeCase({ k: [['act_a', 10, 1, 'A']], bad: [['act_a', 150, 'Huge penalty']] });
  const cs = ENGINE.start(clampCase);
  ENGINE.order(cs, 'act_a');
  const csc = ENGINE.finish(cs, '');
  assert.equal(csc.base, 100);
  assert.equal(csc.penalty, 150);
  assert.equal(csc.total, 0);
});

test('score combination rules use minimum count, alternatives and default weight', () => {
  const c = makeCase({
    combinationRules: [
      { groups: ['act_a', 'act_b', 'act_c'], minimum: 2, w: 5, label: 'Two classes' },
      { groups: ['first'], minimum: 2, alternative: 'second', w: 4, label: 'Alternative class' },
      { groups: ['withgap'], minimum: 1, label: 'Default weight' }
    ]
  });
  const s = ENGINE.start(c);
  ENGINE.order(s, 'act_a');
  ENGINE.order(s, 'act_b');
  ENGINE.order(s, 'second');
  ENGINE.order(s, 'withgap');
  const sc = ENGINE.score(s);
  const items = sc.items;
  assert.deepEqual(items.map((i) => [i.grp, i.label, i.st, i.w, i.got]), [
    ['Management', 'Two classes', 'done', 5, 5],
    ['Management', 'Alternative class', 'done', 4, 4],
    ['Management', 'Default weight', 'done', 4, 4]
  ]);
  assert.equal(sc.base, 100);
  const s2 = ENGINE.start(c);
  ENGINE.order(s2, 'act_a');
  ENGINE.order(s2, 'first');
  const sc2 = ENGINE.score(s2);
  assert.deepEqual(sc2.items.map((i) => i.st), ['missed', 'missed', 'missed']);
  assert.equal(sc2.base, 0);
});

test('score destination move timing, stability gate and weights', () => {
  const onTime = makeCase({ loc: 'office', dest: ['home', 100, 8] });
  const s = ENGINE.start(onTime);
  ENGINE.move(s, 'home');
  let sc = ENGINE.score(s);
  let item = sc.items.find((i) => i.grp === 'Location');
  assert.deepEqual([item.label, item.st, item.at, item.by, item.w, item.got], ['Move patient to Home', 'on time', 0, 100, 8, 8]);
  assert.equal(sc.pen.length, 0);
  assert.equal(sc.base, 100);

  const late = makeCase({ loc: 'office', dest: ['home', 30, 8] });
  const sl = ENGINE.start(late);
  ENGINE.advance(sl, 40, true);
  ENGINE.move(sl, 'home');
  sc = ENGINE.score(sl);
  item = sc.items.find((i) => i.grp === 'Location');
  assert.equal(item.st, 'late');
  assert.equal(item.at, 40);
  assert.equal(item.got, 4);
  assert.equal(sc.base, 50);

  const notDone = ENGINE.start(makeCase({ loc: 'office', dest: ['home', 30, 8] }));
  item = ENGINE.score(notDone).items.find((i) => i.grp === 'Location');
  assert.equal(item.st, 'not done');
  assert.equal(item.got, 0);

  // Default weight 6 when dest[2] is omitted.
  const defaultW = ENGINE.start(makeCase({ loc: 'office', dest: ['home', 50] }));
  item = ENGINE.score(defaultW).items.find((i) => i.grp === 'Location');
  assert.equal(item.w, 6);

  // Stability event gate: moving at t=5 before event at t=10 fired -> zero + 5 penalty.
  const unstableC = makeCase({ loc: 'ed', dest: ['home', 100, 8, 0], ev: [{ at: 10 }] });
  const su = ENGINE.start(unstableC);
  ENGINE.advance(su, 5, true);
  ENGINE.move(su, 'home'); // records move at t=5, advances through event at t=10
  assert.equal(su.fired[0], 10);
  sc = ENGINE.score(su);
  item = sc.items.find((i) => i.grp === 'Location');
  assert.equal(item.st, 'too early (not yet stable)');
  assert.equal(item.got, 0);
  assert.deepEqual(sc.pen, [['Moved to Home before the patient was stable enough', 5]]);

  // Stable when event fired at or before arrival time.
  const ss = ENGINE.start(unstableC);
  ENGINE.advance(ss, 10, true);
  assert.equal(ss.fired[0], 10);
  ENGINE.move(ss, 'home');
  sc = ENGINE.score(ss);
  item = sc.items.find((i) => i.grp === 'Location');
  assert.equal(item.st, 'on time');
  assert.equal(item.got, 8);
  assert.equal(sc.pen.length, 0);
});

test('score unsafe dispositions and early home discharge penalties', () => {
  const unsafeCase = makeCase({ loc: 'ed', unsafe: 'office home', end: 1000 });
  const s = ENGINE.start(unsafeCase);
  ENGINE.move(s, 'office');
  ENGINE.move(s, 'home');
  let sc = ENGINE.score(s);
  assert.deepEqual(sc.pen, [
    ['Unsafe disposition: Office · Outpatient clinic', 8],
    ['Unsafe disposition: Home', 8]
  ]);
  assert.equal(sc.penalty, 16);
  assert.equal(sc.total, 0);

  // Initial location is not penalized by moves.slice(1).
  const startUnsafe = ENGINE.start(makeCase({ loc: 'home', unsafe: 'home' }));
  assert.equal(ENGINE.score(startUnsafe).pen.length, 0);

  const dischargeCase = makeCase({ loc: 'ed', unsafe: '', dischargeAfter: 0, ev: [{ at: 30 }], end: 1000 });
  const early = ENGINE.start(dischargeCase);
  ENGINE.move(early, 'home'); // move recorded at t=0; event at 30 fires during travel
  sc = ENGINE.score(early);
  assert.deepEqual(sc.pen, [['Discharged before the authored stability milestone', 8]]);

  const stable = ENGINE.start(dischargeCase);
  ENGINE.advance(stable, 30, true);
  assert.equal(stable.fired[0], 30);
  ENGINE.move(stable, 'home');
  assert.equal(ENGINE.score(stable).pen.length, 0);

  // If home is listed unsafe, only the unsafe penalty applies (else-if).
  const both = ENGINE.start(makeCase({ loc: 'ed', unsafe: 'home', dischargeAfter: 0, ev: [{ at: 30 }], end: 1000 }));
  ENGINE.move(both, 'home');
  assert.deepEqual(ENGINE.score(both).pen, [['Unsafe disposition: Home', 8]]);
});

test('score sequencing rules honour order, gap and default penalty', () => {
  const c = makeCase({
    seq: [
      ['first', 'second', 'Second before first', 3],
      ['withgap', 'late2', 'Insufficient gap', 2, 10],
      ['cbc', 'cmp', 'Default seq penalty']
    ]
  });
  const reversed = ENGINE.start(c);
  ENGINE.order(reversed, 'second');
  ENGINE.advance(reversed, 5, true);
  ENGINE.order(reversed, 'first');
  assert.deepEqual(ENGINE.score(reversed).pen, [['Second before first', 3]]);

  const gap = ENGINE.start(c);
  ENGINE.order(gap, 'withgap');
  ENGINE.advance(gap, 5, true);
  ENGINE.order(gap, 'late2');
  assert.deepEqual(ENGINE.score(gap).pen, [['Insufficient gap', 2]]);

  // With threshold omitted, default penalty 3.
  const def = ENGINE.start(c);
  ENGINE.order(def, 'cmp');
  ENGINE.advance(def, 5, true);
  ENGINE.order(def, 'cbc');
  assert.deepEqual(ENGINE.score(def).pen, [['Default seq penalty', 3]]);

  const good = ENGINE.start(c);
  ENGINE.order(good, 'first');
  ENGINE.advance(good, 5, true);
  ENGINE.order(good, 'second');
  assert.equal(ENGINE.score(good).pen.length, 0);
});

test('score resultBefore penalties and afterEvent gating', () => {
  const c = makeCase({
    resultBefore: [
      { test: 'cbc', treatment: 'abx', message: 'Treated before CBC', penalty: 5 },
      { test: 'cmp', treatment: 'oralmed', message: 'Default resultBefore penalty' }
    ]
  });
  const penalized = ENGINE.start(c);
  ENGINE.order(penalized, 'cbc');
  ENGINE.order(penalized, 'abx', { route: 'IM', administration: 'once' });
  ENGINE.order(penalized, 'oralmed');
  assert.deepEqual(ENGINE.score(penalized).pen, [
    ['Treated before CBC', 5],
    ['Default resultBefore penalty', 4]
  ]);

  const reviewed = ENGINE.start(c);
  const cbcRec = ENGINE.order(reviewed, 'cbc').rec;
  cbcRec.seenAt = 0;
  ENGINE.order(reviewed, 'abx', { route: 'IM', administration: 'once' });
  assert.equal(ENGINE.score(reviewed).pen.length, 0);

  const after = makeCase({
    ev: [{ at: 20 }],
    resultBefore: [{ test: 'lab_a', treatment: 'rep_med', afterEvent: 0, message: 'Not reviewed after event', penalty: 6 }]
  });
  const badOrder = ENGINE.start(after);
  ENGINE.order(badOrder, 'lab_a');
  ENGINE.advance(badOrder, 20, true);
  badOrder.orders.find((o) => o.id === 'lab_a').seenAt = 10;
  ENGINE.order(badOrder, 'rep_med');
  assert.deepEqual(ENGINE.score(badOrder).pen, [['Not reviewed after event', 6]]);

  const goodOrder = ENGINE.start(after);
  ENGINE.advance(goodOrder, 20, true); // event fires first
  const labRec = ENGINE.order(goodOrder, 'lab_a').rec;
  labRec.seenAt = 20;
  ENGINE.advance(goodOrder, 5, true);
  ENGINE.order(goodOrder, 'rep_med');
  assert.equal(ENGINE.score(goodOrder).pen.length, 0);

  // Cancelled test result does not count as reviewed.
  const cancelled = ENGINE.start(c);
  const cancelledCbc = ENGINE.order(cancelled, 'cbc').rec;
  cancelledCbc.seenAt = 0;
  ENGINE.cancel(cancelled, cancelledCbc);
  ENGINE.order(cancelled, 'abx', { route: 'IM', administration: 'once' });
  assert.deepEqual(ENGINE.score(cancelled).pen, [['Treated before CBC', 5]]);
});

test('score bad orders (with optional condition) and invasive-risky penalties', () => {
  const c = makeCase({
    ev: [{ at: 20 }],
    bad: [
      ['bad_med', 7, 'Harmful choice'],
      ['abx', 9, 'Bad after milestone', { afterEvent: 0 }]
    ]
  });
  const s = ENGINE.start(c);
  ENGINE.order(s, 'bad_med');
  ENGINE.order(s, 'bad_med'); // second completed once order does not double the rule penalty
  ENGINE.advance(s, 25, true);
  ENGINE.order(s, 'abx', { route: 'IM', administration: 'once' });
  let sc = ENGINE.score(s);
  assert.deepEqual(sc.pen, [
    ['Harmful choice', 7],
    ['Bad after milestone', 9]
  ]);
  assert.equal(sc.penalty, 16);
  // bad_med is invasive but excluded from the unindicated invasive penalty.
  assert.equal(sc.pen.some((p) => String(p[0]).includes('Not indicated')), false);

  const early = ENGINE.start(c);
  ENGINE.order(early, 'abx', { route: 'IM', administration: 'once' });
  ENGINE.advance(early, 25, true);
  assert.deepEqual(ENGINE.score(early).pen, [], 'condition checked at the order time, before milestone');

  const invCase = makeCase({
    k: [['inv_key', 10, 1, 'Key invasive']],
    ok: 'inv_ok',
    bad: [['inv_bad', 3, 'Bad invasive']]
  });
  const si = ENGINE.start(invCase);
  for (const id of ['inv_key', 'inv_ok', 'inv_bad', 'inv1', 'inv2', 'inv3', 'inv4']) ENGINE.order(si, id);
  sc = ENGINE.score(si);
  const invasivePens = sc.pen.filter((p) => String(p[0]).startsWith('Not indicated'));
  assert.equal(invasivePens.length, 3, 'capped at first 3 unindicated invasive orders');
  assert.ok(invasivePens.every((p) => p[1] === 2));
  assert.equal(sc.pen.some((p) => p[0] === 'Bad invasive' && p[1] === 3), true);
  assert.equal(sc.penalty, 3 + 6);
  assert.equal(sc.items.find((i) => i.label === 'Key invasive').got, 1);

  // Cancelled invasive orders are ignored, freeing the cap for later invasive orders.
  const sc2Start = ENGINE.start({ ...invCase, k: [], ok: '', bad: [] });
  ENGINE.order(sc2Start, 'inv1');
  const rec1 = sc2Start.orders[0];
  ENGINE.cancel(sc2Start, rec1);
  ENGINE.order(sc2Start, 'inv2');
  ENGINE.order(sc2Start, 'inv3');
  const pens2 = ENGINE.score(sc2Start).pen.filter((p) => String(p[0]).startsWith('Not indicated'));
  assert.equal(pens2.length, 2);
});

test('score reassessment checks follow response event and reviewOptional', () => {
  const unreachedCase = makeCase({
    ev: [{ af: 'cbc', m: 'Never fires' }],
    responseEvent: 0,
    reassessment: { test: 'ecg', system: 'cv' }
  });
  const s0 = ENGINE.start(unreachedCase);
  const ecgRec0 = ENGINE.order(s0, 'ecg').rec;
  ecgRec0.seen = true;
  let sc = ENGINE.score(s0);
  assert.equal(sc.items.length, 1, 'follow-up checks are not scored when response event never fired');
  assert.deepEqual([sc.items[0].grp, sc.items[0].st, sc.items[0].w, sc.items[0].got], ['Reassessment', 'done', 4, 4]);
  assert.equal(sc.base, 100);

  const c = makeCase({
    ev: [{ at: 10 }],
    responseEvent: 0,
    reassessment: { test: 'ecg', system: 'cv' }
  });
  const allDone = ENGINE.start(c);
  ENGINE.order(allDone, 'ecg').rec.seen = true;
  ENGINE.advance(allDone, 10, true); // event fires at 10
  ENGINE.exam(allDone, ['cv']); // performs focused repeat at t=10, advances to 12
  ENGINE.intervalHx(allDone); // history at t=12, advances to 14
  sc = ENGINE.score(allDone);
  assert.deepEqual(sc.items.map((i) => [i.label, i.st, i.got]), [
    ['Review the diagnostic result', 'done', 4],
    ['Repeat the focused examination after the patient update', 'done', 4],
    ['Take interval history after treatment response', 'done', 4]
  ]);
  assert.equal(sc.base, 100);

  const onlyTest = ENGINE.start(c);
  ENGINE.order(onlyTest, 'ecg').rec.seen = true;
  ENGINE.advance(onlyTest, 10, true);
  sc = ENGINE.score(onlyTest);
  assert.deepEqual(sc.items.map((i) => i.st), ['done', 'missed', 'missed']);
  assert.equal(sc.base, 33); // 4 / 12

  const optionalCase = makeCase({
    ev: [{ at: 10 }],
    responseEvent: 0,
    reassessment: { test: 'ecg', system: 'cv', reviewOptional: true }
  });
  const optDone = ENGINE.start(optionalCase);
  ENGINE.advance(optDone, 10, true);
  ENGINE.exam(optDone, ['cv']);
  ENGINE.intervalHx(optDone);
  sc = ENGINE.score(optDone);
  assert.equal(sc.items.length, 2);
  assert.ok(sc.items.every((i) => i.st === 'done'));
  assert.equal(sc.items.some((i) => i.label === 'Review the diagnostic result'), false);
  assert.equal(sc.base, 100);

  const optMiss = ENGINE.start(optionalCase);
  ENGINE.order(optMiss, 'ecg').rec.seen = true;
  ENGINE.advance(optMiss, 10, true);
  sc = ENGINE.score(optMiss);
  assert.equal(sc.items.length, 2);
  assert.equal(sc.base, 0, 'test check removed even when done');
});

test('score monitoringRules require anchor plus delay and a seen result', () => {
  const c = makeCase({
    monitoringRules: [{ ids: 'lab_b|lab_c', after: ['lab_a'], delay: 20, label: 'Repeat beta/gamma' }]
  });
  const early = ENGINE.start(c);
  ENGINE.order(early, 'lab_a');
  ENGINE.advance(early, 10, true);
  const earlyRec = ENGINE.order(early, 'lab_b').rec; // at 10 < 10 + 20
  ENGINE.advance(early, 10, true);
  earlyRec.seen = true;
  let sc = ENGINE.score(early);
  assert.deepEqual(sc.items.map((i) => [i.grp, i.label, i.st, i.w, i.got]), [['Serial monitoring', 'Repeat beta/gamma', 'missed', 3, 0]]);
  assert.equal(sc.base, 0);

  const done = ENGINE.start(c);
  ENGINE.order(done, 'lab_a');
  ENGINE.advance(done, 30, true); // lab_a ready at 10
  const doneRec = ENGINE.order(done, 'lab_c').rec; // alias, at 30 = earliest 30
  ENGINE.advance(done, 10, true);
  doneRec.seen = true;
  sc = ENGINE.score(done);
  assert.equal(sc.items[0].st, 'done');
  assert.equal(sc.items[0].got, 3);
  assert.equal(sc.base, 100);

  const unseen = ENGINE.start(c);
  ENGINE.order(unseen, 'lab_a');
  ENGINE.advance(unseen, 30, true);
  ENGINE.order(unseen, 'lab_b');
  ENGINE.advance(unseen, 10, true);
  sc = ENGINE.score(unseen);
  assert.equal(sc.items[0].st, 'missed', 'seen flag is required');

  const weighted = ENGINE.start(makeCase({
    monitoringRules: [{ ids: 'lab_c', after: ['lab_a'], delay: 5, w: 5, label: 'Weighted check' }]
  }));
  ENGINE.order(weighted, 'lab_a'); // ready at 10
  ENGINE.advance(weighted, 20, true); // t=20 >= 10 + 5
  const wRec = ENGINE.order(weighted, 'lab_c').rec;
  wRec.seen = true;
  sc = ENGINE.score(weighted);
  assert.equal(sc.items[0].w, 5);
  assert.equal(sc.items[0].got, 5);
  assert.equal(sc.base, 100);
});

test('score repeatRules and repeatPenalties use ready-time gaps and event anchors', () => {
  const c = makeCase({
    repeatRules: [{ id: 'rep_med', count: 2, gap: 5, label: 'Two spaced doses' }]
  });
  const done = ENGINE.start(c);
  ENGINE.order(done, 'rep_med'); // ready 5
  ENGINE.advance(done, 5, true);
  ENGINE.order(done, 'rep_med'); // ready 10
  let sc = ENGINE.score(done);
  assert.deepEqual(sc.items.map((i) => [i.grp, i.label, i.st, i.at, i.w, i.got]), [
    ['Repeat treatment', 'Two spaced doses', 'done', 10, 4, 4]
  ]);
  assert.equal(sc.base, 100);

  const gapCase = makeCase({
    ev: [{ at: 20 }],
    repeatRules: [
      { id: 'rep_med', count: 2, gap: 10, label: 'Gap ten' },
      { id: 'rep_med', count: 1, afterEvent: 0, label: 'After event only' },
      { id: 'rep_med', count: 2, gap: 5, w: 6, label: 'Custom weight' }
    ]
  });
  const s = ENGINE.start(gapCase);
  ENGINE.order(s, 'rep_med');
  ENGINE.advance(s, 5, true);
  ENGINE.order(s, 'rep_med');
  sc = ENGINE.score(s);
  assert.deepEqual(sc.items.map((i) => [i.label, i.st, i.w, i.got]), [
    ['Gap ten', 'missed', 4, 0],
    ['Custom weight', 'done', 6, 6]
  ]);
  assert.equal(sc.base, 60); // 6 / (4 + 6); afterEvent rule skipped from possible

  const penCase = makeCase({
    ev: [{ at: 20 }],
    repeatRules: [{ id: 'rep_med', count: 2, gap: 5, label: 'Two spaced doses' }],
    repeatPenalties: [
      { id: 'rep_med', count: 3, gap: 5, w: 6, label: 'Over-repeat penalty' },
      { id: 'rep_med', count: 1, afterEvent: 0, w: 9, label: 'Needs milestone' }
    ]
  });
  const s3 = ENGINE.start(penCase);
  ENGINE.order(s3, 'rep_med'); // ready 5
  ENGINE.advance(s3, 5, true);
  ENGINE.order(s3, 'rep_med'); // ready 10
  sc = ENGINE.score(s3);
  assert.equal(sc.pen.length, 0, 'two doses do not trigger count-3 penalty or unfired-event penalty');
  assert.equal(sc.base, 100);
  ENGINE.advance(s3, 5, true);
  ENGINE.order(s3, 'rep_med'); // ready 15 -> third occurrence
  sc = ENGINE.score(s3);
  assert.deepEqual(sc.pen, [['Over-repeat penalty', 6]]);
  assert.equal(sc.base, 100);
  assert.equal(sc.total, 94);
});

test('score serialTests uses event index 2 all-group anchor and last variant delay (documented quirk)', () => {
  // Reference quirk: the anchor is always c.ev[2].all (not responseEvent or
  // ev[0].all), and the delay is the last variant object's dt.
  const c = makeCase({
    ev: [{ all: ['lab_a'] }, { at: 5 }, { all: ['lab_a', 'lab_b'] }],
    r: { serial_lab: [{ x: 'Initial' }, { dt: 20, x: 'Repeat' }] },
    serialTests: ['serial_lab']
  });
  const done = ENGINE.start(c);
  ENGINE.order(done, 'lab_a'); // ready 10
  ENGINE.order(done, 'lab_b'); // ready 10 -> ev[2].all anchor = 10
  ENGINE.advance(done, 30, true);
  const doneRec = ENGINE.order(done, 'serial_lab').rec; // t=30 >= 10+20
  ENGINE.advance(done, 10, true);
  doneRec.seen = true;
  let sc = ENGINE.score(done);
  assert.deepEqual(sc.items.map((i) => [i.grp, i.label, i.st, i.w, i.got]), [
    ['Serial monitoring', 'Repeat and review Serial marker after the modeled treatment interval', 'done', 3, 3]
  ]);
  assert.equal(sc.base, 100);

  // At t=35 relative to ev[0].all (ready 10 + 20 = 30) would pass, but ev[2] anchor is 50 -> missed.
  const quirk = makeCase({
    ev: [{ all: ['lab_a'] }, { at: 5 }, { all: ['cbc'] }],
    r: { serial_lab: [{ x: 'Initial' }, { dt: 20, x: 'Repeat' }] },
    serialTests: ['serial_lab']
  });
  const sq = ENGINE.start(quirk);
  ENGINE.order(sq, 'lab_a'); // ready 10
  ENGINE.order(sq, 'cbc'); // ready 30 -> anchor 30, earliest 50
  ENGINE.advance(sq, 35, true);
  const quirkRec = ENGINE.order(sq, 'serial_lab').rec; // t=35
  ENGINE.advance(sq, 10, true);
  quirkRec.seen = true;
  sc = ENGINE.score(sq);
  assert.equal(sc.items[0].st, 'missed');
  assert.equal(sc.base, 0);

  const pass = ENGINE.start(quirk);
  ENGINE.order(pass, 'lab_a');
  ENGINE.order(pass, 'cbc');
  ENGINE.advance(pass, 50, true);
  const passRec = ENGINE.order(pass, 'serial_lab').rec;
  ENGINE.advance(pass, 10, true);
  passRec.seen = true;
  sc = ENGINE.score(pass);
  assert.equal(sc.items[0].st, 'done');

  // Unseen serial result is missed.
  const unseen = ENGINE.start(c);
  ENGINE.order(unseen, 'lab_a');
  ENGINE.order(unseen, 'lab_b');
  ENGINE.advance(unseen, 30, true);
  ENGINE.order(unseen, 'serial_lab');
  ENGINE.advance(unseen, 10, true);
  assert.equal(ENGINE.score(unseen).items[0].st, 'missed');

  // Malformed: no ev[2], no r variant array -> guarded as missed, never throws.
  const malformed = ENGINE.start(makeCase({ serialTests: ['serial_lab'] }));
  assert.doesNotThrow(() => {
    sc = ENGINE.score(malformed);
  });
  assert.equal(sc.items[0].st, 'missed');
});

test('score stopRules, route issues and medication reconciliation labels', () => {
  const c = makeCase({
    loc: 'ed',
    initialMeds: [{ id: 'home_drug', route: 'PO', administration: 'continuous' }],
    stopRules: [{ id: 'home_drug', why: 'Remove culprit.' }],
    expectedRoutes: { abx: ['IM'] }
  });
  const s = ENGINE.start(c);
  ENGINE.order(s, 'abx', { route: 'IV', administration: 'once' });
  let sc = ENGINE.score(s);
  assert.equal(sc.items.find((i) => i.grp === 'Medication reconciliation').st, 'missed');
  assert.equal(sc.pen.some((p) => p[0].startsWith('Ceftriaxone:') && p[1] === 4), true);
  ENGINE.cancel(s, s.orders[0]);
  ENGINE.cancel(s, s.orders[1]);
  sc = ENGINE.score(s);
  const stopItem = sc.items.find((i) => i.grp === 'Medication reconciliation');
  assert.equal(stopItem.st, 'done');
  assert.equal(stopItem.got, 4);
  assert.equal(stopItem.label, 'Discontinue Home glipizide: Remove culprit.');
  // Route issue on a cancelled order no longer penalizes.
  assert.equal(sc.pen.some((p) => p[0].startsWith('Ceftriaxone:')), false);
});

test('review returns null until done, priorities top 5, updates, result buckets and active treatments', () => {
  const c = makeCase({
    ev: [
      { at: 10, m: 'Patient improves' },
      { at: 10, crit: true, m: 'Critical alert' }
    ],
    k: [
      ['miss_a', 10, 10, 'Miss A'],
      ['miss_b', 5, 8, 'Miss B'],
      ['miss_c', 20, 8, 'Miss C'],
      ['miss_d', 15, 5, 'Miss D'],
      ['miss_e', 15, 4, 'Miss E'],
      ['miss_f', 15, 3, 'Miss F']
    ]
  });
  const s = ENGINE.start(c);
  assert.equal(ENGINE.review(s), null);
  // Results bucket checks in a focused state.
  ENGINE.order(s, 'lab_a'); // d0? fixture lab_a d10 -> pending until t10
  ENGINE.advance(s, 10, true); // fires both updates; lab_a text revealed at 10, unseen
  ENGINE.order(s, 'lab_b'); // d10 -> pending at t10
  ENGINE.order(s, 'xray'); // d? 20 pending
  ENGINE.order(s, 'act_a');
  const monRec = ENGINE.order(s, 'monitor').rec; // continuous active
  ENGINE.finish(s, '');
  const r = ENGINE.review(s);
  assert.equal(r.priorities.length, 5);
  assert.deepEqual(r.priorities.map((i) => i.label), ['Miss A', 'Miss B', 'Miss C', 'Miss D', 'Miss E']);
  assert.deepEqual(r.updates.map((u) => [u.k, u.m, u.t]), [
    ['update', 'Patient improves', 10],
    ['crit', 'Critical alert', 10]
  ]);
  assert.deepEqual(r.unread.map((o) => o.id), ['lab_a']);
  assert.deepEqual(r.pending.map((o) => o.id), ['lab_b', 'xray']);
  assert.deepEqual(r.unavailable.map((o) => o.id), ['lab_a']);
  assert.deepEqual(r.active.map((o) => o.id), ['monitor']);
  assert.equal(monRec.stoppedAt, undefined);
  assert.equal(typeof r.response, 'object');

  // Seen results leave unread; stopping active removes it; unavailable empty when modeled.
  s.orders.find((o) => o.id === 'lab_a').seen = true;
  monRec.stoppedAt = 10; // simulate discontinuation before submission
  const r2 = ENGINE.review(s);
  assert.equal(r2.unread.length, 0);
  assert.equal(r2.active.length, 0);
  assert.equal(r2.unavailable.length, 1, 'unavailable is tracked independently of seen');
});

test('review response requirements report all statuses and three explanation branches', () => {
  const c = makeCase({
    loc: 'ed',
    expectedRoutes: { abx: ['IM'] },
    ev: [{ at: 10, m: 'Milestone reached' }],
    responseEvent: 0,
    responseCore: ['r_done', 'r_pending', 'r_missed', 'abx', 'monitor', 'cmp']
  });
  const s = ENGINE.start(c);
  // r_done: order at 0, ready 5 -> completed by t=10.
  ENGINE.order(s, 'r_done');
  // abx route mismatch (IV not expected IM), d5.
  ENGINE.order(s, 'abx', { route: 'IV', administration: 'once' });
  // monitor continuous active then discontinued.
  const monRec = ENGINE.order(s, 'monitor').rec;
  ENGINE.cancel(s, monRec);
  // cmp pending then cancelled.
  const cmpRec = ENGINE.order(s, 'cmp').rec;
  ENGINE.cancel(s, cmpRec);
  ENGINE.advance(s, 10, true); // event fires at 10; r_done result ready 5, abx ready 5
  // r_pending: placed at t=10 with ready 40 > t.
  ENGINE.order(s, 'r_pending');
  ENGINE.finish(s, '');
  const r = ENGINE.review(s);
  assert.equal(r.response.reached, true);
  assert.equal(r.response.explanation, 'The authored response milestone occurred. This does not establish that the patient is ready for discharge.');
  assert.deepEqual(r.response.requirements.map((q) => [q.label, q.status]), [
    ['Response lab one', 'completed'],
    ['Response lab two', 'pending'],
    ['Response lab three', 'not ordered'],
    ['Ceftriaxone', 'route mismatch'],
    ['Continuous telemetry', 'discontinued'],
    ['Metabolic panel', 'cancelled']
  ]);
  const doneReq = r.response.requirements[0];
  assert.equal(doneReq.ready, 5);
  assert.equal(r.response.requirements[1].ready, 40, 'pending exposes its ready time');
  assert.equal(r.response.requirements[2].ready, null);

  // Branch 2: milestone not reached, unmet requirements exist.
  const s2 = ENGINE.start(makeCase({
    ev: [{ at: 100 }],
    responseEvent: 0,
    responseCore: [['lab_a', 'lab_b']]
  }));
  ENGINE.finish(s2, '');
  const r2 = ENGINE.review(s2);
  assert.equal(r2.response.reached, false);
  assert.equal(r2.response.explanation, 'The response pathway has unmet or unfinished actions listed below. Review them alongside the case explanation.');
  assert.deepEqual(r2.response.requirements.map((q) => [q.label, q.status]), [['Lab alpha or Lab beta', 'not ordered']]);

  // Branch 3: milestone not reached, but every requirement is completed.
  const s3 = ENGINE.start(makeCase({
    ev: [{ at: 100 }],
    responseEvent: 0,
    responseCore: ['lab_a']
  }));
  ENGINE.order(s3, 'lab_a');
  ENGINE.advance(s3, 10, true); // lab_a ready 10, event at 100 not reached
  ENGINE.finish(s3, '');
  const r3 = ENGINE.review(s3);
  assert.equal(r3.response.reached, false);
  assert.equal(r3.response.requirements[0].status, 'completed');
  assert.equal(r3.response.explanation, 'The response milestone was not reached. Additional observation time or case-specific sequencing, monitoring or other conditions may still be required.');

  // responseCore wins over responseEvent's event.all fallback.
  const s4 = ENGINE.start(makeCase({
    ev: [{ at: 10, all: ['lab_a'] }],
    responseEvent: 0,
    responseCore: ['lab_b']
  }));
  ENGINE.order(s4, 'lab_a');
  ENGINE.advance(s4, 10, true);
  ENGINE.finish(s4, '');
  const r4 = ENGINE.review(s4);
  assert.deepEqual(r4.response.requirements.map((q) => q.label), ['Lab beta']);
  // Without responseCore, falls back to ev[responseEvent].all.
  const s5 = ENGINE.start(makeCase({
    ev: [{ at: 10, all: ['lab_a'] }],
    responseEvent: 0
  }));
  ENGINE.order(s5, 'lab_a');
  ENGINE.advance(s5, 10, true);
  ENGINE.finish(s5, '');
  const r5 = ENGINE.review(s5);
  assert.deepEqual(r5.response.requirements.map((q) => [q.label, q.status]), [['Lab alpha', 'completed']]);
});
