// exam-block-math.test.cjs — pure USMLE/exam block planning.
//
//   buildExamBlockSizes(total, perBlock)  nominal sizes, remainder LAST
//   examBlockSeconds(blockSize, secs)     the block's time budget
//   examBlockRanges(questions, perBlock)  nominal sizes + ACTUAL ranges
//
// The load-bearing invariant is the same as partitionBlocksBySets: a linked
// question set is ONE unit, so a block boundary never cuts it. The plan must
// also cover every question exactly once, in order, with no empty block.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const ASSETS = path.join(process.cwd(), 'public', 'assets');

async function helpers() {
  const url = pathToFileURL(path.join(ASSETS, 'question-sets.js')).href;
  return import(`${url}?t=${Math.random()}`);
}

// A flat run of standalone questions.
function standalone(n) {
  return Array.from({ length: n }, (_, i) => ({ id: String(i + 1), parentQId: 0 }));
}

test('block sizes put the remainder last', async () => {
  const { buildExamBlockSizes } = await helpers();

  assert.deepEqual(buildExamBlockSizes(200), new Array(10).fill(20), '200 = 10 x 20');
  assert.deepEqual(buildExamBlockSizes(205), [...new Array(10).fill(20), 5], '205 = 10 x 20 + 5');
  assert.deepEqual(buildExamBlockSizes(50), [20, 20, 10]);
  assert.deepEqual(buildExamBlockSizes(21), [20, 1]);
  assert.deepEqual(buildExamBlockSizes(20), [20], 'total <= perBlock is one block');
  assert.deepEqual(buildExamBlockSizes(7), [7]);
  assert.deepEqual(buildExamBlockSizes(40), [20, 20], 'an exact multiple ends with a full block');
});

test('block sizes are defensive on bad input', async () => {
  const { buildExamBlockSizes } = await helpers();

  assert.deepEqual(buildExamBlockSizes(0), []);
  assert.deepEqual(buildExamBlockSizes(-5), []);
  assert.deepEqual(buildExamBlockSizes(NaN), []);
  assert.deepEqual(buildExamBlockSizes(undefined), []);
  assert.deepEqual(buildExamBlockSizes('not a number'), []);
  // An invalid block size falls back to the default 20 rather than looping.
  assert.deepEqual(buildExamBlockSizes(50, 0), [20, 20, 10]);
  assert.deepEqual(buildExamBlockSizes(50, -3), [20, 20, 10]);
  assert.deepEqual(buildExamBlockSizes(50, NaN), [20, 20, 10]);
  // A custom block size is honoured.
  assert.deepEqual(buildExamBlockSizes(45, 10), [10, 10, 10, 10, 5]);
});

test('block seconds apply the rule to the block total', async () => {
  const { examBlockSeconds } = await helpers();

  assert.equal(examBlockSeconds(20), 1800, '20 x 90 = 30 minutes');
  assert.equal(examBlockSeconds(5), 450);
  assert.equal(examBlockSeconds(1), 90);
  assert.equal(examBlockSeconds(20, 60), 1200, 'a custom pace is honoured');
  assert.equal(examBlockSeconds(0), 0);
  assert.equal(examBlockSeconds(-4), 0);
  assert.equal(examBlockSeconds(NaN), 0);
  assert.equal(examBlockSeconds(20, NaN), 0);
  assert.equal(examBlockSeconds(Infinity), 0, 'never Infinity');
});

test('ranges keep a straddling linked set whole', async () => {
  const { examBlockRanges } = await helpers();

  // 25 questions, block 1 nominal 20. The set 900 spans indices 18..21.
  const questions = standalone(25);
  questions[18].parentQId = 900;
  questions[19].parentQId = 900;
  questions[20].parentQId = 900;
  questions[21].parentQId = 900;

  const { sizes, ranges } = examBlockRanges(questions, 20);
  assert.deepEqual(sizes, [20, 5], 'nominal plan');
  // The boundary at 20 would split the set, so block 1 runs to 22 and the
  // last block absorbs what is left.
  assert.deepEqual(ranges, [
    { start: 0, end: 22, size: 22 },
    { start: 22, end: 25, size: 3 },
  ]);
});

test('ranges cover every question exactly once, in order, with no empty block', async () => {
  const { examBlockRanges } = await helpers();

  for (const total of [1, 7, 20, 21, 40, 41, 205]) {
    const questions = standalone(total);
    // A set straddling each of the first two boundaries.
    for (const cut of [20, 40]) {
      if (questions[cut - 1] && questions[cut]) {
        questions[cut - 1].parentQId = 500 + cut;
        questions[cut].parentQId = 500 + cut;
      }
    }

    const { ranges } = examBlockRanges(questions, 20);
    assert.ok(ranges.length > 0, `${total}: at least one block`);
    let next = 0;
    for (const range of ranges) {
      assert.ok(range.size > 0, `${total}: no empty block`);
      assert.equal(range.start, next, `${total}: contiguous`);
      assert.equal(range.end - range.start, range.size);
      next = range.end;
    }
    assert.equal(next, total, `${total}: every question lands in exactly one block`);
  }
});

test('an exact multiple yields full blocks with no overshoot', async () => {
  const { examBlockRanges } = await helpers();

  const { sizes, ranges } = examBlockRanges(standalone(40), 20);
  assert.deepEqual(sizes, [20, 20]);
  assert.deepEqual(ranges, [
    { start: 0, end: 20, size: 20 },
    { start: 20, end: 40, size: 20 },
  ]);
});

test('ranges are defensive and accept a custom set key', async () => {
  const { examBlockRanges } = await helpers();

  assert.deepEqual(examBlockRanges(null), { sizes: [], ranges: [] });
  assert.deepEqual(examBlockRanges([]), { sizes: [], ranges: [] });
  assert.deepEqual(examBlockRanges('nope'), { sizes: [], ranges: [] });

  // String ids with the key supplied by the caller (the session list shape).
  const ids = ['701', '702', '703', '100', '200'];
  const keyOf = (id) => (id === '100' || id === '200' ? 0 : 700);
  const { ranges } = examBlockRanges(ids, 2, keyOf);
  assert.deepEqual(ranges, [
    { start: 0, end: 3, size: 3 },
    { start: 3, end: 5, size: 2 },
  ]);
});
