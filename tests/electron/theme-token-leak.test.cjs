// Theme-token leak guard (P2 theme item).
//
// index.css used to gate rules on the OS colour scheme:
//   - one `@media (prefers-color-scheme: dark)` block forced classic-dark
//     answer tokens (--correct-answer-bg, --wrong-answer-bg,
//     --answer-choice-text, --hammer-filter) and the dark hammer icon onto
//     every app theme except `light` whenever the OS was dark, and
//   - a second block gated all Tailwind `dark:` utilities on the OS, so a
//     dark OS leaked them into light app themes (and vice versa).
// The app theme is the only source of truth (data-theme, set from
// APP_THEMES in app-themes.js), so no prefers-color-scheme block may remain
// in index.css -- there are no justified exceptions. The rules that lived
// under the OS query are now either owned by the per-theme palettes
// (:root[data-theme='<id>'] in mm-ui-legacy.css) or scoped to the isDark
// APP_THEMES under :where([data-theme=...]) in index.css.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const registry = read(path.join('public', 'assets', 'app-themes.js'));
const indexCss = read(path.join('public', 'assets', 'index.css'));
const legacyCss = read(path.join('public', 'assets', 'mm-ui-legacy.css'));

// Comments may mention the removed media query; structural assertions run
// on the comment-stripped source.
const css = indexCss.replace(/\/\*[\s\S]*?\*\//g, '');

// ---- registry parsing (same source-contract pattern as app-themes.test) --
const themeEntries = [ ...registry.matchAll(/\{\s*id: "([^"]+)",\s*label: "([^"]+)",\s*isDark: (![01]),\s*family: "([^"]+)"[\s\S]*?swatch: \[ ([^\]]+) \]/g) ]
  .map(m => ({ id: m[1], isDark: m[3] === '!0' }));
const darkIds = themeEntries.filter(t => t.isDark).map(t => t.id).sort();
const lightIds = themeEntries.filter(t => !t.isDark).map(t => t.id).sort();

// ---- mm-ui-legacy palette blocks ------------------------------------------
function legacyThemeBlock(id) {
  const re = new RegExp(`:root\\[data-theme='${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'\\]\\s*\\{([\\s\\S]*?)\\n\\s*\\}`);
  const match = legacyCss.match(re);
  return match ? match[1].replace(/\/\*[\s\S]*?\*\//g, '') : null;
}

// ---- the leak itself --------------------------------------------------------
test('index.css has no prefers-color-scheme media query', () => {
  assert.doesNotMatch(css, /@media[^{]*prefers-color-scheme/,
    'OS colour scheme must never gate app rules; scope to [data-theme] instead');
  assert.doesNotMatch(css, /:root:not\(\[data-theme=light\]\)/,
    'the removed :root:not([data-theme=light]) token/hammer block must not come back');
});

test('every registered theme palette owns the answer tokens', () => {
  // These four tokens were the ones the OS-dark block used to force. Every
  // APP_THEMES palette in mm-ui-legacy.css must declare all of them so the
  // removed block is not missed by any theme.
  const answerTokens = [ '--correct-answer-bg', '--wrong-answer-bg', '--answer-choice-text', '--hammer-filter' ];
  assert.ok(themeEntries.length >= 8, `expected at least 8 themes, parsed ${themeEntries.length}`);
  for (const theme of themeEntries) {
    const block = legacyThemeBlock(theme.id);
    assert.ok(block, `missing mm-ui-legacy.css palette block for ${theme.id}`);
    for (const token of answerTokens) {
      assert.ok(block.includes(`${token}:`), `${theme.id} palette is missing ${token}`);
    }
  }
});

// ---- Tailwind dark: utilities ------------------------------------------------
const EXPECTED_UTILITIES = [
  String.raw`border-gray-700`,
  String.raw`bg-gray-700`,
  String.raw`bg-gray-800`,
  String.raw`bg-gray-800\/20`,
  String.raw`bg-input\/30`,
  String.raw`bg-red-900\/20`,
  String.raw`bg-red-900\/30`,
  String.raw`bg-yellow-900\/30`,
  String.raw`text-amber-400`,
  String.raw`text-gray-300`,
  String.raw`text-gray-400`,
  String.raw`text-red-400`,
  String.raw`text-red-400\/80`,
  String.raw`text-white`,
  String.raw`hover\:bg-gray-600:hover`,
  String.raw`hover\:bg-gray-800\/50:hover`,
  String.raw`hover\:bg-white\/10:hover`,
  String.raw`hover\:bg-white\/20:hover`,
  String.raw`hover\:text-gray-300:hover`,
  String.raw`hover\:text-white:hover`,
  String.raw`data-\[state\=unchecked\]\:bg-input\/80[data-state=unchecked]`,
];

test('dark: utilities are scoped to exactly the isDark APP_THEMES', () => {
  const scoped = [ ...css.matchAll(/:where\(([^)]*)\)\s+\.dark\\/g) ];
  assert.equal(scoped.length, EXPECTED_UTILITIES.length,
    `expected ${EXPECTED_UTILITIES.length} scoped dark: rules (one per utility), found ${scoped.length}; ` +
    'extend EXPECTED_UTILITIES when adding a dark: utility');
  for (const match of scoped) {
    const ids = [ ...match[1].matchAll(/\[data-theme=([a-z0-9-]+)\]/g) ].map(m => m[1]).sort();
    assert.deepEqual(ids, darkIds,
      `dark: utility scope [${ids}] must equal the isDark APP_THEMES [${darkIds}]`);
  }
  // No unscoped dark: utility may remain anywhere in the file.
  const all = (css.match(/\.dark\\:/g) || []).length;
  assert.equal(all, scoped.length, `found ${all} .dark\\: selectors but only ${scoped.length} scoped rules`);
  for (const utility of EXPECTED_UTILITIES) {
    assert.ok(css.includes(`${String.raw`.dark\:`}${utility} {`),
      `missing scoped rule for .dark\\:${utility}`);
  }
});

// ---- hammer icon visibility ---------------------------------------------------
test('hammer visibility follows the registered isDark set', () => {
  assert.match(css, /\.hammer-light \{\s*display:block;/, 'light hammer is the default');
  assert.match(css, /\.hammer-dark \{\s*display:none;/, 'dark hammer starts hidden');
  const lightHides = new Set([ ...css.matchAll(/\[data-theme=([a-z0-9-]+)\] \.hammer-light\b/g) ].map(m => m[1]));
  const darkShows = new Set([ ...css.matchAll(/\[data-theme=([a-z0-9-]+)\] \.hammer-dark\b/g) ].map(m => m[1]));
  for (const id of darkIds) {
    assert.ok(lightHides.has(id), `${id} is dark but does not hide the light hammer`);
    assert.ok(darkShows.has(id), `${id} is dark but does not show the dark hammer`);
  }
  for (const id of lightIds) {
    assert.ok(!lightHides.has(id), `${id} is light but hides the light hammer`);
    assert.ok(!darkShows.has(id), `${id} is light but shows the dark hammer`);
  }
});
