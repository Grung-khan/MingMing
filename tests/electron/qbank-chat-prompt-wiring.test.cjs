// qbank-chat-prompt-wiring.test.cjs -- source anchors for the tutor chat.
//
// The chat system prompt must come from ai-prompt-registry.js
// (composeChatSystemPrompt + chatModeSnippet) over the bounded context from
// ai-context.js, not from an inline prompt string in qbank.js. The neutral
// request machine lives in ai-chat-session.js; the prompt assembly is the
// qbank turn adapter's job.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

function buildTurnBody() {
  const start = QBNK.indexOf('function buildQbankTurn(');
  assert.ok(start >= 0, 'buildQbankTurn is present');
  const end = QBNK.indexOf('function useAiTutorChat(', start);
  assert.ok(end > start, 'the turn builder ends before the hook');
  return QBNK.slice(start, end);
}

test('qbank imports the registry composer and mode snippets', () => {
  assert.match(QBNK, /import \{[^}]*composeChatSystemPrompt[^}]*\} from "\.\/ai-prompt-registry\.js";/);
  assert.match(QBNK, /import \{[^}]*chatModeSnippet[^}]*\} from "\.\/ai-prompt-registry\.js";/);
  assert.match(QBNK, /import \{[^}]*buildAiContext[^}]*\} from "\.\/ai-context\.js";/);
});

test('sendMessage builds the system prompt from the bounded context', () => {
  const body = buildTurnBody();
  assert.ok(body.includes('composeChatSystemPrompt({'));
  assert.ok(body.includes('question_context: buildAiContext(context, { independentReview: independentReview === !0 }).text'));
  assert.ok(body.includes('mode_instructions: modeInstructions'));
  assert.ok(body.includes('chatModeSnippet(chatModeForIntent(intent))'));
  // Grounding is opt-in and needs a session: no tools means no library context.
  assert.ok(body.includes('const tools = canUseLibrary && geminiClient.getSettings().libraryGrounding;'));
  assert.ok(
    body.includes('tools && selected?.name ? buildLibraryGroundingHint(selected.name) : ""'),
    'the local hint is still tied to a grounded tool session'
  );
  assert.ok(
    body.includes('onlineTools ? buildOnlineGroundingHint() : ""'),
    'the online hint is appended when an online session exists'
  );
  assert.ok(body.includes('library_context: libraryContext'));
  assert.ok(body.includes('latest_user_message: latestUserMessage.trim()'));
});

test('the intent classifier and image options are kept', () => {
  const classifier = QBNK.slice(QBNK.indexOf('function classifyChatIntent('), QBNK.indexOf('function buildTutoringMemory('));
  assert.ok(classifier.includes('"image_interpretation"'), 'intent classifier still runs');
  const body = buildTurnBody();
  assert.ok(body.includes('imageUrls: context.imageUrls'), 'image options still passed');
  assert.ok(body.includes('questionHtml: context.questionText'), 'question html still passed');
});

test('the old inline prompt string is gone', () => {
  assert.ok(!QBNK.includes('You are MingMing AI'), 'no inline chat persona');
});
