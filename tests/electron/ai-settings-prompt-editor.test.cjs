const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Source-anchor guard for the Settings -> AI prompt editors. The registry
// itself is covered by ai-prompt-registry.test.cjs; this test only proves
// UserSettings.js wires the registry in and keeps the editor accessible.

const SRC = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'UserSettings.js'), 'utf8');

test('AI settings renders both editable prompt editors and the read-only note', () => {
  for (const name of ['PROMPT_IDS', 'PROMPT_DEFINITIONS', 'getPromptTemplate', 'validatePromptTemplate', 'savePromptTemplate']) {
    assert.match(SRC, new RegExp(`\\b${name}\\b`), `${name} is used from the prompt registry`);
  }
  assert.match(SRC, /PromptEditorCard, \{ id: PROMPT_IDS\.CHAT_SYSTEM \}/);
  assert.match(SRC, /PromptEditorCard, \{ id: PROMPT_IDS\.EXPLANATION_STYLE \}/);
  assert.match(SRC, /walkthrough and flashcard prompts are internal and not editable/);
  // The disclaimer stays in Settings -> AI, next to the connection card.
  assert.match(SRC, /AI-generated content can be wrong, incomplete, or outdated/);
});

test('prompt editor is accessible, validates, and Reset only edits the draft', () => {
  // label/textarea association and error description
  assert.match(SRC, /htmlFor: fieldId/);
  assert.match(SRC, /id: fieldId/);
  assert.match(SRC, /"aria-describedby":/);
  assert.match(SRC, /"aria-invalid":/);
  // variable chips are real buttons, so they are keyboard reachable
  assert.match(SRC, /variables\.map\(variable => e\.jsxs\("button"/);
  // insertion happens at the caret and restores focus/selection
  assert.match(SRC, /node\.selectionStart/);
  assert.match(SRC, /node\.setSelectionRange\(position, position\)/);
  // validation gates Save
  assert.match(SRC, /disabled: !validation\.ok/);
  // char count and modified badge
  assert.match(SRC, /draft\.length, " characters"/);
  assert.match(SRC, /children: "Modified"/);
  // Reset loads the default into the draft only; Save persists it.
  const reset = SRC.match(/const onReset = \(\) => \{[\s\S]*?\n    \};/);
  assert.ok(reset, 'onReset is defined');
  assert.match(reset[0], /setDraft\(definition\.defaultTemplate\)/);
  assert.doesNotMatch(reset[0], /savePromptTemplate/);
});
