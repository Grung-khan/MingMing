const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Layout and chrome of the Explanation | AI tab: one tab bar for the pane and
// the inline mount, a thread that only scrolls when it grew, compact composer
// actions, and no nested scrollbars. Source-level assertions, matching the
// other qbank AI tests.

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');
const readLegacyCss = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'mm-ui-legacy.css'), 'utf8');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const aiTabUi = (src) =>
  sliceBetween(src, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');
const tabsUi = (src) =>
  sliceBetween(src, 'function ExplanationTabs(', 'function AiTabContent(');

const count = (src, pattern) => (src.match(pattern) || []).length;

test('the thread never scrolls on mount or for a new explanation', () => {
  const ui = aiTabUi(readQbank());

  assert.match(ui, /nearBottomRef = i\.useRef\(!1\)/, 'the near-bottom ref starts false');
  assert.doesNotMatch(ui, /nearBottomRef = i\.useRef\(!0\)/);
  assert.match(ui, /previousMessageCountRef = i\.useRef\(messages\.length\)/);
  assert.match(ui, /const previousCount = previousMessageCountRef\.current,/);
  assert.match(ui, /previousMessageCountRef\.current = messages\.length,/);
  assert.match(ui, /const countGrew = messages\.length > previousCount;/);
  assert.match(ui, /if \(!countGrew && !contentGrew\) return;/, 'only a grown thread or a streaming answer scrolls');
  assert.match(ui, /if \(countGrew && "assistant" === newest\?\.role && "ai-explanation" !== newest\?\.kind\)/, 'a new answer is scrolled to its start');
  assert.match(ui, /\}, \[ messages\.length, messages\[messages\.length - 1\]\?\.content \]\);/, 'the effect watches the message count and the newest content only');
  assert.doesNotMatch(ui, /\[ messages, isLoading \]/, 'loading and explanation updates must not scroll');
});

