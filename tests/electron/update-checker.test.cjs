const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

const checker = read(path.join('public', 'assets', 'update-checker.js'));
const constants = read(path.join('public', 'assets', 'constants.js'));
const legacyCss = read(path.join('public', 'assets', 'mm-ui-legacy.css'));

test('update checker stores its keys in the shared LS_KEYS table', () => {
  assert.match(checker, /import \{ LS_KEYS \} from "\.\/constants\.js";/,
    'the classic-script key literals must come from the shared module');
  assert.match(constants, /UPDATE_AUTO_CHECK: "mm_update_auto_check"/);
  assert.match(constants, /UPDATE_LAST_PROMPT_DATE: "mm_update_last_prompt_date"/);
  assert.doesNotMatch(checker, /const LAST_PROMPT_DATE_KEY|const AUTO_CHECK_KEY/,
    'no second copy of the key names may live in update-checker.js');
});

test('update checker checks on every launch, not once per 24 hours', () => {
  assert.doesNotMatch(checker, /mm_update_last_check|LAST_CHECK_KEY/,
    'the 24h fetch cooldown must stay removed: every launch checks');
  assert.match(checker, /LS_KEYS\.UPDATE_LAST_PROMPT_DATE/,
    'the Ask later deferral key must be read from LS_KEYS');

  const guard = checker.indexOf('if (!manual && deferredToday()) return;');
  const fetchAt = checker.indexOf('const latest = await fetchLatest();');
  assert.notEqual(guard, -1, 'auto checks must stop only when deferred today');
  assert.notEqual(fetchAt, -1, 'checkForUpdates must still fetch the latest release');
  assert.ok(guard < fetchAt, 'the Ask-later guard must run before the network request');
});

test('Ask later records today so relaunches skip the check until tomorrow', () => {
  assert.match(
    checker,
    /function markDeferredToday\(\)\s*\{\s*try\s*\{\s*localStorage\.setItem\(LS_KEYS\.UPDATE_LAST_PROMPT_DATE, todayKey\(\)\)/,
    'Ask later must persist today\'s date key'
  );
  assert.match(
    checker,
    /function deferredToday\(\)\s*\{[\s\S]*?localStorage\.getItem\(LS_KEYS\.UPDATE_LAST_PROMPT_DATE\) === todayKey\(\)/,
    'the guard must compare the stored date with today'
  );
  const laterHandler = checker.slice(checker.indexOf('mm-update-later'));
  assert.match(laterHandler, /markDeferredToday\(\);/,
    'the Ask later button must call markDeferredToday');
});

test('update modal is class-based and cannot be made transparent by the theme safety net', () => {
  assert.ok(checker.includes('className = "mm-update-overlay"'));
  assert.ok(checker.includes('className = "mm-update-card"'));
  assert.doesNotMatch(checker, /background\s*:\s*var\(--bg-primary/,
    'inline --bg-primary backgrounds are rewritten to transparent by mm-ui-legacy.css');

  assert.match(legacyCss, /\.mm-update-overlay\s*\{[^}]*background:\s*var\(--bg-primary\)/,
    'the overlay must paint a solid app surface');
  assert.match(legacyCss, /\.mm-update-card\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--accent-primary\) 4%, var\(--bg-primary\)\)/,
    'the card surface must be opaque in every theme');
  assert.match(legacyCss, /\.mm-update-overlay\s*\{[^}]*z-index:\s*1000000/,
    'the update prompt must sit above app dialogs');
});
