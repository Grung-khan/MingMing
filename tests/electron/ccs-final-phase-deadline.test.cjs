const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ROOT = path.resolve(__dirname, '..', '..');
const VIEW_SRC = fs.readFileSync(path.join(ROOT, 'public', 'assets', 'ccs-case-view.js'), 'utf8');
const ENGINE_PATH = path.join(ROOT, 'public', 'assets', 'ccs-engine.js');

let MOD = null;
let ENGINE = null;

test.before(async () => {
  MOD = await import(pathToFileURL(ENGINE_PATH).href);
  ENGINE = MOD.createCCSEngine({ cases: [], orders: {} });
});

function sliceBetween(src, start, end) {
  const s = src.indexOf(start);
  const e = src.indexOf(end, s + 1);
  assert.ok(s > -1 && e > s, `missing ${start} .. ${end}`);
  return src.slice(s, e);
}

function makeCase(overrides) {
  return Object.assign({
    id: 'demo-final-restore',
    dur: 20,
    start: { t: 0, loc: 'office', v: ['37.0', '80', '120/80', '16', '98%'], sum: 'Demo case.' },
    dx: 'Test diagnosis',
    init: [],
    ord: { labs: [], img: [], proc: [], rx: [], oth: [] },
    vit: [],
    res: {},
    pe: {},
    ev: [],
    end: 30
  }, overrides);
}

test('restore: positive finalRemainingSec keeps the remaining final window', () => {
  const restoreSlice = sliceBetween(VIEW_SRC, 'const fresh = engine.start(', 'stateRef.current = fresh;');
  assert.match(restoreSlice, /if\s*\(finalRemainingSec\s*>\s*0\)\s*\{\s*fresh\.finalDeadline\s*=\s*now\s*\+\s*finalRemainingSec\s*\*\s*1000;\s*\}/, 'positive remaining restores the window from snapshot');
});

test('restore: missing/zero finalRemainingSec on final phase marks deadline expired (no mint)', () => {
  const restoreSlice = sliceBetween(VIEW_SRC, 'const fresh = engine.start(', 'stateRef.current = fresh;');
  assert.match(restoreSlice, /fresh\.finalDeadline\s*=\s*now\s*-\s*1/, 'expired/missing final time sets an already-elapsed deadline');
  assert.doesNotMatch(restoreSlice, /engine\.ensureFinalDeadline\(fresh,\s*now\)/, 'must not call ensureFinalDeadline for expired/missing final restore');
});

test('engine: an already-elapsed final deadline is expired by the normal expiry path', () => {
  const s = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000, learningMode: 'exam' });
  s.phase = 'final';
  s.finalDeadline = 1000000 - 1; // already elapsed (the restore fix writes this)
  assert.equal(ENGINE.remainingSeconds(s, 1000000), 0, 'no remaining final time');
  const scored = ENGINE.expireFinalPhase(s, 1000000);
  assert.ok(scored && typeof scored === 'object', 'expiry path fires');
  assert.equal(s.phase, 'done', 'case is finished by normal expiry path');
});

test('engine: a positive restored final window is preserved and not expired early', () => {
  const now = 1000000;
  const finalRemainingSec = 45;
  const s = ENGINE.start(makeCase(), { durationMinutes: 10, now, learningMode: 'exam' });
  s.phase = 'final';
  s.finalDeadline = now + finalRemainingSec * 1000; // the restore fix writes this for > 0
  assert.equal(ENGINE.remainingSeconds(s, now), 45, 'remaining window preserved');
  assert.equal(ENGINE.expireFinalPhase(s, now), null, 'not expired yet');
  assert.equal(s.phase, 'final');
  const scored = ENGINE.expireFinalPhase(s, now + 45000);
  assert.ok(scored && typeof scored.total === 'number', 'expires when window elapses');
  assert.equal(s.phase, 'done');
});

test('engine: ensureFinalDeadline mints a fresh window when deadline is missing (why old restore call was wrong for expired phases)', () => {
  const restored = ENGINE.start(makeCase(), { durationMinutes: 10, now: 1000000 });
  restored.phase = 'final';
  // no finalDeadline set — this is the case where ensureFinalDeadline mints
  const minted = MOD.ensureFinalDeadline(restored, 1100000);
  assert.equal(minted, 1220000, 'minted a fresh 120s window');
  assert.equal(ENGINE.remainingSeconds(restored, 1100000), 120, 'fresh window granted');
  // So calling ensureFinalDeadline for an expired/missing-remaining restore would wrongly grant time.
});
