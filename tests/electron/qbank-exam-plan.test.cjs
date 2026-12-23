// qbank-exam-plan.test.cjs -- pure exam-shape helpers from qbank.js.
//
// qbank.js imports the whole browser app graph, so it cannot be imported in
// Node. Its pure helpers are top-level function declarations, extracted by
// name and evaluated in isolation (the same technique other qbank tests use).

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(path.join(process.cwd(), "public", "assets", "qbank.js"), "utf8");

const NAMES = [
    "legacyExamBlockSizes",
    "examSavedShape",
    "examBreakAfterBlock",
    "examSelectionsById",
    "examSelectionsToIndex",
    "examBlockStats",
    "examRawCategoryStats",
];

function extract(names) {
    const chunks = names.map(name => {
        const match = SOURCE.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}$`, "m"));
        assert.ok(match, `qbank.js must declare ${name}`);
        return match[0];
    });
    return new Function(`${chunks.join("\n")}\nreturn { ${names.join(", ")} };`)();
}

const {
    legacyExamBlockSizes,
    examSavedShape,
    examBreakAfterBlock,
    examSelectionsById,
    examSelectionsToIndex,
    examBlockStats,
    examRawCategoryStats,
} = extract(NAMES);

test("legacyExamBlockSizes reproduces the old even split", () => {
    assert.deepEqual(legacyExamBlockSizes({ totalQuestions: 280, blocks: 14 }), new Array(14).fill(20));
    assert.deepEqual(legacyExamBlockSizes({ totalQuestions: 318, blocks: 16 }), [ ...new Array(14).fill(20), 19, 19 ]);
    // Old formula: the extra questions go to the FIRST blocks.
    assert.deepEqual(legacyExamBlockSizes({ totalQuestions: 50, blocks: 3 }), [ 17, 17, 16 ]);
    assert.deepEqual(legacyExamBlockSizes({ totalQuestions: 5, blocks: 3 }), [ 2, 2, 1 ]);
    assert.deepEqual(legacyExamBlockSizes({ totalQuestions: 0, blocks: 14 }), []);
    assert.deepEqual(legacyExamBlockSizes(null), []);
});

test("examSavedShape accepts only a saved shape that tiles the list", () => {
    const saved = {
        blockRanges: [ { start: 0, end: 22 }, { start: 22, end: 25 } ],
        blockSizes: [ 999, 999 ],
    };
    assert.deepEqual(examSavedShape(saved, 25), {
        sizes: [ 22, 3 ],
        ranges: [ { start: 0, end: 22, size: 22 }, { start: 22, end: 25, size: 3 } ],
    }, "sizes are recomputed from the ranges, never trusted");

    // Numeric strings are fine.
    assert.deepEqual(examSavedShape({ blockRanges: [ { start: "0", end: "20" } ] }, 20).sizes, [ 20 ]);

    // Rejected: no shape, wrong total, a gap, a bad start, an empty range.
    assert.equal(examSavedShape(null, 25), null);
    assert.equal(examSavedShape({}, 25), null);
    assert.equal(examSavedShape(saved, 0), null);
    assert.equal(examSavedShape(saved, 24), null, "last end must equal the loaded total");
    assert.equal(examSavedShape({ blockRanges: [ { start: 5, end: 25 } ] }, 25), null);
    assert.equal(examSavedShape({ blockRanges: [ { start: 0, end: 10 }, { start: 12, end: 25 } ] }, 25), null);
    assert.equal(examSavedShape({ blockRanges: [ { start: 0, end: 10 }, { start: 10, end: 10 } ] }, 10), null);
    assert.equal(examSavedShape({ blockRanges: [ { start: 0, end: "x" } ] }, 10), null);
});

test("examBreakAfterBlock carries unused time and charges overtime", () => {
    assert.equal(examBreakAfterBlock(600, 300), 900, "unused block time is added");
    assert.equal(examBreakAfterBlock(600, -200), 400, "overtime is deducted");
    assert.equal(examBreakAfterBlock(100, -300), 0, "never negative");
    assert.equal(examBreakAfterBlock(0, 0), 0);
    assert.equal(examBreakAfterBlock(undefined, 60), 60);
    assert.equal(examBreakAfterBlock(60, undefined), 60);
    assert.equal(examBreakAfterBlock("600", "-60"), 540);
    assert.equal(examBreakAfterBlock(NaN, 100), 100);
});

test("exam selections round-trip between per-index and per-question-id", () => {
    const block = [ { id: "101" }, { id: "102" }, { id: "103" } ];
    const byIndex = { 0: "A", 2: "C" };

    const byId = examSelectionsById(block, byIndex);
    assert.deepEqual(byId, { 101: "A", 103: "C" });
    assert.deepEqual(examSelectionsToIndex(block, byId), byIndex);

    // Empty/absent selections are not entries.
    assert.deepEqual(examSelectionsById(block, { 1: "", 2: null, 0: undefined }), {});
    assert.deepEqual(examSelectionsToIndex(block, { 102: "" }), {});
    assert.deepEqual(examSelectionsById([], byIndex), {});
    assert.deepEqual(examSelectionsById(null, byIndex), {});
    assert.deepEqual(examSelectionsToIndex(null, byId), {});
    assert.deepEqual(examSelectionsToIndex(block, null), {});

    // Unknown saved ids are ignored, not invented.
    assert.deepEqual(examSelectionsToIndex(block, { 999: "B", 101: "B" }), { 0: "B" });
});

test("examBlockStats counts correct, incorrect and omitted", () => {
    assert.deepEqual(examBlockStats([]), { correct: 0, incorrect: 0, omitted: 0 });
    assert.deepEqual(examBlockStats([
        { isCorrect: true },
        { isCorrect: false },
        { isCorrect: null },
        { isCorrect: undefined },
        {},
    ]), { correct: 1, incorrect: 1, omitted: 3 });
    assert.deepEqual(examBlockStats(undefined), { correct: 0, incorrect: 0, omitted: 0 });
});

test("examRawCategoryStats reports what was consumed, Unspecified included", () => {
    const questions = [
        { system: "Cardiovascular System", isCorrect: true },
        { system: "Cardiovascular System", isCorrect: false },
        { system: "Gastrointestinal System", isCorrect: true },
        { system: "  ", isCorrect: false },
        { isCorrect: true },
        { system: null },
    ];
    const stats = examRawCategoryStats(questions, question => question.system);
    assert.deepEqual(stats.map(item => item.label), [ "Unspecified", "Cardiovascular System", "Gastrointestinal System" ]);
    assert.deepEqual(stats[0], { label: "Unspecified", total: 3, correct: 1, percentage: 33 });
    assert.deepEqual(stats[1], { label: "Cardiovascular System", total: 2, correct: 1, percentage: 50 });

    // No zero-count rows can exist: every bucket counted a question.
    assert.ok(stats.every(item => item.total > 0));

    // The picker may read any field; a non-function picker means everything is Unspecified.
    assert.equal(examRawCategoryStats(questions, question => question.discipline).length, 1);
    assert.equal(examRawCategoryStats(questions, question => question.discipline)[0].label, "Unspecified");
    assert.equal(examRawCategoryStats(questions, null)[0].label, "Unspecified");
    assert.deepEqual(examRawCategoryStats(null, question => question.system), []);
});
