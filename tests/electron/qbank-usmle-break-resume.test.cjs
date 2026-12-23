// qbank-usmle-break-resume.test.cjs -- leaving and resuming a USMLE break.
//
//   Home on the break screen   persists the break phase; re-entering restores it.
//   Resume                     starts the NEXT block with its FULL clock, phase
//                              "block", and no leftover End Block dialog.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(path.join(process.cwd(), "public", "assets", "qbank.js"), "utf8");

function extract(names) {
    const chunks = names.map(name => {
        const match = SOURCE.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}$`, "m"));
        assert.ok(match, `qbank.js must declare ${name}`);
        return match[0];
    });
    return new Function(`${chunks.join("\n")}\nreturn { ${names.join(", ")} };`)();
}

function region(startText, endText) {
    const start = SOURCE.indexOf(startText);
    assert.ok(start >= 0, `missing region start: ${startText}`);
    const end = SOURCE.indexOf(endText, start);
    assert.ok(end > start, `missing region end after ${startText}: ${endText}`);
    return SOURCE.slice(start, end);
}

test("examResumeState starts the next block on a full clock in the block phase", () => {
    const { examResumeState } = extract([ "examResumeState" ]);
    const breakState = {
        examPattern: "step2-ck",
        blockRanges: [ { start: 0, end: 20 }, { start: 20, end: 40 } ],
        blockSelections: [ { 1: "A" }, {} ],
        blockAnswers: [ { correct: 10, incorrect: 8, omitted: 2 } ],
        currentBlock: 1,
        blockTimeRemaining: -17, // overtime in the block that just ended
        breakTimeRemaining: 1234, // unused break stays
        phase: "break",
    };

    const resumed = examResumeState(breakState, 2, 1800);
    assert.equal(resumed.phase, "block", "the saved phase is flipped to block");
    assert.equal(resumed.currentBlock, 2);
    assert.equal(resumed.blockTimeRemaining, 1800, "the next block gets its full budget");
    assert.equal(resumed.breakTimeRemaining, 1234, "the break pool is untouched");
    assert.deepEqual(resumed.blockRanges, breakState.blockRanges);
    assert.deepEqual(resumed.blockSelections, breakState.blockSelections);
    assert.deepEqual(resumed.blockAnswers, breakState.blockAnswers);
    assert.equal(resumed.examPattern, "step2-ck");

    // It builds a new snapshot; the state read at save time is not mutated.
    assert.equal(breakState.phase, "break");
    assert.equal(breakState.blockTimeRemaining, -17);

    // Zero/absent fields never produce a negative clock.
    assert.equal(examResumeState(null, 0, 900).blockTimeRemaining, 900);
    assert.equal(examResumeState(null, 0, 900).phase, "block");
});

test("resumeNextBlock never re-enters the break and saves phase block", () => {
    const resume = region("resumeNextBlock = () => {", "openFlashcardCreator = i.useCallback");
    assert.match(resume, /const e = Math\.min\(currentBlock \+ 1, examRanges\.length - 1\)/, "advances to the next block");
    assert.match(resume, /seconds = examBlockSeconds\(range\.size\)/, "seconds from the ACTUAL block size");
    assert.match(resume, /setBlockTimeRemaining\(seconds\)/, "fresh full timer");
    assert.match(resume, /setExamPhase\("block"\)/);
    assert.equal(resume.includes('setExamPhase("break")'), false, "resume must never re-enter break");
    assert.equal(resume.includes("finishExamBlock("), false, "resume must never re-run the finalizer");
    assert.match(resume, /blockExpiryHandledRef\.current = !1/, "the previous block's expiry is cleared");
    assert.match(resume, /examBlockFinishingRef\.current = !1/);
    assert.match(resume, /setIsEndBlockModalOpen\(!1\)/, "no leftover End Block dialog on the next block");
    assert.match(resume, /examResumeState\(examStateRef\.current, e, seconds\)/, "the saved shape gets the block phase + full timer");
});

test("ended blocks close their dialog before the finalizer runs", () => {
    // The old code returned before setIsEndBlockModalOpen(false), so the
    // dialog survived the break screen and its confirm ended the NEXT block.
    assert.match(SOURCE, /onConfirm: async \(\) => \{\n                setIsEndBlockModalOpen\(!1\);\n                if \(usmleConfig\) return void finishExamBlock\(\);/);
    assert.equal(SOURCE.includes("if (usmlePattern && usmleConfig) return void finishExamBlock();"), false, "the early return must not skip the dialog close");
});

test("the block clock cannot expire the newly resumed block", () => {
    // The expiry effect is guarded by a positive clock and by the exam phase,
    // and resume resets both inputs before the next render.
    const expiry = region("// The block clock keeps running past zero", "i.useEffect(() => {\n        if (!usmleConfig || \"break\" !== examPhase) return;");
    assert.match(expiry, /"block" !== examPhase/);
    assert.match(expiry, /blockTimeRemaining > 0/);
    assert.match(expiry, /blockExpiryHandledRef\.current/);
});

test("Home on the break persists the break and re-entry restores it", () => {
    // The periodic snapshot keeps the phase, block and both timers.
    const snapshot = region("examStateRef.current = usmleConfig ? {", "} : null;");
    for (const key of [ "currentBlock:", "blockTimeRemaining:", "breakTimeRemaining:", "phase: examPhase" ]) {
        assert.ok(snapshot.includes(key), `the snapshot must keep ${key}`);
    }
    // Leaving unmounts the session; the unmount write saves the newest snapshot.
    assert.match(SOURCE, /Leaving mid-exam \(Home\) keeps the last 10 s from being lost/);
    assert.match(SOURCE, /It\.saveUSMLEExamState\(activeSessionIdRef\.current, examStateRef\.current\)/);
    // Re-entry reads the saved phase back (Break screen, not block 1).
    assert.match(SOURCE, /e\?\.phase && setExamPhase\(e\.phase\)/);
    // The break screen is the only phase-conditional screen.
    assert.match(SOURCE, /if \(usmleConfig && "break" === examPhase\) \{/);
});