test('the empty states render in normal flow and only with no content', () => {
  const ui = aiTabUi(readQbank());

  assert.match(ui, /!isAIAvailable && !explanationText && 0 === messages\.length && s\.jsxs\("div", \{/);
  assert.match(ui, /isAIAvailable && 0 === messages\.length && !isLoading && !explanationText && s\.jsxs\("div", \{/);
  assert.doesNotMatch(ui, /justify-center h-full text-center/, 'no full blank viewport inside the block scroller');
  assert.match(ui, /flex flex-col items-center justify-center text-center py-8/);
  assert.match(ui, /flex flex-col items-center justify-center text-center py-6/);
});

test('no AI mount caps its height at 70vh', () => {
  const src = readQbank();

  assert.ok(!src.includes('maxHeight: "70vh"'), 'the cap fought h-full and squeezed the thread');
  const paneMounts = src.match(/mode: "pane",\s*className: "flex-1 min-h-0"/g) || [];
  assert.ok(paneMounts.length >= 2, 'pane mounts fill the pane instead of capping');
});

test('pane and inline modes split scrolling responsibility', () => {
  const src = readQbank();
  const tabs = tabsUi(src);
  const ui = aiTabUi(src);

  assert.match(tabs, /mode: mode = "pane"/);
  assert.match(ui, /style: style, mode: mode = "pane"/);
  assert.match(tabs, /isPane = "pane" === mode/);
  assert.match(tabs, /isPane \? "flex-1 min-h-0 flex flex-col overflow-hidden" : "min-h-0 flex flex-col overflow-visible"/);
  assert.match(ui, /isPane \? "flex-1 overflow-y-auto overscroll-contain" : "overflow-visible"/);
});

test('the tab bar is one rule aligned to the pane padding', () => {
  const src = readQbank();
  const tabs = tabsUi(src);

  assert.match(tabs, /className: "mm-explanation-tabs-bar flex items-center gap-x-4 border-b"/);
  assert.match(tabs, /borderColor: "var\(--mm-exp-border\)"/);
  assert.match(tabs, /mm-explanation-tabs mm-explanation-tabs--\$\{mode\}/);
  assert.match(tabs, /borderBottomColor: isActive \? "var\(--mm-exp-accent\)" : "transparent"/);
});

test('the CSS defines the pane palette and the tab metrics', () => {
  const css = readLegacyCss();
  const block = sliceBetween(css, '.mm-explanation-tabs {', '.mm-explanation-tabs--inline');

  for (const token of ['--mm-exp-pad', '--mm-exp-fg', '--mm-exp-muted', '--mm-exp-border', '--mm-exp-surface', '--mm-exp-accent']) {
    assert.match(block, new RegExp(token.replace(/[-]/g, '\\-') + ':'), `missing ${token}`);
  }
  assert.match(block, /--mm-exp-fg: var\(--nbme-fg, var\(--text-primary\)\)/);
  assert.match(block, /--mm-exp-accent: var\(--nbme-primary, var\(--accent-primary\)\)/);

  const bar = sliceBetween(css, '.mm-explanation-tabs-bar {', '}');
  assert.match(bar, /flex-wrap: nowrap/);
  assert.match(bar, /padding-inline: var\(--mm-exp-pad\)/);

  const tab = sliceBetween(css, '.mm-explanation-tab {', '}');
  assert.match(tab, /padding: 6px 10px/);
  assert.match(tab, /margin-bottom: -1px/);
  assert.match(tab, /border-bottom: 2px solid transparent/);
  assert.match(tab, /font-size: 14px/);
  assert.match(tab, /font-weight: 700/);
});

test('the AI ASSISTANT header row is gone and its actions live in the tab bar', () => {
  const src = readQbank();
  const ui = aiTabUi(src);
  const tabs = tabsUi(src);

  assert.ok(!ui.includes('children: "AI Assistant"'), 'the header row is deleted');
  assert.doesNotMatch(ui, /text-xs font-semibold uppercase tracking-wide[\s\S]{0,200}AI Assistant/);
  assert.match(tabs, /actions: actions = null/);
  assert.match(tabs, /"ai" === resolvedTab && actions && s\.jsx\("div", \{/);
  assert.match(tabs, /className: "mm-explanation-tab-actions ml-auto flex items-center gap-1"/);

  const actions = aiTabUi(src).slice(aiTabUi(src).indexOf('function AiTabActions('));
  assert.match(actions, /function AiTabActions\(\{/);
  assert.match(actions, /role: "img"/);
  assert.match(actions, /"aria-label": isAIAvailable \? "AI available" : "AI not configured"/);
  assert.match(actions, /"aria-label": "Always use AI explanation for this bank"/);
  assert.match(actions, /"aria-label": "Clear saved AI explanations for this bank"/);
  assert.match(actions, /"aria-label": "Clear chat"/);
  assert.match(actions, /className: "mm-ai-tab-action inline-flex items-center justify-center w-8 h-8/);
});

test('the library control lives in the top action row, not a full-width row', () => {
  const ui = aiTabUi(readQbank());

  assert.ok(
    !ui.includes('className: "flex items-center gap-2 px-3 py-1.5 border-b flex-shrink-0"'),
    'the standalone library row is gone'
  );
  assert.ok(ui.indexOf('function AiTabActions') < ui.indexOf('mm-ai-library-select'), 'the select is in AiTabActions');
  assert.match(ui, /mm-themed-select mm-ai-library-select min-w-0"/);
  assert.ok(!/mm-ai-library-select[^"]*flex-1/.test(ui), 'the select no longer stretches a composer row');
  assert.match(ui, /height: "24px"/);
  assert.match(ui, /mm-ai-library-power inline-flex h-6 w-6/);
  assert.match(ui, /Saved library "\$\{libraryMissingKey\}" is not installed/);
});

test('the composer stays compact and pinned', () => {
  const ui = aiTabUi(readQbank());
  const composer = ui.match(/className: "mm-ai-composer[^"]*"/)?.[0] || "";

  assert.equal(composer, 'className: "mm-ai-composer flex flex-col gap-1 py-1.5 flex-shrink-0"');
  assert.ok(!composer.includes('border-t'), 'no rule above the entry field');
  assert.match(ui, /mm-ai-composer-input flex-1 resize-none rounded-lg border px-2\.5 py-1\.5 text-\[13px\]/);
  assert.match(ui, /flex items-center justify-center w-7 h-7 rounded-lg/);
  assert.match(ui, /maxHeight: "96px"/);
});

test('the explanation card and assistant bubbles are not boxed', () => {
  const ui = aiTabUi(readQbank());

  assert.match(ui, /className: "mm-ai-explanation-card space-y-2"/);
  assert.ok(!ui.includes('rounded-xl border px-3 py-2.5'), 'the explanation card loses its box');
  assert.match(ui, /className: "mm-ai-assistant-message"/);
  assert.ok(!ui.includes('rounded-2xl rounded-tl-md border'), 'the assistant bubble loses its box');
  assert.match(ui, /rounded-2xl rounded-br-md/, 'the user bubble stays');
});

test('AI sections use the pane padding token instead of extra px-3/px-4', () => {
  const ui = aiTabUi(readQbank());

  assert.ok(count(ui, /paddingInline: "var\(--mm-exp-pad\)"/g) >= 3, 'thread, tool line and composer share the pad');
  // The composer keeps the pad but no longer paints its own surface: it
  // inherits the pane, and the field is the one elevated shape.
  assert.match(ui, /style: \{\s*paddingInline: "var\(--mm-exp-pad\)"/);
  assert.doesNotMatch(ui, /backgroundColor: "var\(--mm-exp-surface\)",\s*paddingInline: "var\(--mm-exp-pad\)"/);
});
