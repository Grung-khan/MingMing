// qbank-ai-library-binding.test.cjs - source anchors for library attribution:
// a citation is bound to the library the request started in, a tool session
// only opens for the library the select shows, and no AI control sends while
// the selected library is still registering. qbank.js cannot be instantiated
// in Node (it imports the vendor facade), so the wiring contract is pinned.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

function tutorChatBody() {
    const start = QBNK.indexOf('function useAiTutorChat(');
    assert.ok(start >= 0, 'useAiTutorChat is present');
    const end = QBNK.indexOf('// ---- AI library selection (per bank) ----', start);
    assert.ok(end > start, 'the hook ends before the library selection section');
    return QBNK.slice(start, end);
}

function aiTabBody() {
    const start = QBNK.indexOf('function AiTabContent(');
    assert.ok(start >= 0, 'AiTabContent is present');
    const end = QBNK.indexOf('// ---- Question Display & Chat Panel ----', start);
    assert.ok(end > start, 'the tab ends before the question display section');
    return QBNK.slice(start, end);
}

test('citation chips carry the library captured when the request started', () => {
    const body = tutorChatBody();
    const snapshot = body.indexOf('const libraryAtSend = {');
    const chips = body.indexOf('buildCitationChips(');
    assert.ok(snapshot >= 0, 'sendMessage snapshots the library');
    assert.ok(chips > snapshot, 'the snapshot exists before the reply is decorated');
    assert.ok(body.includes('libraryKey: libraryRef.current?.selected?.key'), 'the key is read once, at send');
    assert.ok(body.includes('libraryName: libraryRef.current?.selected?.name'), 'the name is read once, at send');

    const chipCall = body.slice(chips, body.indexOf('}).valid', chips));
    assert.ok(chipCall.includes('libraryKey: libraryAtSend.libraryKey'), 'chips take the send-time key');
    assert.ok(chipCall.includes('libraryName: libraryAtSend.libraryName'), 'chips take the send-time name');
    assert.ok(!chipCall.includes('libraryRef.current'), 'the chip meta never re-reads the live ref');
});

test('a tool session opens only for the library the select shows', () => {
    const body = tutorChatBody();

    const guard = body.indexOf('if (!dbId || !selection?.libraryKey || selection.selected.key !== selection.libraryKey) return null;');
    const cached = body.indexOf('if (sessionRef.current) return sessionRef.current;');
    assert.ok(body.includes('const selection = libraryRef.current, dbId = selection?.selected?.dbId;'));
    assert.ok(guard >= 0, 'a still-registering switch opens no session');
    assert.ok(cached > guard, 'the guard runs before a cached session can be reused');
    assert.ok(body.includes('librarySelectionKey = library?.libraryKey || ""'), 'the saved key feeds the effect');
    assert.ok(body.includes('librarySelectedKey = library?.selected?.key || ""'), 'the resolved key feeds the effect');
    assert.ok(
        body.includes('[ libraryDbId, librarySelectionKey, librarySelectedKey, dropLibrarySession, openLibrarySession ]'),
        'a key change drops and reopens the session'
    );
});

test('send and suggestions are disabled while the library registers', () => {
    const body = tutorChatBody();
    assert.ok(
        body.includes('if (!e.trim() || isLoading || libraryRef.current?.busy) return;'),
        'the hook refuses a send mid-switch'
    );

    const tab = aiTabBody();
    assert.ok(tab.includes('libraryBusy: libraryBusy = !1'), 'the busy flag is a prop');
    assert.ok(tab.includes('!text || isLoading || libraryBusy || !isAIAvailable ||'), 'the tab send guard');
    assert.ok(tab.includes('disabled: !draft.trim() || isLoading || libraryBusy || !isAIAvailable'), 'the send button');
    assert.ok(
        tab.includes('disabled: isLoading || libraryBusy,\n                        className: "mm-ai-suggestion'),
        'the suggested-question chips'
    );
});

test('every AiTabContent mount passes the mode of its explanation tab', () => {
    const mounts = [ ...QBNK.matchAll(/s\.jsx\(AiTabContent, \{\s*\.\.\.aiTabProps,\s*mode: "(inline|pane)"/g) ].map(
        match => match[1]
    );
    const total = (QBNK.match(/s\.jsx\(AiTabContent, \{/g) || []).length;

    assert.equal(total, 5, 'five AI tab mounts across the three session screens');
    assert.equal(mounts.length, total, 'no mount leaves the mode to the default');
    assert.equal(mounts.filter(mode => mode === 'inline').length, 3, 'the inline mounts stay inline');
    assert.equal(mounts.filter(mode => mode === 'pane').length, 2, 'the split-pane mounts stay panes');

    const tab = aiTabBody();
    assert.ok(tab.includes('mode: mode = "pane"'), 'the mode prop has a default');
    assert.ok(tab.includes('isPane = "pane" === mode'), 'the branch is live');
});

test('a disallowed link scheme renders as plain text, not href="#"', () => {
    const start = QBNK.indexOf('function RenderInlineMarkdown(');
    const end = QBNK.indexOf('function IsBulletLine(', start);
    assert.ok(start >= 0 && end > start, 'RenderInlineMarkdown is present');
    const fn = QBNK.slice(start, end);

    assert.ok(fn.includes('const href = /^(https?:|mailto:)/i.test(hit.match[2]) ? hit.match[2] : null;'));
    assert.ok(!fn.includes('href: "#"'), 'no anchor jumps to the top');
    assert.ok(fn.includes('nodes.push(href ? s.jsx("a", {'), 'a real scheme stays a link');
    assert.ok(fn.includes(': s.jsx(j.Fragment, {'), 'anything else degrades to text');
});
