// mingming-sidebar-follow.test.cjs -- the MingMing session navigator follows
// the current question on prev/next navigation, and only then.
//
// qbank.js imports the vendor facade at load time, so the effect and its
// scroll helpers are extracted from source and run against fake DOM nodes.
// The sidebar's own scroller is the only element allowed to move; focus and
// the page are never touched, and unrelated renders leave the scroll alone.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const QBANK = path.join(process.cwd(), "public", "assets", "qbank.js");
const readQbank = () => fs.readFileSync(QBANK, "utf8");

function sliceBetween(src, start, end) {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
}

function extractHelpers(src) {
  const names = ["nearestBlockScrollDelta", "scrollBehaviorForReducedMotion"];
  const chunks = names.map((name) => {
    const match = src.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}$`, "m"));
    assert.ok(match, `qbank.js must declare ${name}`);
    return match[0];
  });
  return new Function(`${chunks.join("\n")}\nreturn { ${names.join(", ")} };`)();
}

function sidebarEffect(src) {
  const start = src.indexOf("// Prev/next navigation only:");
  assert.ok(start >= 0, "the navigator-follow effect must exist");
  const effectStart = src.lastIndexOf("i.useEffect(() => {", start);
  assert.ok(effectStart >= 0 && effectStart < start, "the navigator-follow effect wrapper must exist");
  const closeMarker = "}, [ mingmingNavFollow ]),";
  const end = src.indexOf(closeMarker, start);
  assert.ok(end > start, "the navigator-follow effect must keep its nonce dependency");
  return src.slice(effectStart, end + closeMarker.length);
}

function loadFollow() {
  const src = readQbank();
  const region = sidebarEffect(src);
  const open = region.indexOf("i.useEffect(() => {");
  const close = region.indexOf("}, [ mingmingNavFollow ]),", open);
  assert.ok(open >= 0 && close > open, "effect body anchors are present");
  const body = region.slice(open + "i.useEffect(() => {".length, close);
  const { nearestBlockScrollDelta, scrollBehaviorForReducedMotion } = extractHelpers(src);
  // eslint-disable-next-line no-new-func
  return new Function(
    "nearestBlockScrollDelta", "scrollBehaviorForReducedMotion",
    `return ({ mingmingNavFollow, mingmingNavScrollRef, mingmingNavCurrentRef }) => {${body}};`,
  )(nearestBlockScrollDelta, scrollBehaviorForReducedMotion);
}

function makeScroller({ clientHeight = 600, clientWidth = 48, top = 0, scrollBy = true } = {}) {
  const node = {
    clientHeight,
    clientWidth,
    scrollTop: 0,
    scrollByCalls: [],
    getBoundingClientRect() {
      return { top, left: 0, bottom: top + this.clientHeight, right: this.clientWidth, height: this.clientHeight };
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

function makeRow(top, bottom) {
  return { getBoundingClientRect: () => ({ top, bottom }) };
}

function run({ follow = 1, scroller = makeScroller(), row = makeRow(700, 740), reducedMotion = false } = {}) {
  const previousMatchMedia = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: reducedMotion });
  try {
    loadFollow()({
      mingmingNavFollow: follow,
      mingmingNavScrollRef: { current: scroller },
      mingmingNavCurrentRef: { current: row },
    });
  } finally {
    if (previousMatchMedia === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatchMedia;
  }
  return scroller;
}

test("a current serial below the sidebar viewport scrolls into view", () => {
  const scroller = run({ row: makeRow(700, 740) });

  assert.deepEqual(scroller.scrollByCalls, [{ top: 140, behavior: "smooth" }]);
  assert.equal(scroller.scrollTop, 140);
});

test("a current serial above the sidebar viewport scrolls back minimally", () => {
  const scroller = run({ row: makeRow(-40, 0) });

  assert.deepEqual(scroller.scrollByCalls, [{ top: -40, behavior: "smooth" }]);
});

test("a current serial already in view leaves the sidebar alone", () => {
  const scroller = run({ row: makeRow(200, 240) });

  assert.equal(scroller.scrollByCalls.length, 0);
  assert.equal(scroller.scrollTop, 0);
});

test("a zero-layout/hidden sidebar is a no-op", () => {
  const zeroHeight = makeScroller({ clientHeight: 0 });
  const zeroWidth = makeScroller({ clientWidth: 0 });

  run({ scroller: zeroHeight, row: makeRow(120, 160) });
  run({ scroller: zeroWidth, row: makeRow(120, 160) });

  assert.equal(zeroHeight.scrollByCalls.length, 0);
  assert.equal(zeroWidth.scrollByCalls.length, 0);
});

test("no navigation nonce means the sidebar stays where it is", () => {
  const scroller = run({ follow: 0, row: makeRow(700, 740) });

  assert.equal(scroller.scrollByCalls.length, 0);
});

test("missing refs never throw and never scroll", () => {
  assert.doesNotThrow(() => {
    loadFollow()({
      mingmingNavFollow: 1,
      mingmingNavScrollRef: { current: null },
      mingmingNavCurrentRef: { current: makeRow(700, 740) },
    });
  });
});

test("reduced motion makes the follow scroll instant", () => {
  const scroller = run({ reducedMotion: true, row: makeRow(700, 740) });

  assert.deepEqual(scroller.scrollByCalls, [{ top: 140, behavior: "auto" }]);
});

test("without scrollBy the sidebar scrollTop is moved directly", () => {
  const scroller = run({ scroller: makeScroller({ scrollBy: false }), row: makeRow(700, 740) });

  assert.equal(scroller.scrollTop, 140);
});

// ---- source anchors ------------------------------------------------------

test("source: the effect runs only on the prev/next navigation nonce", () => {
  const src = readQbank();
  const effect = sidebarEffect(src);

  assert.match(effect, /if \(0 === mingmingNavFollow\) return;/);
  assert.match(effect, /mingmingNavScrollRef\.current/);
  assert.match(effect, /mingmingNavCurrentRef\.current/);
  assert.match(effect, /nearestBlockScrollDelta\(scroller\.getBoundingClientRect\(\), row\.getBoundingClientRect\(\), scroller\.clientHeight\)/);
  assert.match(effect, /scrollBehaviorForReducedMotion\(/);
  assert.match(effect, /\}, \[ mingmingNavFollow \]\),/);
  assert.doesNotMatch(effect, /\.focus\(/, "scrolling must never steal focus");
  assert.doesNotMatch(effect, /scrollIntoView|window\.scroll|document\.documentElement/, "the page must never scroll");
  assert.doesNotMatch(effect, /currentQuestionIndex/, "the effect must not key on the question index alone");
});

test("source: prev/next callbacks are the only writers of the follow nonce", () => {
  const src = readQbank();
  const screenStart = src.indexOf("function MingmingSessionScreen(");
  assert.ok(screenStart >= 0, "MingmingSessionScreen must exist");
  const screen = src.slice(screenStart);
  const callbacks = sliceBetween(screen, "goToNextQuestion = i.useCallback(() => {", "handleToggleMark = () => {");
  const bumps = callbacks.match(/setMingmingNavFollow\(/g) || [];
  assert.equal(bumps.length, 4, "both normal and review prev/next branches bump the nonce");
  // The whole screen has exactly those four setter calls; the declaration in
  // useState is the only other mention, and no unrelated state path bumps it.
  const allSetterCalls = screen.match(/setMingmingNavFollow\s*\(/g) || [];
  assert.equal(allSetterCalls.length, 4, "no unrelated state path bumps the follow nonce");
  const sidebar = sliceBetween(screen, 'const mingmingNavSidebar = s.jsx("div", {', 'return s.jsxs("div", {');
  assert.doesNotMatch(sidebar, /setMingmingNavFollow|scrollIntoView|scrollBy|scrollTop/, "sidebar clicks and renders do not move the list");
});

test("source: the sidebar scroller and current row carry the follow refs", () => {
  const src = readQbank();
  const sidebar = sliceBetween(src, 'const mingmingNavSidebar = s.jsx("div", {', 'return s.jsxs("div", {');

  assert.match(sidebar, /ref: mingmingNavScrollRef,\n            className: "flex-1 overflow-y-auto",/);
  assert.match(sidebar, /ref: isCurrentQuestion \? mingmingNavCurrentRef : null,/);
  assert.match(sidebar, /isMingmingNavLeft \? "left-0 border-r" : "right-0 border-l"/);
});
