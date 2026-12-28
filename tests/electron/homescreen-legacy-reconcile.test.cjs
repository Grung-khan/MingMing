const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const homeCss = read(path.join('public', 'assets', 'homescreen.css'));
const legacy = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const homeJs = read(path.join('public', 'assets', 'HomeScreen.js'));

const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const homeNoComments = strip(homeCss);
const legacyNoComments = strip(legacy);

function count(source, re) {
  return (source.match(re) || []).length;
}

function topLevelRules(source) {
  const rules = [];
  let depth = 0;
  let selectorStart = 0;
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      if (depth === 0) {
        const selector = source.slice(selectorStart, i).trim().replace(/\s+/g, ' ');
        let bodyDepth = 1;
        let j = i + 1;
        for (; j < source.length && bodyDepth > 0; j++) {
          if (source[j] === '{') bodyDepth++;
          else if (source[j] === '}') bodyDepth--;
        }
        if (selector && !selector.startsWith('@')) rules.push({ selector, body: source.slice(i + 1, j - 1) });
        i = j - 1;
        selectorStart = j;
        continue;
      }
      depth++;
    } else if (ch === '}') {
      depth = Math.max(0, depth - 1);
      if (depth === 0) selectorStart = i + 1;
    }
  }
  return rules;
}

const homeRules = topLevelRules(homeNoComments);
const bySelector = (rules, sel) => rules.filter(r => r.selector === sel);

test('both css files parse (postcss) and braces balance', () => {
  let postcss = null;
  try { postcss = require('postcss'); } catch { /* optional */ }
  if (postcss) {
    assert.doesNotThrow(() => postcss.parse(homeCss), 'homescreen.css must parse');
    assert.doesNotThrow(() => postcss.parse(legacy), 'mm-ui-legacy.css must parse');
  }
  for (const [name, src] of [['homescreen.css', homeNoComments], ['mm-ui-legacy.css', legacyNoComments]]) {
    const open = (src.match(/\{/g) || []).length;
    const close = (src.match(/\}/g) || []).length;
    assert.equal(open, close, `${name} brace balance`);
  }
});

test('homescreen.css is the single source for the card surface (legacy values moved)', () => {
  const cardRules = bySelector(homeRules, '.home-card-grid > div[role="button"] > div');
  assert.equal(cardRules.length, 1, 'one unconditional homescreen card-surface rule');
  const body = cardRules[0].body;
  // Winning values preserved from mm-ui-legacy.css (computed-intent parity).
  assert.match(body, /background:\s*var\(--bg-secondary\)\s*!important/);
  assert.match(body, /border:\s*1px solid var\(--border-color\)\s*!important/);
  assert.match(body, /box-shadow:\s*0 1px 3px rgba\(0,0,0,0\.08\)\s*!important/);
  assert.match(body, /backdrop-filter:\s*none\s*!important/);
  assert.match(body, /-webkit-backdrop-filter:\s*none\s*!important/);
  assert.match(body, /border-radius:\s*16px\s*!important/);
  assert.match(body, /animation:\s*none\s*!important/);
  assert.match(body, /transition:\s*transform \.2s ease,\s*box-shadow \.2s ease\s*!important/);
  assert.match(body, /height:\s*auto\s*!important/);
  assert.match(body, /max-height:\s*none\s*!important/);
  // min-height:100px floor was a legacy override; content-driven sizing
  // (homescreen-scoping contract) wins instead — no fixed min-height.
  assert.doesNotMatch(body, /min-height\s*:\s*\d/);
});

test('hover/::before and role-button wrapper moved to homescreen.css', () => {
  const hover = bySelector(homeRules, '.home-card-grid > div[role="button"] > div:hover');
  assert.equal(hover.length, 1, 'one hover rule');
  assert.match(hover[0].body, /box-shadow:\s*0 8px 32px rgba\(255,154,60,0\.12\),0 2px 8px rgba\(0,0,0,0\.1\)\s*!important/);
  assert.match(hover[0].body, /border-color:\s*color-mix\(in srgb,\s*var\(--accent-primary\)\s*50%,\s*transparent\)\s*!important/);

  const before = bySelector(homeRules, '.home-card-grid > div[role="button"] > div::before');
  assert.equal(before.length, 1, 'one ::before rule');
  assert.match(before[0].body, /display:\s*none\s*!important/);

  const wrap = bySelector(homeRules, '.home-card-grid > div[role="button"]');
  assert.equal(wrap.length, 1, 'one role-button wrapper rule');
  assert.match(wrap[0].body, /width:\s*100%\s*!important/);
  assert.match(wrap[0].body, /max-width:\s*620px\s*!important/);
  assert.match(wrap[0].body, /margin-left:\s*auto\s*!important/);
  assert.match(wrap[0].body, /margin-right:\s*auto\s*!important/);
  assert.match(wrap[0].body, /padding:\s*0\s*!important/);
  assert.match(wrap[0].body, /background:\s*transparent\s*!important/);
});

