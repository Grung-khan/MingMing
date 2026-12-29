const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readAsset(name) {
  return fs.readFileSync(path.join(process.cwd(), 'public', 'assets', name), 'utf8');
}

function readPublic(name) {
  return fs.readFileSync(path.join(process.cwd(), 'public', name), 'utf8');
}

const CONTENT_MARKER = '/* ---- Content bold + content links';

function contentBlock(css) {
  const start = css.indexOf(CONTENT_MARKER);
  assert.ok(start >= 0, 'the shared content bold/link block must exist in qbank.css');
  return css.slice(start);
}

test('content emphasis and link tokens live in one place', () => {
  const css = readAsset('mm-ui-legacy.css');
  assert.match(css, /--content-bold:\s*#a6530d;/, 'the content bold colour is the fixed MingMing orange');
  assert.match(css, /--content-link:\s*#1a56db;/, 'the light-theme link blue must be the default');
  assert.match(css, /--content-link-hover:\s*#1e40af;/);
  const dark = css.slice(css.indexOf(":root[data-theme='dark']"));
  assert.match(dark, /--content-link:\s*#79b8ff;/, 'dark themes need the lighter link blue');
});

test('content bold applies to every rendered content surface except stems and answers', () => {
  const block = contentBlock(readAsset('qbank.css'));
  for (const surface of [
    '.exam-explanation-content',
    '.study-explanation-content',
    '.explanation-content',
    '.mm-html-table-body',
  ]) {
    assert.ok(block.includes(surface), `${surface} must inherit the content bold colour`);
  }
  assert.ok(!/question-content strong/.test(block), 'question stems are out of scope');
  assert.ok(!/answer-content strong/.test(block), 'answer choices are out of scope');
  assert.match(block, /color:var\(--content-bold, #a6530d\) !important;/);
  assert.match(block, /color:inherit !important;/, 'highlighted text and table headers keep their own colour');
});

test('content links are one blue with a solid underline, not the border hack', () => {
  const block = contentBlock(readAsset('qbank.css'));
  assert.match(block, /color:var\(--content-link, #1a56db\) !important;/);
  assert.match(block, /text-decoration:underline !important;/);
  assert.match(block, /text-underline-offset:2px;/);
  assert.match(block, /html \.prose a/);

  for (const file of ['DatabaseReaderAdapter.css', 'ArticleMode.css']) {
    const css = readAsset(file);
    assert.ok(css.includes('var(--content-link'), `${file} links must resolve the shared blue`);
    assert.doesNotMatch(css, /border-bottom:1px solid transparent/, `${file} must not fake the underline with a border`);
  }
});

test('the accent-bold class and its toggle are retired', () => {
  const qbank = readAsset('qbank.js');
  assert.ok(!qbank.includes('mm-accent-bold'), 'the session roots must not gate bold on a theme accent');
  assert.equal(qbank.split('accentBoldOption: !0').length - 1, 0,
    'the explanation-only toggle is replaced by the universal content bold colour');
  assert.doesNotMatch(readAsset('qbank.css'), /Accent-coloured bold/);
});

test('page colour themes are shared and wired globally (Study excluded)', () => {
  const pageThemes = readAsset('page-themes.js');
  assert.match(pageThemes, /const MINGMING_PAGE_THEMES = \{/);
  for (const id of ['theme', 'paper', '"soft-gray"', 'dark']) {
    assert.ok(pageThemes.includes(id), `page theme ${id} must be defined`);
  }
  assert.match(pageThemes, /export \{[\s\S]*MINGMING_PAGE_THEMES[\s\S]*readPageTheme[\s\S]*writePageTheme[\s\S]*\}/);
  const qbank = readAsset('qbank.js');
  assert.match(qbank, /from "\.\/page-themes\.js"/);
  assert.match(qbank, /readPageTheme\(\)/);
  assert.match(qbank, /saveUiPreferences\(\{\s*mingmingPageTheme: e\s*\}\)/);
  // Study stays presentation-only; other qbank skins and article reader can use page colour.
  assert.doesNotMatch(qbank, /(?:Pk\.STUDY\s*===\s*Pna\(currentAppearance\)|"study"\s*===\s*currentAppearance)\s*\?\s*MINGMING_PAGE_THEMES/);
});

test('the settings drawer renders the page colour picker when the skin allows it', () => {
  const src = readAsset('DatabaseReaderAdapter.js');
  assert.match(src, /pageThemeOption: pageThemeOption/);
  assert.match(src, /pageThemeOptions: pageThemeOptions/);
  assert.match(src, /onPageThemeChange: onPageThemeChange/);
  assert.match(src, /children: "Page color"/);


  const qbank = readAsset('qbank.js');
  assert.match(qbank, /pageThemeOption: "mingming" === currentAppearance,/);
  assert.match(qbank, /pageThemeOptions: buildPageThemeOptions\(isDark\)/);
  assert.match(qbank, /pageThemeOptions: buildPageThemeOptions\(appIsDark\)/);
  assert.doesNotMatch(qbank, /pageThemeOptions: buildPageThemeOptions\(\)/, 'page colours are filtered by app-theme category');
});
