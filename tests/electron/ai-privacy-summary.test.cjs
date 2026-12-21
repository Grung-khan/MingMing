const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

// Source-anchor guard for the read-only "AI policy and data" summary in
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

test('Settings -> AI renders the AI policy and data card', () => {
  assert.match(SETTINGS_SRC, /e\.jsx\(AiPrivacyCard, \{\}\)/);
  assert.match(CARD_SRC, /SettingsCard/);
  assert.match(CARD_SRC, /title: "AI policy and data"/);
  assert.match(CARD_SRC, /description: "What leaves your device when you use AI\."/);
});

test('the card lists what may be sent', () => {
  assert.match(CARD_SRC, /children: "May be sent"/);
  assert.match(CARD_SRC, /question stem/);
  assert.match(CARD_SRC, /answer choices/);
  assert.match(CARD_SRC, /correct answer/);
  assert.match(CARD_SRC, /your answer and result/);
  assert.match(CARD_SRC, /provided explanation/);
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

test('the medical disclaimer lives in the policy card exactly once', () => {
  const hits = SETTINGS_SRC.match(/AI-generated content can be wrong/g) || [];
  assert.equal(hits.length, 1, 'one medical disclaimer in Settings -> AI');
  assert.match(CARD_SRC, /AI-generated content can be wrong/, 'the policy card owns the disclaimer');
  const readOnly = CARD_SRC.indexOf(
    'Library grounding reads only the selected library through a read-only connection.'
  );
  const disclaimer = CARD_SRC.indexOf('AI-generated content can be wrong');
  assert.ok(
    readOnly >= 0 && disclaimer > readOnly,
    'the disclaimer follows the sent/never-sent lists and the read-only line'
  );
  // The features/connection card no longer carries it.
  const featuresStart = SETTINGS_SRC.indexOf('function AiSettingsPanel');
  const featuresEnd = SETTINGS_SRC.indexOf('e.jsx(AiPrivacyCard, {})', featuresStart);
  assert.ok(featuresEnd > featuresStart, 'the privacy card follows the features card');
  assert.doesNotMatch(
    SETTINGS_SRC.slice(featuresStart, featuresEnd),
    /AI-generated content can be wrong/,
    'the disclaimer is not in the features card'
  );
});
