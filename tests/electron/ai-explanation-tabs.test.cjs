const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

// Step B1 of the AI tab spec: chat lives in a tab beside Explanation, not in
// the floating overlay. The chat hook stays in each session screen so a tab
// switch cannot drop the conversation.
test('explanation tabs replace the floating AI chat overlay', () => {
  const src = readQbank();

  assert.match(src, /function ExplanationTabs\(\{/);
  assert.match(src, /function AiTabContent\(\{/);
  assert.ok(!src.includes('AiChatPanel'), 'AiChatPanel and its three mounts are gone');
  assert.ok(!src.includes('isCompactWindow'), 'the compact fullscreen chat mode is gone');
  assert.match(src, /role: "tablist"/);
  assert.match(src, /role: "tabpanel"/);
  assert.match(src, /"aria-selected":/);
  assert.match(src, /"aria-controls":/);
  assert.match(src, /baseId = i\.useId\(\)/);
});

test('AI tab reuses the existing markdown renderer and settings deep link', () => {
  const src = readQbank();

  assert.match(src, /import \{ RenderAIMessageMarkdown \} from "\.\/ai-markdown\.js";/);
  // The assistant bubble is the only place the tab renders markdown.
  const aiTab = src.slice(src.indexOf('function AiTabContent('), src.indexOf('// ---- Question Display & Chat Panel ----'));
  assert.match(aiTab, /RenderAIMessageMarkdown\(message\.content, \{ quoteMarks: messageQuotes\.get\(message\.id\)\?\.marks \}\)/);
  assert.match(aiTab, /openPreferenceSettings\("ai"\)/);
  assert.match(aiTab, /Add your Gemini API key in Settings → AI/);
  assert.match(aiTab, /suggestedQuestions\.map/);
  assert.match(aiTab, /"Enter" === e\.key && !e\.shiftKey/);
});

test('all three session screens keep the chat hook and gate the AI tab', () => {
  const src = readQbank();
  const hookMounts = src.match(/aiChat = useAiTutorChat\(\{ library: aiLibrary, chatScope: progressKey, questionId: currentQuestion\?\.id, onlineSession: onlineChatSession \}\)/g) || [];
  const prefetchTabStates = src.match(/useExplanationTabState\(isAnswered, prefetchEnabled \? "ai" : "explanation"\)/g) || [];

  assert.equal(hookMounts.length, 3, 'one hook per session screen');
  assert.equal(prefetchTabStates.length, 3, 'tab state is hoisted in each session screen');
  assert.match(
    src,
    /function useExplanationTabState\(isAnswered, preferredTab = "explanation"\)/,
    'the default preferred tab stays the official explanation'
  );
  assert.ok(
    src.includes('prefetchEnabled ? "ai" : "explanation"'),
    'the per-bank prefetch setting selects the AI tab, otherwise the explanation tab'
  );
  assert.ok(
    src.includes('isAnswered && ("study" === mode || isReviewMode) && uiPreferences.aiChatbot && !showResults'),
    'Amboss and Mingming gate'
  );
  assert.ok(
    src.includes('isAnswered && ("study" === mode || isReviewMode) && uiSettings.aiChatbot && !showResults'),
    'NBME gate: no AI tab in an exam block'
  );
  assert.match(src, /function AiWalkthroughControls\(/);
});

test('Amboss AI tab renders even when the explanation is split per option', () => {
  const src = readQbank();

  // The tab is gated by the AI gate only; the general-explanation conditions
  // stay on the plain (no-AI) branch.
  assert.match(
    src,
    /\(aiTabEnabled \|\| plainExplanationEligible\) && \(aiTabEnabled \? s\.jsxs\(ExplanationTabs,/,
    'AI tab must not depend on perOptionExplanationCount or a single explanation string'
  );
  assert.match(
    src,
    /plainExplanationEligible = \("study" === mode \|\| isReviewMode\) && isAnswered && !perOptionExplanationCount && !!currentQuestion\?\.explanation/,
    'the plain explanation block keeps its original skip conditions'
  );
  assert.ok(src.includes('Per-option explanations are shown with each answer choice.'));
  assert.ok(src.includes('No explanation available for this question.'));
});

test('explanation panels accept the AI tab and the Mingming screen hoists its state', () => {
  const src = readQbank();
  const signatureOf = (name) => {
    const start = src.indexOf(`function ${name}(`);
    const end = src.indexOf(') {', start);
    return src.slice(start, end);
  };
  const aiProps = 'aiContent: aiContent, activeTab: activeTab, onTabChange: onTabChange';

  assert.ok(signatureOf('NbmeExplanationPanel').includes(aiProps));
  assert.ok(signatureOf('ReviewExplanationPanel').includes(aiProps));
  assert.ok(signatureOf('QuestionStemAndChoices').includes(aiProps));

  const reviewMounts = src.match(/s\.jsx\(ReviewExplanationPanel, \{/g) || [];
  assert.equal(reviewMounts.length, 2, 'inline and split ReviewExplanationPanel mounts');

  const mingming = src.slice(src.indexOf('function MingmingSessionScreen('));
  assert.match(mingming, /\[explanationTab, setExplanationTab\] = useExplanationTabState\(isAnswered, prefetchEnabled \? "ai" : "explanation"\)/);
  assert.equal((mingming.match(/activeTab: explanationTab/g) || []).length, 2);
});
