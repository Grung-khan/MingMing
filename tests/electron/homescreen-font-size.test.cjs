const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('homescreen monkey patch enlarges card typography on mobile only', () => {
  const mmUiCssPath = path.join(process.cwd(), 'public', 'assets', 'mm-ui-legacy.css');
  const mmUiCssSrc = fs.readFileSync(mmUiCssPath, 'utf8');
  const compact = mmUiCssSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');

  assert.match(
    compact,
    /\@media \(max-width:\s*640px\)\s*\{[\s\S]*?\.mm-card-title,\s*\.home-card-grid h3\s*\{\s*font-size:\s*17px\s*!important;\s*font-weight:\s*700\s*!important;\s*line-height:\s*1\.35\s*!important\s*;?\s*\}/,
    'homescreen card headings should be forced to 17px only in the mobile runtime patch'
  );

  assert.match(
    compact,
    /\@media \(max-width:\s*640px\)\s*\{[\s\S]*?\.mm-card-desc,\s*\.home-card-grid p\s*\{\s*font-size:\s*13px\s*!important;\s*line-height:\s*1\.45\s*!important\s*;?\s*\}/,
    'homescreen card body text should be forced to 13px only in the mobile runtime patch'
  );

  const homescreenCssPath = path.join(process.cwd(), 'public', 'assets', 'homescreen.css');
  const homescreenCssSrc = fs.readFileSync(homescreenCssPath, 'utf8');

  assert.match(
    homescreenCssSrc,
    /\.mm-card-title\s*\{[\s\S]*?font-size:\s*16px;/,
    'homescreen fallback desktop card headings should remain 16px'
  );

  assert.match(
    homescreenCssSrc,
    /\.mm-card-desc\s*\{[\s\S]*?font-size:\s*13px;/,
    'homescreen fallback card body text should remain 13px'
  );
});
