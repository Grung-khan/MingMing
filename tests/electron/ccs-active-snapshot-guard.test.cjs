/**
 * B6: CCS case open overwrites active resume snapshot.
 *
 * WHY: CCS stores ONE active snapshot per bank (ccs_active_<scope>_<bankId>).
 * Before this fix, clicking any case card while another case (or an exam run)
 * was active mounted a new CaseWorkspace whose autosave wrote over that single
 * snapshot key, destroying the previous resume point with no warning. The fix
 * is an explicit confirm/discard guard at the case-open path (not a storage
 * partition): opening a DIFFERENT case while an active run exists must confirm;
 * cancel must not open/overwrite; opening the SAME case that is already active
 * must never prompt.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..', '..');
const SCREEN_PATH = path.join(ROOT, 'public', 'assets', 'ccs-screen.js');
const PROGRESS_PATH = path.join(ROOT, 'public', 'assets', 'ccs-progress.js');
const SCREEN = fs.readFileSync(SCREEN_PATH, 'utf8');
const PROGRESS = fs.readFileSync(PROGRESS_PATH, 'utf8');

function sliceBetween(src, start, end) {
  const s = src.indexOf(start);
  const e = src.indexOf(end, s + 1);
  assert.ok(s > -1 && e > s, `missing ${start} .. ${end}`);
  return src.slice(s, e);
}

// Extract the guard function body for a small behavioral probe. The guard is a
// plain decision (no React/DOM) so it can be executed with mocked inputs.
function loadGuardFactory() {
  const start = 'const confirmCaseOpenAllowed = React.useCallback((targetCaseId, { examManaged = false } = {}) => {';
  const end = '    }, [progress, activeResume, examRun]);';
  const sIdx = SCREEN.indexOf(start);
  const eIdx = SCREEN.indexOf(end, sIdx + 1);
  assert.ok(sIdx > -1 && eIdx > sIdx, 'guard block present');
  const block = SCREEN.slice(sIdx, eIdx + end.length);
  // Strip the React.useCallback wrapper to get a plain function.
  const fnSrc = block
    .replace('const confirmCaseOpenAllowed = React.useCallback(', 'const fn = (')
    .replace(/,\s*\[progress, activeResume, examRun\]\);\s*$/, '); return fn;');
  // eslint-disable-next-line no-new-func
  const build = new Function('progress', 'activeResume', 'examRun', 'window', fnSrc);
  return (env = {}) => build(env.progress, env.activeResume, env.examRun, env.window);
}

test('openCase checks the active-run guard before mounting/changing state (case-card path is covered)', () => {
  const openStart = SCREEN.indexOf('const openCase = React.useCallback(async (summary, resumeSnapshot = null, examRunContext = null) => {');
  const openEnd = SCREEN.indexOf('    }, [selectedBankId, duration, mode, onChromeHiddenChange, confirmCaseOpenAllowed, progress, activeResume]);', openStart);
  assert.ok(openStart > -1 && openEnd > openStart, 'openCase block present');
  const open = SCREEN.slice(openStart, openEnd);

  const guardIdx = open.indexOf('confirmCaseOpenAllowed(summary.id, { examManaged: isExamContext })');
  const startingIdx = open.indexOf('setStarting(true); setError("");');
  assert.ok(guardIdx > -1, 'openCase calls confirmCaseOpenAllowed');
  assert.ok(startingIdx > -1, 'openCase still sets starting state');
  assert.ok(guardIdx < startingIdx, 'guard runs before any state change / case mount');

  // Cancel must bail before opening work.
  assert.match(open, /if\s*\(!confirmCaseOpenAllowed\(summary\.id,\s*\{\s*examManaged:\s*isExamContext\s*\}\)\)\s*\{[\s\S]*?logger\.info\("CCS: case open blocked by active-run guard"[\s\S]*?return;\s*\}/, 'cancel returns early and does not proceed to load/open');

  // Case card click still routes through openCase (no direct bypass).
  assert.match(SCREEN, /onClick:\s*\(\)\s*=>\s*openCase\(c\)/, 'case card click opens via openCase');
});

test('guard: different active case => confirm asked; cancel blocks, confirm allows', () => {
  const makeGuard = loadGuardFactory();
  const active = { caseId: 'case-a', savedAt: 1 };

  // Cancel: no overwrite/open.
  let calls = 0;
  let messages = [];
  const denied = makeGuard({
    progress: { getActive: () => active },
    activeResume: active,
    examRun: null,
    window: { confirm: (msg) => { calls += 1; messages.push(msg); return false; } }
  })('case-b');
  assert.equal(denied, false);
  assert.equal(calls, 1, 'confirm shown exactly once');
  assert.match(messages[0], /already in progress/i);
  assert.match(messages[0], /replace your saved progress/i);

  // Confirm: proceed.
  calls = 0;
  const allowed = makeGuard({
    progress: { getActive: () => active },
    activeResume: active,
    examRun: null,
    window: { confirm: () => { calls += 1; return true; } }
  })('case-b');
  assert.equal(allowed, true);
  assert.equal(calls, 1);
});

test('guard: opening the SAME case that is active never prompts', () => {
  const makeGuard = loadGuardFactory();
  const active = { caseId: 'case-a', savedAt: 1 };
  let calls = 0;
  const allowed = makeGuard({
    progress: { getActive: () => active },
    activeResume: active,
    examRun: null,
    window: { confirm: () => { calls += 1; return false; } }
  })('case-a');
  assert.equal(allowed, true, 'same case is allowed');
  assert.equal(calls, 0, 'no confirm prompt for same active case');
});

test('guard: exam run in progress blocks a different case-card open (exam-managed transitions exempt)', () => {
  const makeGuard = loadGuardFactory();
  const examRun = { ids: ['c1', 'c2'], index: 0, attemptId: 'exam-1' };

  // Case card / non-exam transition: prompts.
  let calls = 0;
  let messages = [];
  const blocked = makeGuard({
    progress: { getActive: () => ({ caseId: 'c1' }) },
    activeResume: { caseId: 'c1' },
    examRun,
    window: { confirm: (msg) => { calls += 1; messages.push(msg); return false; } }
  })('c2', { examManaged: false });
  assert.equal(blocked, false);
  assert.equal(calls, 1);
  assert.match(messages[0], /exam run is in progress/i);

  // Exam-managed transition (start/resume/next exam case): no double prompt.
  calls = 0;
  const managed = makeGuard({
    progress: { getActive: () => ({ caseId: 'c1' }) },
    activeResume: { caseId: 'c1' },
    examRun,
    window: { confirm: () => { calls += 1; return false; } }
  })('c2', { examManaged: true });
  assert.equal(managed, true);
  assert.equal(calls, 0, 'exam-managed transition does not double-confirm');
});

test('guard: no confirm surface fails closed (no silent snapshot loss)', () => {
  const makeGuard = loadGuardFactory();
  const active = { caseId: 'case-a' };
  const allowed = makeGuard({
    progress: { getActive: () => active },
    activeResume: active,
    examRun: null,
    window: {}
  })('case-b');
  assert.equal(allowed, false);
});

test('startExamRun guards a single-case active snapshot before clearing it', () => {
  const start = sliceBetween(SCREEN, 'const startExamRun = React.useCallback(() => {', '    }, [progress, starting, examRunIds, examDuration, examRun, cases, openCase]);');
  assert.match(start, /progress\.getActive\(\)/, 'startExamRun reads active snapshot');
  assert.match(start, /A case is already in progress\. Starting an exam run will replace your saved progress\. Continue\?/, 'startExamRun confirms before destroying single-case snapshot');
  // Confirm happens before the destructive clear/save.
  const confirmIdx = start.indexOf('Starting an exam run will replace your saved progress');
  const clearIdx = start.indexOf('progress.clearActive();');
  assert.ok(confirmIdx > -1 && clearIdx > -1 && confirmIdx < clearIdx, 'confirm precedes clearActive');
});

test('ccs-progress documents the saveActive invariant (single-key-per-bank overwrite risk)', () => {
  const save = sliceBetween(PROGRESS, 'function saveActive(snapshot) {', 'function clearActive() {');
  assert.match(save, /Invariant \(B6\)/, 'invariant comment present');
  assert.match(save, /single per-bank key/, 'documents single-key risk');
  assert.match(save, /confirmCaseOpenAllowed\/openCase/, 'points at the UI guard');
  // Behavior unchanged: still only accepts object snapshots and writes to the same key.
  assert.match(save, /if \(!snapshot \|\| typeof snapshot !== "object"\) return false;/);
  assert.match(save, /return writeJson\(keys\.active, snapshot\);/);
});
