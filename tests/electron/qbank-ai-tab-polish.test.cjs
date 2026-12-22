const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Polish pass over the AI tab: the action header must read real state, the
// library control lives in the top action row and is themed, and the vertical
// rhythm leaves the thread room. Source-shape assertions, like the other
// qbank AI tests; a live screenshot is still the final proof.

const read = (...parts) => fs.readFileSync(path.join(process.cwd(), ...parts), 'utf8');
const readQbank = () => read('public', 'assets', 'qbank.js');
const readCss = () => read('public', 'assets', 'mm-ui-legacy.css');

function sliceBetween(src, start, end) {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from + start.length);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
}

const aiTabUi = (src) => sliceBetween(src, 'function AiTabContent(', 'function AiTabActions(');
const aiActionsUi = (src) =>
  sliceBetween(src, 'function AiTabActions(', '// ---- Question Display & Chat Panel ----');

test('the action header receives the shared props object, not a nested element', () => {
  const src = readQbank();

  // No prop unwrapping anywhere: the boundary passes the shared props object.
  assert.doesNotMatch(src, /aiActions\s*=\s*aiActions\s*&&\s*aiActions\.props/);
  assert.doesNotMatch(src, /aiActions\s*\?\s*aiActions\.props/);

  const callSites = src.match(/aiActions: aiTabEnabled \? aiTabProps : null/g) || [];
  assert.equal(callSites.length, 4, 'every screen call site passes aiTabProps');

  assert.equal(
    (src.match(/s\.jsx\(AiTabActions, aiTabProps\)/g) || []).length,
    1,
    'the direct mount renders AiTabActions once'
  );
  assert.equal(
    (src.match(/s\.jsx\(AiTabActions, aiActions\)/g) || []).length,
    3,
    'one AiTabActions render per panel'
  );

  for (const panel of ['function NbmeExplanationPanel(', 'function QuestionStemAndChoices(', 'function ReviewExplanationPanel(']) {
    const start = src.indexOf(panel);
    const end = src.indexOf('\nfunction ', start + 1);
    const body = src.slice(start, end);
    assert.equal(
      (body.match(/s\.jsx\(AiTabActions, aiActions\)/g) || []).length,
      1,
      `${panel} renders AiTabActions exactly once`
    );
  }
});

test('the availability dot reflects isAIAvailable truthfully', () => {
  const actions = aiActionsUi(readQbank());

  assert.match(actions, /backgroundColor: isAIAvailable \? "#22c55e" : "#f59e0b"/);
  assert.match(actions, /"aria-label": isAIAvailable \? "AI available" : "AI not configured"/);
  assert.match(actions, /title: isAIAvailable \? "AI available" : "AI not configured"/);
});

