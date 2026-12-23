// qbank-navigator-autoscroll.test.cjs - the question-number grid follows the
// current question instead of staying where it was.
//
// qbank.js imports the real vendor facade at load time, so the effect is
// extracted from source and run against fake grid/button nodes: source anchors
// prove the wiring, the extracted effect proves the rules.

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

// ---- extract the effect --------------------------------------------------

function loadFollow() {
  const effect = followEffect(readQbank());
  const body = effect.match(/i\.useEffect\(\(\) => \{([\s\S]*)\n    $/);
  assert.ok(body, 'the follow effect is present');
  // eslint-disable-next-line no-new-func
  return new Function('gridRef', 'currentButtonRef', body[1]);
}

// ---- fake grid -----------------------------------------------------------

function makeGrid({ clientHeight = 400, clientWidth = 60, scrollTop = 0, withScrollBy = true } = {}) {
  const grid = {
    clientHeight,
    clientWidth,
    scrollTop,
    scrollByCalls: [],
    getBoundingClientRect() {
      return { top: 0, left: 0, bottom: this.clientHeight, right: this.clientWidth };
    },
  };
  if (withScrollBy) {
    grid.scrollBy = function scrollBy(options) {
      this.scrollByCalls.push(options);
      this.scrollTop += options.top;
    };
  }
  return grid;
}

function makeButton({ top = 0, bottom = 32 } = {}) {
  return { getBoundingClientRect: () => ({ top, bottom }) };
}

function run({ grid = makeGrid(), button = makeButton(), reducedMotion = false } = {}) {
  const previous = globalThis.matchMedia;
  globalThis.matchMedia = () => ({ matches: reducedMotion });
  try {
    const follow = loadFollow();
    follow({ current: grid }, { current: button });
    return grid;
  } finally {
    if (previous === undefined) delete globalThis.matchMedia;
    else globalThis.matchMedia = previous;
  }
}

// ---- behaviour -----------------------------------------------------------

test('a current question below the viewport scrolls the grid down to it', () => {
  const grid = run({ button: makeButton({ top: 380, bottom: 412 }) });

  assert.deepEqual(grid.scrollByCalls, [ { top: 12, behavior: 'smooth' } ]);
  assert.equal(grid.scrollTop, 12);
});

test('a current question above the viewport scrolls the grid up to it', () => {
  const grid = run({ button: makeButton({ top: -40, bottom: -8 }) });

  assert.deepEqual(grid.scrollByCalls, [ { top: -40, behavior: 'smooth' } ]);
});

test('a current question already in view leaves the grid alone', () => {
  const grid = run({ button: makeButton({ top: 100, bottom: 132 }) });

  assert.equal(grid.scrollByCalls.length, 0);
  assert.equal(grid.scrollTop, 0);
});

test('reduced motion makes the scroll instant', () => {
  const grid = run({ button: makeButton({ top: 380, bottom: 412 }), reducedMotion: true });

  assert.deepEqual(grid.scrollByCalls, [ { top: 12, behavior: 'auto' } ]);
});

test('a collapsed grid (no layout) is left alone', () => {
  const zeroHeight = run({ grid: makeGrid({ clientHeight: 0 }), button: makeButton({ top: 380, bottom: 412 }) });
  const zeroWidth = run({ grid: makeGrid({ clientWidth: 0 }), button: makeButton({ top: 380, bottom: 412 }) });

  assert.equal(zeroHeight.scrollByCalls.length, 0);
  assert.equal(zeroHeight.scrollTop, 0);
  assert.equal(zeroWidth.scrollByCalls.length, 0);
});

test('no grid or no current button is a no-op', () => {
  const follow = loadFollow();
  const grid = makeGrid();

  follow({ current: null }, { current: makeButton({ top: 380, bottom: 412 }) });
  follow({ current: grid }, { current: null });

  assert.equal(grid.scrollByCalls.length, 0);
});

test('without scrollBy the grid scrollTop is moved directly', () => {
  const grid = run({ grid: makeGrid({ withScrollBy: false }), button: makeButton({ top: 380, bottom: 412 }) });

  assert.equal(grid.scrollTop, 12);
});

// ---- source anchors ------------------------------------------------------

test('source: grid/current-button refs are wired and the effect follows currentQuestion', () => {
  const src = readQbank();
  const ui = navigator(src);
  const effect = followEffect(src);

  assert.match(ui, /ref: gridRef/);
  assert.match(ui, /ref: isCurrent \? currentButtonRef : null/);
  assert.match(ui, /\}, \[ currentQuestion \]\);/);
  assert.match(effect, /prefers-reduced-motion: reduce/);
  assert.match(effect, /clientHeight === 0 \|\| grid\.clientWidth === 0/);
  assert.doesNotMatch(effect, /\.focus\(/, 'scrolling must never steal focus');
});
