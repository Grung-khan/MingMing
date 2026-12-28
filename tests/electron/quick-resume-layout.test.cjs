// quick-resume-layout.test.cjs
//
// WHY: the owner wants Quick Resume centered ABOVE the home card grid, not
// inside it, expanding horizontally when both resumes (one question-bank
// session + one article) are present. This pins the render order
// (greeting -> quick-resume row -> card grid), the row/item flex sizing, the
// single-source move of the component CSS from mm-ui-legacy.css into
// homescreen.css, and the absence of any grid-descendant quick-resume rules.
// Visual values (surface/padding/type/shadows) are the former legacy values;
// homescreen-legacy-reconcile / homescreen-scoping pin the grid itself.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const homeJs = read(path.join('public', 'assets', 'HomeScreen.js'));
const homeCss = read(path.join('public', 'assets', 'homescreen.css'));
const legacyCss = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const quickJs = read(path.join('public', 'assets', 'quick-resume.js'));

const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const homeNoComments = strip(homeCss);
const legacyNoComments = strip(legacyCss);

// Same minimal top-level extractor as homescreen-scoping.test.cjs.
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
        if (selector && !selector.startsWith('@')) {
          rules.push({ selector, body: source.slice(i + 1, j - 1) });
        }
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
const bySelector = sel => homeRules.filter(r => r.selector === sel);
const oneBody = sel => {
  const found = bySelector(sel);
  assert.equal(found.length, 1, `one unconditional ${sel} rule`);
  return found[0].body;
};

test('both css files parse (postcss) and braces balance', () => {
  let postcss = null;
  try { postcss = require('postcss'); } catch { /* optional dep of scripts/prettify-css.cjs */ }
  if (postcss) {
    assert.doesNotThrow(() => postcss.parse(homeCss), 'homescreen.css must parse');
    assert.doesNotThrow(() => postcss.parse(legacyCss), 'mm-ui-legacy.css must parse');
  }
  for (const [name, src] of [['homescreen.css', homeNoComments], ['mm-ui-legacy.css', legacyNoComments]]) {
    assert.equal((src.match(/\{/g) || []).length, (src.match(/\}/g) || []).length, `${name} brace balance`);
  }
});

