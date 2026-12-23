// qbank-answer-report-scroll.test.cjs -- post-answer report scrolling.
//
// After a question is answered the report under the choices (correct /
// incorrect, time taken) must come into view inside the question pane's own
// scroller: nearest-block, no window scroll, no focus move, instant when the
// user prefers reduced motion.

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

const { nearestBlockScrollDelta, scrollBehaviorForReducedMotion } = extract([
    "nearestBlockScrollDelta",
    "scrollBehaviorForReducedMotion",
]);

function effectRegion() {
    const start = SOURCE.indexOf("// After a question is answered");
    assert.ok(start >= 0, "the report-scroll effect must exist");
    const end = SOURCE.indexOf("i.useEffect(() => {\n        if (currentQuestion?.other_medias)", start);
    assert.ok(end > start, "the effect must be followed by the question-media effect");
    return SOURCE.slice(start, end);
}

test("nearestBlockScrollDelta returns the smallest revealing scroll", () => {
    const container = { top: 100, height: 500 };
    // Fully visible: nothing moves.
    assert.equal(nearestBlockScrollDelta(container, { top: 200, bottom: 260 }, 500), 0);
    assert.equal(nearestBlockScrollDelta(container, { top: 100, bottom: 600 }, 500), 0, "exactly filling the pane is visible");
    // Cut at the bottom: scroll down just enough for the report bottom.
    assert.equal(nearestBlockScrollDelta(container, { top: 560, bottom: 620 }, 500), 20);
    // Above the pane: scroll up to the report top.
    assert.equal(nearestBlockScrollDelta(container, { top: 40, bottom: 100 }, 500), -60);
    // A target taller than the pane aligns to its top (block start).
    assert.equal(nearestBlockScrollDelta(container, { top: 300, bottom: 900 }, 500), 200);
    assert.equal(nearestBlockScrollDelta(container, { top: 40, bottom: 700 }, 500), -60);
    // The viewport height falls back to the container rect.
    assert.equal(nearestBlockScrollDelta(container, { top: 560, bottom: 620 }), 20);
    // Missing geometry never throws and never scrolls.
    assert.equal(nearestBlockScrollDelta(null, { top: 1, bottom: 2 }, 10), 0);
    assert.equal(nearestBlockScrollDelta(container, null, 500), 0);
});

test("scrollBehaviorForReducedMotion is instant only for reduced motion", () => {
    assert.equal(scrollBehaviorForReducedMotion(true), "auto");
    assert.equal(scrollBehaviorForReducedMotion(false), "smooth");
    assert.equal(scrollBehaviorForReducedMotion(undefined), "smooth");
});

test("the effect keys on the answered state and the question index", () => {
    const region = effectRegion();
    assert.match(region, /if \(!isAnswered \|\| isReviewMode\) return;/);
    assert.match(region, /const key = `\$\{currentQuestionIndex\}:\$\{currentQuestion\?\.id \?\? ""\}`/);
    assert.match(region, /answerScrollHandledRef\.current\.has\(key\)/, "each question scrolls once");
    assert.match(region, /\}, \[ isAnswered, currentQuestionIndex, currentQuestion\?\.id, isReviewMode \]\)/);
});

test("the effect no-ops without refs and when the report is visible", () => {
    const region = effectRegion();
    assert.match(region, /const container = questionPaneScrollRef\.current, report = answerReportRef\.current;/);
    assert.match(region, /if \(!container \|\| !report\) return;/);
    assert.match(region, /if \(0 === delta\) return;/);
});

test("the effect scrolls the question pane only, never the window or focus", () => {
    const region = effectRegion();
    assert.match(region, /container\.getBoundingClientRect\(\)/);
    assert.match(region, /container\.scrollBy\(\{\n            top: delta,/);
    assert.match(region, /container\.scrollTop \+= delta/);
    assert.equal(region.includes("scrollIntoView"), false, "no page-level scrollIntoView");
    assert.equal(/\.focus\s*\(/.test(region), false, "never steals focus from the explanation/composer");
    assert.equal(region.includes("window.scroll"), false);
    assert.equal(region.includes("document.documentElement"), false);
});

test("the reduced-motion branch is wired to the media query", () => {
    const region = effectRegion();
    assert.match(region, /globalThis\.matchMedia\("\(prefers-reduced-motion: reduce\)"\)\.matches/);
    assert.match(region, /scrollBehaviorForReducedMotion\(/);
});

test("the pane and report refs are attached to the real scroll container and report", () => {
    // The refs are handed to QuestionStemAndChoices by the UWorld/NBME screen.
    assert.match(SOURCE, /scrollContainerRef: questionPaneScrollRef,\n                    answerReportRef: answerReportRef,/);
    // The question pane's own scroll container (not the window) and the report
    // block rendered below the choices after submit.
    assert.match(SOURCE, /ref: scrollContainerRef,\n        className: "flex-1 overflow-auto p-4 sm:p-6 lg:p-8 min-w-0"/);
    assert.match(SOURCE, /ref: answerReportRef,\n                className: "border rounded-sm p-4 max-w-\[500px\]"/);
});
