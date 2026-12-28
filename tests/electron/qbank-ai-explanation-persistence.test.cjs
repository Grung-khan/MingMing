// qbank-ai-explanation-persistence.test.cjs -- source anchors for the AI
// explanation persistence lifecycle.
//
// qbank.js imports the real vendor facade at load time, so useAiExplanation
// cannot be instantiated in Node. These tests pin the observable contract:
// the setting is re-read while mounted, a failed read stays retryable, a RAM
// hit backfills the disk copy, and both outcomes reach AI diagnostics.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

function sliceBetween(src, start, end) {
    const from = src.indexOf(start);
    assert.ok(from >= 0, `missing anchor: ${start}`);
    const to = src.indexOf(end, from + start.length);
    assert.ok(to > from, `missing end anchor: ${end}`);
    return src.slice(from, to);
}

const explanationHook = () => sliceBetween(QBNK, 'function useAiExplanation(', 'const aiWalkthroughHighlightClass');
const aiTabUi = () => sliceBetween(QBNK, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');

test('persistence is re-read while the session stays mounted', () => {
    const hook = explanationHook();

    assert.match(hook, /const \[persistenceEnabled, setPersistenceEnabled\] = i\.useState/);
    assert.match(hook, /const sync = \(\) => setPersistenceEnabled\(geminiClient\.getSettings\(\)\.persistExplanations === !0\);/);
    assert.match(hook, /const unsubscribe = subscribeAiSettingsPoll\(sync\);/, 're-reads via the shared AI-settings poller');
    assert.match(hook, /globalThis\.addEventListener\?\.\("focus", sync\)/);
    assert.match(hook, /globalThis\.removeEventListener\?\.\("focus", sync\)/);
    // The load itself re-reads the setting instead of trusting a stale tick.
    assert.match(hook, /const persistNow = geminiClient\.getSettings\(\)\.persistExplanations === !0;/);
    // Turning it on loads the bank without a remount.
    assert.match(hook, /\}, \[ dbId, persistenceEnabled, context\?\.questionId \]\);/);
});

test('a failed read is retried instead of being remembered as loaded', () => {
    const hook = explanationHook();

    assert.match(hook, /if \(loadedDbIdRef\.current === dbId\) return void setCacheReady\(!0\);/);
    assert.match(hook, /const status = outcome\.reason \? "failed" : !1 === outcome\.supported \? "unsupported" : "loaded";/);
    assert.match(hook, /if \("loaded" === status\) loadedDbIdRef\.current = dbId;/, 'only a successful read is remembered');
    assert.match(hook, /at\.warn\("AI explanation cache read failed"/);
    assert.match(hook, /setCacheReady\(!0\)/);
});

test('a RAM hit backfills the disk copy and a failure stays retryable', () => {
    const hook = explanationHook();

    assert.match(hook, /backfilledRef\.current\.get\(key\) !== "written"/);
    assert.match(hook, /persistExplanation\(dbIdRef\.current, key, cached\)\.then\(outcome => \{/);
    assert.match(hook, /backfilledRef\.current\.set\(key, outcome\.written \? "written" : "failed"\)/);
    assert.match(hook, /status: outcome\.written \? "written" : "failed"/);
    assert.match(hook, /reason: outcome\.reason \|\| null/);
    assert.doesNotMatch(hook, /\.catch\(\(\) => \{\}\)/, 'a failed append is never swallowed');
});

test('the active bank is pinned so another bank cannot evict it', () => {
    const hook = explanationHook();

    assert.match(hook, /pinBankCache\(dbId\)/);
    assert.match(hook, /return \(\) => pinBankCache\(null\);/);
    assert.match(hook, /bankKey: dbIdRef\.current \|\| ""/, 'the db id is the bank segment');
});

test('cache outcomes stay in the hook and out of the AI tab diagnostics', () => {
    const ui = aiTabUi();
    assert.ok(!ui.includes('[ "Cache read"'), 'cache read is not a diagnostics row');
    assert.ok(!ui.includes('[ "Cache write"'), 'cache write is not a diagnostics row');
    assert.match(ui, /s\.jsx\(AiDiagnostics, \{/, 'the shared panel is mounted in the actions bar');

    // The panel carries state and counts only: the shared builder receives
    // no explanation text, key or question content.
    const diagnostics = sliceBetween(QBNK, 'const buildQbankDiagnostics =', 'function AiTabContent(');
    for (const banned of ['apiKey', 'questionText', 'articleText', 'text:']) {
        assert.ok(!diagnostics.includes(banned), `diagnostics never carry ${banned}`);
    }
});

test('the hook exposes the cache outcomes it reports', () => {
    const hook = explanationHook();
    assert.match(hook, /cacheRead: cacheRead/);
    assert.match(hook, /cacheWrite: cacheWrite/);
});
