// qbank-ai-ui.test.cjs -- source anchors for the AI tab UI audit fixes.
//
// qbank.js imports the real vendor facade at load time, so these are
// source-shape assertions, not rendered-DOM tests. Each one pins a regression
// that is easy to reintroduce: the phone layout of the in-session library
// window, the IME guard, a refused send keeping its draft, the composer state
// while an explanation runs, and the confirmed clear of saved explanations.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

function sliceBetween(source, startAnchor, endAnchor) {
    const start = source.indexOf(startAnchor);
    assert.ok(start >= 0, `${startAnchor} is present`);
    const end = source.indexOf(endAnchor, start + startAnchor.length);
    assert.ok(end > start, `${startAnchor} ends before ${endAnchor}`);
    return source.slice(start, end);
}

const aiTabContent = () => sliceBetween(QBNK, 'function AiTabContent(', 'function AiTabActions(');
const aiTabActions = () => sliceBetween(QBNK, 'function AiTabActions(', '// ---- Question Display & Chat Panel ----');
const explanationHook = () => sliceBetween(QBNK, 'function useAiExplanation(', 'const aiWalkthroughHighlightClass');
const articleReaderModal = () => sliceBetween(QBNK, 'function ArticleReaderModal(', 'function LargestRemainderPercents(');

// ---- in-session library window on phones --------------------------------

