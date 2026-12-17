const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const settings = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'UserSettings.js'), 'utf8');

test('settings is grouped into seven sections with legacy tab ids preserved', () => {
  for (const label of ['Profile', 'Appearance', 'Study', 'Reading & input', 'AI', 'Data & updates', 'Keyboard shortcuts']) {
    assert.match(settings, new RegExp(`label: "${label}"`), `${label} section must exist`);
  }
  assert.match(settings, /general: "profile"/);
  assert.match(settings, /appearance: "appearance"/);
  assert.match(settings, /preferences: "study"/);
  assert.match(settings, /customization: "study"/);
  assert.match(settings, /data: "data"/);
});

test('resource-driven settings open as sub-pages', () => {
  assert.match(settings, /const SettingsSubpage = /);
  assert.match(settings, /subpage: \(\) => e\.jsx\(ContentFontCard, \{ bare: !0 \}\)/);
  assert.match(settings, /subpage: \(\) => e\.jsx\(ReferenceLibrarySettings, \{ bare: !0 \}\)/);
  assert.match(settings, /subpage: \(\) => e\.jsx\(DefaultSessionScreenSettings, \{ bare: !0 \}\)/);
});

test('keyboard cursor and app-wide shortcuts are separate', () => {
  assert.match(settings, /title: "Keyboard cursor",/);
  assert.match(settings, /const AppShortcutsCard = /);
  assert.match(settings, /label: "Keyboard shortcuts"/);
});

test('the settings page can be searched', () => {
  assert.match(settings, /placeholder: "Search settings"/);
  assert.match(settings, /Search results/);
  assert.match(settings, /No settings match that search/);
});
