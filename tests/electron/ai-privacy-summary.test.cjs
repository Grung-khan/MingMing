const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Source-anchor guard for the read-only "AI data and privacy" summary in
// Settings -> AI. It is documentation only: no toggle, no button, no storage.
// The card is its own component so the slice below is exact.

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const SETTINGS_SRC = fs.readFileSync(path.join(ASSETS, 'UserSettings.js'), 'utf8');

const CARD_SRC = (() => {
  const start = SETTINGS_SRC.indexOf('const AiPrivacyCard =');
  assert.ok(start >= 0, 'AiPrivacyCard is defined');
  const end = SETTINGS_SRC.indexOf('function AiSettingsPanel', start);
  assert.ok(end > start, 'AiPrivacyCard ends before AiSettingsPanel');
  return SETTINGS_SRC.slice(start, end);
})();

test('Settings -> AI renders the AI data and privacy card', () => {
  assert.match(SETTINGS_SRC, /e\.jsx\(AiPrivacyCard, \{\}\)/);
  assert.match(CARD_SRC, /SettingsCard/);
  assert.match(CARD_SRC, /title: "AI data and privacy"/);
  assert.match(CARD_SRC, /description: "What leaves your device when you use AI\."/);
});

test('the card lists what may be sent', () => {
  assert.match(CARD_SRC, /children: "May be sent"/);
  assert.match(CARD_SRC, /question stem/);
  assert.match(CARD_SRC, /answer choices/);
  assert.match(CARD_SRC, /correct answer/);
  assert.match(CARD_SRC, /your answer and result/);
  assert.match(CARD_SRC, /official explanation/);
  assert.match(CARD_SRC, /Lab\/table text/);
  assert.match(CARD_SRC, /image attachments/);
  assert.match(CARD_SRC, /attempt history/);
  assert.match(CARD_SRC, /Notes, only when you include them/);
  assert.match(CARD_SRC, /one library you select/);
});

test('the card lists what is never sent', () => {
  assert.match(CARD_SRC, /children: "Never sent"/);
  assert.match(CARD_SRC, /Other questions or banks/);
  assert.match(CARD_SRC, /file paths/);
  assert.match(CARD_SRC, /API keys/);
  assert.match(CARD_SRC, /full library/);
  assert.match(CARD_SRC, /library you did not select/);
});

test('the card states the read-only library line', () => {
  assert.ok(
    CARD_SRC.includes(
      'Library grounding reads only the selected library through a read-only connection.'
    ),
    'read-only grounding line is present'
  );
});

test('the card adds no storage key and no control', () => {
  // LS_KEYS is imported as `ae` in this module.
  assert.doesNotMatch(CARD_SRC, /localStorage/);
  assert.doesNotMatch(CARD_SRC, /LS_KEYS/);
  assert.doesNotMatch(CARD_SRC, /\bae\./);
  assert.doesNotMatch(CARD_SRC, /onClick|onCheckedChange/);
  assert.doesNotMatch(CARD_SRC, /Ce, \{/); // Switch alias
  assert.doesNotMatch(CARD_SRC, /e\.jsx\("button"/);
});

test('the medical disclaimer still appears exactly once', () => {
  const hits = SETTINGS_SRC.match(/AI-generated content can be wrong/g) || [];
  assert.equal(hits.length, 1, 'one medical disclaimer in Settings -> AI');
});
