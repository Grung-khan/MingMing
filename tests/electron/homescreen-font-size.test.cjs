const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

test('homescreen card typography is owned by homescreen.css (single source)', () => {
  // Reconciled: homescreen card/grid moved out of the mm-ui-legacy.css runtime
  // patch into homescreen.css as the single source. Values unchanged.
  const homescreenCssPath = path.join(process.cwd(), 'public', 'assets', 'homescreen.css');
  const homescreenCssSrc = fs.readFileSync(homescreenCssPath, 'utf8');
  const compact = homescreenCssSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ');

  assert.match(
    compact,
    /\@media \(max-width:\s*640px\)\s*\{[\s\S]*?\.home-card-grid h3\s*\{\s*font-size:\s*17px\s*!important;\s*font-weight:\s*700\s*!important;\s*line-height:\s*1\.35\s*!important\s*;?\s*\}/,
    'homescreen card headings should be forced to 17px only in the mobile block'
  );

  assert.match(
    compact,
    /\@media \(max-width:\s*640px\)\s*\{[\s\S]*?\.home-card-grid p\s*\{\s*font-size:\s*13px\s*!important;\s*line-height:\s*1\.45\s*!important\s*;?\s*\}/,
    'homescreen card body text should be forced to 13px only in the mobile block'
  );

  assert.doesNotMatch(
    homescreenCssSrc,
    /\.mm-card-title|\.mm-card-desc|\.mm-card-icon|\.mm-card-chevron/,
    'the unconsumed legacy card rules are gone'
  );

  assert.doesNotMatch(
    homescreenCssSrc,
    /\.home-card-grid\s*\{[^}]*display:\s*flex/,
    'the homescreen must not force the card grid back to a flex column'
  );
});
