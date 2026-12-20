// reader-ai-layout.test.cjs - the reader AI chat shell contract.
//
// DatabaseReaderAdapter.js imports the vendor runtime, so the layout cannot be
// executed under Node. These assertions pin the structure a real Tauri session
// exercises by hand: the split/sheet/full-screen branches, the resize
// separator joined to the shared pointer effect, the top-bar gate, the
// one-library binding and the context inputs.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const ADAPTER = fs.readFileSync(path.join(ASSETS, 'DatabaseReaderAdapter.js'), 'utf8');
const CSS = fs.readFileSync(path.join(ASSETS, 'mm-ui-legacy.css'), 'utf8');

function between(source, start, end) {
    const from = source.indexOf(start);
    assert.ok(from >= 0, `missing start marker: ${start}`);
    const to = source.indexOf(end, from + start.length);
    assert.ok(to > from, `missing end marker: ${end}`);
    return source.slice(from, to);
}

// ---- module wiring -------------------------------------------------------

test('the reader imports the neutral chat hook and pane, never qbank', () => {
    assert.match(ADAPTER, /import \{ useReaderAiChat \} from "\.\/reader-ai-chat\.js";/);
    assert.match(ADAPTER, /import \{ ReaderAiPane \} from "\.\/reader-ai-pane\.js";/);
    assert.doesNotMatch(ADAPTER, /from "\.\/qbank\.js"/);
});

test('the AI chat width is a persisted reader setting with a 380 default', () => {
    assert.match(ADAPTER, /aiChatWidth: 380,/);
    assert.match(ADAPTER, /function readAiChatWidth\(\)/);
    // The commit path is the same MM_reader_settings object as every other
    // reader preference, and only a completed resize calls it.
    const commit = between(ADAPTER, 'const commitAiChatWidth = w =>', 'commitAiChatWidthRef.current = commitAiChatWidth;');
    assert.match(commit, /De\.setItem\(ze\.READER_SETTINGS, JSON\.stringify\(next\)\)/);
    assert.match(ADAPTER, /commitAiChatWidthRef\.current\?\.\(aiChatWidthRef\.current\)/);
    assert.match(ADAPTER, /commitAiChatWidthRef\.current\?\.\(next\)/);
});

// ---- width math ----------------------------------------------------------

