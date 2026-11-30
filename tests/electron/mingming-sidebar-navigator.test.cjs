const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readQbank() {
  return fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');
}

test('the mingming question navigator lives between the top bar and the bottom bar', () => {
  const src = readQbank();

  // The session screen is a plain column: the navigator is a sibling of the
  // question content, not a full-height column beside it.
  assert.match(src, /className: "h-screen flex flex-col",/,
    'the mingming session root should be a column, not a row');

  // The navigator is positioned inside the content row (absolute on mobile,
  // in-flow on desktop) so the bottom timer bar can never cover it.
  assert.match(src, /className: "relative flex-1 flex min-h-0 min-w-0 overflow-hidden",/,
    'the question row must be a positioned flex container');
  assert.match(src, /mingmingQuestionNavSide/,
    'mingming mode should persist the question navigator side preference');
  assert.match(src, /isMingmingNavLeft \? "left-0 border-r" : "right-0 border-l"/,
    'the navigator should support left or right placement inside the row');
  assert.match(src, /isMingmingNavLeft && mingmingNavSidebar/,
    'left-side preference should place the navigator before the question content');
  assert.match(src, /!isMingmingNavLeft && mingmingNavSidebar/,
    'right-side preference should keep the navigator after the question content');
  assert.match(src, /className: "absolute inset-0 bg-black bg-opacity-50 z-40 md:hidden",/,
    'the mobile drawer overlay should be scoped to the question row');

  // The bottom bar is part of the layout now, so nothing is hidden behind it
  // and the old fixed-bar padding compensation is gone.
  assert.match(src, /className: "mm-surface-header shrink-0 px-2 sm:px-4 py-2 border-t border-\[var\(--border-color\)\]",/,
    'the review block timer must be an in-flow flex child');
  assert.doesNotMatch(src, /fixed bottom-0 left-0 right-0 border-t border-\[var\(--border-color\)\]/,
    'the review block timer must not be fixed to the viewport');
  assert.doesNotMatch(src, /paddingBottom: "120px"/,
    'the question column should not reserve space for a fixed bottom bar');
});

test('the mingming navigator shows a flag icon for marked questions', () => {
  const src = readQbank();

  const navStart = src.indexOf('const mingmingNavSidebar = s.jsx("div", {');
  assert.ok(navStart > -1, 'the navigator sidebar element should exist');
  const nav = src.slice(navStart, src.indexOf('return s.jsxs("div", {', navStart));

  assert.match(nav, /const isFlaggedQuestion = markedQuestionIndexes\.has\(t\);/,
    'the navigator should read the marked-question set');
  assert.match(nav, /isFlaggedQuestion && s\.jsx\("span", \{\s*className: "absolute left-0\.5 top-1\/2 -translate-y-1\/2",\s*children: s\.jsx\(FlagMarkIcon, \{/,
    'a flagged question number should render the flag icon');
  assert.doesNotMatch(src, /^\s*markedQuestionIndexes\.has\(t\);$/m,
    'the marked-question check must not be a discarded expression statement');
});

test('the current question keeps the blue current-question colour until focus moves', () => {
  const src = readQbank();

  const navStart = src.indexOf('const mingmingNavSidebar = s.jsx("div", {');
  assert.ok(navStart > -1, 'the navigator sidebar element should exist');
  const nav = src.slice(navStart, src.indexOf('return s.jsxs("div", {', navStart));

  assert.match(nav, /const isCurrentQuestion = t === currentQuestionIndex;/,
    'navigator item state should start from the current index');
  const currentIdx = nav.indexOf('if (isCurrentQuestion) {');
  const answeredIdx = nav.indexOf('} else if (hasSelection && isAnsweredRow && !isExamMode) {');
  assert.ok(currentIdx > -1, 'the current question branch should exist');
  assert.ok(answeredIdx > -1, 'the answered-question branch should exist');
  assert.ok(currentIdx < answeredIdx,
    'the current question check must come first, so an answered but focused question stays blue');
  assert.match(nav, /itemBg = pageIsDark \? "#1e40af" : "#2563eb"/,
    'the current question should use the neutral blue indicator');
});
