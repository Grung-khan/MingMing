const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readRepoFile(...parts) {
  return fs.readFileSync(path.join(process.cwd(), ...parts), 'utf8');
}

function sliceBetween(src, start, end) {
  const startIndex = src.indexOf(start);
  const endIndex = src.indexOf(end, startIndex + start.length);
  assert.notEqual(startIndex, -1, `expected source to include ${start}`);
  assert.notEqual(endIndex, -1, `expected source to include ${end}`);
  return src.slice(startIndex, endIndex);
}

test('explanation actions are a sibling of the tablist, not a tablist child', () => {
  const src = readRepoFile('public', 'assets', 'qbank.js');
  const tabs = sliceBetween(src, 'function ExplanationTabs(', '// A citation chip names');

  const tablistStart = tabs.indexOf('role: "tablist"');
  assert.ok(tablistStart >= 0, 'expected ExplanationTabs to render a tablist');

  const actionsStart = tabs.indexOf('"ai" === resolvedTab && actions', tablistStart);
  assert.ok(actionsStart > tablistStart, 'expected the actions container after the tablist');

  // The tablist element ends (children array + element) before the actions
  // container starts, so the actions are DOM siblings of the tablist.
  const tablistSlice = tabs.slice(tablistStart, actionsStart);
  assert.match(
    tablistSlice,
    /\}\) \]\s*\}\)\s*,\s*$/,
    'expected the tablist children array and element to close before the actions'
  );
  assert.equal(
    (tablistSlice.match(/role: "tab"/g) || []).length,
    2,
    'expected the tablist to contain only the two tab buttons'
  );

  assert.match(
    tabs,
    /"ai" === resolvedTab && actions && s\.jsx\("div", \{\s*className: "mm-explanation-tab-actions ml-auto flex items-center gap-1"/,
    'expected the actions container to keep its own layout classes'
  );
  assert.match(
    tabs,
    /mm-explanation-tab-actions[\s\S]*?pointerEvents: "auto"[\s\S]*?position: "relative"[\s\S]*?zIndex: 1[\s\S]*?flexWrap: "wrap"[\s\S]*?justifyContent: "flex-end"/,
    'expected the actions container to wrap instead of clipping on narrow widths'
  );
  assert.match(
    tabs,
    /mm-explanation-tab-actions[\s\S]*?pointerEvents: "auto"[\s\S]*?position: "relative"[\s\S]*?zIndex: 1/,
    'expected the actions container to stay hit-testable above the bar'
  );
});

