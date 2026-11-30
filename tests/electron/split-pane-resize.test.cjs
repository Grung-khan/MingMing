const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readAsset(name) {
  return fs.readFileSync(path.join(process.cwd(), 'public', 'assets', name), 'utf8');
}

test('the split-pane width is one remembered percentage shared by both skins', () => {
  const src = readAsset('qbank.js');

  assert.match(src, /explanationPanePercent: 50,/,
    'the preference default must be 50%');
  assert.match(src, /const SPLIT_PANE_MIN = 25, SPLIT_PANE_MAX = 75, SPLIT_PANE_DEFAULT = 50;/,
    'the clamp bounds must be defined once, next to the hook');
  assert.match(
    src,
    /function clampSplitPanePercent\(e\) \{\s*return "number" == typeof e && Number\.isFinite\(e\) \? Math\.min\(SPLIT_PANE_MAX, Math\.max\(SPLIT_PANE_MIN, e\)\) : SPLIT_PANE_DEFAULT;/,
    'a non-finite or out-of-range stored value must fall back to the default'
  );
  assert.match(src, /saveUiPreferences\(\{\s*explanationPanePercent: Math\.round\(e\)/,
    'the width must be written through the existing quiz-settings store');
  assert.match(src, /i\.useState\(\(\) => clampSplitPanePercent\(loadUiPreferences\(\)\.explanationPanePercent\)\)/,
    'the width must be restored from the persisted preference on mount');
});

test('the divider drags both panes and can be reset or driven from the keyboard', () => {
  const src = readAsset('qbank.js');

  assert.match(src, /function useSplitPanePercent\(containerRef\)/);
  assert.match(src, /dragRectRef\.current = t\.getBoundingClientRect\(\)/,
    'dragging must measure the pane container, not the viewport');
  assert.match(src, /clampSplitPanePercent\(100 - \(e - t\.left\) \/ t\.width \* 100\)/,
    'the divider must follow the pointer: measuring from the right edge keeps a rightward drag moving the separator right');
  assert.match(src, /onPointerDown: handleSplitPanePointerDown/);
  assert.match(src, /onPointerMove: handleSplitPanePointerMove/);
  assert.match(src, /onPointerUp: handleSplitPanePointerUp/);
  assert.match(src, /onLostPointerCapture:/,
    'a cancelled drag must still clean up');
  assert.match(src, /onDoubleClick: resetSplitPanePercent/,
    'double-clicking the divider must reset to the default width');
  assert.match(src, /"ArrowLeft" === e\.key \? 1 : "ArrowRight" === e\.key \? -1 : 0/,
    'arrow keys must move the divider towards the pressed arrow');
  assert.match(src, /role: "separator"/);
  assert.match(src, /"aria-orientation": "vertical"/);
  assert.match(src, /function SplitPaneDivider/);
});

test('the NBME skin wires the divider between its two panes', () => {
  const src = readAsset('qbank.js');

  assert.match(src, /function NbmeExplanationPanel\(\{[\s\S]*?showQuestionStats: showQuestionStats = !0, panePercent: panePercent\}\) \{/,
    'the explanation pane must accept a width');
  assert.match(src, /function QuestionStemAndChoices\(\{[\s\S]*?showQuestionStats: showQuestionStats = !0, panePercent: panePercent, versionYear: versionYear\}\) \{/,
    'the question pane must accept a width');
  assert.match(src, /panePercent: nbmeSplitPaneVisible \? 100 - nbmeSplitPanePercent : void 0/,
    'the question pane takes the remainder, and single-column keeps flex-1');
  assert.match(src, /\}\), nbmeSplitPaneVisible && s\.jsx\(SplitPaneDivider, \{\s*dividerProps: nbmeSplitPaneDividerProps\s*\}\), nbmeSplitPaneVisible && s\.jsx\(NbmeExplanationPanel, \{/,
    'the divider must sit between the question and explanation panes');
  assert.match(src, /showQuestionStats: uiSettings\.showQuestionStats,\s*panePercent: nbmeSplitPanePercent/,
    'the explanation pane must receive the remembered width');
  assert.match(src, /nbmeSplitPaneVisible = isAnswered && uiPreferences\.splitScreenExplanations && !isNarrow && !!selectedAnswer && \("exam" !== mode \|\| isReviewMode\);/,
    'the split must keep its original visibility rules');
});

test('the Mingming skin wires the divider between its two panes', () => {
  const src = readAsset('qbank.js');

  assert.match(src, /mingmingSplitPaneVisible = splitScreenExplanations && !isNarrow && isAnswered && \("study" === mode \|\| isReviewMode\);/,
    'the split must keep its original visibility rules');
  assert.match(src, /flex: `1 1 \$\{100 - mingmingSplitPanePercent\}%`/,
    'the question pane takes the remainder of the width');
  assert.match(src, /\}\), mingmingSplitPaneVisible && s\.jsx\(SplitPaneDivider, \{\s*dividerProps: mingmingSplitPaneDividerProps\s*\}\), mingmingSplitPaneVisible && s\.jsx\("div", \{/,
    'the divider must sit between the question and explanation panes');
  assert.match(src, /flex: `1 1 \$\{mingmingSplitPanePercent\}%`/,
    'the explanation pane must receive the remembered width');
});

test('the divider has pointer/touch styling in qbank.css', () => {
  const css = readAsset('qbank.css');

  assert.match(css, /\.mm-split-divider \{[\s\S]*?flex:0 0 1px;[\s\S]*?cursor:col-resize;[\s\S]*?touch-action:none;[\s\S]*?background:var\(--border-color,var\(--nbme-border,#d1d5db\)\);/,
    'the divider is a thin, theme-colored line with a resize cursor and must not scroll the page on touch');
  assert.match(css, /\.mm-split-divider::before \{[\s\S]*?left:-4px;[\s\S]*?right:-4px;/,
    'an invisible hit area keeps the thin divider easy to drag');
  assert.match(css, /body\.mm-split-dragging \{[\s\S]*?user-select:none;/,
    'dragging must not select the question text underneath the pointer');
});
