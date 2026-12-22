// qbank-ai-library-binding.test.cjs - source anchors for library attribution:
// a citation is bound to the library the request started in, a tool session
// only opens for the library the select shows, and no AI control sends while
// the selected library is still registering. Neither qbank.js nor the neutral
// chat machine can be instantiated in Node (qbank imports the vendor facade),
// so the wiring contract is pinned.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');
const AI_SESSION = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ai-chat-session.js'), 'utf8');

function sliceBetween(source, startAnchor, endAnchor) {
    const start = source.indexOf(startAnchor);
    assert.ok(start >= 0, `${startAnchor} is present`);
    const end = source.indexOf(endAnchor, start);
    assert.ok(end > start, `${startAnchor} ends before ${endAnchor}`);
    return source.slice(start, end);
}

function tutorChatBody() {
    return sliceBetween(QBNK, 'function useAiTutorChat(', '// ---- AI library selection (per bank) ----');
}

function runTurnBody() {
    return sliceBetween(AI_SESSION, 'const runTurn = React.useCallback', 'const sendMessage = React.useCallback');
}

function aiTabBody() {
    return sliceBetween(QBNK, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');
}

test('citation chips carry the library captured when the request started', () => {
    const run = runTurnBody();
    const snapshot = run.indexOf('const citationMeta = adapter?.citationMeta?.() || {};');
    const chips = run.indexOf('buildCitationChips(');
    assert.ok(snapshot >= 0, 'sendMessage snapshots the adapter meta');
    assert.ok(chips > snapshot, 'the snapshot exists before the reply is decorated');

    const wrapper = tutorChatBody();
    assert.ok(wrapper.includes('citationMeta: () => ({'), 'the wrapper supplies the meta');
    assert.ok(wrapper.includes('libraryKey: library?.selected?.key'), 'the key is read once, at send');
    assert.ok(wrapper.includes('libraryName: library?.selected?.name'), 'the name is read once, at send');

    const chipCall = run.slice(chips, run.indexOf(').valid', chips));
    assert.ok(chipCall.includes('citationMeta'), 'chips take the send-time snapshot');
    assert.ok(!chipCall.includes('libraryRef.current'), 'the chip meta never re-reads the live ref');
});

test('a tool router opens only for the library the select shows', () => {
    const body = AI_SESSION;

    const guard = body.indexOf('if (!dbId || selection?.busy || !selection?.libraryKey || selection.selected.key !== selection.libraryKey) return null;');
    const cached = body.indexOf('if (routerRef.current) return routerRef.current;');
    assert.ok(body.includes('const selection = libraryRef.current;'));
    assert.ok(guard >= 0, 'a still-registering switch opens no router');
    assert.ok(cached > guard, 'the guard runs before a cached router can be reused');
    assert.ok(body.includes('const librarySelectionKey = library?.libraryKey || "";'), 'the saved key feeds the effect');
    assert.ok(body.includes('const librarySelectedKey = library?.selected?.key || "";'), 'the resolved key feeds the effect');
    assert.ok(
        body.includes('[libraryDbId, librarySelectionKey, librarySelectedKey, hasOnlineSession, dropToolRouter, openToolRouter]'),
        'a key change (or an online session appearing) drops and reopens the router'
    );
    // The router is composed from confined sessions; it is never handed a db id.
    assert.ok(body.includes('createAiToolRouter({ sources })'), 'the router is built from sources only');
    assert.ok(
        !/createAiToolRouter\(\{[^}]*dbId/.test(body),
        'no database id reaches the router - the local session keeps it'
    );
});

test('send and suggestions are disabled while the library registers', () => {
    assert.ok(
        AI_SESSION.includes('if (!e.trim() || isLoading || libraryRef.current?.busy) return;'),
        'the machine refuses a send mid-switch'
    );

    const tab = aiTabBody();
    assert.ok(tab.includes('libraryBusy: libraryBusy = !1'), 'the busy flag is a prop');
    assert.ok(tab.includes('if (!text || isLoading || libraryBusy || !isAIAvailable) return;'), 'the tab send guard');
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
    // The inline renderer now lives in the shared markdown module.
    const MD = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ai-markdown.js'), 'utf8');

    assert.ok(MD.includes('const href = /^(https?:|mailto:)/i.test(hit.match.href) ? hit.match.href : null;'));
    assert.ok(!MD.includes('href: "#"'), 'no anchor jumps to the top');
    assert.ok(MD.includes('nodes.push(href ? s.jsx("a", {'), 'a real scheme stays a link');
    assert.ok(MD.includes(': textNode(decodeEntitiesOnce(hit.match.label), key++)'), 'anything else degrades to text');
});