test('explanation tab bar may wrap while the tabs stay on one line', () => {
  const css = readRepoFile('public', 'assets', 'mm-ui-legacy.css');

  assert.match(
    css,
    /\.mm-explanation-tabs--inline \.mm-explanation-tabs-bar,\s*\.mm-explanation-tabs--pane \.mm-explanation-tabs-bar \{\s*flex-wrap: wrap;\s*row-gap: 2px;/,
    'expected the bar to wrap with a tight row gap in both modes'
  );

  const tablist = sliceBetween(css, '.mm-explanation-tabs-tablist {', '}');
  assert.match(tablist, /flex-wrap: nowrap/, 'expected the tabs to stay on one line');

  const actions = sliceBetween(css, '.mm-explanation-tab-actions {', '}');
  assert.match(actions, /flex-shrink: 0/, 'expected the actions not to shrink or clip');
});

test('inline explanation tab container no longer adds a double gap', () => {
  const src = readRepoFile('public', 'assets', 'qbank.js');
  const css = readRepoFile('public', 'assets', 'mm-ui-legacy.css');

  assert.ok(
    src.includes('explanationLabel: "Explanation",\n                    className: "mt-4 border-t pt-1"'),
    'expected the inline tab mount to use the reduced gap'
  );
  assert.ok(
    !src.includes('explanationLabel: "Explanation",\n                    className: "mt-6 border-t pt-6"'),
    'expected the old 24px margin + 24px padding gap to be gone'
  );
  assert.ok(
    src.includes('}) : s.jsxs("div", {\n                    className: "mt-6 border-t pt-6",'),
    'expected the non-AI explanation branch to stay unchanged'
  );
  assert.match(
    css,
    /\.mm-explanation-tabs--pane \.mm-ai-thread \{\s*padding-block: 8px;/,
    'expected the chat thread padding to shrink in pane mode only'
  );
});

test('every AI tab mount receives the action handlers and state', () => {
  const src = readRepoFile('public', 'assets', 'qbank.js');

  const requiredKeys = [
    'messages:',
    'isLoading:',
    'isAIAvailable:',
    'prefetchEnabled:',
    'onTogglePrefetch:',
    'persistenceEnabled:',
    'onClearSaved:',
    'onClearChat:',
    'libraryOptions:',
    'libraryKey:',
    'libraryEnabled:',
    'libraryBusy:',
    'onSelectLibrary:',
    'onToggleLibrary:'
  ];

  let index = 0;
  let blocks = 0;
  while ((index = src.indexOf('aiTabProps = {', index)) !== -1) {
    const end = src.indexOf('\n    };', index);
    assert.notEqual(end, -1, 'expected each aiTabProps object to close');
    const block = src.slice(index, end);
    for (const key of requiredKeys) {
      assert.ok(block.includes(key), `expected aiTabProps #${blocks + 1} to pass ${key}`);
    }
    blocks += 1;
    index = end;
  }
  assert.equal(blocks, 3, 'expected three aiTabProps mounts');

  // The header takes the shared props object at each screen call site and is
  // rendered once per panel: no mount nests an actions element inside another.
  assert.equal(
    (src.match(/aiActions: aiTabEnabled \? aiTabProps : null/g) || []).length,
    4,
    'every screen call site passes the shared props object'
  );

  const actionArgs = [...src.matchAll(/s\.jsx\(AiTabActions, ([A-Za-z_$][\w$]*)\)/g)].map(
    match => match[1]
  );
  assert.equal(actionArgs.length, 4, 'expected AiTabActions at every mount');
  for (const arg of actionArgs) {
    assert.ok(
      arg === 'aiTabProps' || arg === 'aiActions',
      `expected AiTabActions to receive the shared props, got ${arg}`
    );
  }
});

test('disabled AI tab actions explain why they are disabled', () => {
  const src = readRepoFile('public', 'assets', 'qbank.js');
  const actions = sliceBetween(
    src,
    'function AiTabActions(',
    '// ---- Question Display & Chat Panel ----'
  );

  assert.match(actions, /disabled: !isAIAvailable/);
  assert.match(actions, /"AI not configured"/);

  assert.match(actions, /disabled: 0 === messages\.length/);
  assert.match(actions, /"No messages yet"/);

  assert.match(actions, /"aria-label": "Always use AI explanation for this bank"/);
  assert.match(actions, /"aria-label": "Clear saved AI explanations for this bank"/);
  assert.match(actions, /"aria-label": "Clear chat"/);

  const disabledCount = (actions.match(/disabled:\s/g) || []).length;
  const titleCount = (actions.match(/\btitle:/g) || []).length;
  assert.ok(
    titleCount >= disabledCount,
    'expected every disabled action to carry an explanatory title'
  );
});

test('the library select and power toggle live in the top action row', () => {
  const src = readRepoFile('public', 'assets', 'qbank.js');
  const actions = sliceBetween(
    src,
    'function AiTabActions(',
    '// ---- Question Display & Chat Panel ----'
  );

  assert.match(actions, /"aria-label": "Reference library for AI grounding"/);
  assert.match(actions, /"aria-label": "Ground AI answers in the selected library"/);
  assert.match(actions, /mm-themed-select mm-ai-library-select min-w-0/);
  assert.match(actions, /"aria-checked": !!libraryEnabled/);
  assert.match(actions, /"aria-pressed": !!libraryEnabled/);
  assert.match(
    actions,
    /isAIAvailable && \(libraryOptions\.length > 0 \|\| libraryMissingKey \|\| libraryError\)/,
    'the no-key state shows no library control'
  );
});

test('the AI explanation header is de-duplicated', () => {
  const src = readRepoFile('public', 'assets', 'qbank.js');
  const ui = sliceBetween(src, 'function AiTabContent(', 'function AiTabActions(');
  const card = sliceBetween(ui, 'mm-ai-explanation-card', 'isAIAvailable && 0 === messages.length');

  assert.match(card, /children: "Independent review"/, 'the badge stays');
  assert.equal(
    (card.match(/children: "View official explanation"/g) || []).length,
    1,
    'exactly one compact reveal button'
  );
  assert.match(
    card,
    /onClick: \(\) => onTabChange\("explanation"\)/,
    'the reveal button opens the official Explanation tab'
  );
  assert.doesNotMatch(card, /children: "AI-generated"/, 'the redundant AI-generated label is gone');
  assert.doesNotMatch(
    card,
    /Official answer and explanation are hidden from the AI\./,
    'the descriptive sentence is gone'
  );
});
