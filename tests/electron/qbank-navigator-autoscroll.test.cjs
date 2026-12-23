// qbank-navigator-autoscroll.test.cjs - the question-number grid follows the
// current question instead of staying where it was.
//
// qbank.js imports the real vendor facade at load time, so the effect and its
// scroll helpers are extracted from source and run against fake DOM nodes:
// source anchors prove the wiring, the extracted effect proves which element
// actually receives the scroll.
//
// The layout matters: on wide screens the 60px number column is the scroll
// box, but on phones the column lives inside the drawer's own scroll wrapper
// and never overflows itself. The effect must scroll whichever ancestor
// really scrolls, never the page, never steal focus.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBANK = path.join(process.cwd(), 'public', 'assets', 'qbank.js');
const readQbank = () => fs.readFileSync(QBANK, 'utf8');

function sliceBetween(src, start, end) {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
}

const navigator = (src) =>
  sliceBetween(src, 'function QuestionNavigatorGrid(', 'function ItemStatusBar(');
const followEffect = (src) =>
  sliceBetween(src, '// Keep the current question visible', '}, [ currentQuestion ]);');

// ---- extract the effect + its helpers -------------------------------------

function extractHelpers(src) {
  const names = [ 'nearestScrollableAncestor', 'nearestBlockScrollDelta', 'scrollBehaviorForReducedMotion' ];
  const chunks = names.map((name) => {
    const match = src.match(new RegExp(`^function ${name}\\([\\s\\S]*?^\\}$`, 'm'));
    assert.ok(match, `qbank.js must declare ${name}`);
    return match[0];
  });
  return new Function(`${chunks.join('\n')}\nreturn { ${names.join(', ')} };`)();
}

