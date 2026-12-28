// qbank-ai-chat-state.test.cjs -- source anchors for the tutor chat's request
// lifecycle and history identity.
//
// qbank.js imports the real vendor facade at load time, so neither the neutral
// chat machine (ai-chat-session.js) nor the qbank wrapper can be instantiated
// in Node. These tests pin the three correctness rules: a late reply from an
// aborted request is discarded, the saved chat id is scoped to the bank, and a
// running request keeps the session it started with.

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

function abortInFlightBody() {
    return sliceBetween(AI_SESSION, 'const abortInFlight = React.useCallback', 'const dropToolRouter = React.useCallback');
}

function dropToolRouterBody() {
    return sliceBetween(AI_SESSION, 'const dropToolRouter = React.useCallback', 'const openToolRouter = React.useCallback');
}

function clearChatBody() {
    return sliceBetween(AI_SESSION, 'const clearChat = React.useCallback', 'const resetThread = React.useCallback');
}

function resetThreadBody() {
    return sliceBetween(AI_SESSION, 'const resetThread = React.useCallback', '// Imperative thread update');
}

function wrapperResetBody() {
    return sliceBetween(QBNK, 'const reset = i.useCallback', 'return {');
}

// ---- request generation guard -------------------------------------------

test('a send owns a generation and a controller', () => {
    const run = runTurnBody();
    assert.match(run, /const myRequestId = requestIdRef\.current/);
    assert.match(run, /requestIdRef\.current !== myRequestId/);
    assert.match(run, /controller\.signal\.aborted/);
    assert.ok(
        run.indexOf('abortInFlight();') < run.indexOf('const controller = new AbortController();'),
        'the previous controller is aborted before the new send starts'
    );
});

