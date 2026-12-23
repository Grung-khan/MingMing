// reader-ai-selection.test.cjs - the reader's selection-to-AI handoff contract.
//
// DatabaseReaderAdapter.js imports the vendor runtime, so the flow cannot be
// executed under Node. These assertions pin the source contract a real Tauri
// session exercises by hand: the toolbar action and its gate, the capture
// before the toolbar closes, the pinned chip lifecycle, the hook input and the
// exclusion of selections made inside the AI pane itself.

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

// ---- selection callback wired -------------------------------------------

test('ArticleReaderPane accepts onAskAi and hands the captured range upward', () => {
    const signature = between(ADAPTER, 'function ArticleReaderPane({', 'noteViewer: noteViewer = !1}) {');
    assert.match(signature, /onAskAi: onAskAi/);

    const capture = between(ADAPTER, 'const askAiAboutSelection = r.useCallback(() => {', '}, [ onAskAi, selectedRange, selectedText ]);');
    assert.match(capture, /const range = selectedRange;/);
    assert.match(capture, /const text = String\(\(range && range\.text\) \|\| selectedText \|\| ""\)\.trim\(\);/);
    assert.match(capture, /if \(!text\) return;/);
    assert.match(capture, /onAskAi\(\{\n            text: text,\n            sectionId: \(range && range\.sectionId\) \|\| "",\n            subsectionId: \(range && range\.subsectionId\) \|\| ""\n        \}\);/);

    const toolbar = between(ADAPTER, 'showSelectionToolbar && "undefined" != typeof document', '}), document.body)');
    assert.match(toolbar, /onAskAi: "function" == typeof onAskAi \? askAiAboutSelection : void 0/);
    // The highlight actions stay in place beside the new one.
    assert.match(toolbar, /onHighlight: applySelectedHighlight/);
    assert.match(toolbar, /onAddToFlashcard:/);
    assert.match(toolbar, /onAddToNotebook:/);
});

test('MedicalLibraryViewer pins the selection and opens the pane', () => {
    assert.match(ADAPTER, /const \[pinnedSelection, setPinnedSelection\] = r\.useState\(null\);/);

    const pin = between(ADAPTER, 'const pinSelectionForChat = selection => {', 'const clearPinnedSelection');
    assert.match(pin, /const text = String\(\(selection && selection\.text\) \|\| ""\)\.trim\(\);/);
    assert.match(pin, /if \(!text\) return;/);
    assert.match(pin, /setPinnedSelection\(\{\n            text: text,\n            sectionId: \(selection && selection\.sectionId\) \|\| "",\n            subsectionId: \(selection && selection\.subsectionId\) \|\| ""\n        \}\);/);
    assert.match(pin, /setAiChatOpen\(!0\);/);

    assert.match(ADAPTER, /onAskAi: pinSelectionForChat,/);
});

// ---- toolbar action gated ------------------------------------------------