function loadFollow() {
  const src = readQbank();
  const effect = followEffect(src);
  const body = effect.match(/i\.useEffect\(\(\) => \{([\s\S]*)\n    $/);
  assert.ok(body, 'the follow effect is present');
  const { nearestScrollableAncestor, nearestBlockScrollDelta, scrollBehaviorForReducedMotion } = extractHelpers(src);
  // eslint-disable-next-line no-new-func
  const follow = new Function(
    'nearestScrollableAncestor', 'nearestBlockScrollDelta', 'scrollBehaviorForReducedMotion',
    `return (currentButtonRef) => {${body[1]}\n};`,
  )(nearestScrollableAncestor, nearestBlockScrollDelta, scrollBehaviorForReducedMotion);
  return (button) => follow({ current: button });
}

// ---- fake DOM ------------------------------------------------------------

const fakeDoc = {};
fakeDoc.body = { tag: 'body', ownerDocument: fakeDoc };

function makeNode({ overflowY = 'visible', clientHeight = 0, scrollHeight = 0, parent = null, scrollBy = true } = {}) {
  const node = {
    overflowY,
    clientHeight,
    clientWidth: 60,
    scrollHeight,
    scrollTop: 0,
    scrollByCalls: [],
    parentElement: parent,
    ownerDocument: fakeDoc,
    getBoundingClientRect() {
      return { top: 0, left: 0, bottom: this.clientHeight, right: this.clientWidth };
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

function makeButton({ top = 0, bottom = 32, parent = null } = {}) {
  return { parentElement: parent, getBoundingClientRect: () => ({ top, bottom }) };
}

function run({ button, reducedMotion = false, withComputedStyle = true } = {}) {
  const previousMatchMedia = globalThis.matchMedia;
  const previousComputedStyle = globalThis.getComputedStyle;
  globalThis.matchMedia = () => ({ matches: reducedMotion });
  if (withComputedStyle) globalThis.getComputedStyle = (node) => ({ overflowY: node.overflowY });
  try {
    loadFollow()(button);
  } finally {
    if (previousMatchMedia === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previousMatchMedia;
    if (previousComputedStyle === undefined) delete globalThis.getComputedStyle;
    else globalThis.getComputedStyle = previousComputedStyle;
  }
}

// ---- behaviour -----------------------------------------------------------

test('the overflowing number column is the element that scrolls', () => {
  const grid = makeNode({ overflowY: 'auto', clientHeight: 400, scrollHeight: 900 });
  const button = makeButton({ top: 380, bottom: 412, parent: grid });

  run({ button });

  assert.deepEqual(grid.scrollByCalls, [ { top: 12, behavior: 'smooth' } ]);
  assert.equal(grid.scrollTop, 12);
});

test('a non-overflowing column hands the scroll to the drawer wrapper that really overflows', () => {
  // Phone drawer: the grid is content-sized inside .h-full.overflow-y-auto.
  const wrapper = makeNode({ overflowY: 'auto', clientHeight: 720, scrollHeight: 1280 });
  const grid = makeNode({ overflowY: 'auto', clientHeight: 1280, scrollHeight: 1280, parent: wrapper });
  const button = makeButton({ top: 900, bottom: 932, parent: grid });

  run({ button });

  assert.equal(grid.scrollByCalls.length, 0, 'the non-scrolling grid must not be the target');
  assert.deepEqual(wrapper.scrollByCalls, [ { top: 212, behavior: 'smooth' } ]);
});

test('the nearest scrolling ancestor wins over an outer one', () => {
  const outer = makeNode({ overflowY: 'auto', clientHeight: 300, scrollHeight: 900 });
  const grid = makeNode({ overflowY: 'auto', clientHeight: 400, scrollHeight: 900, parent: outer });
  const button = makeButton({ top: 380, bottom: 412, parent: grid });

  run({ button });

  assert.deepEqual(grid.scrollByCalls, [ { top: 12, behavior: 'smooth' } ]);
  assert.equal(outer.scrollByCalls.length, 0);
});

test('the page body is never a scroll target', () => {
  const body = fakeDoc.body;
  body.overflowY = 'auto';
  body.clientHeight = 700;
  body.scrollHeight = 5000;
  body.scrollByCalls = [];
  body.scrollBy = function scrollBy(options) { this.scrollByCalls.push(options); };
  const grid = makeNode({ overflowY: 'hidden', clientHeight: 1280, scrollHeight: 1280, parent: body });
  const button = makeButton({ top: 900, bottom: 932, parent: grid });

  run({ button });

  assert.equal(body.scrollByCalls.length, 0);
  delete body.overflowY;
  delete body.scrollBy;
  delete body.scrollByCalls;
});

test('a current question already in view leaves the container alone', () => {
  const grid = makeNode({ overflowY: 'auto', clientHeight: 400, scrollHeight: 900 });
  const button = makeButton({ top: 100, bottom: 132, parent: grid });

  run({ button });

  assert.equal(grid.scrollByCalls.length, 0);
  assert.equal(grid.scrollTop, 0);
});

test('reduced motion makes the scroll instant', () => {
  const grid = makeNode({ overflowY: 'auto', clientHeight: 400, scrollHeight: 900 });
  const button = makeButton({ top: 380, bottom: 412, parent: grid });

  run({ button, reducedMotion: true });

  assert.deepEqual(grid.scrollByCalls, [ { top: 12, behavior: 'auto' } ]);
});

test('a collapsed container (no layout) is left alone', () => {
  const zeroHeight = makeNode({ overflowY: 'auto', clientHeight: 0, scrollHeight: 900 });
  const zeroWidth = makeNode({ overflowY: 'auto', clientHeight: 400, scrollHeight: 900 });
  zeroWidth.clientWidth = 0;

  run({ button: makeButton({ top: 380, bottom: 412, parent: zeroHeight }) });
  run({ button: makeButton({ top: 380, bottom: 412, parent: zeroWidth }) });

  assert.equal(zeroHeight.scrollByCalls.length, 0);
  assert.equal(zeroWidth.scrollByCalls.length, 0);
});

test('no current button or nothing scrollable is a no-op', () => {
  const grid = makeNode({ overflowY: 'visible', clientHeight: 400, scrollHeight: 900 });

  run({ button: null });
  run({ button: makeButton({ top: 380, bottom: 412, parent: grid }) });

  assert.equal(grid.scrollByCalls.length, 0);
});

test('without scrollBy the container scrollTop is moved directly', () => {
  const grid = makeNode({ overflowY: 'auto', clientHeight: 400, scrollHeight: 900, scrollBy: false });
  const button = makeButton({ top: 380, bottom: 412, parent: grid });

  run({ button });

  assert.equal(grid.scrollTop, 12);
});

// ---- source anchors ------------------------------------------------------

test('source: the follow effect discovers the scroller from the current button', () => {
  const src = readQbank();
  const effect = followEffect(src);

  assert.match(effect, /nearestScrollableAncestor\(button\)/);
  assert.match(effect, /nearestBlockScrollDelta\(scroller\.getBoundingClientRect\(\), button\.getBoundingClientRect\(\), scroller\.clientHeight\)/);
  assert.match(effect, /scrollBehaviorForReducedMotion\(/);
  assert.match(navigator(src), /\}, \[ currentQuestion \]\);/);
  assert.doesNotMatch(effect, /\.focus\(/, 'scrolling must never steal focus');
  assert.doesNotMatch(effect, /scrollIntoView|window\.scroll|document\.documentElement/, 'the page must never scroll');
});

test('source: the number column carries the overflow and its rows do not shrink', () => {
  const ui = navigator(readQbank());

  // The 60px column is the wide-screen scroll box...
  assert.match(ui, /className: "w-\[60px\] flex flex-col border-r shrink-0 nbme-sidebar-scroll overflow-y-auto"/);
  // ...and the rows keep their 32px height instead of shrinking to fit, which
  // is what left the column with almost no overflow to follow.
  assert.match(ui, /h-\[32px\] shrink-0 text-sm/);
  assert.match(ui, /ref: isCurrent \? currentButtonRef : null/);
});

test('source: the phone drawer wrapper is the ancestor that overflows', () => {
  const src = readQbank();
  const drawer = sliceBetween(src, 'className: "fixed left-0 top-0 bottom-0 z-50 md:hidden w-[60px]', '}), s.jsx(Rt, {');

  assert.match(drawer, /className: "h-full overflow-y-auto"/);
  assert.match(drawer, /s\.jsx\(QuestionNavigatorGrid, \{/);
});
