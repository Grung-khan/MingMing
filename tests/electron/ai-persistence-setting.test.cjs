const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Source-anchor guard for the optional AI explanation persistence toggle in
// Settings -> AI. geminiService owns the setting and its storage key; the
// settings page only reads and patches it. The merge behaviour itself is
// covered by ai-settings-merge.test.cjs.

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const SETTINGS_SRC = fs.readFileSync(path.join(ASSETS, 'UserSettings.js'), 'utf8');
const QBANK_SRC = fs.readFileSync(path.join(ASSETS, 'qbank.js'), 'utf8');
const DISCLAIMER = 'AI-generated content can be wrong, incomplete, or outdated';

test('AI settings exposes the persistence toggle through geminiClient', () => {
  assert.match(SETTINGS_SRC, /Ae\.getSettings\(\)/);
  assert.match(SETTINGS_SRC, /persistExplanations/);
  assert.match(SETTINGS_SRC, /Ae\.saveSettings\(\{/);
  assert.match(SETTINGS_SRC, /persistExplanations: next/);
  // Label, description and the current state are visible.
  assert.match(SETTINGS_SRC, /"Save AI explanations"/);
  assert.ok(
    SETTINGS_SRC.includes(
      "Stores AI explanations inside each question bank's folder, in a separate file. Chat is never saved. Off by default."
    ),
    'the persistence description is rendered'
  );
  assert.match(SETTINGS_SRC, /checked: persistExplanations,/, 'the switch conveys the state');
});

test('the persistence switch stays usable while AI is disabled', () => {
  const handler = SETTINGS_SRC.match(/onCheckedChange: next => \{[\s\S]*?\n\s*\},/);
  assert.ok(handler, 'the persistence switch has its own handler');
  // The row must not be gated on the AI-enabled state (`a`).
  assert.doesNotMatch(handler[0], /enabled|disabled/);
  assert.doesNotMatch(SETTINGS_SRC, /disabled: !a\b/);
});

test('UserSettings never redeclares the AI settings storage key', () => {
  // The key lives in constants.js (LS_KEYS.AI_SETTINGS) and is only touched by
  // geminiService; a literal here would fork the storage location.
  assert.doesNotMatch(SETTINGS_SRC, /MM_ai_settings/);
});

test('the AI disclaimer stays in Settings and out of the chat', () => {
  assert.ok(SETTINGS_SRC.includes(DISCLAIMER), 'Settings -> AI keeps the disclaimer');
  assert.doesNotMatch(QBANK_SRC, /AI-generated content can be wrong/);
});
