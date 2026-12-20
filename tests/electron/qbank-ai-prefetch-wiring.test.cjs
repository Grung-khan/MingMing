// qbank-ai-prefetch-wiring.test.cjs -- source anchors for the AI explanation
// prefetch lifecycle.
//
// qbank.js imports the real vendor facade at load time, so useAiExplanation
// cannot be instantiated in Node. These tests pin the cancellation rules: an
// aborted prefetch settles the card back to idle, but only when it still owns
// the card -- a run superseded by a newer one must stay silent.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

function explanationHook() {
    const start = QBNK.indexOf('function useAiExplanation(');
    assert.ok(start >= 0, 'useAiExplanation is present');
    const end = QBNK.indexOf('const aiWalkthroughHighlightClass', start);
    assert.ok(end > start, 'the hook ends before the walkthrough section');
    return QBNK.slice(start, end);
}

const stripComments = text => text.replace(/\/\/[^\n]*/g, '');

function abortSettlePattern(condition) {
    return new RegExp(
        `if \\(${condition}\\) \\{\\s*abortRef\\.current === controller && \\(abortRef\\.current = null, setState\\(aiExplanationIdleState\\(\\)\\)\\);\\s*return;\\s*\\}`
    );
}

test('the idle state is what a cancelled prefetch settles to', () => {
    assert.match(
        QBNK,
        /function aiExplanationIdleState\(\) \{\s*return \{\s*status: "idle"/,
        'idle clears the loading status'
    );
});

test('a prefetch aborted after the model call resets the card to idle', () => {
    const hook = stripComments(explanationHook());
    const from = hook.indexOf('const result = await geminiClient.generateChatResponseDetailed(');
    assert.ok(from >= 0, 'the model call is present');
    const to = hook.indexOf('const citations =', from);
    assert.ok(to > from, 'the abort check sits before the ready state is built');
    const branch = hook.slice(from, to);

    assert.match(branch, abortSettlePattern('controller\\.signal\\.aborted'), 'the abort branch settles the card');
    assert.doesNotMatch(branch, /if \(controller\.signal\.aborted\) return;/, 'it no longer returns silently');
});

test('a prefetch aborted by an abort-like error resets the card to idle', () => {
    const hook = stripComments(explanationHook());
    const from = hook.indexOf('} catch (error) {');
    assert.ok(from >= 0, 'the catch block is present');
    const to = hook.indexOf('} finally {', from);
    assert.ok(to > from);
    const branch = hook.slice(from, to);

    assert.match(
        branch,
        abortSettlePattern('controller\\.signal\\.aborted \\|\\| isAbortLikeError\\(error\\)'),
        'the catch path settles the card too'
    );
    assert.doesNotMatch(
        branch,
        /if \(controller\.signal\.aborted \|\| isAbortLikeError\(error\)\) return;/,
        'it no longer returns silently'
    );
});

test('a superseded run can never reset the newer card', () => {
    const hook = stripComments(explanationHook());
    const settles = hook.match(/abortRef\.current === controller && \(abortRef\.current = null, setState\(aiExplanationIdleState\(\)\)\)/g) || [];
    assert.equal(settles.length, 2, 'both abort paths are guarded by the current controller');

    // The finally block only detaches the controller: it never writes state,
    // so it cannot clear a newer request either.
    const from = hook.indexOf('} finally {');
    const to = hook.indexOf('}, []);', from);
    assert.ok(to > from);
    const finallyBlock = hook.slice(from, to);
    assert.doesNotMatch(finallyBlock, /setState\(/);
    assert.match(finallyBlock, /abortRef\.current === controller && \(abortRef\.current = null\)/);
});

// ---- diagnostics visibility --------------------------------------------

test('the key AI markers log at info level', () => {
    const markers = [
        'AI explanation prefetch skipped',
        'AI explanation prefetch"',
        'AI explanation cache hit',
        'AI explanation ready',
        'AI explanation failed',
        'AI library tool session created',
        'AI library tool session failed',
        'AI library tool session dropped',
        'AI explanation tools',
        'AI explanation seeded',
        'AI references'
    ];
    for (const marker of markers) {
        assert.ok(QBNK.includes(`at.info("${marker}`), `${marker} is visible by default`);
    }
    assert.doesNotMatch(QBNK, /at\.debug\("AI /, 'no key AI marker is left at debug level');
});
