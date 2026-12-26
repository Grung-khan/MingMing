const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const fs = require('fs');
const { pathToFileURL } = require('url');

const PROGRESS_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs-progress.js');
const SCREEN_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs-screen.js');

// Minimal localStorage stand-in, installed before the module under test is
// imported: helpers.js resolves its store at call time from the globals.
function installFakeLocalStorage() {
  const store = new Map();
  const fake = {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: (k) => { store.delete(k); },
    key: (i) => ([...store.keys()][i] ?? null),
    get length() { return store.size; }
  };
  globalThis.localStorage = fake;
  globalThis.window = { localStorage: fake };
  return fake;
}

installFakeLocalStorage();

let MOD = null;

test.before(async () => {
  MOD = await import(pathToFileURL(PROGRESS_PATH).href);
});

test('displayScoreForRow prefers an unassisted best', () => {
  assert.deepEqual(MOD.displayScoreForRow({ best: 72 }), { score: 72, assisted: false });
  assert.deepEqual(MOD.displayScoreForRow({ best: 0 }), { score: 0, assisted: false });
});

test('displayScoreForRow falls back to bestAssisted, flagged assisted', () => {
  assert.deepEqual(MOD.displayScoreForRow({ bestAssisted: 88 }), { score: 88, assisted: true });
  assert.deepEqual(MOD.displayScoreForRow({ bestAssisted: 0 }), { score: 0, assisted: true });
});

test('displayScoreForRow: unassisted best wins when both exist', () => {
  assert.deepEqual(
    MOD.displayScoreForRow({ best: 60, bestAssisted: 95 }),
    { score: 60, assisted: false }
  );
});

test('displayScoreForRow returns null for neither / invalid rows', () => {
  assert.equal(MOD.displayScoreForRow({}), null);
  assert.equal(MOD.displayScoreForRow({ attempts: 2, completed: true }), null);
  assert.equal(MOD.displayScoreForRow(null), null);
  assert.equal(MOD.displayScoreForRow(undefined), null);
  assert.equal(MOD.displayScoreForRow('row'), null);
  assert.equal(MOD.displayScoreForRow(42), null);
  assert.equal(MOD.displayScoreForRow([{ best: 10 }]), null);
  assert.equal(MOD.displayScoreForRow({ best: NaN }), null);
  assert.equal(MOD.displayScoreForRow({ best: '80' }), null);
  assert.equal(MOD.displayScoreForRow({ best: Infinity }), null);
  assert.equal(MOD.displayScoreForRow({ bestAssisted: NaN }), null);
  assert.equal(MOD.displayScoreForRow({ best: null, bestAssisted: null }), null);
  // A non-finite best does not mask a usable assisted score.
  assert.deepEqual(
    MOD.displayScoreForRow({ best: Infinity, bestAssisted: 70 }),
    { score: 70, assisted: true }
  );
});

test('recordAttempt still separates best (no hints) from bestAssisted', () => {
  const progress = MOD.createCCSProgress('testbank-record', 'testuser-a');

  const first = progress.recordAttempt({ caseId: 'case-1', score: 80, hints: 0, mode: 'practice', system: 'Synthetic' });
  assert.equal(first.row.best, 80);
  assert.equal(first.row.bestAssisted, undefined);
  assert.equal(first.row.attempts, 1);

  // An assisted attempt must not overwrite the unassisted best.
  const second = progress.recordAttempt({ caseId: 'case-1', score: 90, hints: 2, mode: 'practice', system: 'Synthetic' });
  assert.equal(second.row.best, 80);
  assert.equal(second.row.bestAssisted, 90);
  assert.equal(second.row.attempts, 2);

  // A lower unassisted score does not lower the stored best.
  const third = progress.recordAttempt({ caseId: 'case-1', score: 70, hints: 0, mode: 'practice', system: 'Synthetic' });
  assert.equal(third.row.best, 80);
  assert.equal(third.row.bestAssisted, 90);

  const stored = progress.getCase('case-1');
  assert.deepEqual(MOD.displayScoreForRow(stored), { score: 80, assisted: false });
});

