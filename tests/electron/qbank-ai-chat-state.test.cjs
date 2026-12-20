// qbank-ai-chat-state.test.cjs -- source anchors for the tutor chat's request
// lifecycle and history identity.
//
// qbank.js imports the real vendor facade at load time, so useAiTutorChat
// cannot be instantiated in Node. These tests pin the three correctness rules:
// a late reply from an aborted request is discarded, the saved chat id is
// scoped to the bank, and a running request keeps the session it started with.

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

function sendMessageBody() {
    const body = tutorChatBody();
    const start = body.indexOf('sendMessage = i.useCallback');
    assert.ok(start >= 0, 'sendMessage is present');
    const end = body.indexOf('clearChat = i.useCallback', start);
    assert.ok(end > start, 'sendMessage ends before clearChat');
    return body.slice(start, end);
}

function resetBody() {
    const body = tutorChatBody();
    const start = body.indexOf('reset = i.useCallback');
    assert.ok(start >= 0, 'reset is present');
    const end = body.indexOf('return {', start);
    assert.ok(end > start, 'reset ends before the hook return');
    return body.slice(start, end);
}

function clearChatBody() {
    const body = tutorChatBody();
    const start = body.indexOf('clearChat = i.useCallback');
    assert.ok(start >= 0, 'clearChat is present');
    const end = body.indexOf('chatIdFor = i.useCallback', start);
    assert.ok(end > start, 'clearChat ends before chatIdFor');
    return body.slice(start, end);
}

function abortInFlightBody() {
    const body = tutorChatBody();
    const start = body.indexOf('abortInFlight = i.useCallback');
    assert.ok(start >= 0, 'abortInFlight is present');
    const end = body.indexOf('openLibrarySession = i.useCallback', start);
    assert.ok(end > start, 'abortInFlight and dropLibrarySession end before openLibrarySession');
    return body.slice(start, end);
}

// ---- request generation guard -------------------------------------------

test('a send owns a generation and a controller', () => {
    const send = sendMessageBody();
    assert.match(send, /const myRequestId = requestIdRef\.current/);
    assert.match(send, /requestIdRef\.current !== myRequestId/);
    assert.match(send, /controller\.signal\.aborted/);
    assert.ok(
        send.indexOf('abortInFlight();') < send.indexOf('const controller = new AbortController();'),
        'the previous controller is aborted before the new send starts'
    );
});

test('every abort bumps the generation, and reset/clear/db change abort', () => {
    const abort = abortInFlightBody();
    assert.match(abort, /requestIdRef\.current \+= 1/, 'aborting invalidates the old generation');
    assert.match(abort, /controller\.abort\(\)/, 'the in-flight controller is aborted');
    assert.match(abort, /dropLibrarySession = i\.useCallback\(\(\) => \{\s*abortInFlight\(\)/, 'dropping the session aborts first');

    assert.match(clearChatBody(), /dropLibrarySession\(\)/, 'clearChat aborts and bumps');
    assert.match(resetBody(), /dropLibrarySession\(\)/, 'reset aborts and bumps');
    // The db-change effect and its cleanup run the same drop path.
    assert.equal((tutorChatBody().match(/dropLibrarySession\(\)/g) || []).length >= 4, true);
});

test('the generation check runs before every message write', () => {
    const send = sendMessageBody();
    const guard = send.indexOf('if (isStaleRequest()) return;');
    const write = send.indexOf('setMessages(d), messagesHistoryRef.current = d');
    assert.ok(guard >= 0, 'the success path has an aborted/generation guard');
    assert.ok(write >= 0, 'the success path still writes the reply');
    assert.ok(guard < write, 'a stale reply is discarded before setMessages/save');

    const errorGuard = send.indexOf('if (isStaleRequest() || isAbortLikeError(err)) return;');
    const errorWrite = send.indexOf('setError(aiChatErrorText(err))');
    assert.ok(errorGuard >= 0, 'the error path has the same guard');
    assert.ok(errorGuard < errorWrite, 'a discarded request shows no error');
});

// ---- bank-scoped chat history -------------------------------------------

test('chat history is keyed by the bank scope, not a bare question id', () => {
    const body = tutorChatBody();
    assert.match(body, /chatScope: chatScope/, 'the hook accepts a chat scope');
    assert.match(body, /`\$\{chatScope\}::\$\{id\}`/, 'the scope is composed into the chat id');
    assert.match(body, /const id = null == questionId \? "" : String\(questionId\)/);

    const reset = resetBody();
    assert.match(reset, /chatIdRef\.current = chatIdFor\(e\)/, 'reset stores the scoped id');
    assert.match(reset, /geminiClient\.loadChatHistory\(chatIdRef\.current\)/, 'the lookup uses the scoped id');
});

test('all three session screens pass the bank scope', () => {
    const mounts = QBNK.match(/useAiTutorChat\(\{ library: aiLibrary, chatScope: progressKey \}\)/g) || [];
    assert.equal(mounts.length, 3, 'every session screen scopes the chat to its bank');
});

// ---- captured tool session ---------------------------------------------

test('executeTool closes over the session captured at send time', () => {
    const send = sendMessageBody();
    assert.match(send, /const session = openLibrarySession\(\)/, 'the session is captured once per send');
    assert.match(send, /const active = session;/, 'the tool executor uses the captured session');
    assert.ok(!send.includes('const active = sessionRef.current;'), 'never the mutable ref');
    assert.match(send, /sessionRef\.current !== active/, 'a library switch fails the tool closed');
    assert.match(send, /code: "no_session"/);
});