test('the library window goes full-screen under 768px and clamps on resize', () => {
    const modal = articleReaderModal();

    // The width is real state, not a one-off read at open time.
    assert.match(modal, /\[viewportWidth, setViewportWidth\] = i\.useState\(\(\) => "undefined" == typeof window \? 1024 : window\.innerWidth\)/);

    // Opening on a phone maximizes instead of keeping a 310px window with a
    // 280px fixed sidebar.
    assert.match(modal, /if \(width < 768\) \{/);
    assert.match(modal, /phoneLayoutRef\.current = !0, setIsMaximized\(!0\);/);

    // A later resize re-clamps the floating rect into the viewport.
    assert.match(modal, /window\.addEventListener\("resize", handleViewportResize\)/);
    assert.match(modal, /const w = Math\.min\(rect\.w, Math\.max\(320, width - 16\)\), h = Math\.min\(rect\.h, Math\.max\(240, height - 16\)\);/);
    assert.match(modal, /x: Math\.max\(0, Math\.min\(rect\.x, width - w\)\),\s*y: Math\.max\(0, Math\.min\(rect\.y, height - h\)\),/);

    // Desktop keeps its original centered 900x600-capped rect.
    assert.match(modal, /const w = Math\.min\(900, width - 80\), h = Math\.min\(600, height - 80\);/);
});

test('the TOC sidebar is a toggleable drawer under 640px', () => {
    const modal = articleReaderModal();

    assert.match(modal, /isPhoneViewport = viewportWidth < 640/);
    assert.match(modal, /isPhoneViewport && s\.jsx\("button", \{/);
    assert.match(modal, /"aria-expanded": isTocDrawerOpen/);
    assert.match(modal, /"aria-label": isTocDrawerOpen \? "Hide table of contents" : "Show table of contents"/);

    // Hidden until toggled, then an overlay above the article, with a
    // backdrop and no resize handle.
    assert.match(modal, /\(!isPhoneViewport \|\| isTocDrawerOpen\) && s\.jsxs\("div", \{/);
    assert.match(modal, /isPhoneViewport && isTocDrawerOpen && s\.jsx\("div", \{/);
    assert.match(modal, /!isPhoneViewport && s\.jsx\("div", \{\s*className: "w-1 shrink-0 cursor-col-resize/);
    assert.match(modal, /className: "flex flex-1 overflow-hidden relative"/);

    // Picking an article closes the drawer; browsing a category keeps it.
    assert.match(modal, /e\.docId && isPhoneViewport && setIsTocDrawerOpen\(!1\), handleTocEntryClick\(e\);/);
});

// ---- composer ----------------------------------------------------------

test('Enter during an IME composition never sends', () => {
    const tab = aiTabContent();
    const handler = sliceBetween(tab, 'handleKeyDown = e =>', 'handleScroll');

    assert.match(handler, /const composing = e\.nativeEvent\?\.isComposing \|\| 229 === e\.keyCode;/);
    assert.match(handler, /"Enter" === e\.key && !e\.shiftKey && !composing && \(e\.preventDefault\(\), sendMessage\(\)\);/);
    assert.ok(
        handler.indexOf('const composing') < handler.indexOf('e.preventDefault()'),
        'the composition guard is read before the default is prevented'
    );
});

test('a refused send keeps the draft', () => {
    const tab = aiTabContent();

    assert.match(tab, /const sent = onSendMessage\(text\);/);
    assert.match(tab, /sent && \(setDraft\(""\), textareaRef\.current && \(textareaRef\.current\.style\.height = "auto"\)\);/);
    assert.doesNotMatch(tab, /onSendMessage\(text\), setDraft/, 'the draft is never cleared unconditionally');
});

test('the explanation run never takes over the composer', () => {
    const tab = aiTabContent();

    // The textarea is only locked by a chat request.
    assert.match(tab, /disabled: isLoading \|\| !isAIAvailable/);
    assert.doesNotMatch(tab, /disabled: isLoading \|\| explanationRunning/);

    // Send stays in the field while the explanation runs; the card owns Stop.
    assert.match(tab, /isLoading \? s\.jsx\("button", \{/);
    assert.doesNotMatch(tab, /isLoading \|\| explanationRunning \?/);
    assert.match(tab, /: s\.jsx\("button", \{\s*type: "button",\s*onClick: sendMessage,/);

    const stop = sliceBetween(tab, 'isLoading ? s.jsx("button", {', ': s.jsx("button", {');
    assert.match(stop, /background: "var\(--mm-exp-accent\)"/);
    assert.match(stop, /color: "var\(--mm-exp-accent-ink, var\(--primary-foreground, #fff\)\)"/);

    assert.match(tab, /explanationRunning && "function" == typeof onStopExplanation && s\.jsx\("button", \{/);
    assert.match(tab, /"aria-label": "Stop AI explanation"/);
});

// ---- clearing saved explanations ---------------------------------------

test('a failed clear keeps the diagnostics state and returns its error', () => {
    const hook = explanationHook();
    const clear = sliceBetween(hook, 'const clearSaved = i.useCallback', 'return {');

    // Scoped by bank db id only (no unscoped/mismatched fallback key).
    assert.match(clear, /const result = await clearBankCache\(dbIdRef\.current\);/);
    assert.doesNotMatch(clear, /bankKeyRef\.current/);
    assert.match(clear, /if \(result\?\.error\) return result;/);

    const failure = clear.indexOf('if (result?.error) return result;');
    for (const reset of [ 'setToolStats(emptyToolStats())', 'setOnlineStats(emptyOnlineStats())', 'setCacheWrite({ status: "cleared"', 'setState(aiExplanationIdleState())' ]) {
        assert.ok(failure < clear.indexOf(reset), `${reset} only runs after a successful clear`);
    }
    assert.match(clear, /return result;/);
});

test('the clear button confirms, awaits and reports the result', () => {
    const actions = aiTabActions();

    assert.match(actions, /const \[isClearSavedOpen, setIsClearSavedOpen\] = i\.useState\(!1\)/);
    assert.match(actions, /onClick: requestClearSaved/);
    assert.doesNotMatch(actions, /onClick: onClearSaved/, 'the destructive action is never direct');

    assert.match(actions, /const result = await onClearSaved\?\.\(\);/);
    assert.match(actions, /result\?\.error \? it\.error\(`Could not clear saved AI explanations: \$\{result\.error\}`\) : it\.success\("Saved AI explanations cleared"\);/);
    assert.ok(
        actions.indexOf('await onClearSaved?.()') < actions.indexOf('it.success("Saved AI explanations cleared")'),
        'the toast reports the awaited result'
    );

    assert.match(actions, /isOpen: isClearSavedOpen/);
    assert.match(actions, /onConfirm: confirmClearSaved/);
    assert.match(actions, /onCancel: \(\) => setIsClearSavedOpen\(!1\)/);
});

// ---- quote sources, fallback references, evidence summary ---------------

function loadModule(relativePath) {
    return import(pathToFileURL(path.join(process.cwd(), relativePath)).href);
}

// The quote model is pure apart from its collaborators: evaluate the real
// buildLibraryQuoteAnnotation + buildExplanationQuote from qbank.js with the
// real shared helpers, so the test exercises the same code the hook runs.
async function loadQuoteModel() {
    const { mergeIndexedSources, quoteSourceIds, buildConsultedLines } = await loadModule('public/assets/ai-answer-sources.js');
    const { annotateLibraryQuotes } = await loadModule('public/assets/ai-quote-highlight.js');
    const helpers = sliceBetween(QBNK, 'const QUOTE_LINE_MAX = 80;', '// Render-time annotation for a chat message');
    // eslint-disable-next-line no-new-func
    return new Function(
        'annotateLibraryQuotes',
        'mergeIndexedSources',
        'quoteSourceIds',
        'buildConsultedLines',
        `${helpers}; return { buildLibraryQuoteAnnotation, buildExplanationQuote };`
    )(annotateLibraryQuotes, mergeIndexedSources, quoteSourceIds, buildConsultedLines);
}

const onlineSessionStub = (text) => ({
    getIndexedSources: (ids) => ids.map((id) => ({ docId: id, title: 'Abstract', text })),
});

const onlineRetrieved = [{ docId: 'pmid:42', source: 'online', title: 'Trial', pmid: '42', read: true }];

test('an online source quote verifies through the explanation quote model', async () => {
    const { buildExplanationQuote } = await loadQuoteModel();
    const onlineSession = onlineSessionStub('Patients improved significantly after treatment.');

    const { quote } = buildExplanationQuote(
        'The trial was clear: "patients improved significantly after treatment" in this cohort.',
        { librarySession: null, onlineSession, retrievedDocs: onlineRetrieved, citations: [] }
    );

    assert.ok(quote.sources >= 1, 'the online session supplied a source');
    assert.ok(quote.matched >= 1, 'the online quote verified');
    assert.ok(quote.marks.length >= 1, 'the verified online quote is marked');
});

test('consulted lines fill in only when the answer has no reference', async () => {
    const { buildExplanationQuote } = await loadQuoteModel();
    const onlineSession = onlineSessionStub('Patients improved significantly after treatment.');
    const answer = 'The evidence is limited.';

    const fallback = buildExplanationQuote(answer, { librarySession: null, onlineSession, retrievedDocs: onlineRetrieved, citations: [] }).quote;
    assert.deepEqual(fallback.lines, [ 'Consulted: Trial - PubMed PMID 42' ], 'a citation-less answer lists what was read');

    const cited = buildExplanationQuote(answer, { librarySession: null, onlineSession, retrievedDocs: onlineRetrieved, citations: [ { docId: 'pmid:42' } ] }).quote;
    assert.equal(cited.lines.length, 0, 'an existing citation suppresses the fallback');

    const quoted = buildExplanationQuote('> patients improved significantly after treatment', { librarySession: null, onlineSession, retrievedDocs: onlineRetrieved, citations: [] }).quote;
    assert.ok(quoted.lines.length > 0, 'a verified blockquote owns a line');
    assert.ok(!quoted.lines.some((line) => line.startsWith('Consulted:')), 'a quote line suppresses the fallback');
});

test('the quote model merges both sessions and keeps citation ids', async () => {
    const { buildExplanationQuote } = await loadQuoteModel();
    const localSession = {
        getIndexedSources: (ids) => ids.map((id) => ({ docId: id, title: 'Library', text: 'local passage text' })),
    };
    const onlineSession = onlineSessionStub('online passage text');

    const out = buildExplanationQuote('plain answer', {
        librarySession: localSession,
        onlineSession,
        retrievedDocs: [
            { docId: '7', source: 'local', title: 'Local', read: true },
            { docId: 'pmid:42', source: 'online', title: 'Trial', pmid: '42', read: true },
        ],
        citations: [ { docId: 'pmid:42' }, { docId: '' } ],
    });

    assert.deepEqual(out.citationDocIds, [ 'pmid:42' ]);
    assert.equal(out.quote.sources, 2, 'both sessions contributed their indexed text');
});

test('the evidence summary is diagnostics only and logged with the ready line', () => {
    const call = sliceBetween(QBNK, 'const evidenceReport = checkAnswerEvidence({', '});');
    assert.match(call, /text: result\.text \?\? ""/);
    assert.match(call, /citations: citationDocIds/);
    assert.match(call, /retrieved: retrievedDocs/);
    assert.match(call, /quote: quote/);
    assert.match(call, /toolsAvailable: !!router/);

    const ready = sliceBetween(QBNK, 'at.info("AI explanation ready", {', '}, "AI");');
    assert.match(ready, /evidence: evidenceReport\.status/);
    assert.match(ready, /evidenceReasons: evidenceReport\.reasons\.length/);

    // No repair round and no UI: the report is never fed back into the run.
    const block = sliceBetween(QBNK, 'const evidenceReport = checkAnswerEvidence({', 'const seedId =');
    assert.doesNotMatch(block, /needsRepair|generateChatResponse|setState/);
});

test('the explanation quote sources are both sessions, not the library alone', () => {
    const block = sliceBetween(QBNK, 'const { quote, citationDocIds } = buildExplanationQuote(', '// Counts only');

    assert.match(block, /librarySession: librarySession,/);
    assert.match(block, /onlineSession: onlineAtSend,/);
    assert.match(block, /retrievedDocs: retrievedDocs,/);
    assert.match(block, /citations: citations/);
    assert.doesNotMatch(QBNK.slice(QBNK.indexOf('const retrievedDocs = router'), QBNK.indexOf('const seedId =')), /librarySession\.getIndexedSources/);
});
