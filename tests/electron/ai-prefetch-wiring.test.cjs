const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

// qbank.js wiring for the AI prefetch step: per-bank Auto setting, tab
// auto-focus, background prefetch with abort, and the optional disk cache.
// Source-level assertions, matching the other qbank AI tests.

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const explanationHook = (src) =>
  sliceBetween(src, 'function useAiExplanation(', 'const aiWalkthroughHighlightClass');
const chatHook = (src) => sliceBetween(src, 'function useAiTutorChat(', 'function aiExplanationIdleState(');
const aiTabUi = (src) => sliceBetween(src, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');

const count = (src, pattern) => (src.match(pattern) || []).length;

test('the AI cache and per-bank preference modules are imported', () => {
  const src = readQbank();

  assert.match(
    src,
    /import \{ cacheKey, getCachedExplanation, putCachedExplanation, loadBankCache, persistExplanation, clearBankCache \} from "\.\/ai-explanation-cache\.js";/
  );
  assert.match(
    src,
    /import \{ isBankPrefetchEnabled, setBankAiSettings \} from "\.\/qbank-ai-map\.js";/
  );
});

test('all three session screens hold per-bank prefetch state and persist the toggle', () => {
  const src = readQbank();

  assert.equal(
    count(src, /\[prefetchEnabled, setPrefetchEnabled\] = i\.useState\(\(\) => isBankPrefetchEnabled\(progressKey\)\)/g),
    3,
    'one state per session screen, seeded from the bank key'
  );
  assert.equal(
    count(src, /setBankAiSettings\(progressKey, \{ prefetch: next \}\)/g),
    3,
    'the toggle writes through the per-bank AI map'
  );
  assert.equal(
    count(src, /prefetchEnabledRef\.current = next, setPrefetchEnabled\(next\)/g),
    3,
    'the toggle updates the ref and the state together'
  );
});

test('submitting auto-focuses the AI tab only when prefetch is enabled', () => {
  const src = readQbank();

  assert.equal(
    count(src, /useExplanationTabState\(isAnswered, prefetchEnabled \? "ai" : "explanation"\)/g),
    3,
    'every screen passes the prefetch-dependent preferred tab'
  );
});

test('prefetch stays inside the existing AI tab gate (no exam, no results, no preview)', () => {
  const src = readQbank();

  const gates = count(
    src,
    /prefetchEnabledForTab = prefetchEnabled && \("study" === mode \|\| isReviewMode\) && (?:uiPreferences|uiSettings)\.aiChatbot && !showResults && !previewMode/g
  );
  assert.equal(gates, 3, 'study/review only, AI tab on, results hidden, dashboard preview excluded');

  // The dashboard preview mounts a real session screen in study mode, so the
  // preview flag is the only thing that stops it from prefetching every
  // previewed question (correct answer + official explanation) to Gemini.
  assert.equal(
    count(src, /previewMode: previewMode = !1/g),
    3,
    'all three session screens receive the preview flag'
  );
  assert.match(
    src,
    /mode: "study",[\s\S]{0,400}previewMode: !0/,
    'the dashboard preview really mounts a session in study mode with the flag set'
  );
  assert.equal(count(src, /enabled: prefetchEnabledForTab/g), 3, 'the hook receives the gated setting');

  // The gate is unchanged and still controls the tab itself.
  assert.equal(
    count(
      src,
      /aiTabEnabled = isAnswered && \("study" === mode \|\| isReviewMode\) && (?:uiPreferences|uiSettings)\.aiChatbot && !showResults/g
    ),
    3
  );
});

test('references load on question load and the prefetch waits for them', () => {
  const src = readQbank();

  // Both session screens that own the reference fetch expose a ready key and
  // no longer wait for the answer (or an open library article).
  assert.equal(count(src, /\[referencesReadyKey, setReferencesReadyKey\] = i\.useState\(""\)/g), 2);
  assert.equal(count(src, /at\.debug\("AI references", \{/g), 2);
  assert.ok(count(src, /setReferencesReadyKey\(readyKey\)/g) >= 4);
  assert.ok(!src.includes('(isAnswered || isLibraryArticleOpen) && currentQuestionKey'));
  assert.ok(!src.includes('[ currentQuestion, currentQuestionKey, isAnswered, isLibraryArticleOpen, resolveDbId ]'));

  // The hook receives the ready key in every screen and the rendered prompt
  // still carries the references.
  assert.equal(count(src, /referencesReadyKey: referencesReadyKey,/g), 2);
  assert.match(src, /referencesReadyKey: currentQuestion \? String\(currentQuestion\.id \?\? ""\) : ""/);
  assert.match(src, /references: formatAiReferences\(referencesRef\.current\)/);
});

test('the AI tab header exposes Auto and Clear saved', () => {
  const ui = aiTabUi(readQbank());

  assert.match(ui, /prefetchEnabled: prefetchEnabled = !1/);
  assert.match(ui, /onTogglePrefetch: onTogglePrefetch/);
  assert.match(ui, /persistenceEnabled: persistenceEnabled = !1/);
  assert.match(ui, /onClearSaved: onClearSaved/);
  assert.match(ui, /children: "Auto"/);
  assert.match(ui, /title: "Always use AI explanation for this bank"/);
  assert.match(ui, /disabled: !isAIAvailable/);
  assert.match(ui, /persistenceEnabled && s\.jsx\("button", \{/);
  assert.match(ui, /children: "Clear saved"/);
  assert.match(ui, /title: "Clear saved AI explanations for this bank"/);
});

test('every AI tab mount receives the prefetch and persistence wiring', () => {
  const src = readQbank();

  for (const pattern of [
    /prefetchEnabled: prefetchEnabled,/g,
    /onTogglePrefetch: togglePrefetch/g,
    /persistenceEnabled: aiExplanation\.persistenceEnabled/g,
    /onClearSaved: aiExplanation\.clearSaved/g
  ]) {
    assert.equal(count(src, pattern), 3, `missing wiring for ${pattern}`);
  }
});

test('prefetch effect is opt-in, references-gated, availability-gated and aborts', () => {
  const hook = explanationHook(readQbank());

  assert.match(
    hook,
    /function useAiExplanation\(\{ context: context, bankKey: bankKey, dbId: dbId, references: references, referencesReadyKey: referencesReadyKey = null, library: library = null, libraryGrounding: libraryGrounding = !0, enabled: enabled = !1 \} = \{\}\)/
  );
  assert.match(hook, /if \(!enabled \|\| !cacheReady\) return/);
  assert.match(hook, /if \(!context\?\.questionId\) return/);
  assert.match(hook, /if \(referencesReadyKey !== null && referencesReadyKey !== questionId\)/);
  assert.match(hook, /if \(!geminiClient\.isAvailable\(\)\) return void at\.debug\("AI explanation prefetch skipped"/);
  assert.match(hook, /const controller = new AbortController\(\);/);
  assert.match(hook, /run\(!1, controller\.signal\);/);
  assert.match(hook, /return \(\) => controller\.abort\(\);/);
  assert.equal(
    count(hook, /run\(!1, controller\.signal\)/g),
    1,
    'the prefetch effect is the only automatic explanation call'
  );
  // The prefetch marker reports how many references the request will carry.
  assert.match(hook, /at\.debug\("AI explanation prefetch", \{/);
  assert.match(
    hook,
    /references: Array\.isArray\(referencesRef\.current\) \? referencesRef\.current\.length : 0/
  );
});

test('the explanation cache key covers the fully rendered prompt', () => {
  const hook = explanationHook(readQbank());

  // The rendered prompt is the key input: template, references, user message.
  assert.match(hook, /const renderedPrompt = renderPromptTemplate\(template, \{/);
  assert.match(hook, /references: formatAiReferences\(referencesRef\.current\)/);
  assert.match(hook, /user_message: ""/);
  assert.match(hook, /contextHash: fnv1aHash\(prompt \+ "\\u0000" \+ \(libraryKey \|\| ""\)\)/);
  assert.doesNotMatch(
    hook,
    /fnv1aHash\(builtContext\.text\)/,
    'the raw context text no longer decides the key'
  );

  // A cached entry reports the model that actually generated it, never the
  // model that happens to be current.
  assert.match(hook, /model: cached\.model \?\? null/);
  assert.match(hook, /model: result\.model \?\? ""/);
});

test('the explanation context is answer-independent so the prefetched entry survives submit', async () => {
  const src = readQbank();

  const contexts = src.match(/aiExplanationContext = [\s\S]*?\[prefetchEnabled/g) || [];
  assert.equal(contexts.length, 3, 'one explanation context per session screen');
  for (const block of contexts) {
    assert.doesNotMatch(
      block,
      /userAnswer|selectedAnswerText|isCorrect/,
      'the cache key must not change when the answer is submitted'
    );
  }
  assert.equal(count(src, /context: aiExplanationContext,/g), 3, 'the explanation hook uses the stable context');

  // The chat keeps its own answer-gated context.
  assert.equal(count(src, /aiContext = currentQuestion && isAnswered/g), 3);

  // Prefetch starts on question load, before submit, and only the question id
  // or the enabled flag restart it.
  const hook = explanationHook(src);
  assert.match(hook, /\}, \[ enabled, cacheReady, context\?\.questionId, referencesReadyKey, run \]\);/);

  // The stable context really has no user-answer section to hash.
  const { buildAiContext } = await import(
    pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'ai-context.js')).href
  );
  const built = buildAiContext({
    questionId: 'q1',
    questionText: '<p>Stem</p>',
    choices: [{ label: 'A', text: 'One' }],
    correctAnswer: 'A',
    explanation: '<p>Because</p>',
    labData: 'Na 140',
    hasImage: !0,
    discipline: 'D',
    system: 'S',
    topic: 'T'
  });
  assert.equal(built.included.userAnswer, false);
  assert.ok(!built.text.includes('Your answer'), 'no answer section in the prefetch context');
});

test('an external abort signal aborts the request and is detached afterwards', () => {
  const hook = explanationHook(readQbank());

  assert.match(hook, /const abortFromExternal = \(\) => controller\.abort\(\);/);
  assert.match(hook, /externalSignal\.addEventListener\("abort", abortFromExternal, \{ once: !0 \}\)/);
  assert.match(hook, /externalSignal\.removeEventListener\("abort", abortFromExternal\)/);
  assert.match(hook, /if \(externalSignal\.aborted\) return;/);
});

test('disk persistence loads once, gates prefetch on the merge and never breaks generation', () => {
  const hook = explanationHook(readQbank());

  assert.match(hook, /geminiClient\.getSettings\(\)\.persistExplanations === !0/);
  assert.match(hook, /loadBankCache\(dbId\)/);
  assert.match(hook, /loadedDbIdRef\.current === dbId/, 'one load per bank, not per render');
  assert.match(hook, /setCacheReady\(!0\)/, 'the merge releases the prefetch wait');
  assert.match(hook, /persistExplanation\(dbIdRef\.current, key, entry\)\.catch\(\(\) => \{\}\)/);
  assert.match(hook, /key && putCachedExplanation\(key, entry\)/, 'memory is written before disk');

  // No modal or state error for a failed disk write; the result is ignored.
  assert.doesNotMatch(hook, /ConfirmationModal|showModal/);
});

test('clearSaved clears the bank cache and resets the card', () => {
  const hook = explanationHook(readQbank());

  assert.match(hook, /const clearSaved = i\.useCallback\(async \(\) => \{/);
  assert.match(hook, /await clearBankCache\(dbIdRef\.current, bankKeyRef\.current\)/);
  assert.match(hook, /setState\(aiExplanationIdleState\(\)\)/);
  assert.match(hook, /clearSaved: clearSaved/);
  assert.match(hook, /persistenceEnabled: persistenceEnabled/);
});

test('chat is never persisted', () => {
  const chat = chatHook(readQbank());

  assert.doesNotMatch(chat, /persistExplanation|loadBankCache|clearBankCache/);
  assert.doesNotMatch(explanationHook(readQbank()), /setMessages/);
});
