const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = name => fs.readFileSync(path.join(process.cwd(), 'public', 'assets', name), 'utf8');

const settings = read('UserSettings.js');
const gemini = read('geminiService.js');

// The AI card is JSX wiring, so this is a source-level contract: the stored
// key must never be rendered back into the input, and clearing must go
// through the same saveSettings path as everything else.
const panel = settings.slice(
  settings.indexOf('function AiSettingsPanel()'),
  settings.indexOf('// Shared dialog behaviour')
);

test('the AI key input is write-only and never renders the stored key', () => {
  assert.notEqual(panel, '', 'AiSettingsPanel must exist');
  assert.match(panel, /\[i, n\] = r\.useState\(""\)/, 'the input state must start empty');
  assert.doesNotMatch(panel, /useState\(t\.apiKey\)/, 'the stored key must not be copied into state');
  assert.match(panel, /value: i,/, 'the input value is the draft only');
  assert.doesNotMatch(panel, /value: t\.apiKey/, 'never interpolate the stored key into the input');
  assert.doesNotMatch(panel, /value: Ae\.getSettings\(\)\.apiKey/, 'never interpolate the stored key into the input');
});

test('the placeholder reflects whether a key is configured', () => {
  assert.match(panel, /\[keyConfigured, setKeyConfigured\] = r\.useState\(!!t\.apiKey\)/);
  assert.match(panel, /placeholder: keyConfigured \? "Configured" : "AIzaSy\.\.\."/);
});

test('saving a typed key stores it and returns the field to write-only', () => {
  assert.match(panel, /apiKey: e,/, 'the trimmed draft is what gets saved');
  assert.match(panel, /setKeyConfigured\(!!e\)/);
  assert.match(panel, /disabled: !i\.trim\(\)/);
});

test('Clear key empties the key through saveSettings', () => {
  assert.match(panel, /"Clear key"/);
  assert.match(panel, /\(keyConfigured \|\| i\) && e\.jsxs\("button"/, 'the action shows whenever a key exists');
  const clear = panel.slice(panel.indexOf('A = r.useCallback'), panel.indexOf('S = r.useCallback'));
  assert.match(clear, /Ae\.saveSettings\(/);
  assert.match(clear, /apiKey: ""/);
  assert.match(clear, /additionalApiKeys: l/, 'the additional keys list is left alone');
  assert.match(clear, /setKeyConfigured\(!1\)/);
});

test('toggling and editing extra keys preserves the stored key', () => {
  const preserved = panel.match(/apiKey: Ae\.getSettings\(\)\.apiKey/g) || [];
  assert.equal(preserved.length, 2, 'both the toggle and the extra-keys save must keep the stored key');
});

test('the key field and its visibility toggle are labelled', () => {
  assert.match(panel, /id: "ai-api-key"/, 'the input has an id');
  assert.match(panel, /htmlFor: "ai-api-key"/, 'the label points at it');
  assert.match(panel, /"aria-label": v \? "Hide API key" : "Show API key"/, 'the eye names its action');
  assert.match(panel, /"aria-pressed": v/, 'the eye reports the visible state');
});

test('geminiService keeps its synchronous getters and plaintext shape', () => {
  for (const getter of ['getSettings()', 'getApiKey()', 'getAllApiKeys()', 'getNextAvailableApiKey()', 'isAvailable()']) {
    assert.match(gemini, new RegExp(`${getter.replace(/[()]/g, m => '\\' + m)}\\s*\\{`), `${getter} must still exist`);
  }
  assert.match(gemini, /localStorage\.getItem\(n\.AI_SETTINGS\)/);
  assert.match(gemini, /localStorage\.setItem\(n\.AI_SETTINGS, JSON\.stringify\(e\)\)/);
  assert.match(gemini, /export \{ geminiClient \};/);
  assert.match(gemini, /SEC-8/, 'the keychain TODO must be documented');
});
