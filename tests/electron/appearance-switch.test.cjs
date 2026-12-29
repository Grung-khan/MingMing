const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('appearanceForPlatform defaults to mingming (no publisher hardcoding)', () => {
  const keysPath = path.join(process.cwd(), 'public', 'assets', 'platform-keys.js');
  assert.ok(fs.existsSync(keysPath), 'platform-keys.js must exist');
  const src = fs.readFileSync(keysPath, 'utf8');

  // Publisher/platform no longer hardcode a skin. The user chooses per publisher
  // in Preferences; unchosen defaults to MingMing for every bank.
  assert.match(src, /export function appearanceForPlatform\(_platform\) \{\s*return APPEARANCE\.MINGMING;\s*\}/);
  assert.doesNotMatch(src, /APPEARANCE_BY_PUBLISHER/, 'publisher→skin hardcoding is removed');
  assert.doesNotMatch(src, /APPEARANCE\.UWORLD/,
    'appearance names the UI skin, never the bank vendor');
  assert.match(src, /export const APPEARANCE = \{\s*STUDY: "study",\s*EXAM: "exam",\s*MINGMING: "mingming",?\s*\};/,
    'APPEARANCE should expose exactly the three UI skins');
});

test('quiz appearance defaults and appearance switch options are wired', () => {
  const qbankPath = path.join(process.cwd(), 'public', 'assets', 'qbank.js');
  const qbankSrc = fs.readFileSync(qbankPath, 'utf8');

  // The per-bank resolver applies: manifest-declared appearance > user publisher
  // preference > MingMing default.
  assert.match(
    qbankSrc,
    /activeAppearance \|\| appearanceForBank\(screenState\.platform, screenState\.dbPath\)/,
    'quiz appearance defaults should come from the per-bank appearance resolver'
  );

  assert.match(
    qbankSrc,
    /\[appearanceMode, setAppearanceMode\] = i\.useState\(\(\) => appearanceForBank\(platform, dbPath\)\)/,
    'create-quiz should prepopulate interface mode from the bank appearance'
  );

  assert.match(
    qbankSrc,
    /appearanceMode,/,
    'create-quiz start payload should include selected appearance mode'
  );

  assert.match(
    qbankSrc,
    /\}, startQuizSession = e => \{\s*setActiveAppearance\(e\.appearanceMode \|\| null\);/,
    'quiz launcher should honor selected appearance mode before starting'
  );

  assert.match(
    qbankSrc,
    /onSwitchAppearance: switchAppearance,\s*currentAppearance: e/,
    'quiz renderer should always pass appearance-switch props to session interfaces'
  );

  // All three skins (Exam, MingMing, Study) are available for every bank —
  // the Study style is never gated on the bank's name/platform.
  assert.match(
    qbankSrc,
    /children: "Study"/,
    'quiz create screen should always expose the Study style option'
  );
  assert.match(
    qbankSrc,
    /children: "Exam"/,
    'quiz create screen should always expose the Exam style option'
  );
  assert.doesNotMatch(
    qbankSrc,
    /"study-qbank" === platform && s\.jsx\("button", \{\s*onClick: \(\) => setAppearanceMode\(Pk\.STUDY\)/,
    'session setup should not gate the Study style button on the platform'
  );
  assert.doesNotMatch(
    qbankSrc,
    /ambossAppearanceOption/,
    'session screens should not thread a platform-gated appearance flag'
  );

  const readerPath = path.join(process.cwd(), 'public', 'assets', 'DatabaseReaderAdapter.js');
  const readerSrc = fs.readFileSync(readerPath, 'utf8');

  assert.doesNotMatch(
    readerSrc,
    /ambossAppearanceOption/,
    'in-session settings should not thread a platform-gated appearance flag'
  );

  assert.match(
    readerSrc,
    /n\.jsx\("button", \{[\s\S]*?children: "Study"/,
    'reader settings should always render Study Style button'
  );
});
