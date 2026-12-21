const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// The in-session flashcard creator/editor is the shared NotebookSidebar sheet
// that qbank opens with `isFlashcardCreatorOpen`. It must open from the RIGHT
// edge; only the <=640px sheet is full width. Source-level assertions,
// matching the other qbank layout tests.

const read = (...parts) => fs.readFileSync(path.join(process.cwd(), ...parts), 'utf8');
const readQbank = () => read('public', 'assets', 'qbank.js');
const readAdapter = () => read('public', 'assets', 'DatabaseReaderAdapter.js');
const readIndex = () => read('public', 'assets', 'index.js');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

// NotebookSidebar is the flashcard/notebook sheet (its title is "Flashcards").
const flashcardSheet = () =>
  sliceBetween(readAdapter(), 'NotebookSidebar = ({', '}, Ut = new class');
// The right-hand branch of the shared SheetContent.
const sheetRightBranch = () => sliceBetween(readIndex(), '"right" === r && "', '"left" === r && "');

test('the in-session flashcard creator mounts the shared notebook sheet', () => {
  const src = readQbank();

  assert.match(src, /NotebookSidebar as Dt/);
  const openGuards = src.match(/isOpen: isFlashcardCreatorOpen && !isFlashcardCreatorMinimized/g) || [];
  assert.ok(openGuards.length >= 1, 'the flashcard creator is wired to the sheet');
  assert.equal(
    (src.match(/s\.jsx\(Dt, \{/g) || []).length,
    openGuards.length,
    'every flashcard creator mount renders the shared sheet'
  );
});

test('the flashcard sheet is right-anchored with its border on the left', () => {
  const block = flashcardSheet();

  assert.match(block, /side: "right"/);
  assert.match(block, /borderLeft: "1px solid var\(--reader-border-color\)"/);
  assert.doesNotMatch(block, /side: "left"/, 'no left-anchored flashcard drawer remains');
  assert.doesNotMatch(block, /borderRight:/, 'the border is mirrored to the left edge');
});

test('the sheet props pin the physical right edge and use no custom portal', () => {
  const props = sliceBetween(flashcardSheet(), 'n.jsxs(qe, {', 'children: [');

  assert.match(props, /side: "right"/, 'the sheet still declares the right side');
  assert.match(props, /insetInlineStart: "auto"/, 'the logical start is cancelled');
  assert.match(props, /left: "auto"/, 'no left anchor can win');
  assert.match(props, /right: 0/, 'the right edge is explicit');
  assert.match(props, /backgroundColor: "var\(--reader-bg-primary\)"/);
  assert.match(props, /borderLeft: "1px solid var\(--reader-border-color\)"/);

  assert.doesNotMatch(props, /container:/, 'the sheet portals to document.body');
  assert.doesNotMatch(props, /direction:/, 'no ancestor direction is forced on the sheet');
  assert.doesNotMatch(props, /transform:/, 'no transform is applied to the fixed sheet');
});

test('the right sheet slides in from the right', () => {
  const right = sheetRightBranch();

  assert.match(right, /slide-in-from-right/);
  assert.match(right, /slide-out-to-right/);
  assert.match(right, /inset-y-0 right-0/);
  assert.match(right, /border-l/);
  assert.doesNotMatch(right, /slide-in-from-left/);
  assert.doesNotMatch(right, /border-r\b/);
});

test('the mobile flashcard sheet stays full width', () => {
  const block = flashcardSheet();
  const mobile = sliceBetween(block, '@media (max-width: 640px)', '/* Prevent body scroll');

  assert.match(mobile, /width: 100vw !important/);
  assert.match(mobile, /max-width: 100vw !important/);
  assert.match(mobile, /left: 0 !important/);
  assert.match(mobile, /right: 0 !important/);
});
