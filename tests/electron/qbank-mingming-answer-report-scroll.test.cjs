// qbank-mingming-answer-report-scroll.test.cjs -- post-answer stats focus in
// the MingMing session screen.
//
// After a question is answered the result badge under the choices (correct /
// incorrect, answered-correctly %, time spent, version) must be brought into
// view inside the left question pane's own scroller: nearest-block, no window
// scroll, no focus move. Review navigation and restored answers must not jump.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const SOURCE = fs.readFileSync(path.join(process.cwd(), "public", "assets", "qbank.js"), "utf8");

function extractHelpers() {
  const names = ["nearestBlockScrollDelta", "scrollBehaviorForReducedMotion"];
  const chunks = names.map((name) => {
    const match = SOURCE.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}$`, "m"));
    assert.ok(match, `qbank.js must declare ${name}`);
    return match[0];
  });
  return new Function(`${chunks.join("\n")}\nreturn { ${names.join(", ")} };`)();
}

function effectRegion() {
  const start = SOURCE.indexOf("// After a question is answered, bring the result badge");
  assert.ok(start >= 0, "the MingMing report-scroll effect must exist");
  const effectStart = SOURCE.lastIndexOf("i.useEffect(() => {", start);
  assert.ok(effectStart >= 0 && effectStart < start, "the report-scroll effect wrapper must exist");
  const closeMarker = "}, [ isAnswered, currentQuestionIndex, currentQuestion?.id, isReviewMode ]),";
  const end = SOURCE.indexOf(closeMarker, start);
  assert.ok(end > start, "the report-scroll effect must keep its answer/index dependency");
  return SOURCE.slice(effectStart, end + closeMarker.length);
}

function loadEffect() {
  const region = effectRegion();
  const open = region.indexOf("i.useEffect(() => {");
  const close = region.indexOf("}, [ isAnswered, currentQuestionIndex, currentQuestion?.id, isReviewMode ]),", open);
  assert.ok(open >= 0 && close > open, "effect body anchors are present");
  const body = region.slice(open + "i.useEffect(() => {".length, close);
  const { nearestBlockScrollDelta, scrollBehaviorForReducedMotion } = extractHelpers();
  // eslint-disable-next-line no-new-func
  return new Function(
    "nearestBlockScrollDelta", "scrollBehaviorForReducedMotion",
    `return (state) => {
      const { isAnswered, isReviewMode, currentQuestionIndex, currentQuestion,
        answerScrollSuppressRef, answerScrollHandledRef, questionPaneScrollRef, answerReportRef } = state;
      ${body}
    };`,
  )(nearestBlockScrollDelta, scrollBehaviorForReducedMotion);
}

function makeScroller({ clientHeight = 500, scrollBy = true } = {}) {
  const node = {
    clientHeight,
    scrollTop: 0,
    scrollByCalls: [],
    getBoundingClientRect() {
      return { top: 0, bottom: this.clientHeight, height: this.clientHeight };
    },
  };
  if (scrollBy) {
    node.scrollBy = function scrollBy(options) {
      this.scrollByCalls.push(options);
      this.scrollTop += options.top;
    };
  }
  return node;
}

function makeReport(top, bottom) {
  return { getBoundingClientRect: () => ({ top, bottom }) };
}

function makeState(overrides = {}) {
  const container = overrides.container || makeScroller();
  return {
    state: {
      isAnswered: true,
      isReviewMode: false,
      currentQuestionIndex: 2,
      currentQuestion: { id: "q-3" },
      answerScrollSuppressRef: { current: false },
      answerScrollHandledRef: { current: new Set() },
      questionPaneScrollRef: { current: container },
      answerReportRef: { current: makeReport(540, 620) },
      ...overrides,
    },
    container,
  };
}

function run(overrides = {}, { reducedMotion = false } = {}) {
  const previousMatchMedia = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: reducedMotion });
  try {
    const { state, container } = makeState(overrides);
    loadEffect()(state);
    return { state, container };
  } finally {
    if (previousMatchMedia === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatchMedia;
  }
}

test("answering scrolls the left pane to reveal the stats badge minimally", () => {
  const { state, container } = run();

  assert.deepEqual(container.scrollByCalls, [{ top: 120, behavior: "smooth" }]);
  assert.equal(container.scrollTop, 120);
  assert.equal(state.answerScrollHandledRef.current.has("2:q-3"), true);
});

test("an already visible badge leaves the pane alone", () => {
  const { state, container } = run({ answerReportRef: { current: makeReport(300, 380) } });

  assert.equal(container.scrollByCalls.length, 0);
  assert.equal(state.answerScrollHandledRef.current.has("2:q-3"), true);
});

test("each answered question scrolls at most once", () => {
  const { state, container } = run();
  loadEffect()(state);

  assert.equal(container.scrollByCalls.length, 1, "a second render must not jump again");
});

test("revisiting a different answered question does not re-scroll", () => {
  const handled = new Set(["2:q-3"]);
  const { container } = run({
    currentQuestionIndex: 2,
    currentQuestion: { id: "q-3" },
    answerScrollHandledRef: { current: handled },
  });

  assert.equal(container.scrollByCalls.length, 0);
});

test("review mode is never treated as an answer transition", () => {
  const { state, container } = run({ isReviewMode: true });

  assert.equal(container.scrollByCalls.length, 0);
  assert.equal(state.answerScrollHandledRef.current.size, 0);
});

test("an unanswered question never scrolls", () => {
  const { state, container } = run({ isAnswered: false });

  assert.equal(container.scrollByCalls.length, 0);
  assert.equal(state.answerScrollHandledRef.current.size, 0);
});

test("restored answers consume the suppression flag without scrolling", () => {
  const { state, container } = run({ answerScrollSuppressRef: { current: true } });

  assert.equal(container.scrollByCalls.length, 0);
  assert.equal(state.answerScrollSuppressRef.current, false);
  assert.equal(state.answerScrollHandledRef.current.has("2:q-3"), true);
});

test("reduced motion makes the answer scroll instant", () => {
  const { container } = run({}, { reducedMotion: true });

  assert.deepEqual(container.scrollByCalls, [{ top: 120, behavior: "auto" }]);
});

test("without scrollBy the pane scrollTop is moved directly", () => {
  const { container } = run({ container: makeScroller({ scrollBy: false }) });

  assert.equal(container.scrollTop, 120);
});

test("missing refs never throw and never scroll", () => {
  assert.doesNotThrow(() => {
    loadEffect()({
      isAnswered: true,
      isReviewMode: false,
      currentQuestionIndex: 2,
      currentQuestion: { id: "q-3" },
      answerScrollSuppressRef: { current: false },
      answerScrollHandledRef: { current: new Set() },
      questionPaneScrollRef: { current: null },
      answerReportRef: { current: null },
    });
  });
});

// ---- source anchors ------------------------------------------------------

test("source: the effect is scoped to the answer transition and the left pane", () => {
  const region = effectRegion();

  assert.match(region, /if \(!isAnswered \|\| isReviewMode\) return;/);
  assert.match(region, /const key = `\$\{currentQuestionIndex\}:\$\{currentQuestion\?\.id \?\? ""\}`/);
  assert.match(region, /answerScrollSuppressRef\.current/);
  assert.match(region, /answerScrollHandledRef\.current\.has\(key\)/);
  assert.match(region, /questionPaneScrollRef\.current, report = answerReportRef\.current/);
  assert.match(region, /container\.scrollBy\(\{\n            top: delta,/);
  assert.match(region, /container\.scrollTop \+= delta/);
  assert.match(region, /scrollBehaviorForReducedMotion\(/);
  assert.match(region, /\}, \[ isAnswered, currentQuestionIndex, currentQuestion\?\.id, isReviewMode \]\),/);
  assert.equal(region.includes("scrollIntoView"), false, "no page-level scrollIntoView");
  assert.equal(/\.focus\s*\(/.test(region), false, "never steals focus");
  assert.equal(region.includes("window.scroll"), false);
  assert.equal(region.includes("document.documentElement"), false);
});

test("source: the left pane and the badge carry the refs", () => {
  assert.match(SOURCE, /questionPaneScrollRef = i\.useRef\(null\)/);
  assert.match(SOURCE, /answerReportRef = i\.useRef\(null\)/);
  assert.match(SOURCE, /answerScrollHandledRef = i\.useRef\(new Set\)/);
  assert.match(SOURCE, /answerScrollSuppressRef = i\.useRef\(!1\)/);
  assert.match(SOURCE, /ref: questionPaneScrollRef,\n                    className: \(splitScreenExplanations \? "flex-1 min-w-0" : ""\) \+ " overflow-y-auto overflow-x-hidden"/);
  assert.match(SOURCE, /function ReviewCorrectnessBadge\(\{isCorrect: isCorrect, answerPercent: answerPercent, timeSpent: timeSpent, versionYear: versionYear, containerRef: containerRef\}\)/);
  assert.match(SOURCE, /return s\.jsx\("div", \{\n        ref: containerRef,\n        className: "border-l-4 p-3 sm:p-4"/);
  assert.match(SOURCE, /s\.jsx\(ReviewCorrectnessBadge, \{\n                                containerRef: answerReportRef,/);
});

test("source: resume and appearance-switch restore suppress the scroll only for the restored answered current question", () => {
  assert.match(SOURCE, /answerScrollSuppressRef\.current = !!payload\.showResults\?\.\[payload\.currentQuestionIndex\]/);
  assert.match(SOURCE, /answerScrollSuppressRef\.current = !!a\[x\]/);
});
