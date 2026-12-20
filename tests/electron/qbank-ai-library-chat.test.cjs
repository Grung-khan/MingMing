// qbank-ai-library-chat.test.cjs - source anchors for library grounding in the
// tutor chat.
//
// qbank.js imports the real vendor facade at load time, so the hook cannot be
// instantiated in Node. These tests pin the wiring contract instead: the
// selection reaches the hook, one confined session is created from a db id,
// the tool loop is bounded, retrieved data is wrapped, and citations stay out
// of saved history.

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

function citationSourcesBody() {
    const start = QBNK.indexOf('function CitationSources(');
    assert.ok(start >= 0, 'CitationSources is present');
    const end = QBNK.indexOf('// ---- AI message actions', start);
    assert.ok(end > start, 'the chip list ends before the message actions section');
    return QBNK.slice(start, end);
}

// ---- selection into the hook ----------------------------------------------

test('all three session screens pass the selected library into the chat hook', () => {
    const mounts = QBNK.match(/useAiTutorChat\(\{ library: aiLibrary, chatScope: progressKey, questionId: currentQuestion\?\.id \}\)/g) || [];
    assert.equal(mounts.length, 3, 'one library-aware hook per session screen');
    assert.match(QBNK, /function useAiTutorChat\(\{ library: library, chatScope: chatScope, questionId: questionId = null \} = \{\}\)/);
    assert.ok(
        !QBNK.includes('aiChat = useAiTutorChat()'),
        'no session screen mounts the hook without the selection'
    );
});

// ---- confined session lifecycle -------------------------------------------

test('one confined session is created only from a selected db id', () => {
    const body = tutorChatBody();
    assert.ok(body.includes('createLibraryToolSession({'), 'the session comes from the allowlisted executor');
    assert.ok(body.includes('dbId: String(dbId)'), 'the selected db id is the only database named');
    assert.ok(
        body.includes('invoke: (cmd, args) => dbInvoke(cmd, args?.req ?? args)'),
        'commands go through the shared invoke helper'
    );
    assert.ok(
        body.includes('if (!dbId || !selection?.libraryKey || selection.selected.key !== selection.libraryKey) return null;'),
        'never create a session without a db id, for a pending switch, or for a mismatched selection'
    );
    assert.ok(body.includes('sessionRef.current'), 'the session is held in a ref');
    assert.ok(body.includes('libraryRef.current'), 'the library selection is held in a ref');
    assert.ok(body.includes('retrievedDocsRef'), 'retrieved docs are held in a ref');
    assert.ok(body.includes('abortRef'), 'the in-flight controller is held in a ref');
});

test('library change, reset, clear and unmount abort and drop the session', () => {
    const body = tutorChatBody();
    const drops = body.match(/dropLibrarySession\(\)/g) || [];
    assert.ok(drops.length >= 4, 'the effect body, its cleanup, reset and clear all drop the session');
    assert.ok(body.includes('controller.abort()'), 'the in-flight request is aborted');
    assert.ok(body.includes('sessionRef.current = null'), 'the session is dropped');
    assert.ok(body.includes('retrievedDocsRef.current = []'), 'retrieved docs are dropped');
    assert.ok(
        /return \(\) => dropLibrarySession\(\)/.test(body),
        'unmount (and db change) runs the same drop path'
    );
});

// ---- bounded tool loop ----------------------------------------------------

test('sendMessage uses the detailed tool loop with library declarations', () => {
    const body = tutorChatBody();
    assert.ok(
        body.includes('const session = openLibrarySession(), tools = session && geminiClient.getSettings().libraryGrounding ? buildLibraryToolDeclarations() : undefined;'),
        'tools are declared only with a session and the grounding setting'
    );
    assert.ok(body.includes('geminiClient.generateChatResponseDetailed('), 'the tool-capable call is used');
    assert.ok(body.includes('maxToolRounds: 3'), 'three tool rounds at most');
    assert.ok(body.includes('signal: controller.signal'), 'each send owns an abortable signal');
    assert.ok(body.includes('const controller = new AbortController();'), 'one controller per send');
    assert.ok(body.includes('executeTool: executeTool'));
    assert.ok(body.includes('onToolCall: onToolCall'));
    assert.ok(body.includes('onToolResult: onToolResult'));
});

test('the tool declarations never name a database command', () => {
    assert.ok(
        !QBNK.includes('db_ai_'),
        'qbank.js must not hand-roll db_ai_* commands; the executor owns them'
    );
});

// ---- executor -------------------------------------------------------------

test('executeTool wraps successful data and returns a short failure', () => {
    const body = tutorChatBody();
    assert.ok(body.includes('active.execute(name, args)'), 'the session executor runs the call');
    assert.ok(body.includes('wrapLibraryToolData(name, outcome.data)'), 'model-visible data is wrapped');
    assert.ok(body.includes('code: outcome?.code || "tool_failed"'));
    assert.ok(body.includes('reason: outcome?.reason || "tool failed"'));
});

