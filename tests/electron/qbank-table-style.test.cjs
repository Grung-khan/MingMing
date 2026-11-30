const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

function readAsset(name) {
  return fs.readFileSync(path.join(process.cwd(), 'public', 'assets', name), 'utf8');
}

// The question and explanation panes of both session skins share one table
// treatment, taken from the article reader: a rounded single frame, a shaded
// header row, zebra body rows and no inner grid, with the app accent (orange)
// on the header rule and the row hover.
const NBME_SELECTORS = [
  '.nbme-quiz .nbme-question-content table',
  '.nbme-quiz .nbme-explanation-content table',
];
const MINGMING_SELECTORS = [
  '.uworld-question-content table',
  '.uworld-explanation-content table',
];

test('both skins draw the article-style table frame', () => {
  const css = readAsset('qbank.css');

  for (const selector of [ ...NBME_SELECTORS, ...MINGMING_SELECTORS ]) {
    assert.ok(
      css.includes(selector + ',') || css.includes(selector + ' {'),
      `${selector} must share the table block`
    );
  }
  assert.match(
    css,
    /\.uworld-explanation-content table \{\s*display:block !important;[\s\S]*?border:1px solid var\(--qb-table-border\) !important;[\s\S]*?border-radius:10px !important;/,
    'the table must render as one rounded, bordered frame'
  );
  assert.match(css, /border-collapse:separate !important;/, 'a separate model lets the frame clip the cells');
  assert.match(css, /overflow-x:auto;/, 'wide tables must scroll inside the pane instead of overflowing it');
});

test('header rows use the app accent and drop the inner grid', () => {
  const css = readAsset('qbank.css');

  assert.match(css, /--qb-table-header-bg:color-mix\(in srgb,var\(--nbme-primary\) 12%,var\(--nbme-bg\)\);/,
    'the NBME header must be tinted with the skin accent');
  assert.match(css, /--qb-table-header-bg:color-mix\(in srgb,var\(--accent-primary\) 12%,var\(--bg-primary,#ffffff\)\);/,
    'the Mingming header must be tinted with the app accent');
  assert.match(css, /border-bottom:2px solid var\(--qb-table-header-rule\) !important;/,
    'the accent shows as the rule under the header');
  assert.match(css, /padding:12px 16px !important;\s*border:0 !important;/, 'header cells carry no box grid');
  assert.match(css, /font-style:normal !important;/, 'headers are not italic, unlike the old Mingming rule');
});

test('body rows are striped and hover-tinted', () => {
  const css = readAsset('qbank.css');

  assert.match(css, /tbody tr:nth-child\(2n\) td \{\s*background:var\(--qb-table-row-alt-bg\) !important;/,
    'even rows must use the secondary surface');
  assert.match(css, /tbody tr:hover td \{\s*background:var\(--qb-table-row-hover-bg\) !important;/,
    'hovering a row must tint it with the accent');
  assert.match(css, /tbody tr:last-child td \{\s*border-bottom:0 !important;/, 'the frame already closes the last row');
});

test('layout wrapper tables are not framed', () => {
  const css = readAsset('qbank.css');

  assert.match(css, /table:has\(> tbody > tr > td > table\) \{[\s\S]*?border:0 !important;[\s\S]*?background:transparent !important;/,
    'a table that only positions another table must not draw the data frame');
  assert.match(css, /table:has\(> tbody > tr > td > table\) > tbody > tr > td \{[\s\S]*?padding:0 !important;/,
    'its cells must not add padding either');
});

test('the Mingming session no longer injects its own table grid', () => {
  const src = readAsset('qbank.js');

  assert.ok(
    !/Inner data table cells/.test(src),
    'the injected grid-border rules were removed so qbank.css owns the table look'
  );
  assert.ok(
    !/\.uworld-question-content table table td,\\n/.test(src),
    'the injected nested-table border rule must be gone'
  );
});
