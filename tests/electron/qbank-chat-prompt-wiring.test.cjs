// qbank-chat-prompt-wiring.test.cjs -- source anchors for the tutor chat.
//
// The chat system prompt must come from ai-prompt-registry.js
// (composeChatSystemPrompt + chatModeSnippet) over the bounded context from
// ai-context.js, not from an inline prompt string in qbank.js.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const QBNK = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

function tutorChatBody() {
  const start = QBNK.search(/function useAiTutorChat\(\{ library: \w+, chatScope: \w+, questionId: \w+ = null \} = \{\}\)/);
  assert.ok(start >= 0, 'useAiTutorChat is present');
  const end = QBNK.indexOf('// ---- AI library selection (per bank) ----', start);
  assert.ok(end > start, 'the hook ends before the library selection section');
  return QBNK.slice(start, end);
}

test('qbank imports the registry composer and mode snippets', () => {
  assert.match(QBNK, /import \{[^}]*composeChatSystemPrompt[^}]*\} from "\.\/ai-prompt-registry\.js";/);
  assert.match(QBNK, /import \{[^}]*chatModeSnippet[^}]*\} from "\.\/ai-prompt-registry\.js";/);
  assert.match(QBNK, /import \{[^}]*buildAiContext[^}]*\} from "\.\/ai-context\.js";/);
});

test('sendMessage builds the system prompt from the bounded context', () => {
  const body = tutorChatBody();
  assert.ok(body.includes('composeChatSystemPrompt({'));
  assert.ok(body.includes('question_context: buildAiContext(questionContextRef.current).text'));
  assert.ok(body.includes('mode_instructions: modeInstructions'));
  assert.ok(body.includes('chatModeSnippet(chatModeForIntent(s))'));
  // Grounding is opt-in and needs a session: no tools means no library context.
  assert.ok(body.includes('tools = session && geminiClient.getSettings().libraryGrounding ? buildLibraryToolDeclarations() : undefined'));
  assert.ok(
    body.includes('library_context: tools && libraryRef.current?.selected?.name ? buildLibraryGroundingHint(libraryRef.current.selected.name) : ""'),
    'library context is empty without a tool session and carries the hint when one is grounded'
  );
  assert.ok(body.includes('latest_user_message: e.trim()'));
});

test('the intent classifier and image options are kept', () => {
  const body = tutorChatBody();
  assert.ok(body.includes('"image_interpretation"'), 'intent classifier still runs');
  assert.ok(body.includes('imageUrls: questionContextRef.current.imageUrls'), 'image options still passed');
});

test('the old inline prompt string is gone', () => {
  assert.ok(!QBNK.includes('You are MingMing AI'), 'no inline chat persona');
});
