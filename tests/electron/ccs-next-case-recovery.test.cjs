/**
 * B7: CCS exam silently drops remaining cases on missing id.
 *
 * WHY: when an exam run advanced past a completed case, the next-case scan
 * skipped missing ids silently and, if no remaining id was present in the
 * loaded case list, marked the whole run complete (index = ids.length) and
 * returned to the menu with no user-visible error. A stale/partial case list
 * therefore destroyed an in-progress exam. The fix surfaces the miss (toast +
 * log), records the missing id(s) as skipped on the run, advances to the next
 * valid case when one exists, and only ends the run when there is genuinely no
 * valid case left (with the error already surfaced) — never silently.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const SCREEN_PATH = path.join(ROOT, 'public', 'assets', 'ccs-screen.js');
const SCREEN = fs.readFileSync(SCREEN_PATH, 'utf8');

function sliceBetween(src, start, end) {
  const s = src.indexOf(start);
  const e = src.indexOf(end, s + 1);
  assert.ok(s > -1 && e > s, `missing ${start} .. ${end}`);
  return src.slice(s, e);
}

// Extract the B7 scan/advance block as a runnable function with injected deps.
// The block is plain control flow (no JSX/DOM) so it can be probed behaviorally.
function loadScanAdvance() {
  const start = '            // B7: scan ahead for the next case that is actually present. Missing ids';
  const end = '            // No valid next case: either the exam is genuinely finished (no missing ids)';
  const tailEnd = "            refreshResume();";
  const sIdx = SCREEN.indexOf(start);
  const eIdx = SCREEN.indexOf(end, sIdx + 1);
  const tIdx = SCREEN.indexOf(tailEnd, eIdx + 1);
  assert.ok(sIdx > -1 && eIdx > sIdx && tIdx > eIdx, 'B7 scan block present');
  // Include the tail (end-run path) including refreshResume() so the probe can
  // observe the full end-run side effects.
  const block = SCREEN.slice(sIdx, tIdx + tailEnd.length);

  return function runProbe({ run, cases, selectedBankId = 'bank-1', progressOk = true }) {
    const calls = { saveExam: [], setExamRun: [], setDebrief: [], setSelected: [], openCase: [], toasts: [], warns: [], onChromeHiddenChange: [], refreshResume: 0 };
    const progress = {
      saveExam: (r) => { calls.saveExam.push(JSON.parse(JSON.stringify(r))); if (!progressOk) throw new Error('save failed'); }
    };
    const openCase = (summary, snap, r) => { calls.openCase.push({ summary: summary && { id: summary.id }, snap, run: JSON.parse(JSON.stringify(r)) }); };
    const setExamRun = (r) => calls.setExamRun.push(JSON.parse(JSON.stringify(r)));
    const setDebrief = (v) => calls.setDebrief.push(v);
    const setSelected = (v) => calls.setSelected.push(v);
    const onChromeHiddenChange = (v) => calls.onChromeHiddenChange.push(v);
    const refreshResume = () => { calls.refreshResume += 1; };
    const logger = { warn: (...a) => calls.warns.push(a), info: () => {}, error: () => {} };
    const LOG = 'CCS';
    const toastApi = { error: (msg) => calls.toasts.push(String(msg)) };

    // Rewrite the two early returns so the probe can observe which path was taken.
    const runnable = block
      .replace(
        /openCase\(nextSummary, null, run\);\n\s*return;/,
        "openCase(nextSummary, null, run);\n                    return { run, ended: false };"
      )
      .replace(
        /refreshResume\(\);\n\s*$/,
        "refreshResume();\n            return { run, ended: true };"
      );

    // eslint-disable-next-line no-new-func
    const fn = new Function(
      'run', 'cases', 'progress', 'selectedBankId', 'openCase', 'setExamRun', 'setDebrief', 'setSelected', 'onChromeHiddenChange', 'refreshResume', 'logger', 'LOG', 'toastApi',
      runnable
    );
    const result = fn(run, cases, progress, selectedBankId, openCase, setExamRun, setDebrief, setSelected, onChromeHiddenChange, refreshResume, logger, LOG, toastApi);
    return { ...(result || { run, ended: undefined }), calls };
  };
}

test('missing next case id does NOT complete the run when a later valid case exists (skips + advances)', () => {
  const scan = loadScanAdvance();
  const run = { ids: ['c1', 'c-missing', 'c3'], index: 0, results: {} };
  const cases = [{ id: 'c1' }, { id: 'c3' }];
  const { run: out, calls } = scan({ run, cases });

  // Advanced to the valid next case, not to the end.
  assert.equal(out.index, 2, 'run index advanced to the next valid case');
  assert.notEqual(out.index, out.ids.length, 'run was NOT marked complete');
  assert.deepEqual(out.skippedCaseIds, ['c-missing'], 'missing id recorded as skipped');
  assert.equal(calls.openCase.length, 1, 'opened the next valid case');
  assert.equal(calls.openCase[0].summary.id, 'c3');
  assert.equal(calls.refreshResume, 0, 'did not take the end-run path');
  assert.equal(calls.setSelected.length, 0, 'did not clear selection (run continues)');
});

test('missing next case surfaces the failure (toast + log) and does not silently skip', () => {
  const scan = loadScanAdvance();
  const run = { ids: ['c1', 'c-missing', 'c3'], index: 0, results: {} };
  const cases = [{ id: 'c1' }, { id: 'c3' }];
  const { calls } = scan({ run, cases });

  assert.ok(calls.toasts.length >= 1, 'user-visible toast surfaced');
  assert.match(calls.toasts[0], /missing/i);
  assert.match(calls.toasts[0], /skipped/i);
  assert.ok(calls.warns.length >= 1, 'logger.warn surfaced');
  assert.match(String(calls.warns[0][0]), /skipped missing case/);
});

test('all remaining ids missing ends the run but with the error surfaced (not silently)', () => {
  const scan = loadScanAdvance();
  const run = { ids: ['c1', 'c-missing-1', 'c-missing-2'], index: 0, results: {} };
  const cases = [{ id: 'c1' }]; // none of the remaining exist
  const { run: out, calls } = scan({ run, cases });

  assert.equal(out.index, out.ids.length, 'run ended (no valid case left)');
  assert.deepEqual(out.skippedCaseIds, ['c-missing-1', 'c-missing-2'], 'all missing ids recorded');
  assert.ok(calls.toasts.length >= 1, 'error surfaced, not silent');
  assert.match(calls.toasts[0], /missing/i);
  assert.equal(calls.openCase.length, 0, 'no case opened');
  assert.equal(calls.refreshResume, 1, 'end-run cleanup ran');
  assert.deepEqual(calls.setSelected, [null], 'selection cleared on end-run');
});

test('normal successful scan is unchanged (no toast, advances to next valid case)', () => {
  const scan = loadScanAdvance();
  const run = { ids: ['c1', 'c2', 'c3'], index: 0, results: {} };
  const cases = [{ id: 'c1' }, { id: 'c2' }, { id: 'c3' }];
  const { run: out, calls } = scan({ run, cases });

  assert.equal(out.index, 1, 'advanced to immediate next case');
  assert.equal(out.skippedCaseIds, undefined, 'no skippedCaseIds added on clean scan');
  assert.equal(calls.toasts.length, 0, 'no toast on normal advance');
  assert.equal(calls.warns.length, 0, 'no warning on normal advance');
  assert.equal(calls.openCase.length, 1);
  assert.equal(calls.openCase[0].summary.id, 'c2');
  assert.equal(calls.refreshResume, 0);
});

test('source anchors: scan surfaces + records skips + does not silently complete on missing id', () => {
  const block = sliceBetween(
    SCREEN,
    '            // B7: scan ahead for the next case that is actually present. Missing ids',
    '            // No valid next case: either the exam is genuinely finished (no missing ids)'
  );
  assert.match(block, /const missingIds = \[\]/, 'collects missing ids');
  assert.match(block, /missingIds\.push\(String\(run\.ids\[i\]\)\)/, 'records missing id');
  assert.match(block, /toastApi\.error\(msg\)/, 'surfaces failure to user');
  assert.match(block, /logger\.warn\("CCS: exam run skipped missing case\(s\)"/, 'logs failure');
  assert.match(block, /run\.skippedCaseIds = \[/, 'persists skipped ids on run (resumable/explainable)');
  assert.match(block, /if \(nextIndex >= 0\) \{[\s\S]*openCase\(nextSummary, null, run\);[\s\S]*return;/, 'advances to next valid case when one exists');
});

test('source anchors: sanitize effect also surfaces missing current case (not silent)', () => {
  const block = sliceBetween(
    SCREEN,
    '    // Sanitize a stored exam run against the loaded case list: if the run\'s',
    '    }, [progress, examRun, cases, loadingCases, selectedBankId]);'
  );
  assert.match(block, /toastApi\.error\(`Case "\$\{String\(missingId\)\}" is missing from this resource and was skipped\.`\)/, 'toast surfaced on sanitize');
  assert.match(block, /skippedCaseIds: \[/, 'sanitize records skipped id');
  assert.match(block, /logger\.warn\("CCS: exam run index pointed at a missing case; advancing"/, 'sanitize still logs');
});
