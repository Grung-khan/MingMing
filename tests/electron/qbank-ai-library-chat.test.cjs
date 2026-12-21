// qbank-ai-library-chat.test.cjs - source anchors for library grounding in the
// tutor chat.
//
// qbank.js imports the real vendor facade at load time, so neither the neutral
// chat machine (ai-chat-session.js) nor the qbank wrapper can be instantiated
// in Node. These tests pin the wiring contract instead: the selection reaches
// the wrapper, one confined session is created from a db id, the tool loop is
// bounded, retrieved data is wrapped, and citations stay out of saved history.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');
const AI_SESSION = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ai-chat-session.js'), 'utf8');
const AI_GROUNDING = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ai-library-grounding.js'), 'utf8');
const READER_CHAT = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'reader-ai-chat.js'), 'utf8');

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

function openRouterBody() {
    return sliceBetween(AI_SESSION, 'const openToolRouter = React.useCallback', 'const libraryDbId =');
}

function aiTabBody() {
    return sliceBetween(QBNK, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');
}

function citationSourcesBody() {
    return sliceBetween(QBNK, 'function CitationSources(', '// ---- AI message actions');
}

// ---- selection into the hook ----------------------------------------------

test('all three session screens pass the selected library into the chat hook', () => {
    const mounts = QBNK.match(/useAiTutorChat\(\{ library: aiLibrary, chatScope: progressKey, questionId: currentQuestion\?\.id, onlineSession: onlineChatSession \}\)/g) || [];
    assert.equal(mounts.length, 3, 'one library-aware hook per session screen');
    assert.match(QBNK, /function useAiTutorChat\(\{ library: library, chatScope: chatScope, questionId: questionId = null, onlineSession: onlineSession = null \} = \{\}\)/);
    assert.ok(
        !QBNK.includes('aiChat = useAiTutorChat()'),
        'no session screen mounts the hook without the selection'
    );
});

// ---- confined session lifecycle -------------------------------------------

test('one confined router is created only from a selected db id', () => {
    const body = openRouterBody();
    assert.ok(body.includes('createLibraryToolSession({'), 'the local session comes from the allowlisted executor');
    assert.ok(body.includes('dbId: String(dbId)'), 'the selected db id is the only database named');
    assert.ok(
        body.includes('invoke: (cmd, args) => dbInvoke(cmd, args?.req ?? args)'),
        'commands go through the shared invoke helper'
    );
    assert.ok(
        body.includes('if (!dbId || selection?.busy || !selection?.libraryKey || selection.selected.key !== selection.libraryKey) return null;'),
        'never create a router without a db id, for a pending switch, or for a mismatched selection'
    );
    assert.ok(body.includes('routerRef.current'), 'the router is held in a ref');
    assert.ok(body.includes('libraryRef.current'), 'the library selection is held in a ref');
    assert.ok(AI_SESSION.includes('retrievedDocsRef'), 'retrieved docs are held in a ref');
    assert.ok(AI_SESSION.includes('abortRef'), 'the in-flight controller is held in a ref');
    // The db id stays inside the local session: the router only gets sources.
    assert.ok(
        body.includes('{ source: "local", session: localSession, declarations: buildLibraryToolDeclarations() }'),
        'the local source is one confined session with its own declarations'
    );
    assert.ok(body.includes('createAiToolRouter({ sources })'), 'the router is built from sources only');
    assert.ok(!/createAiToolRouter\(\{[^}]*dbId/.test(body), 'no database id reaches the router');
});

test('library change, reset, clear and unmount abort and drop the router', () => {
    const drops = AI_SESSION.match(/dropToolRouter\(\)/g) || [];
    assert.ok(drops.length >= 4, 'the effect body, its cleanup, reset and clear all drop the router');
    assert.ok(AI_SESSION.includes('controller.abort()'), 'the in-flight request is aborted');
    assert.ok(AI_SESSION.includes('routerRef.current = null'), 'the router is dropped');
    assert.ok(AI_SESSION.includes('retrievedDocsRef.current = []'), 'retrieved docs are dropped');
    assert.ok(
        /return \(\) => dropToolRouter\(\)/.test(AI_SESSION),
        'unmount (and db change) runs the same drop path'
    );

    const wrapper = tutorChatBody();
    assert.ok(wrapper.includes('chat.clearChat()'), 'the wrapper exposes the machine clear');
    assert.ok(wrapper.includes('chat.resetThread(questionId)'), 'the wrapper resets through the machine');
});

// ---- bounded tool loop ----------------------------------------------------

test('sendMessage uses the detailed tool loop with router declarations', () => {
    const run = runTurnBody();
    assert.ok(
        AI_SESSION.includes('const tools = router && turn.tools !== false ? router.declarations() : undefined;'),
        'tools are declared only with a router and the adapter wants them'
    );
    assert.ok(run.includes('client.generateChatResponseDetailed('), 'the tool-capable call is used');
    assert.ok(run.includes('maxToolRounds: Number.isInteger(turn.maxToolRounds)'), 'the adapter sets the round cap');
    assert.ok(run.includes('signal: controller.signal'), 'each send owns an abortable signal');
    assert.ok(run.includes('const controller = new AbortController();'), 'one controller per send');
    assert.ok(run.includes('executeTool: executeTool'));
    assert.ok(run.includes('onToolCall: onToolCall'));
    assert.ok(run.includes('onToolResult: onToolResult'));

    const turn = sliceBetween(QBNK, 'function buildQbankTurn(', 'function useAiTutorChat(');
    assert.ok(turn.includes('maxToolRounds: 3'), 'the tutor keeps three tool rounds');
    assert.ok(turn.includes('const tools = canUseLibrary && geminiClient.getSettings().libraryGrounding;'), 'grounding stays opt-in');
    assert.ok(turn.includes('const canUseLibrary = !!selected?.dbId && !selection.busy && selected.key === selection.libraryKey;'));
});

test('the tool declarations never name a database command', () => {
    assert.ok(
        !QBNK.includes('db_ai_'),
        'qbank.js must not hand-roll db_ai_* commands; the executor owns them'
    );
    assert.ok(
        !AI_SESSION.includes('db_ai_'),
        'the chat machine must not hand-roll db_ai_* commands either'
    );
});

// ---- executor -------------------------------------------------------------

test('executeTool wraps successful data and returns a short failure', () => {
    const run = runTurnBody();
    assert.ok(run.includes('active.execute(name, args)'), 'the session executor runs the call');
    assert.ok(run.includes('wrapLibraryToolData(name, outcome.data)'), 'model-visible data is wrapped');
    assert.ok(run.includes('code: outcome?.code || "tool_failed"'));
    assert.ok(run.includes('reason: outcome?.reason || "tool failed"'));
});

test('the audit log carries metadata only, never results or article text', () => {
    const run = runTurnBody();
    const start = run.indexOf('logger.info("AI library tool call"');
    assert.ok(start >= 0, 'the audit line exists');
    const end = run.indexOf('"AiTutorChat");', start);
    assert.ok(end > start, 'the audit line is complete');
    const audit = run.slice(start, end);
    assert.ok(audit.includes('tool: name'));
    assert.ok(
        audit.includes('dbId: owner === "local" ? localDbId : void 0'),
        'a db id is named only for a locally-owned tool'
    );
    assert.ok(audit.includes('query: "string" == typeof args?.query ? args.query.slice(0, 200) : void 0'));
    assert.ok(audit.includes('docId: args?.doc_id'));
    assert.ok(!audit.includes('outcome'), 'no tool result in the log');

    // The owner and the local db id both come from the send-time capture: the
    // router decides the source, and the db id is read once from the selection.
    assert.ok(run.includes('const owner = active.sourceOf(name);'), 'the router owns the name');
    assert.ok(
        run.includes('const localDbId = router ? String(libraryRef.current?.selected?.dbId ?? "") : "";'),
        'the local db id is captured at send time'
    );
});

// ---- citations ------------------------------------------------------------

test('citations and figures are attached to the message but stripped from saved history', () => {
    const run = runTurnBody();
    assert.ok(
        run.includes('buildCitationChips(result.text, router?.getRetrievedDocs() || [], citationMeta)'),
        'only doc ids retrieved in this conversation survive'
    );
    assert.ok(run.includes('citations: citations'), 'the assistant message carries its chips');
    assert.ok(run.includes('figures: figures'), 'the assistant message carries the figures the model read');
    assert.ok(run.includes('history?.save?.(activeScopeRef.current, stripTransientMessageFields(next))'), 'the send path saves');
    assert.ok(
        sliceBetween(AI_SESSION, 'const resetThread = React.useCallback', '// Imperative thread update')
            .includes('history?.save?.(activeScopeRef.current, stripTransientMessageFields(messagesRef.current))'),
        'the reset path saves'
    );

    const stripStart = QBNK.indexOf('function stripChatDecorations(');
    assert.ok(stripStart >= 0, 'saved history is stripped');
    const stripBody = QBNK.slice(stripStart, QBNK.indexOf('// ---- Tutor chat:', stripStart));
    assert.ok(
        stripBody.includes('const { citations: citations, toolActivity: toolActivity, figures: figures, ...rest } = message;'),
        'citations, figures and their provenance never reach saved history'
    );
    assert.ok(
        tutorChatBody().includes('stripChatDecorations(messages)'),
        'the history adapter strips before saving'
    );
});

// ---- UI -------------------------------------------------------------------

test('the AI tab renders tool activity and citation sources', () => {
    const tab = aiTabBody();
    assert.ok(tab.includes('toolActivity: toolActivity = null'), 'the activity state is a prop');
    assert.ok(tab.includes('s.jsx(AiStatusLine, {'), 'the shared status line renders above the composer');
    assert.ok(tab.includes('activity: chatStatusActivity'), 'the chat activity feeds it');
    assert.ok(tab.includes('source: "chat"'), 'the chat surface is named');
    assert.ok(!tab.includes('animate-spin'), 'the spinner rules live in the shared component');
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
    assert.ok(body.includes('const seedExplanation = i.useCallback(explanation => {'));
    assert.ok(body.includes('const seedId = explanation?.seedId || (questionId && explanation?.promptHash ? `ai-explanation:${questionId}:${explanation.promptHash}` : "");'));
    assert.ok(body.includes('kind: "ai-explanation"'));
    assert.ok(body.includes('const firstUser = withoutPrevious.findIndex(previous => "user" === previous?.role);'));
    assert.ok(body.includes('at.info("AI explanation seeded", { questionId: questionId, chars: text.length }, "AI");'));
    assert.ok(body.includes('seedExplanation: seedExplanation'));
    assert.ok(AI_SESSION.includes('updateThread'), 'the seed writes through the machine');
    assert.ok(QBNK.includes('if (String(aiExplanation.questionId) !== String(currentQuestion.id)) return;'), 'a stale explanation never seeds the next question');
    const seeds = QBNK.match(/aiChat\.seedExplanation\(aiExplanation\);/g) || [];
    assert.equal(seeds.length, 3, 'each session screen seeds its chat from the explanation state');
});

// ---- online sources -------------------------------------------------------

function onlineSessionBody() {
    return sliceBetween(QBNK, 'function qbankOnlineSourcesEnabled(', 'function useAiTutorChat(');
}

test('the online session needs the setting and the Tauri bridge', () => {
    const body = onlineSessionBody();
    assert.match(body, /geminiClient\.getSettings\(\)\.onlineSources === !0 && isAiLibraryAvailable\(\)/, 'the setting and the desktop bridge both gate it');
    assert.match(body, /const readOnlineKey = \(\) => qbankOnlineSourcesEnabled\(\) \? "online" : "";/, 'the state is a key, not a session object');
    assert.match(body, /const \[ onlineKey, setOnlineKey \] = i\.useState\(readOnlineKey\);/, 'the setting is read once at mount');
    assert.match(body, /i\.useEffect\(\(\) => \{[\s\S]*?setOnlineKey\(readOnlineKey\(\)\);[\s\S]*?\}, \[ scopeKey \]\);/, 'and re-read only when the question changes');
    assert.match(body, /if \(onlineSessionRef\.current\.key !== onlineKey\) \{/, 'the session is rebuilt only when the key changes');
    assert.match(body, /session: onlineKey \? createOnlineToolSession\(\{/, 'no key, no session');
    assert.match(body, /invoke: \(cmd, args\) => window\.__TAURI__\.core\.invoke\(cmd, args\)/, 'the one Tauri invoke');
    assert.match(body, /onlineSessionRef\.current\.session\?\.reset\?\.\(\);/, 'a new question starts its budgets over');
});

test('the web build has no bridge, so it never opens an online session', () => {
    const body = onlineSessionBody();
    assert.match(body, /isAiLibraryAvailable\(\)/, 'the same bridge probe as library grounding');
    assert.match(AI_GROUNDING, /globalThis\.window\?\.__TAURI__\?\.core\?\.invoke/, 'the probe reads the Tauri invoke');
    assert.match(AI_GROUNDING, /return typeof invoke === "function";/, 'without it the probe is false');
    assert.ok(!/window\.__TAURI__\.core\.invoke\(cmd, args\)[\s\S]*\? "online"/.test(body), 'the invoke is never reached without the key');
});

test('the online session reaches the chat core and its router', () => {
    const wrapper = tutorChatBody();
    assert.match(wrapper, /onlineSession: onlineSession,/, 'the wrapper forwards it unchanged');
    assert.match(wrapper, /onlineGrounding: !!onlineSession/, 'the turn adapter declares online tools only with a session');
    assert.match(AI_SESSION, /onlineSession = null \} = \{\}\)/, 'the core defaults to no online source');
    assert.match(AI_SESSION, /if \(!onlineSessionRef\.current\) \{/, 'without one the library gate is unchanged');
    assert.match(AI_SESSION, /sources\.push\(\{ source: "online", session: online, declarations: buildOnlineToolDeclarations\(\) \}\);/, 'the router composes it as a second source');
});

test('the qbank turn appends the online hint next to the local one', () => {
    const turn = sliceBetween(QBNK, 'function buildQbankTurn(', 'function qbankOnlineSourcesEnabled(');
    assert.match(turn, /const onlineTools = onlineGrounding === !0;/);
    assert.match(turn, /tools: tools \|\| onlineTools/, 'online tools are declared without a local library');
    assert.match(
        turn,
        /const libraryContext = \[\s*tools && selected\?\.name \? buildLibraryGroundingHint\(selected\.name\) : "",\s*onlineTools \? buildOnlineGroundingHint\(\) : ""\s*\]\.filter\(Boolean\)\.join\("\\n\\n"\);/,
        'the local hint is kept verbatim when both sources exist'
    );
    assert.match(QBNK, /import \{ buildOnlineGroundingHint \} from "\.\/reader-ai-chat\.js";/, 'the hint text has one home');

    const hint = sliceBetween(READER_CHAT, 'export function buildOnlineGroundingHint()', '// ---------------------------------------------------------------------------');
    for (const rule of [
        'Use short search terms, never the full vignette or question text.',
        'Prefer local library excerpts when they answer the question.',
        'Cite online sources only as [pmid:123] or [pmcid:PMC123]',
        'Read the PubMed abstract before the PMC full text.',
        'Say plainly when nothing is found.'
    ]) {
        assert.ok(hint.includes(rule), `the hint keeps: ${rule}`);
    }
});

// ---- error mapping --------------------------------------------------------

test('tool failures map to short chat errors', () => {
    assert.match(AI_SESSION, /The AI couldn't finish after using the library\. Try a narrower question\./);
    assert.match(AI_SESSION, /Library lookup limit reached\./);
    assert.match(AI_SESSION, /Search index unavailable for this library; you can still browse its table of contents\./);
    assert.match(AI_SESSION, /Couldn't read the library\./);
    assert.match(AI_SESSION, /logger\.warn\("AI chat failed"/, 'the full reason is logged');
});
