// mingming-sidebar-follow.test.cjs -- the MingMing session navigator follows
// the current question on prev/next navigation, and only then.
//
// qbank.js imports the vendor facade at load time, so the effect and its
// scroll helper are extracted from source and run against fake DOM nodes.
// The sidebar's own scroller is the only element allowed to move; focus and
// the page are never touched, and unrelated renders leave the scroll alone.
// The jump is a direct scrollTop write (no smooth-scroll animation), so a far
// away current serial lands in view instead of being cancelled mid-animation.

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

function extractNearestBlock() {
  const match = readQbank().match(/^function nearestBlockScrollDelta\([\s\S]*?^\}$/m);
  assert.ok(match, "qbank.js must declare nearestBlockScrollDelta");
  return new Function(`${match[0]}\nreturn nearestBlockScrollDelta;`)();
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
  // eslint-disable-next-line no-new-func
  return new Function(
    "nearestBlockScrollDelta",
    `return ({ mingmingNavFollow, mingmingNavScrollRef, mingmingNavCurrentRef }) => {${body}};`,
  )(extractNearestBlock());
}

function makeScroller({ clientHeight = 600, clientWidth = 48, top = 0, initialScrollTop = 0 } = {}) {
  return {
    clientHeight,
    clientWidth,
    scrollTop: initialScrollTop,
    getBoundingClientRect() {
      return { top, left: 0, bottom: top + this.clientHeight, right: this.clientWidth, height: this.clientHeight };
    },
  };
}

function makeRow(top, bottom) {
  return { getBoundingClientRect: () => ({ top, bottom }) };
}

function run({ follow = 1, scroller = makeScroller(), row = makeRow(700, 740) } = {}) {
  loadFollow()({
    mingmingNavFollow: follow,
    mingmingNavScrollRef: { current: scroller },
    mingmingNavCurrentRef: { current: row },
  });
  return scroller;
}

test("a current serial below the sidebar viewport scrolls into view", () => {
  const scroller = run({ row: makeRow(700, 740) });

  assert.equal(scroller.scrollTop, 140);
});

test("a current serial above the sidebar viewport scrolls back minimally", () => {
  const scroller = run({
    scroller: makeScroller({ initialScrollTop: 100 }),
    row: makeRow(-40, 0),
  });

  assert.equal(scroller.scrollTop, 60);
});

test("a far-away current serial jumps all the way into view", () => {
  // Sidebar manually scrolled to serials 41-56 (scrollTop 2000); focus is on
  // serial 5, 1840px above the viewport.
  const scroller = run({
    scroller: makeScroller({ initialScrollTop: 2000 }),
    row: makeRow(-1840, -1800),
  });

  assert.equal(scroller.scrollTop, 160);
});

test("a current serial already in view leaves the sidebar alone", () => {
  const scroller = run({
    scroller: makeScroller({ initialScrollTop: 2000 }),
    row: makeRow(200, 240),
  });

  assert.equal(scroller.scrollTop, 2000);
});

test("a zero-layout/hidden sidebar is a no-op", () => {
  const zeroHeight = makeScroller({ clientHeight: 0 });
  const zeroWidth = makeScroller({ clientWidth: 0 });

  run({ scroller: zeroHeight, row: makeRow(120, 160) });
  run({ scroller: zeroWidth, row: makeRow(120, 160) });

  assert.equal(zeroHeight.scrollTop, 0);
  assert.equal(zeroWidth.scrollTop, 0);
});

test("no navigation nonce means the sidebar stays where it is", () => {
  const scroller = run({
    follow: 0,
    scroller: makeScroller({ initialScrollTop: 2000 }),
    row: makeRow(700, 740),
  });

  assert.equal(scroller.scrollTop, 2000);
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

// ---- source anchors ------------------------------------------------------

test("source: the effect runs only on the prev/next navigation nonce", () => {
  const src = readQbank();
  const effect = sidebarEffect(src);

  assert.match(effect, /if \(0 === mingmingNavFollow\) return;/);
  assert.match(effect, /mingmingNavScrollRef\.current/);
  assert.match(effect, /mingmingNavCurrentRef\.current/);
  assert.match(effect, /nearestBlockScrollDelta\(scroller\.getBoundingClientRect\(\), row\.getBoundingClientRect\(\), scroller\.clientHeight\)/);
  assert.match(effect, /scroller\.scrollTop \+= delta;/);
  assert.match(effect, /\}, \[ mingmingNavFollow \]\),/);
  assert.doesNotMatch(effect, /\.focus\(/, "scrolling must never steal focus");
  assert.doesNotMatch(effect, /scrollIntoView|window\.scroll|document\.documentElement/, "the page must never scroll");
  assert.doesNotMatch(effect, /\.scrollBy\(|\.scrollTo\(|scrollBehaviorForReducedMotion/, "the jump is a direct scrollTop write, not a cancellable animation");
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
