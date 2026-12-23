// qbank-usmle-simulation.test.cjs -- wiring anchors for the USMLE simulation.
//
// The behaviour lives inside UWorldSessionScreen, which cannot mount in Node.
// These assertions pin the structural decisions: one 20-per-block plan from
// the shared helpers, 90 s per question, a signed block->break transfer, no
// Submit in the USMLE flow, block-end-only locking, block review and the
// persisted exam shape.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(path.join(process.cwd(), "public", "assets", "qbank.js"), "utf8");

function region(startText, endText) {
    const start = SOURCE.indexOf(startText);
    assert.ok(start >= 0, `missing region start: ${startText}`);
    const end = SOURCE.indexOf(endText, start);
    assert.ok(end > start, `missing region end after ${startText}: ${endText}`);
    return SOURCE.slice(start, end);
}

test("the exam plan comes from question-sets helpers, not a local formula", () => {
    // Imported from question-sets.js (the one home of the block math).
    assert.match(SOURCE, /buildExamBlockSizes, examBlockSeconds, examBlockRanges \} from "\.\/question-sets\.js"/);
    // Block count is the ACTUAL range count, never the nominal config count.
    assert.match(SOURCE, /totalBlocks = usmleConfig \? examRanges\.length : 0/);
    // A new exam slices with the set-aware plan.
    assert.match(SOURCE, /examBlockRanges\(e, usmleConfig\.questionsPerBlock, qbankSetKey\)/);
    // The setup screen's block count uses the same nominal sizes.
    assert.match(SOURCE, /blocks: buildExamBlockSizes\(i0, e0\.questionsPerBlock\)\.length/);
});

test("time is 90 s per question and the break pool is 60 minutes", () => {
    assert.match(SOURCE, /const USMLE_BREAK_SECONDS = 60 \* 60;/);
    assert.equal((SOURCE.match(/totalBreakMinutes: 60/g) || []).length, 2, "both Step 1 and Step 2 CK");
    // Per-block budget is computed from the ACTUAL block size.
    assert.match(SOURCE, /examBlockSeconds\(range\.size\)/);
    assert.match(SOURCE, /examBlockSeconds\(first\.size\)/);
    // The setup card describes the pace, not a fixed 30-minute block.
    assert.match(SOURCE, /children: "90s"/);
});

test("block time transfers SIGNED into the break pool, floored at 0", () => {
    assert.match(SOURCE, /const nextBreak = examBreakAfterBlock\(breakTimeRemaining, blockTimeRemaining\)/);
    assert.equal(SOURCE.includes("breakTimeRemaining + Math.max(0, blockTimeRemaining)"), false, "overtime must not be discarded");
    assert.equal(SOURCE.includes("blockTimeRemaining: Math.max(0, blockTimeRemaining)"), false, "the saved timer keeps overtime");
});

test("the USMLE block timer cannot be paused", () => {
    assert.match(SOURCE, /onPause: isReviewMode \|\| usmleConfig \? void 0/);
    assert.match(SOURCE, /The USMLE block clock cannot be paused/);
    assert.match(SOURCE, /if \(usmleConfig\) break;\n                e\.preventDefault\(\), setIsTimerPaused/);
});

