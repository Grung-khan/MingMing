// Source anchors for the structured AI step logs. The transport and the chat
// core must log every step so a retrieval failure is diagnosable, and those
// logs must carry metadata only: no prompt, message, article text, path or key.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const read = name => fs.readFileSync(path.join(ASSETS, name), 'utf8');

const GEMINI = read('geminiService.js');
const SESSION = read('ai-chat-session.js');

// The exact logger call for one event, from its name to the closing "AI" tag.
function logCall(source, event) {
  const anchor = `"${event}"`;
  const start = source.indexOf(anchor);
  assert.ok(start >= 0, `${event} is logged`);
  const end = source.indexOf('"AI");', start);
  assert.ok(end > start, `${event} is tagged with the AI context`);
  return source.slice(start, end + '"AI");'.length);
}

function assertFields(call, fields) {
  for (const field of fields) {
    assert.ok(call.includes(`${field}:`), `${field} is logged`);
  }
}

test('the transport logs every request step', () => {
  const request = logCall(GEMINI, 'AI request');
  assert.match(request, /^"AI request"/);
  assertFields(request, ['model', 'tools', 'historyMessages', 'historyChars', 'stream']);
  assert.ok(GEMINI.includes('i.info("AI request"'), 'info level');

  const round = logCall(GEMINI, 'AI tool round');
  assert.ok(GEMINI.includes('i.info("AI tool round"'), 'info level');
  assertFields(round, ['round', 'calls', 'toolRounds']);

  const forced = logCall(GEMINI, 'AI forced answer');
  assert.ok(GEMINI.includes('i.info("AI forced answer"'), 'info level');
  assertFields(forced, ['round']);

  const dropped = logCall(GEMINI, 'AI tools dropped');
  assert.ok(GEMINI.includes('i.info("AI tools dropped"'), 'info level');
  assert.ok(dropped.includes('reason: "400"'));

  const response = logCall(GEMINI, 'AI response');
  assert.ok(GEMINI.includes('i.info("AI response"'), 'info level');
  assertFields(response, ['model', 'chars', 'finishReason', 'truncated', 'toolRounds', 'toolsDropped']);

  const error = logCall(GEMINI, 'AI request error');
  assert.ok(GEMINI.includes('i.warn("AI request error"'), 'warn level');
  assertFields(error, ['model', 'status', 'message']);
});

test('the chat core logs every send step', () => {
  const send = logCall(SESSION, 'AI chat send');
  assert.ok(SESSION.includes('logger.info("AI chat send"'), 'info level');
  assertFields(send, ['scopeId', 'library', 'tools', 'historyMessages']);

  const call = logCall(SESSION, 'AI tool call');
  assert.ok(SESSION.includes('logger.info("AI tool call"'), 'info level');
  assertFields(call, ['tool', 'dbId', 'query', 'docId']);

  const result = logCall(SESSION, 'AI tool result');
  assert.ok(SESSION.includes('logger.info("AI tool result"'), 'info level');
  assertFields(result, ['tool', 'ok', 'code', 'chars']);

  const settled = logCall(SESSION, 'AI chat settled');
  assert.ok(SESSION.includes('logger.info("AI chat settled"'), 'info level');
  assertFields(settled, ['scopeId', 'chars', 'toolCalls', 'docs', 'aborted']);

  const error = logCall(SESSION, 'AI chat error');
  assert.ok(SESSION.includes('logger.warn("AI chat error"'), 'warn level');
  assertFields(error, ['scopeId', 'code', 'message']);
});

test('the logged query is a short prefix, never the full query', () => {
  const call = logCall(SESSION, 'AI tool call');
  assert.ok(call.includes('args.query.slice(0, 120)'), 'the query is capped at 120 chars');
  assert.ok(!call.includes('slice(0, 200)'), 'the audit line prefix is not reused');
});

test('no log call carries content, a path or an API key', () => {
  const events = [
    [GEMINI, 'AI request'],
    [GEMINI, 'AI tool round'],
    [GEMINI, 'AI forced answer'],
    [GEMINI, 'AI tools dropped'],
    [GEMINI, 'AI response'],
    [GEMINI, 'AI request error'],
    [SESSION, 'AI chat send'],
    [SESSION, 'AI tool call'],
    [SESSION, 'AI tool result'],
    [SESSION, 'AI chat settled'],
    [SESSION, 'AI chat error'],
  ];
  // Field names that would leak prompt/message text, tool payloads, a file
  // path, the request body or the key.
  const forbidden = ['systemPrompt', 'prompt:', 'content:', 'text:', 'apiKey', 'key:', 'path', 'body', 'url', 'args:', 'AIza'];
  for (const [source, event] of events) {
    const call = logCall(source, event);
    for (const field of forbidden) {
      assert.ok(!call.includes(field), `${event} must not log ${field}`);
    }
  }
});
