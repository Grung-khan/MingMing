const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('path');
const { pathToFileURL } = require('url');

const VIEW_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs-case-view.js');
const CSS_PATH = path.join(process.cwd(), 'public', 'assets', 'ccs.css');
const SRC = fs.readFileSync(VIEW_PATH, 'utf8');
const CSS = fs.readFileSync(CSS_PATH, 'utf8');

// Source-grep assertions for the CCS case workspace UI. Formatting-tolerant
// (regexes / slices) so reflow does not break them. Synthetic strings only.
function sliceBetween(startMarker, endMarker) {
  const start = SRC.indexOf(startMarker);
  assert.ok(start >= 0, `marker not found: ${startMarker}`);
  const end = SRC.indexOf(endMarker, start + startMarker.length);
  assert.ok(end > start, `end marker not found: ${endMarker} after ${startMarker}`);
  return SRC.slice(start, end);
}

let MOD = null;

test.before(async () => {
  try {
    MOD = await import(pathToFileURL(VIEW_PATH).href);
  } catch (_) {
    MOD = null; // vendor facade unavailable: pure checks fall back to source below
  }
});

test('pure helpers: formatClockSeconds and VitalValue abnormal handling', () => {
  let formatClockSeconds;
  let VitalValue;
  if (MOD && typeof MOD.formatClockSeconds === 'function') {
    formatClockSeconds = MOD.formatClockSeconds;
    VitalValue = MOD.VitalValue;
  } else {
    const m = SRC.match(/export function formatClockSeconds[\s\S]*?\n\}/);
    assert.ok(m, 'formatClockSeconds source found for fallback eval');
    formatClockSeconds = eval(`(${m[0].replace('export function', 'function')})`);
    VitalValue = null;
  }
  assert.equal(formatClockSeconds(0), '00:00');
  assert.equal(formatClockSeconds(65), '01:05');
  assert.equal(formatClockSeconds(3661), '1:01:01');
  assert.equal(formatClockSeconds(-5), '00:00');
  if (VitalValue) {
    const abnormal = VitalValue({ value: '120!' });
    assert.equal(abnormal.type, 'strong');
    assert.equal(abnormal.props.className, 'ccs-abn');
    assert.equal(abnormal.props.children, '120');
    const normal = VitalValue({ value: '80' });
    assert.notEqual(normal.props && normal.props.className, 'ccs-abn');
    assert.equal(normal.props.children, '80');
  }
});

test('footer end action is labelled "End Case Now", not "Exit Case"', () => {
  assert.match(SRC, /" End Case Now"/, 'footer button label renamed');
  assert.doesNotMatch(SRC, /" Exit Case"/, 'old footer label gone');
});