test('the audit log carries metadata only, never results or article text', () => {
    const body = tutorChatBody();
    const start = body.indexOf('at.info("AI library tool call"');
    assert.ok(start >= 0, 'the audit line exists');
    const end = body.indexOf('"AiTutorChat");', start);
    assert.ok(end > start, 'the audit line is complete');
    const audit = body.slice(start, end);
    assert.ok(audit.includes('tool: name'));
    assert.ok(audit.includes('dbId: active.dbId'));
    assert.ok(audit.includes('query: "string" == typeof args?.query ? args.query.slice(0, 200) : void 0'));
    assert.ok(audit.includes('docId: args?.doc_id'));
    assert.ok(!audit.includes('outcome'), 'no tool result in the log');
});

// ---- citations ------------------------------------------------------------

test('citations are attached to the message but stripped from saved history', () => {
    const body = tutorChatBody();
    assert.ok(
        body.includes('buildCitationChips(l.text, session?.getRetrievedDocs() || [], {'),
        'only doc ids retrieved in this conversation survive'
    );
    assert.ok(
        body.includes('libraryKey: libraryAtSend.libraryKey'),
        'each chip carries the key captured when the request started'
    );
    assert.ok(
        body.includes('libraryName: libraryAtSend.libraryName'),
        'each chip carries the name captured when the request started'
    );
    assert.ok(body.includes('citations: citations'), 'the assistant message carries its chips');
    const stripStart = QBNK.indexOf('function stripChatDecorations(');
    assert.ok(stripStart >= 0, 'saved history is stripped');
    const stripBody = QBNK.slice(stripStart, QBNK.indexOf('function useAiTutorChat(', stripStart));
    assert.ok(
        stripBody.includes('const { citations: citations, toolActivity: toolActivity, ...rest } = message;'),
        'citations and their provenance never reach saved history'
    );
    assert.ok(
        body.includes('geminiClient.saveChatHistory(chatIdRef.current, stripChatDecorations(d))'),
        'the send path saves without citations'
    );
    assert.ok(
        body.includes('geminiClient.saveChatHistory(chatIdRef.current, stripChatDecorations(messagesHistoryRef.current))'),
        'the reset path saves without citations'
    );
});

// ---- UI -------------------------------------------------------------------

test('the AI tab renders tool activity and citation sources', () => {
    const tab = aiTabBody();
    assert.ok(tab.includes('toolActivity: toolActivity = null'), 'the activity state is a prop');
    assert.ok(tab.includes('toolActivity && s.jsxs("div"'), 'the activity line renders above the composer');
    assert.ok(tab.includes('toolActivity.label'), 'the line shows the described label');
    assert.ok(tab.includes('animate-spin'), 'a spinner marks the running round');
    assert.ok(tab.includes('message.citations'), 'assistant messages render their sources');
    assert.ok(tab.includes('citations: explanationCitations'), 'the explanation card renders its sources too');
    const chips = citationSourcesBody();
    assert.ok(chips.includes('children: "Sources"'), 'the source list has a compact label');
    assert.ok(chips.includes('citationChipLabel(citation)'), 'chips label the document');
    assert.ok(chips.includes('title: citationChipTitle(citation)'), 'chips carry a provenance tooltip');
    assert.ok(chips.includes('onClick: onOpenCitation ? () => onOpenCitation(citation) : void 0'), 'the whole citation is passed');
    assert.ok(QBNK.includes('function citationChipLabel('), 'the label helper exists');
    assert.ok(QBNK.includes('function citationChipTitle('), 'the tooltip helper exists');
    assert.ok(QBNK.includes('Docs #'), 'chips read Docs #<id>');
    const props = QBNK.match(/toolActivity: aiChat\.toolActivity/g) || [];
    assert.equal(props.length, 3, 'every session screen passes the activity state');
});

test('the AI explanation seeds the chat once per explanation id', () => {
    const body = tutorChatBody();
    assert.ok(body.includes('seedExplanation = i.useCallback(explanation => {'));
    assert.ok(body.includes('const seedId = explanation?.seedId || (questionId && explanation?.promptHash ? `ai-explanation:${questionId}:${explanation.promptHash}` : "");'));
    assert.ok(body.includes('kind: "ai-explanation"'));
    assert.ok(body.includes('const firstUser = withoutPrevious.findIndex(message => "user" === message?.role);'));
    assert.ok(body.includes('at.info("AI explanation seeded", { questionId: questionId, chars: text.length }, "AI");'));
    assert.ok(body.includes('seedExplanation: seedExplanation'));
    assert.ok(QBNK.includes('if (String(aiExplanation.questionId) !== String(currentQuestion.id)) return;'), 'a stale explanation never seeds the next question');
    const seeds = QBNK.match(/aiChat\.seedExplanation\(aiExplanation\);/g) || [];
    assert.equal(seeds.length, 3, 'each session screen seeds its chat from the explanation state');
});

// ---- error mapping --------------------------------------------------------

test('tool failures map to short chat errors', () => {
    assert.match(QBNK, /The AI couldn't finish after using the library\. Try a narrower question\./);
    assert.match(QBNK, /Library lookup limit reached\./);
    assert.match(QBNK, /Search index unavailable for this library; you can still browse its table of contents\./);
    assert.match(QBNK, /Couldn't read the library\./);
    assert.match(QBNK, /at\.warn\("AI chat failed"/, 'the full reason is logged');
});
