const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ui = fs.readFileSync(path.join(process.cwd(), 'public', 'assets', 'ui-components.js'), 'utf8');
const start = ui.indexOf('const AboutModal = ');
const end = ui.indexOf('const AppSidebar = ', start);
assert.notEqual(start, -1);
assert.notEqual(end, -1);
const about = ui.slice(start, end);

test('About is a centred identity block with the version below the name', () => {
  assert.match(about, /className: "mm-about2-brand"/);
  assert.doesNotMatch(about, /mm-about2-icon|icon\.png/, 'no logo image or svg is used');
  assert.match(about, /className: "mm-about2-version", children: "v" \+ version/);
  assert.match(about, /className: "mm-about2-version-line"/, 'version and platform share a line');
  assert.match(about, /className: "mm-about2-desc"/);
});

test('About is labelled About and credits GulRungKhan without a title', () => {
  assert.match(about, /Made by GulRungKhan/);
  assert.doesNotMatch(about, /Dr\.\s*GulRungKhan/);
  assert.match(ui, /children: "About App"/);
});

test('About keeps the core actions and adds releases, issues, telegram and copy', () => {
  for (const label of ['Website', "What's new", 'Features', 'Source code', 'Open-source licenses', 'License', 'Donate', 'Releases', 'Report an issue', 'Telegram', 'Copy link']) {
    assert.ok(about.includes(`"${label}"`), `missing ${label}`);
  }
  assert.match(about, /mm-about2-donate-note/);
});

test('diagnostics can be copied', () => {
  assert.match(about, /const diagnostics = \[/);
  assert.match(about, /User agent: \$\{navigator\.userAgent\}/);
  assert.match(about, /Copy diagnostics/);
  assert.match(about, /navigator\.clipboard\.writeText/);
});

test('update status uses the shared release lookup', () => {
  assert.match(about, /await fetchLatestRelease\(\)/);
  assert.match(about, /isNewer\(latest\.version, semver\)/);
  assert.match(ui, /import \{ fetchLatestRelease \} from "\.\/update-service\.js";/);
  assert.match(ui, /import \{ isNewer \} from "\.\/version-utils\.js";/);
  assert.match(about, /Update available/);
  assert.match(about, /Up to date/);
});

test("What's new reads the changelog and renders it as markdown", () => {
  assert.match(about, /raw\.githubusercontent\.com\/Grung-khan\/MingMing\/master/);
  assert.match(about, /CHANGELOG\.md/);
  assert.match(about, /const changelogSections = text =>/);
  assert.match(about, /const markdown = text =>/);
  assert.match(about, /mm-about2-version-row/);
  assert.match(about, /installed/);
});

test('documents are cached for offline use', () => {
  assert.match(about, /He\.ABOUT_DOC\(kind\)/);
  assert.match(about, /localStorage\.setItem\(He\.ABOUT_DOC\(kind\), JSON\.stringify\(\{ text, at: Date\.now\(\) \}\)\)/);
  assert.match(about, /Saved copy/);
  assert.match(about, /Refresh/);
});

test('the what\'s-new dot clears once seen', () => {
  assert.match(about, /He\.ABOUT_SEEN_VERSION/);
  assert.match(about, /const unseen = seenVersion !== semver;/);
  assert.match(about, /mm-about2-unread/);
});

test('licenses are structured and the AGPL license has a summary', () => {
  assert.match(about, /const splitSections = text =>/);
  assert.match(about, /mm-about2-license-card/);
  assert.match(about, /AGPL-3\.0 in plain words/);
  assert.match(about, /Read full text/);
  assert.match(about, /THIRD_PARTY_NOTICES\.md/);
});

test('privacy details are reachable', () => {
  assert.match(about, /const privacyList = \[/);
  assert.match(about, /What can leave it\?/);
  assert.match(about, /Gemini API key/);
});

test('the dialog traps focus and closes on Escape', () => {
  assert.match(about, /useFocusTrap\(modalRef, onClose\)/);
  assert.match(ui, /function useFocusTrap\(ref, onClose, active = true\)/);
  assert.match(ui, /event\.key === "Escape"/);
  assert.match(ui, /event\.key !== "Tab"/);
  assert.match(ui, /lastEl\.focus\(\)/);
  assert.match(ui, /firstEl\.focus\(\)/);
});

test('privacy comes before the donate note', () => {
  assert.ok(about.indexOf('What can leave it?') < about.indexOf('MingMing is free and stays free'));
});
