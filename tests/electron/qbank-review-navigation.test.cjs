// qbank-review-navigation.test.cjs -- review next/prev walks the review queue.
//
// The three session screens (Amboss, NBME and MingMing) each own a
// goToNextQuestion / goToPrevQuestion useCallback. In review mode the queue can
// skip questions (incorrect-only review), so moving by adjacent bank index
// leaves the queue. These tests extract the three real callback bodies from
// qbank.js and run them against fake state: every screen must move through
// reviewQueue/reviewPosition, clamp at both ends, and keep the normal
// (non-review) adjacent navigation unchanged.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const QBANK = path.join(process.cwd(), "public", "assets", "qbank.js");
const source = fs.readFileSync(QBANK, "utf8");

// Pull every `name = i.useCallback(() => { ... })` body, in file order
// (screen A, screen B, screen C), with brace matching.
function extractCallbackBodies(name) {
    const marker = `${name} = i.useCallback(() => {`;
    const bodies = [];
    let index = -1;
    while ((index = source.indexOf(marker, index + 1)) >= 0) {
        let depth = 0;
        let i = index + marker.length - 1;
        for (; i < source.length; i++) {
            if (source[i] === "{") depth++;
            else if (source[i] === "}" && --depth === 0) break;
        }
        assert.ok(i < source.length, `unbalanced body for ${name}`);
        bodies.push(source.slice(index + marker.length, i));
    }
    return bodies;
}

const nextBodies = extractCallbackBodies("goToNextQuestion");
const prevBodies = extractCallbackBodies("goToPrevQuestion");

// The extracted body runs with `with (sandbox)`, so the minified identifiers
// resolve to the fake state below exactly as they would in the component.
function run(body, { index = 0, total = 9, review = false, position = 0, queue = [] } = {}) {
    const calls = [];
    const sandbox = {
        currentQuestionIndex: index,
        questions: { length: total },
        isReviewMode: review,
        reviewPosition: position,
        reviewQueue: queue,
        setReviewPosition: value => calls.push({ kind: "position", value }),
        setCurrentQuestionIndex: value => calls.push({
            kind: "index",
            value: typeof value === "function" ? value(index) : value,
        }),
        answeredFlagRef: { current: false },
        saveQuestionSeconds: () => calls.push({ kind: "save" }),
        selectedAnswerByIndex: {},
        setVisitedQuestionIndexes: () => {},
        setQuestionSeconds: () => {},
        setRevealedExplanationIds: () => {},
        setShowAttendingTip: () => {},
        setShowKeyInfo: () => {},
        timeSpentSnapshotRef: { current: {} },
        questionTimeRef: { current: 0 },
        // MingMing only: bumps the navigator-follow nonce; other skins have no
        // such state and never call it.
        setMingmingNavFollow: () => {},
    };
    // eslint-disable-next-line no-new-func
    new Function("sandbox", `with (sandbox) { return (() => {${body}\n})(); }`)(sandbox);
    return calls;
}

const positions = calls => calls.filter(call => call.kind === "position").map(call => call.value);
const indexes = calls => calls.filter(call => call.kind === "index").map(call => call.value);

test("the three session screens each declare review-aware next/prev callbacks", () => {
    assert.equal(nextBodies.length, 3, "Amboss, NBME and MingMing next callbacks");
    assert.equal(prevBodies.length, 3, "Amboss, NBME and MingMing prev callbacks");
    // Every screen consults the queue, not just the adjacent index.
    for (const body of [ ...nextBodies, ...prevBodies ]) {
        assert.match(body, /isReviewMode/);
        assert.match(body, /reviewQueue/);
        assert.match(body, /reviewPosition/);
    }
});

for (const [ screen, label ] of [ [ 0, "Amboss" ], [ 1, "NBME" ], [ 2, "MingMing" ] ]) {
    test(`${label}: review next skips non-queued adjacent questions`, () => {
        // Queue [0, 3, 7]: adjacent indexes 1 and 2 were answered correctly and
        // are not in an incorrect-only review.
        const calls = run(nextBodies[screen], { index: 0, review: true, position: 0, queue: [ 0, 3, 7 ] });
        assert.deepEqual(positions(calls), [ 1 ]);
        assert.deepEqual(indexes(calls), [ 3 ], "must land on the next queued question, not index 1");
    });

    test(`${label}: review prev skips non-queued adjacent questions`, () => {
        const calls = run(prevBodies[screen], { index: 7, review: true, position: 2, queue: [ 0, 3, 7 ] });
        assert.deepEqual(positions(calls), [ 1 ]);
        assert.deepEqual(indexes(calls), [ 3 ], "must land on the previous queued question, not index 6");
    });

    test(`${label}: review navigation clamps at both ends like the review bar`, () => {
        const atStart = run(prevBodies[screen], { index: 0, review: true, position: 0, queue: [ 0, 3, 7 ] });
        assert.deepEqual(atStart, [], "previous at the first review item is a no-op");
        const atEnd = run(nextBodies[screen], { index: 7, review: true, position: 2, queue: [ 0, 3, 7 ] });
        assert.deepEqual(atEnd, [], "next at the last review item is a no-op");
        // A one-question queue can never move.
        assert.deepEqual(run(nextBodies[screen], { index: 4, review: true, position: 0, queue: [ 4 ] }), []);
        assert.deepEqual(run(prevBodies[screen], { index: 4, review: true, position: 0, queue: [ 4 ] }), []);
    });

    test(`${label}: normal mode still moves by adjacent index and clamps`, () => {
        assert.deepEqual(indexes(run(nextBodies[screen], { index: 1, total: 5 })), [ 2 ]);
        assert.deepEqual(indexes(run(prevBodies[screen], { index: 1, total: 5 })), [ 0 ]);
        assert.deepEqual(indexes(run(nextBodies[screen], { index: 4, total: 5 })), [], "last question has no next");
        assert.deepEqual(indexes(run(prevBodies[screen], { index: 0, total: 5 })), [], "first question has no previous");
        assert.deepEqual(positions(run(nextBodies[screen], { index: 1, total: 5 })), [], "normal mode never touches reviewPosition");
    });
}