test('every abort bumps the generation, and reset/clear/db change abort', () => {
    const abort = abortInFlightBody();
    assert.match(abort, /requestIdRef\.current \+= 1/, 'aborting invalidates the old generation');
    assert.match(abort, /controller\.abort\(\)/, 'the in-flight controller is aborted');
    assert.match(dropToolRouterBody(), /dropToolRouter = React\.useCallback\(\(\) => \{\s*abortInFlight\(\)/, 'dropping the router aborts first');

    assert.match(clearChatBody(), /dropToolRouter\(\)/, 'clearChat aborts and bumps');
    assert.match(resetThreadBody(), /dropToolRouter\(\)/, 'resetThread aborts and bumps');
    // The db-change effect and its cleanup run the same drop path.
    assert.equal((AI_SESSION.match(/dropToolRouter\(\)/g) || []).length >= 4, true);
});

test('the generation check runs before every message write', () => {
    const run = runTurnBody();
    const guard = run.indexOf('if (isStaleRequest()) return;');
    const write = run.indexOf('setMessages(next);');
    assert.ok(guard >= 0, 'the success path has an aborted/generation guard');
    assert.ok(write >= 0, 'the success path still writes the reply');
    assert.ok(guard < write, 'a stale reply is discarded before setMessages/save');

    const errorGuard = run.indexOf('if (isStaleRequest() || isAbortLikeError(err)) return;');
    const errorWrite = run.indexOf('setError(chatErrorText(err))');
    assert.ok(errorGuard >= 0, 'the error path has the same guard');
    assert.ok(errorGuard < errorWrite, 'a discarded request shows no error');
});

// ---- bank-scoped chat history -------------------------------------------

test('chat history is keyed by the bank scope, not a bare question id', () => {
    const body = tutorChatBody();
    assert.match(body, /chatScope: chatScope/, 'the hook accepts a chat scope');
    assert.match(body, /`\$\{chatScope\}::\$\{id\}`/, 'the scope is composed into the chat id');
    assert.match(body, /const id = null == questionId \? "" : String\(questionId\)/);

    const history = sliceBetween(body, 'const history = i.useMemo', 'const chat = useAiChatSession');
    assert.match(history, /load: id => geminiClient\.loadChatHistory\(chatIdFor\(id\)\)/, 'the lookup uses the scoped id');
    assert.match(history, /save: \(id, messages\) => geminiClient\.saveChatHistory\(chatIdFor\(id\), stripChatDecorations\(messages\)\)/);
    assert.match(history, /clear: id => geminiClient\.deleteChatHistory\(chatIdFor\(id\)\)/);

    assert.match(wrapperResetBody(), /chat\.resetThread\(questionId\)/, 'reset hands the scoped id to the machine');
    assert.match(resetThreadBody(), /activeScopeRef\.current = nextScope/, 'the machine remembers the active scope');
    assert.match(resetThreadBody(), /const saved = history\?\.load\?\.\(nextScope\) \|\| \[\]/, 'the lookup uses that scope');
});

test('all three session screens pass the bank scope and the question id', () => {
    const mounts = QBNK.match(/useAiTutorChat\(\{ library: aiLibrary, chatScope: progressKey, questionId: currentQuestion\?\.id, onlineSession: onlineChatSession \}\)/g) || [];
    assert.equal(mounts.length, 3, 'every session screen scopes the chat to its bank and mirrors the question');
    const online = QBNK.match(/onlineChatSession = useQbankOnlineSession\(currentQuestion\?\.id\)/g) || [];
    assert.equal(online.length, 3, 'every session screen owns its online session');
});

// ---- captured tool session ---------------------------------------------

test('executeTool closes over the router captured at send time', () => {
    const run = runTurnBody();
    assert.match(run, /const router = openToolRouter\(\)/, 'the router is captured once per send');
    assert.match(run, /const active = router;/, 'the tool executor uses the captured router');
    assert.ok(!run.includes('const active = routerRef.current;'), 'never the mutable ref');
    assert.match(run, /routerRef\.current !== active/, 'a library switch fails the tool closed');
    assert.match(run, /code: "no_session"/);
    assert.match(run, /retrievedDocsRef\.current = active\.getRetrievedDocs\(\);/, 'provenance is read from the captured router');
});

// ---- question identity guard -------------------------------------------

test('a send captures the question id and a question change is stale', () => {
    assert.match(tutorChatBody(), /scopeId: questionId/, 'the wrapper mirrors the live question id into the machine');
    assert.match(AI_SESSION, /scopeIdRef = React\.useRef\(null\)/, 'a ref mirrors it');
    assert.match(
        AI_SESSION,
        /scopeIdRef\.current = null == scopeId \? "" : String\(scopeId\)/,
        'the ref is updated during render, before any effect runs'
    );

    const run = runTurnBody();
    assert.match(run, /const myScopeId = scopeIdRef\.current/, 'the id is captured at send');
    assert.match(
        run,
        /controller\.signal\.aborted \|\| requestIdRef\.current !== myRequestId \|\| scopeIdRef\.current !== myScopeId/,
        'the stale guard also compares the question id'
    );
});

test('late tool activity cannot land on the next question', () => {
    const run = runTurnBody();
    assert.match(
        run,
        /onToolCall = name => \{\s*if \(isStaleRequest\(\)\) return;\s*setToolActivity\(describeToolEvent\(name, "call"\)\);/,
        'tool call is guarded'
    );
    assert.match(
        run,
        /onToolResult = \(name, outcome\) => \{\s*if \(isStaleRequest\(\)\) return;\s*setToolActivity\(describeToolEvent\(name, "result", outcome\)\);/,
        'tool result is guarded'
    );
});

test('the finally block settles loading and tool activity only for the current request', () => {
    const run = runTurnBody();
    assert.match(
        run,
        /abortRef\.current === controller && requestIdRef\.current === myRequestId && scopeIdRef\.current === myScopeId && \(abortRef\.current = null, setToolActivity\(null\), setIsLoading\(false\)\)/,
        'a superseded reply never clears the next request state'
    );
});

// ---- module boundary ----------------------------------------------------

test('the chat machine is reader-facing and the qbank wrapper is a thin adapter', () => {
    assert.doesNotMatch(AI_SESSION, /from "\.\/qbank\.js"/, 'the core cannot import the qbank module');
    assert.doesNotMatch(AI_SESSION, /from "\.\/DatabaseReaderAdapter\.js"/, 'the core cannot import the reader adapter');
    assert.match(AI_SESSION, /export function useAiChatSession\(/);

    const wrapper = tutorChatBody();
    assert.match(wrapper, /useAiChatSession\(\{/, 'the wrapper delegates to the machine');
    for (const ownedByCore of [
        'createLibraryToolSession',
        'generateChatResponseDetailed',
        'buildCitationChips',
        'wrapLibraryToolData',
        'describeToolEvent',
        'new AbortController'
    ]) {
        assert.ok(!wrapper.includes(ownedByCore), `the wrapper leaves ${ownedByCore} to the core`);
    }
    for (const keptByWrapper of [ 'buildQbankTurn', 'setContext', 'seedExplanation', 'chat.resetThread', 'stripChatDecorations' ]) {
        assert.ok(wrapper.includes(keptByWrapper), `the wrapper keeps ${keptByWrapper}`);
    }
});

// ---- hidden panel scroll ------------------------------------------------

test('auto-scroll is skipped while the AI panel has no height', () => {
    const start = QBNK.indexOf('function AiTabContent(');
    assert.ok(start >= 0, 'AiTabContent is present');
    const end = QBNK.indexOf('// ---- Question Display & Chat Panel ----', start);
    assert.ok(end > start);
    const ui = QBNK.slice(start, end);

    assert.match(ui, /if \(!el \|\| el\.clientHeight === 0\) return;/, 'a hidden panel is never scrolled');
    assert.ok(
        ui.indexOf('el.clientHeight === 0') < ui.indexOf('el.scrollTo({'),
        'the guard runs before the scroll write'
    );
});

// ---- attempt history summary -------------------------------------------

test('the attempt summary keeps the real count and prefers the last attempt time', () => {
    const start = QBNK.indexOf('const ATTEMPT_HISTORY_LIMIT = 5;');
    assert.ok(start >= 0);
    const end = QBNK.indexOf('// Qbank capabilities for a registered bank', start);
    assert.ok(end > start);
    const helper = QBNK.slice(start, end);

    assert.match(
        helper,
        /const attempts = Number\(record\.attempts\) > 0 \? Number\(record\.attempts\) : void 0;/,
        'record.attempts is the count'
    );
    assert.doesNotMatch(helper, /:\s*history\.length/, 'the five-entry cap never becomes the count');

    const time = helper.slice(helper.indexOf('const timeSpent ='));
    const lastIndex = time.indexOf('Number(last?.timeSpent)');
    const totalIndex = time.indexOf('Number(record.timeSpent)');
    assert.ok(lastIndex >= 0, 'the last attempt time is read');
    assert.ok(totalIndex > lastIndex, 'the cumulative total is only the fallback');
});

// ---- one visible explanation -------------------------------------------

test('the seeded AI explanation is not rendered twice', () => {
    const start = QBNK.indexOf('function AiTabContent(');
    assert.ok(start >= 0);
    const end = QBNK.indexOf('// ---- Question Display & Chat Panel ----', start);
    assert.ok(end > start);
    const ui = QBNK.slice(start, end);

    assert.match(
        ui,
        /\}, message\.id\) : "ai-explanation" === message\?\.kind \? null :/,
        'the seeded assistant message is skipped in the rendered thread'
    );

    const wrapper = tutorChatBody();
    assert.match(wrapper, /chat\.updateThread\(current => \{/, 'the seed writes through the machine thread');
    assert.match(wrapper, /const firstUser = withoutPrevious\.findIndex\(previous => "user" === previous\?\.role\);/, 'the seed keeps its ordering rule');
    assert.match(AI_SESSION, /messagesRef\.current = next/, 'the seed stays in the history sent to the model');

    const reset = wrapperResetBody();
    assert.match(reset, /chat\.resetThread\(questionId\)/, 'clear chat drops the visible thread through the machine');
    assert.match(resetThreadBody(), /messagesRef\.current = \[\]/, 'clear chat also drops the seeded history');
});

// ---- tool counters ------------------------------------------------------

test('a send counts its tool calls and dedupes retrieved doc ids', () => {
    const run = runTurnBody();
    assert.match(run, /const toolCounters = \{ calls: 0, docIds: new Set\(\) \}/, 'one counter per send');
    assert.match(run, /toolCounters\.calls \+= 1/, 'every executed call is counted');
    assert.match(run, /const docKey = doc => `\$\{doc\?\.source \|\| ""\}:\$\{doc\?\.docId \?\? ""\}`/, 'docs are keyed by source and id');
    assert.match(run, /const knownDocIds = new Set\(\(router\?\.getRetrievedDocs\(\) \|\| \[\]\)\.map\(docKey\)\)/, 'a reused router does not recount old docs');
    assert.match(run, /const docId = docKey\(doc\)/, 'each retrieved doc is keyed the same way');
    assert.match(run, /if \(docId !== ":" && !knownDocIds\.has\(docId\)\) toolCounters\.docIds\.add\(docId\)/, 'a Set dedupes ids per source');
    assert.match(run, /docs: toolCounters\.docIds\.size/, 'the exposed count is the unique id count');
    assert.match(run, /setToolStats\(emptyToolStats\(\)\)/, 'each send starts from zero');
    assert.match(run, /setToolStats\(\{\s*calls: toolCounters\.calls,\s*docs: toolCounters\.docIds\.size\s*\}\)/, 'the counter is published per call');
    assert.match(AI_SESSION, /toolStats: toolStats/, 'the counter is exposed for inspection');
    assert.match(AI_SESSION, /export function emptyToolStats\(\) \{\s*return \{ calls: 0, docs: 0 \};/, 'the zero shape is explicit');
    assert.doesNotMatch(run, /setToolStats\([^)]*text/, 'no article text reaches the counter');
});

test('clear and reset zero the tool counters', () => {
    assert.match(dropToolRouterBody(), /setToolStats\(emptyToolStats\(\)\)/, 'dropping the router zeroes the counters');
    assert.match(clearChatBody(), /dropToolRouter\(\)/, 'clear goes through the drop');
    assert.match(resetThreadBody(), /dropToolRouter\(\)/, 'reset goes through the drop');
});

// ---- diagnostics -------------------------------------------------------

function explanationHook() {
    return sliceBetween(QBNK, 'function useAiExplanation(', 'const aiWalkthroughHighlightClass');
}

function aiTabUi() {
    return sliceBetween(QBNK, 'function AiTabContent(', '// ---- Question Display & Chat Panel ----');
}

function aiTabThread() {
    return sliceBetween(QBNK, 'function AiTabContent(', 'function AiTabActions(');
}

test('the diagnostics mount in the action bar, not the thread', () => {
    const ui = aiTabUi();
    const thread = aiTabThread();
    const actions = ui.slice(ui.indexOf('function AiTabActions('));

    assert.ok(!thread.includes('AiDiagnostics'), 'the scrollable thread renders no diagnostics');
    for (const label of [ 'References', 'References ready', 'Tools declared', 'Retrieved docs' ]) {
        assert.ok(!thread.includes(`[ "${label}"`), `the old ${label} row is gone`);
    }
    assert.match(actions, /diagnosticGroups\.length > 0 && s\.jsx\(AiDiagnostics, \{/);
    assert.match(actions, /groups: diagnosticGroups/);
    assert.match(actions, /error: diagnosticsError/);
    assert.match(actions, /busy: diagnosticsBusy/);
    assert.equal(
        (QBNK.match(/diagnosticGroups: buildQbankDiagnostics\(\{/g) || []).length,
        3,
        'every session screen builds the snapshot'
    );
});

test('the shared builder owns the exact row labels and honest zeros', () => {
    assert.match(QBNK, /import \{ buildQbankDiagnosticGroups \} from "\.\/ai-diagnostics\.js";/);
    assert.match(QBNK, /const groups = buildQbankDiagnosticGroups\(\{/);
    assert.match(QBNK, /return groups;/);
    // The old bare rows are gone from every surface: the shared builder names them.
    for (const label of [ 'References', 'References ready', 'Tools declared', 'Retrieved docs' ]) {
        assert.ok(!QBNK.includes(`[ "${label}"`), `${label} is not hand-rendered`);
    }
    const helper = sliceBetween(QBNK, 'const questionReferencesForDiagnostics =', '// One input snapshot');
    assert.match(helper, /if \(error\) return \{ count: count, state: "error", error: String\(error\) \};/);
    assert.match(helper, /if \(!isLocal\) return \{ count: 0, state: "unavailable" \};/);
    assert.match(helper, /if \(readyKey !== questionKey\) return \{ count: count, state: "loading" \};/);
    assert.match(helper, /return \{ count: count, state: count > 0 \? "ready" : "none" \};/);
    assert.ok(!QBNK.includes('mergeToolStats'), 'document counts are never summed across sessions');
    assert.match(QBNK, /librarySources: Number\(chatStats\.sources\) > 0 \? Number\(chatStats\.sources\) : chatDocs > 0 \? chatDocs : explanationDocs/);
});

test('the tool session row follows selection, resolution and grounding', () => {
    const start = QBNK.indexOf('const isLibraryToolSessionUsable =');
    assert.ok(start >= 0, 'the usability predicate is present');
    const end = QBNK.indexOf('const declaredLibraryToolCount =', start);
    assert.ok(end > start);
    const helper = QBNK.slice(start, end);

    assert.match(helper, /!!selected\?\.dbId/, 'a resolved selection is required');
    assert.match(helper, /!library\?\.busy/, 'a switch in progress is not usable');
    assert.match(helper, /selected\.key === library\?\.libraryKey/, 'the resolved library must be the selected one');
    assert.match(helper, /geminiClient\.getSettings\(\)\.libraryGrounding/, 'grounding must be on');
    assert.match(QBNK, /toolsOffered: declaredLibraryToolCount\(library\)/, 'the offered count mirrors the guard');
    assert.match(QBNK, /grounding: geminiClient\.getSettings\(\)\.libraryGrounding/);
});

// ---- online diagnostics and citations -----------------------------------

function diagnosticsBuilderBody() {
    return sliceBetween(QBNK, 'const buildQbankDiagnostics =', 'function AiTabContent(');
}

function citationHelperBody() {
    return sliceBetween(QBNK, 'function isOnlineCitation(', '// One chip list');
}

test('the online diagnostics rows are counts and one code, plus the last model', () => {
    const body = diagnosticsBuilderBody();
    assert.match(body, /onlineStats, lastModel/, 'the builder accepts both snapshots');
    assert.match(body, /\["Online sources", online\.enabled \? "on" : "off"\]/);
    assert.match(body, /\["Online tool calls", String\(Math\.max\(0, Math\.floor\(Number\(online\.calls\) \|\| 0\)\)\)\]/);
    assert.match(body, /\["Online records", String\(Math\.max\(0, Math\.floor\(Number\(online\.records\) \|\| 0\)\)\)\]/);
    assert.match(body, /\["Last NCBI error", onlineError\]/);
    assert.match(body, /\^\[a-z\]\[a-z0-9_\]\{0,40\}\$\/i\.test\(online\.lastError\.trim\(\)\)/, 'the error is a plain code or none');
    assert.match(body, /\[ "Last model", modelText \]/);
    assert.match(body, /const modelText = "string" == typeof lastModel && lastModel\.trim\(\) \? lastModel\.trim\(\) : "none";/);
    assert.ok(!/online\.(query|url|text|results)/.test(body), 'no query, URL or result payload row');
});

test('all three session screens feed online counters and the last model', () => {
    assert.equal((QBNK.match(/onlineStats: mergeOnlineStats\(aiChat\.onlineStats, aiExplanation\.onlineStats\),/g) || []).length, 3);
    assert.equal((QBNK.match(/lastModel: aiExplanation\.model,/g) || []).length, 3);
});

test('the online counters merge by maximum, never by sum', () => {
    const helper = sliceBetween(QBNK, 'const mergeOnlineStats =', 'const buildQbankDiagnostics');
    // eslint-disable-next-line no-new-func
    const mergeOnlineStats = new Function(`${helper}; return mergeOnlineStats;`)();

    // The chat and the explanation read the same shared session, so the
    // higher count is the session total; summing would double count it.
    assert.deepEqual(
        mergeOnlineStats(
            { enabled: true, calls: 3, records: 2, lastError: 'ncbi_timeout' },
            { enabled: true, calls: 1, records: 1, lastError: '' }
        ),
        { enabled: true, calls: 3, records: 2, lastError: 'ncbi_timeout' }
    );
    // A newer explanation error is not hidden by an older chat one.
    assert.equal(
        mergeOnlineStats({ enabled: true, calls: 0, records: 0, lastError: 'ncbi_offline' }, { enabled: true, calls: 0, records: 0, lastError: 'ncbi_http_500' }).lastError,
        'ncbi_http_500'
    );
    // Malformed input stays an honest zero, and presence survives either side.
    assert.deepEqual(mergeOnlineStats(null, { enabled: true, calls: '2', records: 7 }), { enabled: true, calls: 2, records: 7, lastError: '' });
    assert.deepEqual(mergeOnlineStats(), { enabled: false, calls: 0, records: 0, lastError: '' });
});

test('online citation chips name the source and keep local chips unchanged', () => {
    const helper = citationHelperBody();
    assert.match(helper, /return pmcid \? `PMC · PMCID \$\{pmcid\}` : "PMC";/);
    assert.match(helper, /return pmid \? `PubMed · PMID \$\{pmid\}` : "PubMed";/);
    assert.match(helper, /if \(isOnlineCitation\(citation\)\) return onlineCitationUrl\(citation\);/);
    assert.match(helper, /if \(isOnlineCitation\(citation\)\) return onlineCitationLabel\(citation\);/);
    assert.match(helper, /if \(title && libraryName\) return `\$\{title\} · \$\{libraryName\} · \$\{docLabel\}`;/, 'the local label is untouched');

    const chips = sliceBetween(QBNK, 'function CitationSources(', '// ---- AI message actions');
    assert.match(chips, /onlineCitationIcon\(\)/, 'an online chip carries the external-link mark');
    assert.match(chips, /title: citationChipTitle\(citation\)/);
    assert.match(chips, /`online-\$\{citation\.pmcid \|\| citation\.pmid \|\| citation\.docId\}`/, 'online keys never collide with a local doc id');
});

test('an online citation opens the validated URL, a local one the article reader', () => {
    assert.equal((QBNK.match(/if \(citation && typeof citation === "object" && citation\.source === "online"\) \{/g) || []).length, 3, 'every session screen branches');
    assert.equal((QBNK.match(/const url = onlineCitationUrl\(citation\);/g) || []).length, 3);
    assert.equal((QBNK.match(/runtime\.openExternalUrl\(url\);/g) || []).length, 3, 'the platform opener is preferred');
    assert.equal((QBNK.match(/window\.open\(url, "_blank", "noopener,noreferrer"\)/g) || []).length, 3);
    assert.equal((QBNK.match(/setCitationTarget\(\{\s*config: config,\s*docId: citation\.docId,/g) || []).length, 3, 'the local branch still opens the in-app reader');

    const helper = citationHelperBody();
    assert.match(helper, /\^\\d\{1,9\}\$\/\.test\(pmid\)/, 'a pmid is validated before a URL is built');
    assert.match(helper, /\^PMC\\d\{1,9\}\$\/\.test\(pmcid\)/, 'a pmcid is validated before a URL is built');
    assert.match(helper, /https:\/\/pubmed\.ncbi\.nlm\.nih\.gov\/\$\{pmid\}\//);
    assert.match(helper, /https:\/\/www\.ncbi\.nlm\.nih\.gov\/pmc\/articles\/\$\{pmcid\}\//);
});

// ---- stop controls ------------------------------------------------------

test('one chat stop control sits in the field and the explanation card owns its own', () => {
    const ui = aiTabUi();
    const composer = ui.slice(ui.indexOf('mm-ai-composer-row'));
    assert.match(composer, /mm-ai-composer-field relative flex flex-1 items-center min-w-\[120px\] rounded-lg border/);
    assert.match(composer, /isLoading \? s\.jsx\("button", \{/, 'only a chat request replaces Send');
    assert.doesNotMatch(composer, /explanationRunning \? s\.jsx\("button"/, 'an explanation never replaces Send');
    assert.match(composer, /onClick: stopResponse/);
    assert.match(composer, /"aria-label": "Stop AI response"/);
    assert.match(composer, /background: "var\(--mm-exp-accent\)"/, 'Stop uses the accent fill');
    assert.match(composer, /color: "var\(--mm-exp-accent-ink, var\(--primary-foreground, #fff\)\)"/, 'Stop uses the accent ink');
    assert.match(composer, /disabled: !draft\.trim\(\) \|\| isLoading \|\| libraryBusy \|\| !isAIAvailable/, 'send stays disabled while loading');
    assert.match(composer, /disabled: isLoading \|\| !isAIAvailable/, 'the explanation never disables the textarea');
    assert.match(composer, /paddingRight: "40px"/, 'text clears the in-field button');

    const stop = sliceBetween(ui, 'stopResponse = i.useCallback', 'handleKeyDown');
    assert.match(stop, /"function" == typeof onStopChat && onStopChat\(\)/, 'the composer stop is the chat stop');
    assert.doesNotMatch(stop, /onStopExplanation/, 'the composer never stops the explanation');

    // Exactly one control each: the composer's chat stop and the card's
    // explanation stop, so neither request is left without a way to stop.
    assert.equal((ui.match(/"aria-label": "Stop AI response"/g) || []).length, 1);
    assert.equal((ui.match(/"aria-label": "Stop AI explanation"/g) || []).length, 1);
    assert.match(ui, /explanationRunning && "function" == typeof onStopExplanation && s\.jsx\("button", \{/);

    assert.match(tutorChatBody(), /stop: chat\.stop/, 'the wrapper exposes the machine stop');
    const hook = explanationHook();
    assert.match(hook, /stop: stop,/, 'the explanation hook exposes stop');
    const stopFn = sliceBetween(hook, 'const stop = i.useCallback', '// Prefetch:');
    assert.match(stopFn, /controller\.abort\(\)/, 'it aborts the current controller');
    assert.match(stopFn, /if \(abortRef\.current !== controller\) return;/, 'a superseded run never clears the newer state');
});

// ---- seeded explanation as explicit context ----------------------------

test('the seeded AI explanation rides in mode_instructions, capped', () => {
    const src = QBNK;
    const turn = sliceBetween(src, 'function buildQbankTurn(', 'function useAiTutorChat(');
    assert.match(turn, /priorExplanationContext\(messages\)/, 'the turn adapter includes the bounded seed');

    const helperSource = sliceBetween(src, 'function priorExplanationContext(', 'function buildQbankTurn(');
    // eslint-disable-next-line no-new-func
    const priorExplanationContext = new Function(`${helperSource}; return priorExplanationContext;`)();

    const tenK = 'x'.repeat(10000);
    const block = priorExplanationContext([ { role: 'assistant', kind: 'ai-explanation', content: tenK } ]);
    assert.ok(block.startsWith('Prior AI explanation (context):\n'), 'the block is labelled');
    assert.equal(block.length, 'Prior AI explanation (context):\n'.length + 6000, 'a 10k explanation is capped at 6000');
    assert.equal(priorExplanationContext([ { role: 'user', content: 'hi' } ]), '', 'no seed, no block');
});


test('explanation tool events are guarded by the current controller', () => {
    const hook = explanationHook();

    assert.match(hook, /isCurrentRun = \(\) => abortRef\.current === controller && !controller\.signal\.aborted/);
    assert.match(hook, /onToolCall = name => setState\(current => isCurrentRun\(\) && "loading" === current\.status \?/);
    assert.match(hook, /onToolResult = \(name, outcome\) => setState\(current => isCurrentRun\(\) && "loading" === current\.status \?/);
});

test('the explanation keeps its final summary until the next send', () => {
    const hook = explanationHook();

    assert.match(hook, /label: `done · \$\{toolCounters\.calls\} calls · \$\{toolCounters\.docIds\.size\} docs`/);
    assert.match(hook, /tone: "success"/);
    assert.match(hook, /toolActivity: current\.toolActivity && "error" === current\.toolActivity\.tone/);
    assert.match(hook, /tone: "error"/);

    const success = hook.slice(hook.indexOf('const finalActivity'), hook.indexOf('at.info("AI explanation ready"'));
    assert.doesNotMatch(success, /toolActivity: null/, 'a successful settle keeps the summary');
    const failure = hook.slice(hook.indexOf('const message = error instanceof Error'), hook.indexOf('} finally {'));
    assert.doesNotMatch(failure, /toolActivity: null/, 'a failed settle keeps the failure');

    // The clearing paths still reset it.
    assert.match(hook, /const reset = i\.useCallback\(\(\) => \{[\s\S]*?setState\(aiExplanationIdleState\(\)\)/);
    assert.match(hook, /\}, \[ context\?\.questionId \]\);/);
});

// ---- online session reactivity -----------------------------------------

function onlineSessionHookBody() {
    return sliceBetween(QBNK, 'function useQbankOnlineSession(', 'function useAiTutorChat(');
}

test('the online setting is re-read on an interval and on focus, without a question change', () => {
    const body = onlineSessionHookBody();
    assert.match(body, /const readOnlineKey = \(\) => qbankOnlineSourcesEnabled\(\) \? "online" : "";/, 'the setting and the bridge are re-read together');
    assert.match(body, /const sync = \(\) => setOnlineKey\(current => \{/);
    assert.match(body, /const next = readOnlineKey\(\);/);
    assert.match(body, /return next === current \? current : next;/, 'an unchanged value keeps the state, so nothing re-renders');
    assert.match(body, /const unsubscribe = subscribeAiSettingsPoll\(sync\);/, 'polled while the screen is mounted (shared AI-settings poller)');
    assert.match(body, /window\.addEventListener\("focus", sync\);/, 'and re-read when Settings closes back to the window');
    assert.match(body, /unsubscribe\(\);/);
    assert.match(body, /window\.removeEventListener\("focus", sync\);/);
});

test('an unchanged key reuses the session and a flip rebuilds it', () => {
    const body = onlineSessionHookBody();
    assert.match(body, /if \(onlineSessionRef\.current\.key !== onlineKey\) \{/, 'the ref is compared by value');
    assert.match(body, /key: onlineKey,/, 'the session records the key it was built for');
    assert.match(body, /session: onlineKey \? createOnlineToolSession\(\{/, 'no key, no session');
    assert.match(body, /logger: at/, 'the qbank logger reaches the confined executor');
    assert.match(body, /onlineSessionRef\.current\.session\?\.reset\?\.\(\);/, 'a question change starts the budgets over instead of rebuilding');
});

test('the online session state is logged with three flags, one line per change', () => {
    const body = onlineSessionHookBody();
    assert.match(body, /at\.info\("AI online session", state, "AI"\)/);
    assert.match(body, /enabled: geminiClient\.getSettings\(\)\.onlineSources === !0/);
    assert.match(body, /available: isAiLibraryAvailable\(\)/);
    assert.match(body, /active: !!onlineSessionRef\.current\.session/);
    assert.match(body, /if \(onlineLogRef\.current === signature\) return;/, 'only a real change logs');
});

test('no Tauri bridge means no online session', () => {
    const gate = sliceBetween(QBNK, 'function qbankOnlineSourcesEnabled(', 'function useQbankOnlineSession(');
    assert.match(gate, /geminiClient\.getSettings\(\)\.onlineSources === !0 && isAiLibraryAvailable\(\)/, 'the setting alone is not enough');
    assert.match(onlineSessionHookBody(), /onlineKey \? createOnlineToolSession\(\{[\s\S]*?\}\) : null/, 'an empty key creates no session');
});

test('the online answer rule rides with the turn when online tools are active', () => {
    const turn = sliceBetween(QBNK, 'function buildQbankTurn(', 'function useAiTutorChat(');
    assert.match(turn, /const onlineTools = onlineGrounding === !0;/);
    assert.match(turn, /onlineTools \? QBANK_ONLINE_ANSWER_RULE : ""/);
    assert.match(
        QBNK,
        /const QBANK_ONLINE_ANSWER_RULE = "When no local excerpt answers the question, call search_pubmed before answering, then read the abstract of a returned PMID\. Cite only ids returned in this conversation\.";/
    );
    assert.match(QBNK, /import \{ buildOnlineGroundingHint \} from "\.\/reader-ai-chat\.js";/, 'the shared hint keeps its one home');
});

test('a turn that declares online tools logs the count only', () => {
    const turn = sliceBetween(QBNK, 'function buildQbankTurn(', 'function useAiTutorChat(');
    assert.match(turn, /onlineTools && at\.info\("AI online tools", \{ count: buildOnlineToolDeclarations\(\)\.length \}, "AI"\);/);
});

// ---- figures read through the AI tools -----------------------------------

test('the AI tab shows the figures the model read under the explanation and each answer', () => {
    const hook = explanationHook();
    assert.match(hook, /const figures = librarySession \? librarySession\.getFigures\(\)\.map\(figure => \(\{/);
    assert.match(hook, /figures: figures,/);
    assert.match(hook, /const figureRule = `\\n\\n\$\{FIGURE_GROUNDING_RULE\}`;/);
    assert.match(hook, /\+ lengthOverride \+ figureRule;/);

    const ui = aiTabUi();
    assert.match(ui, /explanationFigures = Array\.isArray\(aiExplanation\?\.figures\) \? aiExplanation\.figures : \[\]/);
    assert.equal((ui.match(/s\.jsx\(AiFigureStrip, \{/g) || []).length, 2, 'one strip under the explanation card and one under each answer');
    assert.match(ui, /figures: explanationFigures,\s*onOpenFigure: onOpenCitation/);
    assert.match(ui, /figures: message\.figures,\s*onOpenFigure: onOpenCitation/);
});