test('getAllCCSProgress still exported and sees recorded rows', () => {
  assert.equal(typeof MOD.getAllCCSProgress, 'function');
  const all = MOD.getAllCCSProgress();
  assert.equal(typeof all, 'object');
  const keys = Object.keys(all);
  assert.ok(keys.some((k) => k.includes('testbank-record__case-1')), 'case row present: ' + keys.join(','));
  assert.ok(keys.some((k) => k.endsWith('testbank-record')), 'bank meta present: ' + keys.join(','));
  const row = all[keys.find((k) => k.includes('testbank-record__case-1'))];
  assert.equal(row.best, 80);
  assert.equal(row.bestAssisted, 90);
});

test('ccs-screen imports displayScoreForRow and labels assisted scores', () => {
  const src = fs.readFileSync(SCREEN_PATH, 'utf8');
  assert.match(src, /import\s*\{[^}]*displayScoreForRow[^}]*\}\s*from\s*["']\.\/ccs-progress\.js["']/);
  assert.ok(!src.includes('row.best ?? row.bestAssisted'), 'screen must not coalesce best/bestAssisted');
  assert.ok(src.includes('% assisted'), 'assisted pill label present');
  assert.match(src, /title:\s*["'][^"']*assisted/i, 'assisted pill carries an explanatory title');
});

test('ccs-screen no longer stores dxk and trims the stored exam review', () => {
  const src = fs.readFileSync(SCREEN_PATH, 'utf8');
  assert.ok(!/dxk\s*:/.test(src), 'screen must not store dxk in caseMeta');
  assert.ok(!src.includes('caseObj.dxk'), 'screen must not read dxk into stored exam data');
  assert.match(src, /review\s*:\s*trimmedReview/, 'stored resultEntry uses the trimmed review');
  const entryStart = src.indexOf('const resultEntry');
  const entryEnd = src.indexOf('const run =', entryStart);
  assert.ok(entryStart > 0 && entryEnd > entryStart, 'stored exam resultEntry block found');
  const entryBlock = src.slice(entryStart, entryEnd);
  assert.ok(!/review\s*:\s*payload\.review/.test(entryBlock), 'stored resultEntry must not keep the full payload review');
  assert.match(src, /unread\s*:\s*toIdList\(/, 'trimmed review keeps unread as id strings');
  assert.match(src, /pending\s*:\s*toIdList\(/, 'trimmed review keeps pending as id strings');
  assert.match(src, /unavailable\s*:\s*toIdList\(/, 'trimmed review keeps unavailable as id strings');
  assert.match(src, /active\s*:\s*toIdList\(/, 'trimmed review keeps active as id strings');
  assert.match(src, /\.slice\(\s*-200\s*\)/, 'stored state.log capped to the last 200 entries');
});

test('ccs-screen still keeps the fields the exam summary debrief needs', () => {
  const src = fs.readFileSync(SCREEN_PATH, 'utf8');
  for (const kept of ['clinicalReview', 'furtherReading', 'caseObj: caseMeta', 'orderNames']) {
    assert.ok(src.includes(kept), 'expected screen to keep: ' + kept);
  }
});

test('ccs-screen sanitizes a stranded exam run against loaded cases', () => {
  const src = fs.readFileSync(SCREEN_PATH, 'utf8');
  assert.match(src, /validIds\.has\(ids\[index\]\)/, 'sanitizer checks the current id against loaded cases');
  assert.match(src, /nextIndex\s*=\s*ids\.length/, 'no remaining id present completes the run');
  assert.match(src, /saveExam\(corrected\)/, 'corrected run is persisted');
  assert.match(src, /setExamRun\(corrected\)/, 'corrected run replaces state');
});

test('ccs-progress exports displayScoreForRow', () => {
  const src = fs.readFileSync(PROGRESS_PATH, 'utf8');
  assert.match(src, /export function displayScoreForRow\s*\(/);
  assert.equal(typeof MOD.displayScoreForRow, 'function');
});
