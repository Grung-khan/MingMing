const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Source-anchor guard for the library grounding master switch in Settings -> AI.
// geminiService owns the setting (default on) and its storage key; the settings
// page only reads and patches it. The merge behaviour itself is covered by
// ai-settings-merge.test.cjs.

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const SETTINGS_SRC = fs.readFileSync(path.join(ASSETS, 'UserSettings.js'), 'utf8');
const QBANK_SRC = fs.readFileSync(path.join(ASSETS, 'qbank.js'), 'utf8');

const PRIVACY_SENTENCE =
  'When enabled for a question bank, the AI can read only the library you select there. ' +
  'Retrieved library text is sent to Google Gemini with your question. ' +
  'No library text is sent while grounding is off.';
const DISCLAIMER = 'AI-generated content can be wrong, incomplete, or outdated';

test('AI settings exposes the library grounding switch through geminiClient', () => {
  // geminiClient is imported as `Ae` in this file.
  assert.match(SETTINGS_SRC, /Ae\.getSettings\(\)/);
  assert.match(SETTINGS_SRC, /libraryGrounding/);
  // Default is on: only an explicit false turns it off.
  assert.match(SETTINGS_SRC, /t\.libraryGrounding !== !1/);
  assert.match(SETTINGS_SRC, /Ae\.saveSettings\(\{\s*libraryGrounding: next\s*\}\)/);
  // Label, state line and accessible switch name.
  assert.match(SETTINGS_SRC, /children: "Library grounding"/);
  assert.match(SETTINGS_SRC, /libraryGrounding \? "On" : "Off"/);
  assert.match(SETTINGS_SRC, /"aria-label": "Library grounding"/);
});

test('the grounding switch stays usable while AI is disabled', () => {
  const handler = SETTINGS_SRC.match(/onCheckedChange: next => \{\s*setLibraryGrounding[\s\S]*?\n\s*\},/);
  assert.ok(handler, 'the grounding switch has its own handler');
  // Independent of the AI enable toggle (state `a`), like the persistence row.
  assert.doesNotMatch(handler[0], /\benabled\b/);
  assert.doesNotMatch(handler[0], /\ba\b/);
  assert.match(handler[0], /setLibraryGrounding\(next\)/);
  assert.match(handler[0], /Ae\.saveSettings\(/);
});

test('the privacy sentence is stated exactly once', () => {
  const occurrences = SETTINGS_SRC.split(PRIVACY_SENTENCE).length - 1;
  assert.equal(occurrences, 1, 'grounding privacy sentence appears once in Settings -> AI');
});

test('the medical disclaimer stays in Settings and out of the chat', () => {
  assert.ok(SETTINGS_SRC.includes(DISCLAIMER), 'Settings -> AI keeps the disclaimer');
  assert.doesNotMatch(QBANK_SRC, /AI-generated content can be wrong/);
});
