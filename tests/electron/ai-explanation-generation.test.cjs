const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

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
  sliceBetween(src, 'function aiExplanationIdleState(', 'const aiWalkthroughHighlightClass');

test('AI explanation hook is manual, bounded, prompt-driven and cached', () => {
  const src = readQbank();
  const hook = explanationHook(src);

  assert.match(src, /import \{ buildAiContext \} from "\.\/ai-context\.js";/);
  assert.match(
    src,
    /import \{ PROMPT_IDS, getPromptTemplate, renderPromptTemplate, promptHash \} from "\.\/ai-prompt-registry\.js";/
  );
  assert.match(
    src,
    /import \{ cacheKey, getCachedExplanation, putCachedExplanation, loadBankCache, persistExplanation, clearBankCache, modeHash, stableHash, pinBankCache \} from "\.\/ai-explanation-cache\.js";/
  );

  assert.match(
    hook,
    /function useAiExplanation\(\{ context: context, bankKey: bankKey, dbId: dbId, references: references, referencesReadyKey: referencesReadyKey = null, library: library = null, libraryGrounding: libraryGrounding = !0, onlineSession: onlineSession = null, enabled: enabled = !1 \} = \{\}\)/
  );
  // State shape.
  for (const field of ['status: "idle"', 'text: ""', 'error: null', 'truncated: !1', 'usage: null', 'model: null']) {
    assert.ok(hook.includes(field), `state keeps ${field}`);
  }

  // Guards: no context or no key means no request.
  assert.match(hook, /if \(!questionContext\) return void setState/);
  assert.match(hook, /if \(!geminiClient\.isAvailable\(\)\) return void setState/);

  // Bounded context, editable template, exact variables. The hook reads the
  // stable (answer-independent) context and renders the prompt from it.
  assert.match(hook, /const questionContext = contextRef\.current;/);
  assert.match(hook, /getPromptTemplate\(PROMPT_IDS\.EXPLANATION_STYLE\)/);
  assert.match(hook, /renderPromptTemplate\(template, \{/);
  assert.match(hook, /question: questionContext\.questionText/);
  assert.match(hook, /options: optionsText/);
  assert.match(hook, /correct_answer: questionContext\.correctAnswer/);
  assert.match(hook, /references: formatAiReferences\(referencesRef\.current\)/);
  assert.match(hook, /user_message: ""/);

  // Cache identity: bank db id, question, prompt template, requested model and
  // mode hash. References/grounding/library live in provenance, not identity.
  const keyBlock = sliceBetween(hook, 'const key = cacheKey({', '});');
  assert.match(keyBlock, /bankKey: dbIdRef\.current \|\| ""/);
  assert.doesNotMatch(keyBlock, /bankKeyRef\.current|progressKey/, 'never the display-name-derived progress key');
  assert.match(keyBlock, /questionId: questionContext\.questionId/);
  assert.match(keyBlock, /promptHash: hash/);
  assert.match(keyBlock, /model: preferredModel/);
  assert.match(keyBlock, /contextHash: modeSignature/);
  assert.doesNotMatch(keyBlock, /references|libraryKey|grounding|librarySession|result\.model|prompt \+/, 'identity ignores provenance and the served model');
  assert.match(hook, /const preferredModel = String\(geminiClient\.getSettings\(\)\.preferredModel \|\| ""\)\.trim\(\) \|\| "auto";/);
  assert.match(
    hook,
    /const modeSignature = modeHash\(\{\s*independentReview: independentReview,\s*conciseExplanations: conciseExplanation,\s*sendImages: sendImages\s*\}\);/
  );
  // Provenance records the variant so a late reference list or a library that
  // finishes registering still reuses the answer.
  assert.match(hook, /const contextSignature = stableHash\(JSON\.stringify\(\[/);
  assert.match(hook, /const referencesSignature = stableHash\(formatAiReferences\(referencesRef\.current\)\);/);
  assert.match(hook, /const provenance = \{/);
  for (const field of ['contextSignature: contextSignature', 'referencesSignature: referencesSignature', 'libraryKey: libraryAtSend ?', 'grounding: !!librarySession', 'model: preferredModel']) {
    assert.ok(hook.includes(field), `provenance keeps ${field}`);
  }
  assert.match(hook, /getCachedExplanation\(key, provenance\)/);
  assert.match(hook, /generateChatResponseDetailed\(prompt, \[\], \{/);
  assert.match(hook, /maxOutputTokens: 4096/);
  assert.match(hook, /questionHtml: questionContext\.questionText/);
  assert.match(hook, /imageUrls: questionContext\.imageUrls \|\| \[\]/);
  assert.match(hook, /signal: controller\.signal/);
  assert.match(hook, /const entry = \{/);
  assert.match(hook, /provenance: \{\s*\.\.\.provenance,\s*model: result\.model \|\| preferredModel,\s*createdAt: createdAt\s*\}/);
  assert.match(hook, /key && putCachedExplanation\(key, entry\)/);
  assert.match(hook, /qid: questionContext\.questionId/);
  assert.match(hook, /tokens: result\.usage\?\.totalTokenCount/);
  assert.match(hook, /truncated: !!result\.truncated/);

  // One request at a time, cancelled on reset and on question change.
  assert.match(hook, /new AbortController\(\)/);
  assert.match(hook, /abortRef\.current && abortRef\.current\.abort\(\)/);
  assert.match(hook, /\[ context\?\.questionId \]/);

  // Prefetch stays opt-in and gated, disk persistence is explicit, and the
  // chat is never pushed into or persisted by the explanation hook.
  assert.match(hook, /if \(!enabled \|\| !cacheReady\) return/);
  assert.match(hook, /if \(!context\?\.questionId\) return/);
  assert.match(hook, /run\(!1, controller\.signal\);/);
  assert.match(hook, /loadBankCache\(dbId\)/);
  assert.match(hook, /persistExplanation\(dbIdRef\.current, key, entry\)/);
  assert.match(hook, /geminiClient\.getSettings\(\)\.persistExplanations === !0/);
  assert.doesNotMatch(hook, /setMessages|saveChatHistory/);
  assert.doesNotMatch(hook, /stream: !0/);
  assert.doesNotMatch(hook, /i\.useEffect\(\(\) => \{\s*generate\(\)/);
});

test('AI explanation grounds through the confined library session', () => {
  const src = readQbank();
  const hook = explanationHook(src);

  // Session creation is per request, from the resolved selection only.
  assert.match(hook, /librarySession = createLibraryToolSession\(\{/);
  assert.match(hook, /dbId: String\(selectedLibrary\.dbId\)/);
  assert.match(hook, /invoke: \(cmd, args\) => dbInvoke\(cmd, args\?\.req \?\? args\)/);
  assert.match(hook, /limits: \{ maxCalls: 4, maxTotalChars: 20000, maxArticleChars: 12000 \}/);
  assert.match(
    hook,
    /const canGround = !!selectedLibrary && !selection\?\.busy && selectedLibrary\.key === selection\?\.libraryKey && !!selectedLibrary\.dbId && libraryGroundingRef\.current !== !1;/
  );

  // Declarations come from the shared builder, never a hardcoded tool name.
  assert.match(hook, /const tools = router \? router\.declarations\(\) : void 0;/);
  assert.match(hook, /tools: tools,/);
  assert.match(hook, /maxToolRounds: 3/);
  assert.match(hook, /forceFirstToolCall: !!router,/);
  assert.match(hook, /executeTool: executeTool,/);
  assert.match(hook, /onToolCall: onToolCall,/);
  assert.match(hook, /onToolResult: onToolResult/);

  // The hint is appended after rendering, never put into the template.
  assert.match(hook, /const groundingHint = \[/);
  assert.match(
    hook,
    /libraryAtSend\?\.libraryName \? buildLibraryGroundingHint\(libraryAtSend\.libraryName\) : ""/
  );
  assert.match(hook, /onlineAtSend \? buildOnlineGroundingHint\(\) : ""/);
  assert.match(hook, /\]\.filter\(Boolean\)\.join\("\\n\\n"\)/);
  assert.match(hook, /const prompt = \(groundingHint \? `\$\{renderedPrompt\}\\n\\n\$\{groundingHint\}` : renderedPrompt\) \+ lengthOverride \+ figureRule;/);

  // Citations come only from docs retrieved in this request, split by source.
  assert.match(hook, /buildCitationChips\(result\.text, localDocs, \{/);
  assert.match(hook, /onlineCitationChips\(result\.text, retrievedDocs\.filter\(doc => doc\?\.source === "online"\)\)/);

  // Sessions and tool details are logged as metadata only.
  assert.match(hook, /at\.info\("AI library tool session created", \{ dbId: librarySession\.dbId \}, "AI"\)/);
  assert.match(hook, /at\.info\("AI library tool session dropped", \{ dbId: librarySession\.dbId \}, "AI"\)/);
  assert.match(hook, /at\.info\("AI explanation tools", \{ count: tools\.length \}, "AI"\)/);
  assert.match(hook, /at\.info\("AI explanation ready", \{/);
  assert.match(hook, /at\.info\("AI explanation cache hit", \{/);
});

test('AI explanation routes over the local library and the online session', () => {
  const src = readQbank();
  const hook = explanationHook(src);

  // The same shared online session the chat gets, read at request time.
  assert.match(hook, /const onlineSessionRef = i\.useRef\(onlineSession\);/);
  assert.match(hook, /onlineSessionRef\.current = onlineSession;/);
  assert.match(hook, /const onlineAtSend = onlineSessionRef\.current \|\| null;/);

  // One router over both confined sessions, local first.
  const routerBlock = sliceBetween(hook, 'if (librarySession || onlineAtSend) {', 'const libraryAtSend');
  assert.match(routerBlock, /router = createAiToolRouter\(\{/);
  assert.match(routerBlock, /signal: controller\.signal/);
  assert.match(routerBlock, /source: "local", session: librarySession, declarations: buildLibraryToolDeclarations\(\)/);
  assert.match(routerBlock, /source: "online", session: onlineAtSend, declarations: buildOnlineToolDeclarations\(\)/);

  // Executed through the router, never a session directly.
  assert.match(hook, /const owner = router\.sourceOf\(name\);/);
  assert.match(hook, /const outcome = await router\.execute\(name, args\);/);
  assert.doesNotMatch(hook, /librarySession\.execute\(/);
  assert.match(hook, /dbId: owner === "local" \? librarySession\?\.dbId : void 0/);

  // Online counters are exposed for the merged diagnostics rows.
  assert.match(hook, /onlineStats: \{ enabled: !!onlineSession, \.\.\.onlineStats \},/);
  assert.match(hook, /normalizeOnlineErrorCode\(outcome\?\.code\)/);

  // Dropped when the request settles.
  const finallyBlock = sliceBetween(hook, '} finally {', '}, []);');
  assert.match(finallyBlock, /router = null/);

  // The web build never has an online session: the hook only uses what it is
  // given, and the gate that creates one requires the Tauri bridge.
  assert.doesNotMatch(hook, /createOnlineToolSession\(/);
  assert.match(src, /geminiClient\.getSettings\(\)\.onlineSources === !0 && isAiLibraryAvailable\(\)/);
});

test('merged chips: local ids stay local, online ids need a retrieved document', async () => {
  const src = readQbank();
  const helper = sliceBetween(src, 'function onlineCitationChips(', 'function citationChipTitle(');
  const { extractOnlineCitedIds } = await import(
    pathToFileURL(path.join(process.cwd(), 'public', 'assets', 'ai-online-tools.js')).href
  );
  // eslint-disable-next-line no-new-func
  const onlineCitationChips = new Function('extractOnlineCitedIds', `${helper}; return onlineCitationChips;`)(extractOnlineCitedIds);

  const retrieved = [
    { source: 'local', docId: '123', title: 'A library article' },
    { source: 'online', docId: '123', kind: 'pubmed', pmid: '123', title: 'A paper' },
    { source: 'online', docId: 'PMC456', kind: 'pmc', pmcid: 'PMC456', title: 'A full text' }
  ];
  const text = 'See [pmid:123], [pmcid:PMC456] and [pmid:999].';
  const chips = onlineCitationChips(text, retrieved);

  assert.deepEqual(chips.map(chip => chip.docId), ['123', 'PMC456'], 'an unretrieved id is dropped');
  assert.ok(chips.every(chip => chip.source === 'online'), 'a local document never becomes an online chip');
  assert.equal(chips[0].kind, 'pubmed');
  assert.equal(chips[0].url, 'https://pubmed.ncbi.nlm.nih.gov/123/');
  assert.equal(chips[1].kind, 'pmc');
  assert.equal(chips[1].url, 'https://www.ncbi.nlm.nih.gov/pmc/articles/PMC456/');
  assert.deepEqual(onlineCitationChips('no ids', retrieved), []);
});

test('AI tab renders the explanation card above the chat with every state', () => {
  const src = readQbank();
  const ui = sliceBetween(src, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');

  assert.match(ui, /aiExplanation: aiExplanation = null/);
  assert.match(ui, /onGenerateExplanation: onGenerateExplanation/);
  assert.match(ui, /onRegenerateExplanation: onRegenerateExplanation/);

  for (const state of ['idle', 'loading', 'ready', 'error']) {
    assert.ok(ui.includes(`"${state}" === explanationStatus`), `renders the ${state} state`);
  }
  assert.match(ui, /Generate AI explanation/);
  assert.match(ui, /Generating AI explanation/);
  assert.match(ui, /children: "AI Explanation"/);
  assert.match(ui, /children: "AI-generated"/);
  assert.match(ui, /children: "Truncated"/);
  assert.match(ui, /children: explanationCopied \? "Copied" : "Copy"/);
  assert.match(ui, /children: "Regenerate"/);
  assert.match(ui, /children: "Retry"/);
  assert.match(ui, /RenderAIMessageMarkdown\(explanationText, \{ quoteMarks: explanationQuote\?\.marks \}\)/);
  assert.match(ui, /explanationToolActivity \? explanationToolActivity\.label : "Generating AI explanation\.\.\."/);
  assert.match(ui, /citations: explanationCitations/);
  assert.match(ui, /explanationCitations = Array\.isArray\(aiExplanation\?\.citations\) \? aiExplanation\.citations : \[\]/);

  // The card sits before the message list; the chat stays below it.
  assert.ok(
    ui.indexOf('children: "AI Explanation"') < ui.indexOf('messages.map(message =>'),
    'explanation card comes before the chat messages'
  );
});

test('all three session screens wire the explanation hook into the gated AI tab', () => {
  const src = readQbank();

  const hookMounts = src.match(/aiExplanation = useAiExplanation\(\{[\s\S]*?\}\)/g) || [];
  assert.equal(hookMounts.length, 3, 'one hook per session screen');

  assert.equal(
    hookMounts.filter(block => /bankKey: progressKey/.test(block)).length,
    3,
    'the established per-bank progress key is reused'
  );
  assert.equal(
    hookMounts.filter(block => /dbId: contentDbIdForPath\(dbPath\)/.test(block)).length,
    3,
    'the content database id comes from the resource path'
  );
  assert.equal(
    hookMounts.filter(block => /references: referencesByQuestionId\[currentQuestionKey\] \|\| \[\]/.test(block)).length,
    2,
    'UWorld and Mingming pass the panel references'
  );
  assert.equal(
    hookMounts.filter(block => /references: \[\]/.test(block)).length,
    1,
    'Amboss has no reference list and passes an empty one'
  );

  assert.equal(
    hookMounts.filter(block => /onlineSession: onlineChatSession/.test(block)).length,
    3,
    'every session screen shares its online session with the explanation'
  );

  const tabProps = src.match(
    /aiExplanation: aiExplanation,\s*onGenerateExplanation: aiExplanation\.generate,\s*onRegenerateExplanation: aiExplanation\.regenerate/g
  ) || [];
  assert.equal(tabProps.length, 3, 'every AI tab mount receives state and handlers');

  const chatContexts = src.match(/aiContext && aiChat\.setContext\(aiContext\)/g) || [];
  assert.equal(chatContexts.length, 3, 'the AI explanation uses the chat question context');

  const gates = src.match(
    /aiTabEnabled = isAnswered && \("study" === mode \|\| isReviewMode\) && (?:uiPreferences|uiSettings)\.aiChatbot && !showResults/g
  ) || [];
  assert.equal(gates.length, 3, 'generation stays behind the existing AI tab gate');
});