test('icon-container p-2.5 and parent-has padding reset live in homescreen.css (winning values)', () => {
  const p25 = bySelector(homeRules, '.home-card-grid [class*="p-2.5"]');
  assert.equal(p25.length, 1, 'one p-2.5 rule');
  // Winner was padding:0 (later legacy rule beat the earlier 1.25rem one).
  assert.match(p25[0].body, /padding:\s*0\s*!important/);
  assert.match(p25[0].body, /position:\s*relative\s*!important/);

  const has = bySelector(homeRules, 'div:has(> .home-card-grid), div:has(.home-card-grid)');
  assert.equal(has.length, 1, 'one :has() parent rule');
  assert.match(has[0].body, /padding-left:\s*0\s*!important/);
  assert.match(has[0].body, /padding-right:\s*0\s*!important/);
});

test('legacy duplicates removed (no homescreen card/grid layer left in mm-ui-legacy.css)', () => {
  // No grid-template-columns track override for .home-card-grid in legacy.
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s*\{[^}]*grid-template-columns/);
  // No min-height floor on card inners in legacy.
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s*>\s*div\s*>\s*div\s*\{[^}]*min-height/);
  // No generic transparent reset / surface / hover / ::before card layer.
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s*,\s*\n\s*\.home-card-grid\s*>\s*div\s*,/);
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s*>\s*div\s*>\s*div:hover\s*\{/);
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s*>\s*div\s*>\s*div::before\s*\{/);
  // No duplicate p-2.5 rules in legacy.
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s*\[class\*="p-2.5"\]/);
  // No parent has() padding hack in legacy.
  assert.doesNotMatch(legacyNoComments, /div:has\(>\s*\.home-card-grid\)/);
  // No role-button wrapper sizing in legacy.
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s*>\s*div\[role="button"\]/);
  // No homescreen h3/p typography in legacy.
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s+h3\s*\{/);
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid\s+p\s*\{/);
});

test('no !important grid track remains in legacy for homescreen selectors; mobile track cannot overflow', () => {
  // Legacy must not force grid-template-columns on the homescreen grid itself.
  // (Quick-resume internals may use grid-template-columns; those are not the grid track.)
  const gridTrackOverrides = [...legacyNoComments.matchAll(/\.home-card-grid[^{]*\{[^}]*grid-template-columns[^}]*\}/g)]
    .map(m => m[0])
    .filter(block => !/mm-quick-resume|mm-qr-/.test(block));
  assert.equal(gridTrackOverrides.length, 0, `unexpected legacy grid-track overrides:\n${gridTrackOverrides.join('\n')}`);
  // The JS inline track (single responsive source) remains the min(280px,100%) form.
  assert.match(homeJs, /gridTemplateColumns:\s*"repeat\(auto-fill,\s*minmax\(min\(280px,\s*100%\),\s*1fr\)\)"/);
  assert.doesNotMatch(homeJs, /minmax\(280px,\s*1fr\)/);
  // No fixed-width 240/300/360/620px track override anywhere in homescreen.css either.
  assert.doesNotMatch(homeNoComments, /grid-template-columns\s*:[^;]*minmax\(\s*240px/);
  assert.doesNotMatch(homeNoComments, /grid-template-columns\s*:[^;]*minmax\(\s*360px/);
});

test('homescreen grid rule keeps test-pinned winning values and gains centering/transparent (no track override)', () => {
  const grid = bySelector(homeRules, '.home-card-grid');
  assert.equal(grid.length, 1, 'one unconditional grid rule');
  const body = grid[0].body;
  // Pinned by homescreen-scoping.test.cjs (must remain).
  assert.match(body, /flex:1 1 auto !important/);
  assert.match(body, /align-self:stretch !important/);
  assert.match(body, /align-items:stretch !important/);
  assert.match(body, /gap:16px !important/);
  assert.match(body, /width:100% !important/);
  assert.match(body, /max-width:720px !important/);
  assert.match(body, /margin:0 auto !important/);
  assert.match(body, /padding:16px 16px 24px !important/);
  assert.match(body, /overflow-y:auto !important/);
  assert.doesNotMatch(body, /display:\s*flex/);
  // Moved from legacy (non-conflicting additions).
  assert.match(body, /justify-content:center !important/);
  assert.match(body, /align-content:start !important/);
  assert.match(body, /background:transparent !important/);
  // Track is owned by JS inline style; no CSS override.
  assert.doesNotMatch(body, /grid-template-columns/);
});
