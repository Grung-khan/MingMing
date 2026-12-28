const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// A11y/state contract for the Explanation | AI tab pair and the AI tab body.
// These are source-shape assertions: the real proof is driving the app, but
// each assertion pins a regression that is easy to reintroduce in a rewrite.

const root = process.cwd();
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const readQbank = () => read('public/assets/qbank.js');
const readAiSession = () => read('public/assets/ai-chat-session.js');
const readCss = () => read('public/assets/mm-ui-legacy.css');
const readIndex = () => read('public/index.html');

const sliceBetween = (src, start, end) => src.slice(src.indexOf(start), src.indexOf(end));
const tabsSlice = (src) => sliceBetween(src, 'function ExplanationTabs(', 'function AiTabContent(');
const aiTabSlice = (src) => sliceBetween(src, 'function AiTabContent(', 'function AiTabActions(');
const aiActionsSlice = (src) => sliceBetween(src, 'function AiTabActions(', '// ---- Question Display & Chat Panel ----');

test('explanation tabs use roving tabindex and arrow-key navigation', () => {
  const tabs = tabsSlice(readQbank());

  assert.match(tabs, /tabIndex: "explanation" === resolvedTab \? 0 : -1/);
  assert.match(tabs, /tabIndex: "ai" === resolvedTab \? 0 : -1/);
  assert.match(tabs, /onKeyDown: onTabKeyDown/);
  for (const key of ['ArrowLeft', 'ArrowRight', 'Home', 'End']) {
    assert.ok(tabs.includes(`"${key}"`), `${key} is handled`);
  }
  assert.match(tabs, /node && node\.focus\(\)/, 'selection moves focus to the new tab');
  assert.match(
    readCss(),
    /\.mm-explanation-tab:focus-visible \{[\s\S]*?outline: 2px solid var\(--mm-exp-fg\)/
  );
});

test('the shared status line is the only live region in the AI tab', () => {
  const aiTab = aiTabSlice(readQbank());

  assert.equal((aiTab.match(/s\.jsx\(AiStatusLine, \{/g) || []).length, 2, 'the explanation card and the chat share one component');
  assert.match(aiTab, /activity: explanationStatusActivity/);
  assert.match(aiTab, /activity: chatStatusActivity/);
  assert.match(aiTab, /source: "explanation"/);
  assert.match(aiTab, /source: "chat"/);
  assert.match(aiTab, /"aria-busy": isLoading/);
  assert.doesNotMatch(aiTab, /role: "status"/, 'the shared component owns the live region');
  assert.doesNotMatch(aiTab, /minHeight: "18px"/, 'no empty always-mounted status region reserves height');
  assert.ok(!aiTab.includes('animate-bounce'), 'the second dots spinner is gone');
});

test('composer and availability dot have accessible names', () => {
  const aiTab = aiTabSlice(readQbank());
  const actions = aiActionsSlice(readQbank());

  assert.match(aiTab, /"aria-label": "Ask about this question"/);
  assert.match(actions, /role: "img"/);
  assert.match(actions, /"aria-label": isAIAvailable \? "AI available" : "AI not configured"/);
  assert.doesNotMatch(actions, /role: "status"/, 'the dot is a label, not a second live region');
});

test('missing key renders a single setup state, not the tab body', () => {
  const src = readQbank();
  const aiTab = aiTabSlice(src);

  assert.equal((src.match(/AI Not Configured/g) || []).length, 1, 'one no-key state only');
  assert.match(aiTab, /!isAIAvailable && !explanationText && 0 === messages\.length && s\.jsxs\("div", \{/);
  // Saved chat/explanation content is not treated as visible without a key, so
  // the setup card is the only state even after the key is removed.
  assert.match(aiTab, /messages = isAIAvailable \? chatMessages : \[\]/);
  assert.match(aiTab, /explanationText = isAIAvailable \? aiExplanation\?\.text \|\| "" : ""/);
  assert.match(aiTab, /isAIAvailable && s\.jsxs\("div", \{\s*ref: messageListRef/);
  assert.match(aiTab, /isAIAvailable && s\.jsxs\("div", \{\s*className: "mm-ai-composer/);
  assert.match(aiTab, /onClick: onGenerateExplanation,\n\s+disabled: !isAIAvailable/);
});

test('draft resets when the question changes', () => {
  const src = readQbank();
  const aiTab = aiTabSlice(src);

  assert.match(aiTab, /questionId: questionId = null/);
  assert.match(aiTab, /setDraft\(""\)[\s\S]*?\}, \[ questionId \]\)/);
  const wired = src.match(/questionId: currentQuestion\?\.id,\n\s+isAIAvailable: aiChat\.isAIAvailable,/g) || [];
  assert.equal(wired.length, 3, 'all three session roots pass the question id');
});

test('both tab panels stay mounted and only the active one is tabbable', () => {
  const tabs = tabsSlice(readQbank());

  assert.match(tabs, /s\.jsxs\(s\.Fragment, \{/);
  assert.match(tabs, /hidden: "explanation" !== resolvedTab/);
  assert.match(tabs, /hidden: "ai" !== resolvedTab/);
  assert.match(tabs, /"aria-hidden": "explanation" !== resolvedTab/);
  assert.match(tabs, /"aria-hidden": "ai" !== resolvedTab/);
  assert.match(tabs, /display: "none"/);
  assert.ok(!tabs.includes('"ai" === resolvedTab ? ai :'), 'the AI panel is no longer conditionally mounted');
});

test('AI availability starts from the client and the poll refreshes it', () => {
  const src = readQbank();
  const chat = readAiSession();

  assert.equal(
    (src.match(/i\.useState\(\(\) => geminiClient\.isAvailable\(\)\)/g) || []).length,
    1,
    'the walkthrough controller'
  );
  assert.equal(
    (chat.match(/React\.useState\(\(\) => client\.isAvailable\(\)\)/g) || []).length,
    1,
    'the chat machine'
  );
  assert.equal(
    (src.match(/return subscribeAiSettingsPoll\(\(\) => setIsAIAvailable\(geminiClient\.isAvailable\(\)\)\);/g) || []).length,
    1,
    'the walkthrough availability refresh rides the shared AI-settings poller'
  );
  assert.equal(
    (chat.match(/setInterval\(\(\) => \{\s*setIsAIAvailable\(client\.isAvailable\(\)\);\s*\}, 3e3\)/g) || []).length,
    1,
    'the chat 3s refresh stays'
  );
});

test('session roots use the dynamic viewport and the composer respects the safe area', () => {
  const src = readQbank();

  assert.equal((src.match(/h-\[100dvh\]/g) || []).length, 3);
  // The Mingming navigator test pins this class; the root overrides it inline.
  const pinnedRoot = src.slice(src.indexOf('className: "h-screen flex flex-col"'));
  assert.match(pinnedRoot.slice(0, 900), /height: "100dvh"/);
  assert.match(src, /paddingTop: 0/);
  assert.match(src, /paddingBottom: "env\(safe-area-inset-bottom, 0px\)"/);
  const index = readIndex();
  assert.match(index, /width=device-width/);
  assert.match(index, /viewport-fit=cover/);
  // Chromium rejects interactive-widget; 100dvh handles the mobile keyboard.
  assert.doesNotMatch(index, /interactive-widget=/);
});

test('tab action buttons keep a 32px touch target', () => {
  assert.match(
    readCss(),
    /\.mm-ai-tab-action \{[\s\S]*?min-width: 32px;[\s\S]*?min-height: 32px;/
  );
});