test('order sheet: pre-reveal report is "Pending", revealed shows clock + check', () => {
  const orderSlice = sliceBetween('chartTab === "order"', 'chartTab === "notes"');
  assert.match(orderSlice, /"Pending"/, 'pending report label present');
  assert.match(orderSlice, /✔/, 'revealed report check mark present');
  assert.match(orderSlice, /o\.text\s*\?\s*`[^`]*✔`\s*:\s*"Pending"/, 'pending only before reveal, clock+check after');
});

test('snapshot save persists finalRemainingSec in the final phase', () => {
  const saveSlice = sliceBetween('const saveSnapshotNow', 'const scheduleSave');
  assert.match(saveSlice, /finalRemainingSec/, 'finalRemainingSec saved');
  assert.match(saveSlice, /phase\s*===\s*"final"/, 'only for final phase');
  assert.match(saveSlice, /finalDeadline\s*\|\|\s*st\.realDeadline|finalDeadline[^;\n]*realDeadline/, 'deadline source falls back to realDeadline');
});

test('final-phase restore keeps remaining window, but expired/missing final time stays expired (no fresh window)', () => {
  const restoreSlice = sliceBetween('const fresh = engine.start(', 'stateRef.current = fresh;');
  assert.match(restoreSlice, /finalRemainingSec/, 'restore reads finalRemainingSec');
  assert.match(restoreSlice, /finalRemainingSec\s*>\s*0/, 'positive remaining branch');
  assert.match(restoreSlice, /finalDeadline\s*=\s*now\s*\+\s*finalRemainingSec\s*\*\s*1000/, 'restore sets deadline from remaining seconds when > 0');
  // expired/missing must NOT mint a new final window
  assert.doesNotMatch(restoreSlice, /engine\.ensureFinalDeadline\(fresh,\s*now\)/, 'must not mint a fresh final window via ensureFinalDeadline');
  assert.match(restoreSlice, /fresh\.finalDeadline\s*=\s*now\s*-\s*1/, 'expired/missing final phase gets an already-expired deadline');
  assert.match(restoreSlice, /realDeadline\s*=\s*now\s*\+\s*remainSec\s*\*\s*1000/, 'realDeadline handling kept');
});

test('"need" reevaluate prefers advanceAsNeeded, falls back, and toasts when the clock does not move', () => {
  const slice = sliceBetween('const applyReevaluate', 'const applyMove');
  assert.match(slice, /typeof\s+engine\.advanceAsNeeded\s*===\s*"function"/, 'advanceAsNeeded guarded');
  assert.match(slice, /engine\.advanceAsNeeded\(state\)/, 'advanceAsNeeded preferred');
  assert.match(slice, /Number\.isFinite\([^)]*\.end\)/, 'finite c.end fallback');
  assert.match(slice, /engine\.advanceToNextResult\(state\)/, 'advanceToNextResult fallback');
  assert.match(slice, /No further modeled results — use End Case when ready/, 'no-move toast text');
  assert.match(slice, /setReevalOpen\(false\)[\s\S]*?setResultModal/, 'parent dialog closes before result modal opens');
});

test('confirmEnd uses the new endNow(state, now) signature', () => {
  const slice = sliceBetween('const confirmEnd', 'const finishIntake');
  assert.match(slice, /engine\.endNow\(state,\s*Date\.now\(\)\)/, 'endNow called with Date.now()');
});

test('restartCurrentCase returns to intake', () => {
  const slice = sliceBetween('const restartCurrentCase', 'const requestEnd');
  assert.match(slice, /setIntakeDone\(false\)/, 'intake reset');
  assert.match(slice, /intakeActiveRef\.current\s*=\s*true/, 'intake active ref set');
  assert.match(slice, /setDxInput\(""\)/, 'dx reset kept');
  assert.match(slice, /setFlow\(null\)/, 'flow reset kept');
});

test('vitals tab shows intake block, current vitals, and a history trend', () => {
  const slice = sliceBetween('chartTab === "vitals"', 'chartTab === "tx"');
  assert.match(slice, /At intake/, 'intake section heading');
  assert.match(slice, /normalizeVitals\(caseObj\.v\)/, 'intake vitals from case object');
  assert.match(slice, /caseObj\.vx/, 'intake extra vitals shown');
  assert.match(slice, /vitalsHistory/, 'history guarded/read');
  assert.match(slice, /vitalsHistory\.length\s*>\s*1/, 'trend only with more than one entry');
  assert.match(slice, /Vitals trend/, 'trend heading');
  assert.match(slice, /engine\.clock\(st,\s*entry[^\n]*\.t\)|engine\.clock\(st,\s*entry\s*&&\s*entry\.t\)/, 'trend clock per entry');
  assert.match(slice, /extraV/, 'trend extra vitals column');
  assert.match(slice, /VitalValue/, 'VitalValue reused in trend');
  assert.match(slice, /ccs-abnormal-row/, 'abnormal styling reused');
});

test('exam back modal has an explicit Keep Working cancel', () => {
  const slice = sliceBetween('const backModal', 'const endModal');
  const keepWorking = slice.match(/Keep Working/g) || [];
  assert.ok(keepWorking.length >= 2, `Keep Working in both exam and practice footers (found ${keepWorking.length})`);
  assert.match(slice, /isExamRun[\s\S]*?Keep Working[\s\S]*?Restart Current Case/, 'exam footer: Keep Working alongside Restart');
  assert.match(slice, /setBackOpen\(false\)/, 'Keep Working closes the modal');
});

test('no dead exitPractice definition; requestBack stays the back path', () => {
  assert.doesNotMatch(SRC, /const\s+exitPractice\s*=/, 'exitPractice definition removed');
  assert.doesNotMatch(SRC, /\bexitPractice\b/, 'no exitPractice references remain');
  assert.match(SRC, /const requestBack[\s\S]*?setBackOpen\(true\)/, 'requestBack opens the back modal');
  assert.match(SRC, /onExitPractice/, 'onExitPractice prop wiring in the screen contract kept');
  assert.match(SRC, /const leavePracticeNow/, 'leavePracticeNow kept as the practice exit');
});

test('treatment record rows offer Cancel/Discontinue via the confirm dialog flow', () => {
  const slice = sliceBetween('chartTab === "tx"', 'const heading =');
  assert.match(slice, /canCancelOrStop\(engine,\s*st,\s*o\)/, 'row gated by canCancelOrStop');
  assert.match(slice, /setCancelTarget\(index\)/, 'reuses setCancelTarget(index)');
  assert.match(slice, /Discontinue/, 'discontinue label for revealed treatments');
  assert.match(slice, /"Cancel"/, 'cancel label for pending orders');
});

test('dialog mutual exclusion: closeOtherDialogs wired into the openers', () => {
  assert.match(SRC, /const closeOtherDialogs\s*=\s*keep\s*=>/, 'helper defined');
  const enterSlice = sliceBetween('const enterPanel', 'const applyPE');
  assert.match(enterSlice, /closeOtherDialogs\("pe"\)/, 'PE opener closes others');
  assert.match(enterSlice, /closeOtherDialogs\("reeval"\)/, 'reevaluate opener closes others');
  assert.match(enterSlice, /closeOtherDialogs\("loc"\)/, 'location opener closes others');
  const backSlice = sliceBetween('const requestBack', 'const leavePracticeNow');
  assert.match(backSlice, /closeOtherDialogs\("back"\)/, 'back opener closes others');
  const endSlice = sliceBetween('const requestEnd', 'const confirmEnd');
  assert.match(endSlice, /closeOtherDialogs\("end"\)/, 'end opener closes others');
  assert.match(SRC, /closeOtherDialogs\("orderInput"\)/, 'order-input opener closes others');
  assert.match(SRC, /closeOtherDialogs\("switch"\)/, 'switch-to-practice opener closes others');
});

test('header mode tag appends assisted marker when hints were used', () => {
  const headerSlice = sliceBetween('const header =', 'const nav =');
  assert.match(headerSlice, /ccs-mode-tag/, 'mode tag present');
  assert.match(headerSlice, /· assisted/, 'assisted suffix present');
  assert.match(headerSlice, /hints/, 'suffix gated on hints');
});

test('css: duplicate empty-inline merged, dead legacy classes gone, active workspace styles kept', () => {
  const plainEmptyInline = CSS.match(/(^|\n)\.ccs-empty-inline\{/g) || [];
  assert.equal(plainEmptyInline.length, 1, 'single plain .ccs-empty-inline definition');
  assert.equal((CSS.match(/\.ccs-empty-inline(?![\w-])/g) || []).length, 1, 'scoped duplicate also merged away');
  for (const dead of ['ccs-case-header', 'ccs-top-actions', 'ccs-order-compose', 'ccs-note-list', 'ccs-case-header-right', 'ccs-banner', 'ccs-order-row', 'ccs-resource-card']) {
    assert.doesNotMatch(CSS, new RegExp(`\\.${dead}(?![\\w-])`), `.${dead} removed`);
  }
  for (const live of ['ccs-ws-head', 'ccs-ws-body', 'ccs-action-bar', 'ccs-vitals-section', 'ccs-modal-sm', 'ccs-abn']) {
    assert.match(CSS, new RegExp(`\\.${live}(?![\\w-])`), `.${live} kept`);
  }
});
