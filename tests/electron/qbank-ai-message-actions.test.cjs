const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Per-message AI actions: Make flashcard and Save to note beside Copy.
// Source-level assertions: the real proof is driving a session, but each
// assertion pins a contract that is easy to break in a rewrite:
//   - assistant messages only, hidden when the handler is absent,
//   - all three session roots wire the handlers,
//   - Make flashcard never makes an AI request,
//   - Save to note goes through the session notebook's own notes service.

const readQbank = () =>
  fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'qbank.js'), 'utf8');

const sliceBetween = (src, start, end) => {
  const from = src.indexOf(start);
  assert.ok(from >= 0, `missing anchor: ${start}`);
  const to = src.indexOf(end, from);
  assert.ok(to > from, `missing end anchor: ${end}`);
  return src.slice(from, to);
};

const count = (src, pattern) => (src.match(pattern) || []).length;

const aiTab = (src) => sliceBetween(src, 'function AiTabContent(', 'function AiTabActions(');
const userBranch = (src) =>
  sliceBetween(src, 'messages.map(message => "user" === message.role', 'mm-ai-msg max-w-[90%]');
const assistantBranch = (src) =>
  sliceBetween(src, 'mm-ai-msg max-w-[90%]', '}, message.id))');
const makeFlashcardHandler = (src) =>
  sliceBetween(src, 'const onMakeFlashcard = i.useCallback', 'const onSaveToNote = i.useCallback');
const saveToNoteHandler = (src) =>
  sliceBetween(src, 'const onSaveToNote = i.useCallback', 'return i.useMemo(() => ({');

test('Make flashcard and Save to note live on assistant messages only', () => {
  const src = readQbank();
  const assistant = assistantBranch(src);
  const user = userBranch(src);

  for (const label of ['Make flashcard', 'Save to note']) {
    assert.match(assistant, new RegExp(`title: "${label}"`), `${label} has a title`);
    assert.match(assistant, new RegExp(`"aria-label": "${label}"`), `${label} has an accessible name`);
    assert.ok(!user.includes(`"${label}"`), `${label} is not rendered on a user message`);
  }
  assert.match(assistant, /runMessageAction\(message, "flashcard", onMakeFlashcard\)/);
  assert.match(assistant, /runMessageAction\(message, "note", onSaveToNote\)/);

  // An absent handler hides its action instead of rendering a dead button.
  assert.match(assistant, /"function" == typeof onMakeFlashcard && s\.jsx\("button", \{/);
  assert.match(assistant, /"function" == typeof onSaveToNote && s\.jsx\("button", \{/);

  // 32px hit area on both icon buttons.
  assert.equal(count(assistant, /width: "32px"/g), 2);
  assert.equal(count(assistant, /height: "32px"/g), 2);
});

test('all three session roots wire both handlers', () => {
  const src = readQbank();

  assert.equal(count(src, /aiMessageActions = useAiMessageActions\(\{/g), 3, 'one hook per session root');
  assert.equal(count(src, /onMakeFlashcard: aiMessageActions\.onMakeFlashcard/g), 3, 'all three tabs wire flashcard');
  assert.equal(count(src, /onSaveToNote: aiMessageActions\.onSaveToNote/g), 3, 'all three tabs wire note');
  assert.equal(count(src, /setPendingFlashcard: setPendingFlashcard,/g), 3, 'the existing creator state is reused');
});

test('Make flashcard makes no AI or database request', () => {
  const handler = makeFlashcardHandler(readQbank());

  assert.doesNotMatch(handler, /geminiClient|sendMessage|fetch\(|dbInvoke|generateChatResponse/);
  assert.match(handler, /latestUserPromptBefore\(messagesRef\.current, message\?\.id\)/);
  assert.match(handler, /aiFlashcardFrontFallback\(question\)/);
  assert.match(handler, /aiMessagePlainText\(message\?\.content\)/);
  assert.match(handler, /setPendingFlashcard\(\{/);
  assert.match(handler, /setIsFlashcardCreatorOpen\(!0\)/);
  assert.match(handler, /setIsFlashcardCreatorMinimized\(!1\)/);
});

test('flashcard text is capped at ~2000 chars and reuses the creator prefill', () => {
  const src = readQbank();

  assert.match(src, /const AI_MESSAGE_TEXT_LIMIT = 2000;/);
  assert.match(src, /if \(text\.length <= limit\) return text;/);
  assert.match(src, /return `\$\{text\.slice\(0, limit\)\.trimEnd\(\)\}…`;/);
  // The creator's existing prefill props are fed, not a second creator.
  assert.equal(count(src, /prefilledContent: pendingFlashcard\.active \? \{/g), 3);
  assert.equal(count(src, /front: pendingFlashcard\.frontText,/g), 3);
});

test('Save to note uses the notebook notes service and its question context', () => {
  const src = readQbank();
  const handler = saveToNoteHandler(src);

  assert.match(handler, /await Notes\.createNote\(\{/);
  assert.match(handler, /title: String\(question\?\.topic \|\| question\?\.system \|\| "AI note"\)/);
  assert.match(handler, /content: aiNoteContentHtml\(message\?\.content\)/);
  assert.match(handler, /contextType: "question"/);
  assert.match(handler, /contextId: String\(question\?\.question_id \|\| question\?\.id \|\| ""\)/);
  assert.match(handler, /contextTitle: `Question \$\{questionIndex \+ 1\}/);
  // No new store, storage key, or file write.
  assert.doesNotMatch(handler, /localStorage|setItem|writeFile|dbInvoke|_t\.getState/);
  // The service is the one the notebook editor already uses.
  assert.match(src, /import \* as Notes from "\.\/notes-service\.js";/);
});

test('a message action disables its buttons while it is busy', () => {
  const src = readQbank();
  const tab = aiTab(src);

  assert.match(tab, /\[busyMessageActions, setBusyMessageActions\] = i\.useState\(\{\}\)/);
  assert.match(tab, /busyMessageActionsRef = i\.useRef\(\{\}\)/);
  assert.equal(count(tab, /disabled: aiMessageActionBusy\(busyMessageActions, message\.id\)/g), 2);
  assert.match(tab, /finally \{/);
  assert.match(tab, /delete next\[key\]/);
  assert.match(src, /function aiMessageActionBusy\(busyActions, messageId\) \{/);
  assert.match(src, /busyActions\[`\$\{messageId\}:flashcard`\] \|\| !!busyActions\[`\$\{messageId\}:note`\]/);
});
