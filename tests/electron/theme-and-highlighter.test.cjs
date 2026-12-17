const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const pageThemes = read(path.join('public', 'assets', 'page-themes.js'));
const qbank = read(path.join('public', 'assets', 'qbank.js'));
const dra = read(path.join('public', 'assets', 'DatabaseReaderAdapter.js'));
const settings = read(path.join('public', 'assets', 'UserSettings.js'));
const css = read(path.join('public', 'assets', 'mm-ui-legacy.css'));

test('page colours re-point surface and foreground tokens together', () => {
  for (const pair of ['"--background": c.bg', '"--foreground": c.text', '"--card": c.contentBg', '"--card-foreground": c.contentText', '"--modal-bg": c.contentBg', '"--popover": c.contentBg', '"--popover-foreground": c.contentText']) {
    assert.ok(pageThemes.includes(pair), `missing ${pair}`);
  }
});

test('the page colour is applied to the document while a session is mounted', () => {
  assert.match(qbank, /function PageThemeDocumentScope\(\{ colors \}\)/);
  assert.match(qbank, /const el = document\.documentElement;/);
  const mounts = qbank.split('s.jsx(PageThemeDocumentScope, {').length - 1;
  assert.equal(mounts, 2, 'both session skins must mount it');
  assert.match(qbank, /backgroundColor: pageThemeColors \? pageThemeColors\.colors\.bg :/);
});

test('session settings only offers the chosen highlighter colours', () => {
  assert.match(dra, /children: readHighlightToolbarColors\(\)\.map\(hex => \{/);
  assert.doesNotMatch(dra, /children: HIGHLIGHT_COLOR_PRESETS\.map\(e => n\.jsx\("button"/);
});

test('multicolor and auto-highlight stay mutually exclusive but usable', () => {
  const multicolor = dra.slice(dra.indexOf('id: "multicolor"'), dra.indexOf('id: "autoHighlight"'));
  assert.doesNotMatch(multicolor, /disabled:/, 'the multicolor switch must never be disabled');
  assert.match(multicolor, /onCheckedChange: e => onSettingsChange\(\{\s*multicolorHighlighting: e,\s*\.\.\.e \? \{\s*autoHighlight: !1/);
  const auto = dra.slice(dra.indexOf('id: "autoHighlight"'), dra.indexOf('id: "autoHighlight"') + 500);
  assert.match(auto, /multicolorHighlighting: !1/);
});

test('the colour picker is a modal with rows, ticks and a custom hex field', () => {
  assert.match(settings, /const HighlightColorPickerModal = \(\{colors, onChange, onClose\}\) =>/);
  assert.match(settings, /className: "mm-hl-modal-row"/);
  assert.match(settings, /className: "mm-hl-row-check"/);
  assert.match(settings, /className: "mm-hl-row-swatch"/);
  assert.match(settings, /className: "mm-hl-row-name"/);
  assert.match(settings, /className: "mm-hl-row-hex"/, 'hex codes live in the modal rows');
  assert.doesNotMatch(settings, /toolbarColors\.join\("  "\)/, 'the card must not list hex codes');
  assert.match(settings, /children: "Highlight Colors"/);
  assert.match(settings, /h\.createPortal\(modal, document\.body\)/,
    'the modal must be portaled so it centres on the viewport');
  assert.match(settings, /type: "color"/);
  assert.match(settings, /className: "mm-hl-hex-input"/);
  assert.match(settings, /children: "Choose colours"/);
});

test('lab values are monospace, including the modal', () => {
  assert.match(css, /\[data-mm-lab-values-modal\][\s\S]{0,600}font-family: ui-monospace/);
});

test('space-heavy preference cards open their contents in a modal', () => {
  assert.match(settings, /modalTitle, modalSummary/);
  assert.match(settings, /title: modalTitle/);
  for (const title of ['Question bank libraries', 'Default session screen', 'Content fonts']) {
    assert.match(settings, new RegExp(`modalTitle: "${title}"`), `${title} must use the modal`);
  }
  assert.match(settings, /const SettingsModal = \(\{title, subtitle, onClose, children\}\) =>/);
});

test('chosen-colour chips shrink on narrow screens', () => {
  assert.match(css, /\.mm-hl-chip \{\s*padding: 1px 4px 1px 5px;\s*font-size: 9px;/);
});
