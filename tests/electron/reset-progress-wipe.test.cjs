const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const A = (...p) => path.join(process.cwd(), 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');
const load = file => import(pathToFileURL(A(file)).href);

const ui = read(A('ui-components.js'));
const repo = read(A('user-data-repository.js'));
const session = read(A('qbankSessionService.js'));

// ROADMAP — Reset Progress. The reset used to wipe the SQLite-backed user
// data through the repository's queued outbox flush (a microtask
// ud_delete_many) and then alert()+location.reload() with no await in
// between — the flush routinely lost the race to the navigation, every
// progress row survived, and the user saw only theme/settings change.
// The wipe must now be an AWAITED, VERIFIED Rust transaction.

test('reset flow awaits the verified group wipe and no longer queues it', () => {
    assert.match(ui, /await UdRepo\.clearGroupsForReset\(\[/,
        'the reset callback must await clearGroupsForReset');
    assert.doesNotMatch(ui, /[^.]UdRepo\.clearGroups\(\[/,
        'ui-components must not use the queue-and-forget clearGroups');
    assert.match(ui, /await e\.clearAllLocalData\(\)/,
        'the qbank reset step must be awaited (it clears groups too)');
});

test('clearGroupsForReset wipes in Rust and verifies emptiness', () => {
    assert.match(repo, /async clearGroupsForReset\(/,
        'repository must expose the awaited wipe');
    assert.match(repo, /invoke\("ud_clear_groups"/,
        'wipe must run through the ud_clear_groups command');
    assert.match(repo, /const epoch = resetEpoch/,
        'flushGroup must capture the epoch so in-flight flushes abort');
    assert.match(repo, /epoch !== resetEpoch/,
        'in-flight flushes must abort after the epoch bump');
    assert.match(repo, /Reset wipe verification failed/,
        'the wipe must verify ud_get_all comes back empty');
});

test('session service sync clearGroups is gone', () => {
    assert.doesNotMatch(session, /UdRepo\.clearGroups\(\[/,
        'qbankSessionService must use the awaited wipe');
});

// Reset Progress must wipe qbank DATA only. The old loop matched every key
// containing "qbank" or "question_bank", so it also deleted the preferences
// that remember the appearance map, library map, quiz settings, filter
// presets and session max questions.
test('session reset wipes data families through shouldWipeQbankKey', () => {
    assert.match(session, /wipeQbankDataKeys\(localStorage\)/,
        'the reset must wipe through the data-family helper');
    assert.doesNotMatch(session, /includes\("qbank"\)/,
        'no broad qbank name match in the reset');
    assert.doesNotMatch(session, /includes\("question_bank"\)/,
        'no broad question_bank name match in the reset');
    assert.match(session, /await UdRepo\.clearGroupsForReset\(\[ "progress", "answers", "sessions" \]\)/,
        'the awaited group wipe stays');
});

test('reset keeps every qbank preference and removes every data family', async () => {
    const { wipeQbankDataKeys } = await load('qbank-session-core.js');
    const { LS_KEYS } = await load('constants.js');

    const dataFamilies = [
        'qbank_session_cache',
        'qbank_answers_cache',
        'qbank_active_sessions',
        'qbank_progress_cache',
        'qbank_stats_cache',
        'qbank_pending_answers',
        'qbank_pending_progress',
        'qbank_session_qorder',
        'qbank_session_time',
        'qbank_progress',
        'qbank_scoped_migration_done',
        'qbank_session_epc_impact_cache',
        'qbank_subject_stats',
        'qbank_quiz_sid',
    ];
    const preferences = [
        LS_KEYS.QBANK_APPEARANCE_MAP,
        LS_KEYS.QBANK_LIBRARY_MAP,
        LS_KEYS.QBANK_QUIZ_SETTINGS,
        LS_KEYS.FILTER_PRESETS,
        LS_KEYS.QBANK_SESSION_MAX_QUESTIONS,
    ];

    // Seed each family unscoped and scoped (the real key shapes), plus every
    // preference. The storage is a localStorage-like object.
    const storage = {
        removeItem(key) { delete this[key]; },
    };
    const dataKeys = [];
    for (const family of dataFamilies) {
        for (const key of [ family, `${family}_anonymous_uworld-step2-2025`, `${family}_anonymous_uworld-step2-2025_extra` ]) {
            storage[key] = 'data';
            dataKeys.push(key);
        }
    }
    for (const key of preferences) storage[key] = 'preference';
    assert.equal(preferences.every(key => key in storage), true, 'seed has every preference');

    const removed = wipeQbankDataKeys(storage);

    assert.equal(removed, dataKeys.length, 'every data key is counted once');
    for (const key of dataKeys) assert.equal(key in storage, false, `wiped: ${key}`);
    for (const key of preferences) {
        assert.equal(storage[key], 'preference', `kept: ${key}`);
    }
    assert.equal(typeof storage.removeItem, 'function', 'unrelated storage members survive');
});
