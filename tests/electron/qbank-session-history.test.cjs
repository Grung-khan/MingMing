// qbank-session-history.test.cjs — the Sessions tab lists localStorage history.
//
// The header carried a "Sync sessions" button that called
// `getAllSessions(…, true)`. The third argument was the Supabase-era force
// flag: it used to pull sessions and their answers from the cloud. Supabase is
// gone, the argument was never read, and the button only re-read localStorage
// behind a spinner. It is deleted; a new test still keeps the real reload (the
// `refreshKey` bump after a test is created) and the delete-all control.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = process.cwd();
const read = f => fs.readFileSync(f, 'utf8');
const qbank = read(path.join(ROOT, 'public', 'assets', 'qbank.js'));
const service = read(path.join(ROOT, 'public', 'assets', 'qbankSessionService.js'));

test('the dead Sync sessions button is gone', () => {
  assert.doesNotMatch(qbank, /title: "Sync sessions"/, 'the Supabase-era sync button must not come back');
  assert.doesNotMatch(qbank, /sync error:/, 'its error branch went with it');
});

test('getAllSessions has no unused force flag', () => {
  assert.match(service, /async getAllSessions\(e, t\) \{/, 'the third parameter was never read');
  assert.doesNotMatch(qbank, /getAllSessions\(e, t, /, 'callers must not pass a force flag');
});

test('the session list still loads and still reloads after a test is created', () => {
  // One read lives in `P`, reached by the mount effect and the refreshKey effect.
  const calls = qbank.match(/It\.getAllSessions\(platform, questionBank\)/g) || [];
  assert.equal(calls.length, 1, 'the read happens through the single reload callback');
  assert.match(qbank, /i\.useEffect\(\(\) => \{\s*loadSessions\(\);\s*\}, \[ loadSessions \]\)/, 'the list loads on mount');
  assert.match(qbank, /refreshKey && refreshKey > 0 && loadSessions\(!0\)/, 'a new test must refresh the list silently');
  assert.match(qbank, /const loadSessions = i\.useCallback\(async \(silent = !1\) => \{/, 'the reload keeps its silent mode');
});

test('deleting all sessions is still offered', () => {
  assert.match(qbank, /title: "Delete all sessions"/);
  assert.match(qbank, /It\.deleteAllSessions\(platform, questionBank\)/);
});
