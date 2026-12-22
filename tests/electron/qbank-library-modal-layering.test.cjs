const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function read(rel) {
  return fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
}

function articleReaderModal() {
  const src = read('public/assets/qbank.js');
  const start = src.indexOf('function ArticleReaderModal(');
  assert.notEqual(start, -1, 'ArticleReaderModal should exist');
  const end = src.indexOf('function LargestRemainderPercents(', start);
  assert.notEqual(end, -1, 'ArticleReaderModal should end before LargestRemainderPercents');
  return src.slice(start, end);
}

test('the in-session library modal renders above the session top bar', () => {
  const modal = articleReaderModal();

  // Session chrome is a <header> pinned to z-index 90 by mm-ui-legacy.css.
  // The modal must use the next named layer above it, not a hard-coded pair.
  assert.match(
    modal,
    /className: "fixed inset-0 bg-black\/20",\s*style: \{\s*zIndex: Z_LAYER\.sidebar\s*\}/,
    'the backdrop should sit on Z_LAYER.sidebar'
  );
  assert.match(
    modal,
    /className: "fixed flex flex-col overflow-hidden article-reader-container",\s*style: \{\s*zIndex: Z_LAYER\.sidebar \+ 1,/,
    'the modal window should sit one step above its backdrop'
  );
  assert.doesNotMatch(modal, /z-\[70\]|z-\[71\]/, 'the old 70/71 pair must be gone');
});

test('the in-session library modal is portaled to document.body', () => {
  const modal = articleReaderModal();

  assert.match(modal, /return w\.createPortal\(s\.jsxs\(s\.Fragment, \{/,
    'the modal should portal out of the session subtree');
  assert.match(modal, /\}\), document\.body\);/, 'the portal target should be document.body');
});

test('the session bar safety net stays at 90 and documents the modal layer', () => {
  const css = read('public/assets/mm-ui-legacy.css');

  assert.match(css, /header\[class\*="border-b"\],[\s\S]*?z-index:90 !important;/,
    'bordered headers stay on 90');
  assert.match(css, /ArticleReaderModal now uses\s+Z_LAYER\.sidebar \(100\) \/ \+1/,
    'the header rule should name the modal layer it must stay below');
});

test('no other AI or overlay layer moved', () => {
  const qbank = read('public/assets/qbank.js');
  const constants = read('public/assets/constants.js');

  assert.match(constants, /sidebar: 100,/);
  assert.match(constants, /imageViewer: 10001,/);
  assert.match(constants, /importBackdrop: 9998,/);
  assert.match(constants, /importModal: 9999,/);
  assert.match(constants, /sheetBackdrop: 99998,/);
  assert.match(constants, /sheet: 99999,/);
  assert.match(constants, /flashcardMenu: 999999\n/);

  // The flashcard creator still sits above the library modal, and the
  // selection toolbar keeps its 9999 layer.
  assert.match(qbank, /className: "fixed inset-0 z-\[10000\] flex items-center justify-center bg-black\/60/);
  assert.match(qbank, /zIndex: 9999/);
});