test('widths clamp to article 360, chat 300 and min(640, 45% of content)', () => {
    assert.match(ADAPTER, /const aiChatMax = Math\.min\(640, Math\.round\(contentWidth \* 0\.45\)\);/);
    assert.match(ADAPTER, /const aiChatEffectiveWidth = Math\.min\(aiChatMax, Math\.max\(300, aiChatWidth\)\);/);
    assert.match(ADAPTER, /minWidth: aiChatSplit \? 360 : 0/);
    assert.match(ADAPTER, /Math\.min\(aiChatMaxRef\.current, Math\.max\(300, Math\.round\(aiChatResizeRef\.current\.startWidth \+/);
});

test('split needs desktop plus 760px; narrow desktop is a bottom sheet', () => {
    assert.match(ADAPTER, /const aiChatSplit = aiChatOpen && !isMobile && contentWidth >= 760;/);
    assert.match(ADAPTER, /const aiChatSheet = aiChatOpen && !isMobile && contentWidth < 760;/);
    assert.match(CSS, /\.mm-reader-ai-sheet \{/);
});

// ---- separator -----------------------------------------------------------

test('the divider reuses the separator pattern and joins the shared pointer effect', () => {
    const separator = between(ADAPTER, 'aiChatSplit && n.jsxs(n.Fragment, {', '}), readerAiPane(aiChatEffectiveWidth)');
    assert.match(separator, /role: "separator"/);
    assert.match(separator, /"aria-orientation": "vertical"/);
    assert.match(separator, /"aria-label": "Resize AI chat"/);
    assert.match(separator, /"aria-valuenow": aiChatEffectiveWidth/);
    assert.match(separator, /"aria-valuemin": 300/);
    assert.match(separator, /"aria-valuemax": aiChatMax/);
    assert.match(separator, /tabIndex: 0/);
    assert.match(separator, /onPointerDown: startAiChatResize/);
    assert.match(separator, /onKeyDown: resizeAiChatByKey/);

    // The drag is handled by the existing window pointermove/pointerup effect.
    const onMove = between(ADAPTER, 'const onMove = e => {', '}, onUp = () => {');
    assert.match(onMove, /aiChatResizeRef\.current/);
    const onUp = between(ADAPTER, '}, onUp = () => {', 'window.addEventListener("pointermove"');
    assert.match(onUp, /aiChatResizeRef\.current = null/);
    assert.match(onUp, /commitAiChatWidthRef\.current\?\.\(aiChatWidthRef\.current\)/);

    // Arrow keys: 8px, Shift 32px, and the step is persisted immediately.
    const keyHandler = between(ADAPTER, 'resizeAiChatByKey = e => {', 'r.useEffect(() => {\n        setSidebarOpen');
    assert.match(keyHandler, /"ArrowLeft" === e\.key \? 8 : "ArrowRight" === e\.key \? -8 : 0/);
    assert.match(keyHandler, /e\.shiftKey \? 4 : 1/);
    assert.match(keyHandler, /commitAiChatWidthRef\.current\?\.\(next\)/);
});

// ---- top bar -------------------------------------------------------------

test('the AI toggle lives in the top bar and is gated by the aiChatbot setting', () => {
    const topBar = between(ADAPTER, 'function ReaderTopBar(', 'const labelClassName');
    assert.match(topBar, /aiChatEnabled && n\.jsx\("button", \{/);
    assert.match(topBar, /"aria-label": "AI chat"/);
    assert.match(topBar, /"aria-pressed": !!aiChatOpen/);
    assert.match(topBar, /"aria-controls": "reader-ai-chat"/);
    assert.match(ADAPTER, /aiChatEnabled: readerSettings\.aiChatbot/);
    assert.match(ADAPTER, /onToggleAiChat: \(\) => setAiChatOpen\(v => !v\)/);
    // Starts closed each session and closes when the gate is switched off.
    assert.match(ADAPTER, /\[aiChatOpen, setAiChatOpen\] = r\.useState\(!1\)/);
    assert.match(ADAPTER, /if \(!readerSettings\.aiChatbot\) setAiChatOpen\(!1\)/);
});

// ---- library + context binding -------------------------------------------

test('grounding is bound to this database only, or to nothing', () => {
    assert.match(ADAPTER, /const aiLibraryKey = databaseConfig\?\.id \|\| "";/);
    assert.match(ADAPTER, /const aiLibraryName = libraryName \|\| databaseConfig\?\.name \|\| "";/);
    assert.match(ADAPTER, /const aiLibraryDbId = databaseConfig\?\.id \|\| "";/);
    assert.match(ADAPTER, /selected: \{\n            key: aiLibraryKey,\n            name: aiLibraryName,\n            dbId: aiLibraryDbId\n        \},\n        busy: !1/);
    assert.match(ADAPTER, /aiChatOpen && aiLibraryKey && aiLibraryName && aiLibraryDbId \?/);
    assert.match(ADAPTER, /library: aiLibrary,/);
    // Missing pieces fall through to null: no fallback library is substituted.
    assert.match(ADAPTER, /\} : null;\n    const aiChat = useReaderAiChat/);
});

test('the hook receives the article, the active section, the TOC breadcrumb and no selection yet', () => {
    const hook = between(ADAPTER, 'const aiChat = useReaderAiChat({', 'const aiSettings');
    assert.match(hook, /article: article,/);
    assert.match(hook, /sectionLabel: activeNavItem \? activeNavItem\.label : "",/);
    assert.match(hook, /sectionText: aiSectionText,/);
    assert.match(hook, /tocPath: aiTocPath,/);
    assert.match(hook, /selectedText: ""/);
    // Section text is read from the active section element and memoized by
    // article id + active nav id, never recomputed on unrelated renders.
    assert.match(ADAPTER, /const aiSectionText = r\.useMemo\(\(\) => \{/);
    assert.match(ADAPTER, /document\.getElementById\(activeNavId\)/);
    assert.match(ADAPTER, /\}, \[ article\?\.id, activeNavId \]\);/);
});

// ---- pane props ----------------------------------------------------------

test('ReaderAiPane receives every domain action and state', () => {
    const pane = between(ADAPTER, 'const readerAiPane = width => n.jsx(ReaderAiPane, {', '\n    });');
    for (const prop of [
        'messages: aiChat.messages',
        'isLoading: aiChat.isLoading',
        'error: aiChat.error',
        'toolActivity: aiChat.toolActivity',
        'isAIAvailable: aiChat.isAIAvailable',
        'suggestedQuestions: aiChat.suggestedQuestions',
        'onSendMessage: aiChat.sendMessage',
        'onStop: aiChat.stop',
        'onRetry: aiChat.retry',
        'onClearChat: aiChat.clearChat',
        'onClose: () => setAiChatOpen(!1)',
        'onOpenSettings: () => dispatchOpenSettings()',
        'onOpenCitation: openAiCitation',
        'onPromptChip: question => aiChat.sendMessage(question)',
        'libraryName: aiLibraryName',
        'independentReview: aiSettings.independentReview === !0',
        'width: width',
    ]) {
        assert.ok(pane.includes(prop), `pane is missing ${prop}`);
    }
    assert.match(pane, /libraryGrounding: aiSettings\.libraryGrounding === !0 && !!aiLibrary/);
});

test('a citation scrolls the current document and opens any other through selectArticle', () => {
    const open = between(ADAPTER, 'const openAiCitation = citation => {', 'const readerAiPane');
    assert.match(open, /String\(docId\) === String\(article\?\.id\)/);
    assert.match(open, /container\.scrollTo\(\{/);
    assert.match(open, /selectArticle\(docId\)/);
});

// ---- responsive presentation --------------------------------------------

test('media stays mounted but hidden in split mode, so its state comes back on close', () => {
    assert.match(ADAPTER, /hidden: aiChatSplit/);
    assert.match(ADAPTER, /hidden: hidden = !1/);
    assert.match(ADAPTER, /display: hidden \? "none" : void 0/);
});

test('mobile chat is a full-screen portal above every reader layer', () => {
    assert.match(ADAPTER, /aiChatOpen && isMobile && typeof document !== "undefined" && _\.createPortal\(/);
    assert.match(ADAPTER, /className: "mm-reader-ai-fullscreen"/);
    assert.match(ADAPTER, /"aria-modal": "true"/);
    assert.match(ADAPTER, /\}\), document\.body\)/);
    const fullscreen = between(CSS, '.mm-reader-ai-fullscreen {', '}');
    assert.match(fullscreen, /z-index: 10000/);
});

test('Android back closes the AI pane before settings or navigation', () => {
    const back = between(ADAPTER, 'const onBackPress = ({canGoBack: e} = {}) => {', 'if (!sidebarOpenRef.current');
    const ai = back.indexOf('if (aiChatOpenRef.current)');
    const settings = back.indexOf('if (settingsOpenRef.current)');
    assert.ok(ai >= 0, 'the AI check is missing');
    assert.ok(settings > ai, 'the AI check must run before the settings check');
    assert.match(back, /setAiChatOpen\(!1\)/);
    assert.match(ADAPTER, /aiChatOpenRef\.current = aiChatOpen/);
});

test('the reader chat carries no medical disclaimer', () => {
    assert.doesNotMatch(ADAPTER, /medical advice|diagnosis, or treatment/i);
    assert.doesNotMatch(CSS.slice(CSS.indexOf('Reader AI pane:')), /medical advice|diagnosis, or treatment/i);
});