test("USMLE selection is immediate and toggleable, with no Submit and no auto-advance", () => {
    // The choice control receives the instant-selection mode only during a block.
    assert.match(SOURCE, /instantSelection: !!usmleConfig && !isReviewMode/);
    assert.match(SOURCE, /instantSelection: instantSelection = !1/);
    // Same option again clears it.
    assert.match(SOURCE, /if \(next\[currentQuestionIndex\] === key\) delete next\[currentQuestionIndex\]/);
    // The Submit button is not rendered in instant mode.
    assert.match(SOURCE, /instantSelection \? null : s\.jsx\("div"/);
    // The old submit path is inert for USMLE (it used to record + auto-advance).
    assert.match(SOURCE, /const handleSubmitAnswer = \(\) => \{\n        \/\/ USMLE records each block once, at block end - never per question\.\n        if \(usmleConfig\) return;/);
    // Enter does not submit in USMLE.
    assert.match(SOURCE, /USMLE has no Submit: the selection is already recorded/);
});

test("a block is recorded and locked exactly once, at block end", () => {
    const block = region("finishExamBlock = async () => {", "openBlockReview = blockIndex =>");
    // Every question is written: selected or omitted.
    assert.match(block, /const selected = selectedAnswerByIndex\[index\], omitted = !selected/);
    assert.match(block, /ut\.recordAnswer\(progressKey, question\.question_id, selected \|\| ""/);
    assert.match(block, /It\.recordAnswer\(activeSessionId, question\.question_id, selected \|\| ""/);
    // A legacy resumed row is not recorded twice.
    assert.match(block, /if \(answeredByIndex\[index\]\) return;/);
    // The block is final: its selections are kept for review.
    assert.match(block, /nextBlockSelections\[currentBlock\] = finalSelections/);
    // One block end can never run twice.
    assert.match(block, /examBlockFinishingRef\.current/);
    // The old USMLE submit-path block is gone from the End Block modal.
    const modal = region("onConfirm: async () => {\n                setIsEndBlockModalOpen(!1);\n                if (usmleConfig)", "onCancel: () => setIsEndBlockModalOpen(!1)");
    assert.equal(modal.includes("usmleResultsRef.current.push"), false);
});

test("the break screen keeps the counter, the clock, Resume and Home only", () => {
    const screen = region('if (usmleConfig && "break" === examPhase) {', "if (!currentQuestion)");
    assert.equal(screen.includes('children: "Correct"'), false);
    assert.equal(screen.includes('children: "Incorrect"'), false);
    assert.equal(screen.includes('children: "Omitted"'), false);
    assert.equal(screen.includes("blockAnswers[blockAnswers.length - 1]"), false);
    assert.match(screen, /children: \[ "Block ", e, " of ", totalBlocks, " completed" \]/);
    assert.match(screen, /children: "Break Time Remaining"/);
    assert.match(screen, /onClick: resumeNextBlock/);
    assert.match(screen, /children: "Home"/);
});

test("per-block review is navigable and read-only", () => {
    assert.match(SOURCE, /openBlockReview = blockIndex => \{/);
    // Locked: every reviewed question is treated as submitted.
    assert.match(SOURCE, /answered\[localIndex\] = !0/);
    // Selections are restored from the block's stored map.
    assert.match(SOURCE, /examSelectionsToIndex\(slice, blockSelections\[index\]\)/);
    assert.match(SOURCE, /setReviewBlockIndex\(index\), setIsReviewMode\(!0\), setShowResults\(!1\)/);
    // Prev/next + picker.
    assert.match(SOURCE, /children: "‹ Prev Block"/);
    assert.match(SOURCE, /children: "Next Block ›"/);
    assert.match(SOURCE, /examRanges\.map\(\(range, index\) => s\.jsx\("option"/);
    // A Review entry per block on the score report.
    assert.match(SOURCE, /blockStats: blockAnswers/);
    assert.match(SOURCE, /onReviewBlock: openBlockReview/);
    assert.match(SOURCE, /children: "Review"/);
});

test("the score report aggregates the real consumed systems and subjects", () => {
    assert.match(SOURCE, /examRawCategoryStats\(questions, e => e\.system\)/);
    assert.match(SOURCE, /examRawCategoryStats\(questions, e => e\.discipline \?\? e\.subject\)/);
    // A missing value gets its own bucket instead of a blueprint default.
    assert.match(SOURCE, /const label = text \|\| "Unspecified";/);
    // The blueprint comparison is an optional extra card.
    assert.match(SOURCE, /title: "Blueprint Comparison \(Systems\)"/);
});

test("the exam shape is persisted and preferred on resume", () => {
    const snapshot = region("examStateRef.current = usmleConfig ? {", "} : null;");
    for (const key of [ "examPattern: usmlePattern", "blockSizes:", "blockRanges:", "blockSelections:", "currentBlock:", "blockTimeRemaining:", "breakTimeRemaining:", "phase: examPhase" ]) {
        assert.ok(snapshot.includes(key), `persisted shape must include ${key}`);
    }
    // Resume: saved shape first, legacy even split as the fallback.
    assert.match(SOURCE, /examSavedShape\(e, t\.length\)/);
    assert.match(SOURCE, /legacyExamBlockSizes\(usmlePattern\)|legacyExamBlockSizes\(usmleConfig\)/);
    // The Step 2 -> Step 1 fallback bug: the pattern is read back from the saved state.
    assert.match(SOURCE, /r\?\.examPattern \|\| "post-may-2026"/);
    assert.match(SOURCE, /examState\?\.examPattern \|\| "post-may-2026"/);
});
