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

    assert.match(clear, /const result = await clearBankCache\(dbIdRef\.current, dbIdRef\.current \|\| bankKeyRef\.current\);/);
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
