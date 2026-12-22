const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Source-anchor guard for the "Send question images" switch in Settings -> AI.
// geminiService owns the setting (default on) and its storage key; the settings
// page only reads and patches it. The merge behaviour itself is covered by
// ai-settings-merge.test.cjs.

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const SETTINGS_SRC = fs.readFileSync(path.join(ASSETS, 'UserSettings.js'), 'utf8');

// The privacy card is its own component, so this slice is exact.
const PRIVACY_CARD_SRC = (() => {
  const start = SETTINGS_SRC.indexOf('const AiPrivacyCard =');
  assert.ok(start >= 0, 'AiPrivacyCard is defined');
  const end = SETTINGS_SRC.indexOf('function AiSettingsPanel', start);
  assert.ok(end > start, 'AiPrivacyCard ends before AiSettingsPanel');
  return SETTINGS_SRC.slice(start, end);
})();

test('AI settings exposes the send-images switch through geminiClient', () => {
  // geminiClient is imported as `Ae` in this file.
  assert.match(SETTINGS_SRC, /Ae\.getSettings\(\)/);
  assert.match(SETTINGS_SRC, /sendImages/);
  // Default is on: only an explicit false turns it off.
  assert.match(SETTINGS_SRC, /t\.sendImages !== !1/);
  assert.match(SETTINGS_SRC, /Ae\.saveSettings\(\{\s*sendImages: next\s*\}\)/);
  // Label, state line, description and accessible switch name.
  assert.match(SETTINGS_SRC, /children: "Send question images"/);
  assert.match(SETTINGS_SRC, /checked: sendImages,/, 'the switch conveys the state');
  assert.ok(
    SETTINGS_SRC.includes(
      'Attach question images to AI requests. Off sends text only. Images can cost more tokens.'
    ),
    'the send-images description is rendered'
  );
  assert.match(SETTINGS_SRC, /"aria-label": "Send question images"/);
});

test('the send-images switch stays usable while AI is disabled', () => {
  const handler = SETTINGS_SRC.match(/onCheckedChange: next => \{\s*setSendImages[\s\S]*?\n\s*\},/);
  assert.ok(handler, 'the send-images switch has its own handler');
  // Independent of the AI enable toggle (state `a`), like the other rows.
  assert.doesNotMatch(handler[0], /\benabled\b/);
  assert.doesNotMatch(handler[0], /\ba\b/);
  assert.match(handler[0], /setSendImages\(next\)/);
  assert.match(handler[0], /Ae\.saveSettings\(/);
});

test('the privacy list ties image attachments to the setting', () => {
  assert.match(
    PRIVACY_CARD_SRC,
    /image attachments \(only when Send question images is on\)/
  );
});

test('the medical disclaimer still appears exactly once', () => {
  const hits = SETTINGS_SRC.match(/AI-generated content can be wrong/g) || [];
  assert.equal(hits.length, 1, 'one medical disclaimer in Settings -> AI');
});
