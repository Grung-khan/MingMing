const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const A = (...p) => path.join(process.cwd(), 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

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