test('Ask AI renders only with the setting on and a supplied callback', () => {
    const toolbar = between(ADAPTER, 'function SelectionToolbar({', 'const toolbarLayout');
    assert.match(toolbar, /onAskAi: askAi\}/);
    assert.match(toolbar, /const askAiEnabled = !!\(i && i\.aiChatbot\) && "function" == typeof askAi;/);
    assert.match(ADAPTER, /askAiEnabled && n\.jsx\("button", \{/);
    assert.match(ADAPTER, /title: "Ask AI about selection"/);
    assert.match(ADAPTER, /"aria-label": "Ask AI about selection"/);
});

test('the click captures the selection before the toolbar is dismissed', () => {
    const action = between(ADAPTER, 'askAiEnabled && n.jsx("button", {', '}), c && n.jsx("button", {');
    assert.match(action, /askAi\(\);\n                    s\(\);/);
    assert.ok(action.indexOf('askAi();') < action.indexOf('s();'), 'the capture must run before the toolbar closes');
});

// ---- chip lifecycle ------------------------------------------------------

test('the pinned selection feeds the hook as selectedText', () => {
    const hook = between(ADAPTER, 'const aiChat = useReaderAiChat({', 'const aiSettings');
    assert.match(hook, /selectedText: pinnedSelection \? pinnedSelection\.text : ""/);
});

test('the chip shows the character count and a preview tooltip', () => {
    assert.match(ADAPTER, /children: `Selection · \$\{count\} chars`/);
    assert.match(ADAPTER, /const preview = count > 240 \? `\$\{text\.slice\(0, 240\)\}…` : text;/);
    assert.match(ADAPTER, /title: preview,/);
    assert.match(ADAPTER, /"aria-label": "Remove selection"/);
});

test('the chip is portaled into the pane and ordered above the composer', () => {
    const host = between(ADAPTER, 'const [aiPaneHost, setAiPaneHost] = r.useState(null);', 'const selectionChip');
    assert.match(host, /document\.getElementById\("reader-ai-chat"\)/);
    assert.match(host, /\[ aiChatOpen, aiChatSplit, aiChatSheet, isMobile \]/);
    assert.match(ADAPTER, /const selectionChip = aiChatOpen && pinnedSelection && aiPaneHost && aiChat\.isAIAvailable \? _\.createPortal\(n\.jsx\(SelectionChip, \{/);
    assert.match(ADAPTER, /onRemove: clearPinnedSelection/);

    const css = between(CSS, '/* Pinned selection chip.', '.mm-reader-ai-selection-remove:hover');
    assert.match(css, /#reader-ai-chat > \.mm-ai-composer \{\n  order: 20;/);
    assert.match(css, /\.mm-reader-ai-selection-row \{\n  order: 15;/);
});

test('the pinned selection clears on article change, pane close, removal and send', () => {
    const articleChange = between(ADAPTER, '// A pinned selection belongs to the article', '}, [ article?.id ]);');
    assert.match(articleChange, /setPinnedSelection\(null\);/);

    const close = between(ADAPTER, 'const closeAiChat = () => {', 'const toggleAiChat');
    assert.match(close, /setAiChatOpen\(!1\);/);
    assert.match(close, /setPinnedSelection\(null\);/);
    assert.match(ADAPTER, /if \(aiChatOpen\) \{\n            closeAiChat\(\);/);

    const send = between(ADAPTER, 'const sendAiMessage = text => {', 'const aiSettings');
    assert.match(send, /const result = aiChat\.sendMessage\(text\);/);
    assert.match(send, /setPinnedSelection\(null\);/);
    assert.match(send, /return result;/);

    // Every path that closes the pane goes through the same close helper.
    assert.match(ADAPTER, /if \(aiChatOpenRef\.current\) \{ closeAiChat\(\); return !0; \}/);
    assert.match(ADAPTER, /if \(!readerSettings\.aiChatbot\) closeAiChat\(\);/);
});

// ---- chat selection excluded --------------------------------------------

test('selections inside #reader-ai-chat never open the article toolbar', () => {
    const effect = between(ADAPTER, 'const insideAiChat = node => {', 'document.removeEventListener("mouseup", t);');
    assert.match(effect, /return !!\(el && el\.closest && el\.closest\("#reader-ai-chat"\)\);/);
    // Both the selectionchange handler and the mouseup auto-highlight path.
    const guards = effect.match(/insideAiChat\(/g) || [];
    assert.ok(guards.length >= 5, `expected guards in both handlers, found ${guards.length}`);
});

// ---- no disclaimer -------------------------------------------------------

test('the selection handoff adds no medical disclaimer to the chat', () => {
    const region = between(ADAPTER, 'function SelectionChip(', 'function collapseBoldParagraphs(');
    assert.doesNotMatch(region, /medical advice|diagnosis, or treatment/i);
    assert.doesNotMatch(CSS.slice(CSS.indexOf('/* Pinned selection chip.')), /medical advice|diagnosis, or treatment/i);
});