test('actions are real buttons and no dead action is rendered', () => {
  const src = readQbank();
  const actions = aiActionsUi(src);

  assert.equal(
    (actions.match(/type: "button"/g) || []).length,
    4,
    'three action buttons plus the library power toggle'
  );
  assert.match(actions, /onClick: onTogglePrefetch/);
  assert.match(actions, /onClick: requestClearSaved/);
  assert.doesNotMatch(actions, /onClick: onClearSaved/, 'the destructive clear goes through the confirmation');
  assert.match(actions, /const \[isClearSavedOpen, setIsClearSavedOpen\] = i\.useState\(!1\)/);
  assert.match(actions, /isOpen: isClearSavedOpen/);
  assert.match(actions, /onConfirm: confirmClearSaved/);
  assert.match(actions, /onClick: onClearChat/);

  // Auto is enabled whenever AI is available; Clear saved only with
  // persistence; Clear chat only when there is chat or an explanation.
  assert.match(actions, /disabled: !isAIAvailable/);
  assert.match(actions, /persistenceEnabled && s\.jsx\("button"/);
  assert.match(
    actions,
    /const hasExplanation = !!\(aiExplanation && \(aiExplanation\.text \|\| aiExplanation\.error \|\| "loading" === aiExplanation\.status\)\);/
  );
  assert.match(actions, /\(messages\.length > 0 \|\| hasExplanation\) && s\.jsx\("button"/);

  // Clear chat drops both surfaces.
  assert.equal(
    (src.match(/onClearChat: \(\) => \{\s*aiChat\.clearChat\(\);\s*aiExplanation\.reset\(\);\s*\},/g) || [])
      .length,
    3,
    'all three session roots clear the explanation with the chat'
  );

  // Every action carries a name and a tooltip.
  const ariaLabels = actions.match(/"aria-label":/g) || [];
  const titles = actions.match(/\btitle:/g) || [];
  assert.ok(ariaLabels.length >= 4, 'dot plus three actions have aria-labels');
  assert.ok(titles.length >= 4, 'dot plus three actions have titles');
});

test('the actions container stays hit-testable above the tab bar', () => {
  const css = readCss();
  const container = sliceBetween(css, '.mm-explanation-tab-actions {', '}');

  assert.match(container, /pointer-events: auto/);
  assert.match(container, /position: relative/);
  assert.match(container, /z-index: 1/);

  const aiSection = sliceBetween(
    css,
    '/* === Explanation pane tabs and AI tab',
    '.mm-ai-markdown mark[data-highlight] {'
  );
  assert.doesNotMatch(aiSection, /pointer-events:\s*none/, 'no AI-tab ancestor disables pointer events');
});

test('the library controls render only when library grounding is on', () => {
  const qbank = readQbank();
  const ui = aiTabUi(qbank);
  const actions = aiActionsUi(qbank);

  // The global setting reaches both the header actions and the tab body.
  assert.equal(
    (qbank.match(/libraryGrounding: geminiClient\.getSettings\(\)\.libraryGrounding !== !1,/g) || []).length,
    3,
    'every session root passes the global grounding setting into aiTabProps'
  );
  assert.match(actions, /libraryGrounding: libraryGrounding = !0/);
  assert.match(ui, /libraryGrounding: libraryGrounding = !0/);

  // Whole control group - select, power, captions - sits behind the setting.
  assert.match(
    actions,
    /libraryGrounding && isAIAvailable && \(libraryOptions\.length > 0 \|\| libraryMissingKey \|\| libraryError\)/
  );
  assert.match(ui, /libraryGrounding && libraryMissingKey && s\.jsx\("p"/);
  assert.match(ui, /libraryGrounding && libraryError && s\.jsx\("p"/);
  assert.match(ui, /libraryGrounding && libraryError && "idle" !== explanationStatus && s\.jsx\("p"/);

  // Everything else in the action row is independent of the setting.
  assert.match(actions, /onClick: onTogglePrefetch/);
  assert.match(actions, /onClick: onClearChat/);
  assert.match(actions, /diagnosticGroups\.length > 0 && s\.jsx\(AiDiagnostics/);
});

test('the library select is themed for dark and light option lists', () => {
  const css = readCss();
  const qbank = readQbank();
  const ui = aiActionsUi(qbank);

  const select = sliceBetween(css, '.mm-ai-library-select {', '}');
  assert.match(select, /appearance: none/);
  assert.match(select, /-webkit-appearance: none/);
  assert.match(select, /background-color: var\(--mm-exp-surface\)/);
  assert.match(select, /background-image: url\("data:image\/svg\+xml/);
  assert.match(select, /color: var\(--mm-exp-fg\)/);
  assert.match(select, /border: 1px solid var\(--mm-exp-border\)/);
  assert.match(select, /max-width: 140px/);
  assert.match(select, /text-overflow: ellipsis/);

  const options = sliceBetween(css, '.mm-ai-library-select option,', '}');
  assert.match(options, /background: var\(--nav-bg, var\(--bg-secondary\)\)/);
  assert.match(options, /color: var\(--text-primary\)/);

  assert.match(ui, /mm-themed-select mm-ai-library-select min-w-0/);
  assert.match(ui, /height: "24px"/);
});

test('the library control sits in the top action row, not the composer', () => {
  const qbank = readQbank();
  const css = readCss();
  const ui = aiTabUi(qbank);
  const actions = aiActionsUi(qbank);

  const control = actions.indexOf('mm-ai-library-control');
  const select = actions.indexOf('mm-ai-library-select');
  assert.ok(control >= 0 && select > control, 'the select lives in the action row');

  const composerRow = sliceBetween(ui, 'mm-ai-composer-row', 'mm-ai-composer-input');
  assert.doesNotMatch(composerRow, /mm-ai-library/, 'the composer row no longer holds the library chip');

  assert.match(ui, /mm-ai-composer-row flex flex-wrap items-end gap-2 min-w-0/);
  assert.match(ui, /minWidth: "120px"/, 'the textarea keeps its floor');

  const controlCss = sliceBetween(css, '.mm-ai-library-control {', '}');
  assert.match(controlCss, /flex: 0 0 auto/);
  assert.match(controlCss, /max-width: 140px/);
});

test('the library power toggle is accent only for an enabled selection', () => {
  const ui = aiActionsUi(readQbank());
  const power = sliceBetween(ui, '"aria-checked": !!libraryEnabled', '}) ]');

  assert.match(ui, /const libraryActive = !!libraryKey && !!libraryEnabled;/);
  assert.match(power, /"aria-checked": !!libraryEnabled/);
  assert.match(power, /"aria-pressed": !!libraryEnabled/);
  assert.match(power, /"data-library-active": libraryActive/);
  assert.match(power, /color: libraryActive \? "var\(--mm-exp-accent\)" : "var\(--mm-exp-muted\)"/);
  assert.match(power, /title: libraryActive \? "Library grounding on" : "Library grounding off"/);
  assert.doesNotMatch(power, /var\(--incorrect\)|#ef4444|#dc2626|\bred\b/);
});

test('Regenerate and Retry are both wired to the existing handler', () => {
  const ui = aiTabUi(readQbank());
  const card = sliceBetween(ui, 'mm-ai-explanation-card', 'isAIAvailable && 0 === messages.length');

  assert.equal((card.match(/onClick: regenerateExplanation/g) || []).length, 2);
  assert.match(card, /children: "Regenerate"/);
  assert.match(card, /children: "Retry"/);
  assert.match(card, /title: "Regenerate AI explanation"/);
  assert.match(card, /title: "Retry AI explanation"/);
  assert.doesNotMatch(card, /maxHeight/, 'the explanation is not height-capped');
});

test('citation chips name the library with graceful fallbacks', () => {
  const src = readQbank();
  const helper = sliceBetween(src, 'function citationChipLabel(', '// One chip list');

  assert.match(helper, /if \(title && libraryName\) return `\$\{title\} · \$\{libraryName\} · \$\{docLabel\}`;/);
  assert.match(helper, /return title \? `\$\{title\} · \$\{docLabel\}` : docLabel;/);
  assert.match(helper, /return `\$\{libraryName\} · \$\{docLabel\}`;/);
});

test('thread and composer lose the extra vertical padding', () => {
  const css = readCss();
  const ui = aiTabUi(readQbank());

  assert.match(css, /\.mm-ai-thread \{\s*padding-block: 8px;/);
  assert.match(css, /\.mm-explanation-tabs--pane \.mm-ai-thread \{\s*padding-block: 8px;/);
  assert.match(css, /\.mm-ai-composer \{\s*padding-block: 6px;/);
  assert.match(ui, /mm-ai-thread min-h-0 space-y-2 py-2/);
  assert.match(css, /\.mm-ai-explanation-card \{\s*margin-block: 0;/);

  // The composer keeps its padding and pinned layout but draws no top rule.
  assert.match(ui, /className: "mm-ai-composer flex flex-col gap-1 py-1\.5 flex-shrink-0"/);
  assert.doesNotMatch(ui, /mm-ai-composer[^"]*border-t/);
});

test('the entry field has no vertical padding and never scrolls sideways', () => {
  const ui = aiTabUi(readQbank());
  const field = sliceBetween(ui, 'ref: textareaRef,', 'onInput:');

  // Horizontal padding and the 96px autosize cap are unchanged.
  assert.match(field, /px-2\.5/);
  assert.match(field, /maxHeight: "96px"/);
  assert.match(field, /paddingBlock: 0/);
  assert.match(field, /overflowX: "hidden"/);
  assert.match(field, /whiteSpace: "pre-wrap"/);
  assert.match(field, /overflowWrap: "anywhere"/);
  assert.match(field, /wrap: "soft"/);

  // The composer stays pinned; its bottom is only the device safe area.
  const composer = aiTabUi(readQbank());
  assert.match(composer, /paddingTop: 0/);
  assert.match(composer, /paddingBottom: "env\(safe-area-inset-bottom, 0px\)"/);
  assert.match(composer, /flex-shrink-0/);
});