test('data shape: at most one session resume and one article resume, one shared dismiss', () => {
  assert.match(quickJs, /return \{ session, article \};/,
    'readQuickResume returns exactly the two slots');
  assert.match(homeJs, /resume\.session && renderResumeItem\(resume\.session, BrainIcon\)/);
  assert.match(homeJs, /resume\.article && renderResumeItem\(resume\.article, LibraryBookIcon\)/);
  assert.match(homeJs, /const dismissResume = \(\) => \{[\s\S]*?dismissQuickResume\("session", resume\.session\.stamp\);[\s\S]*?dismissQuickResume\("article", resume\.article\.stamp\);/,
    'the single dismiss button dismisses both slots');
});

test('render order is greeting -> quick-resume row -> card grid, and the card is not a grid child', () => {
  const greeting = homeJs.indexOf('className: "mm-greeting-wrap');
  const row = homeJs.indexOf('className: "mm-quick-resume-row"');
  const grid = homeJs.indexOf('className: "home-card-grid');
  assert.ok(greeting !== -1 && row !== -1 && grid !== -1, 'all three anchors exist');
  assert.ok(greeting < row && row < grid, 'row renders between greeting and grid');
  const gridSegment = homeJs.slice(grid);
  assert.doesNotMatch(gridSegment, /quickResumeCard/,
    'quick-resume card must not be inside the .home-card-grid children');
  assert.match(homeJs, /children: homeCards\.map\(/,
    'grid children are only the home cards');
});

test('empty state: no resumes renders no row (conditional hasResume gate preserved)', () => {
  assert.match(homeJs, /const hasResume = !!\(resume && \(resume\.session \|\| resume\.article\)\);/);
  assert.match(homeJs, /hasResume && jsxRuntime\.jsx\("div", \{\s+className: "mm-quick-resume-row",\s+children: quickResumeCard\s+\}\)/,
    'the row itself is gated on hasResume, so zero resumes leaves no empty row/gap');
});

test('two resumes get the expand modifier; one resume keeps the base class', () => {
  assert.match(homeJs, /className: "mm-quick-resume" \+ \(resume\.session && resume\.article \? " mm-quick-resume--two" : ""\)/,
    'base class string preserved, --two appended only when both slots are present');
});

test('row container is centered, full-width, and aligned to the grid max-width/padding', () => {
  const row = oneBody('.mm-quick-resume-row');
  assert.match(row, /display:flex;/);
  assert.match(row, /justify-content:center;/);
  assert.match(row, /width:100%;/);
  assert.match(row, /max-width:720px;/, 'same max-width as .home-card-grid');
  assert.match(row, /margin:0 auto;/);
  assert.match(row, /padding:16px 16px 0;/, 'same horizontal padding as the grid at base width');
  assert.match(homeNoComments,
    /@media \(min-width:\s*640px\)\s*\{\s*\.mm-quick-resume-row\s*\{\s*padding:20px 24px 0;\s*\}\s*\}/,
    'same horizontal padding as the grid at >=640px; no bottom padding (grid top padding spaces the cards)');
  const gridBody = oneBody('.home-card-grid');
  assert.match(gridBody, /max-width:720px !important;/, 'grid max-width source-of-truth unchanged');
});

test('card is a flex item: capped at 620px for one resume, full row width for two', () => {
  const card = oneBody('.mm-quick-resume-row > .mm-quick-resume');
  assert.match(card, /flex:1 1 0;/);
  assert.match(card, /max-width:620px;/, 'former grid-item cap is now the one-resume cap');
  const two = oneBody('.mm-quick-resume-row > .mm-quick-resume.mm-quick-resume--two');
  assert.match(two, /max-width:none;/, 'two resumes expand to the full row content width');
});

test('sub-buttons are a flex row with flex:1 1 0 items (side-by-side two-up)', () => {
  const list = oneBody('.mm-qr-list');
  assert.match(list, /display:flex;/);
  assert.match(list, /flex-direction:row;/);
  assert.match(list, /gap:6px;/);
  const item = oneBody('.mm-qr-item');
  assert.match(item, /flex:1 1 0;/, 'each resume takes an equal share');
});

test('below 640px the resumes stack inside the former 300px card (mobile breakpoint preserved)', () => {
  assert.match(homeNoComments,
    /@media \(max-width:640px\)\s*\{[\s\S]*?\.mm-quick-resume-row > \.mm-quick-resume\s*\{\s*max-width:300px;\s*padding:5px;\s*\}/,
    'mobile card cap/padding unchanged');
  assert.match(homeNoComments,
    /@media \(max-width:640px\)\s*\{[\s\S]*?\.mm-quick-resume-row > \.mm-quick-resume\.mm-quick-resume--two\s*\{\s*max-width:300px;\s*\}/,
    'two-up modifier does not widen past 300px on mobile');
  assert.match(homeNoComments,
    /@media \(max-width:640px\)\s*\{[\s\S]*?\.mm-qr-list\s*\{\s*flex-direction:column;\s*gap:5px;\s*\}/,
    'list stacks vertically on mobile');
  assert.match(homeNoComments,
    /@media \(max-width:640px\)\s*\{[\s\S]*?\.mm-qr-icon\s*\{\s*width:24px;\s*height:24px;/,
    'mobile icon shrink unchanged');
});

test('moved surface values are the former legacy values verbatim', () => {
  const card = oneBody('.mm-quick-resume-row > .mm-quick-resume');
  assert.match(card, /border-radius:16px;/);
  assert.match(card, /border:1px solid color-mix\(in srgb,var\(--accent-primary\) 26%,var\(--border-color\)\);/);
  assert.match(card, /var\(--bg-secondary\) !important;/);
  assert.match(card, /box-shadow:\s*\n?\s*0 8px 22px -16px color-mix\(in srgb,var\(--accent-primary\) 60%,transparent\),/);
  const item = oneBody('.mm-qr-item');
  assert.match(item, /border:1px solid color-mix\(in srgb,var\(--accent-primary\) 18%,var\(--border-color\)\);/);
  assert.match(item, /transition:background \.16s ease,border-color \.16s ease,transform \.16s ease;/);
  const dismiss = oneBody('.mm-qr-dismiss');
  assert.match(dismiss, /top:-9px;/);
  assert.match(dismiss, /right:-9px;/);
});

test('no .home-card-grid descendant quick-resume rules remain in either css file', () => {
  // Split a selector prelude on top-level commas only (commas inside :is()
  // are alternatives, not separate selectors). A true grid-descendant rule
  // has the .mm-* token AFTER .home-card-grid within one complex selector;
  // the legacy theme lists legitimately mention both as sibling alternatives
  // (.mm-quick-resume before .home-card-grid > *), which must not false-fire.
  const splitPrelude = prelude => {
    const parts = [];
    let depth = 0;
    let start = 0;
    for (let i = 0; i < prelude.length; i++) {
      if (prelude[i] === '(') depth++;
      else if (prelude[i] === ')') depth--;
      else if (prelude[i] === ',' && depth === 0) { parts.push(prelude.slice(start, i)); start = i + 1; }
    }
    parts.push(prelude.slice(start));
    return parts;
  };
  const offendersIn = (name, src) => {
    const offenders = [];
    let postcss = null;
    try { postcss = require('postcss'); } catch { /* optional */ }
    if (postcss) {
      postcss.parse(src).walkRules(rule => {
        for (const part of splitPrelude(rule.selector)) {
          const g = part.indexOf('.home-card-grid');
          const q1 = part.indexOf('.mm-quick-resume');
          const q2 = part.indexOf('.mm-qr-');
          const found = [q1, q2].filter(v => v !== -1);
          const q = found.length ? Math.min(...found) : -1;
          if (g !== -1 && q !== -1 && q > g) offenders.push(part.trim());
        }
      });
    }
    // Direct former forms, independent of the walk above.
    assert.doesNotMatch(src, /\.home-card-grid\s*>\s*\.mm-(quick-resume|qr-)/,
      `${name}: no child-combinator grid-descendant quick-resume selector`);
    assert.doesNotMatch(src, /\.home-card-grid\s+\.mm-(quick-resume|qr-)/,
      `${name}: no descendant-combinator grid-descendant quick-resume selector`);
    assert.doesNotMatch(src, /:not\(\.mm-quick-resume\)/,
      `${name}: dead grid exclusions for quick-resume are gone`);
    return offenders;
  };
  for (const [name, src] of [['homescreen.css', homeNoComments], ['mm-ui-legacy.css', legacyNoComments]]) {
    assert.deepEqual(offendersIn(name, src), [], `${name}: quick-resume must not be styled as a grid descendant`);
  }
});

test('component block moved to homescreen.css (single source); legacy keeps only the theme layer', () => {
  // Component rules now live in homescreen.css.
  assert.match(homeNoComments, /\.mm-quick-resume-row\s*\{/);
  assert.match(homeNoComments, /\.mm-qr-list\s*\{/);
  assert.match(homeNoComments, /\.mm-qr-dismiss\s*\{/);
  // The former legacy component block (incl. its grid auto-flow mechanism) is gone.
  assert.doesNotMatch(legacyNoComments, /\.mm-qr-list\s*\{/);
  assert.doesNotMatch(legacyNoComments, /grid-auto-flow/);
  assert.doesNotMatch(legacyNoComments, /\.mm-qr-dismiss/);
  // The theme layer legitimately stays in legacy: it styles every surface in
  // the app (radius scale + depth/tilt), not just Quick Resume. Not a duplicate
  // of the component surface rules above.
  assert.match(legacyNoComments, /\.mm-quick-resume\s*\{\s*border-radius:\s*var\(--mm-radius-card\) !important;/);
  assert.match(legacyNoComments, /\.mm-qr-item\s*\{\s*border-radius:\s*var\(--mm-radius-control\) !important;/);
  assert.match(legacyNoComments, /\.mm-qr-icon\s*\{\s*border-radius:\s*calc\(var\(--mm-radius-control\) \/ 2\) !important;/);
});
