const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const homeCss = read(path.join('public', 'assets', 'homescreen.css'));
const legacy = read(path.join('public', 'assets', 'mm-ui-legacy.css'));

const strip = s => s.replace(/\/\*[\s\S]*?\*\//g, '');
const homeNoComments = strip(homeCss);
const legacyNoComments = strip(legacy);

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
const legacyRules = topLevelRules(legacyNoComments);
const bySelector = (rules, sel) => rules.filter(r => r.selector === sel);
const declValue = (body, prop) => {
  const m = body.match(new RegExp('(?:^|[;{\\s])' + prop + '\\s*:\\s*([^;]+)', 'i'));
  return m ? m[1].trim() : null;
};

const GRID_SURFACE = '.home-card-grid > div[role="button"] > div';
const QR_SURFACE = '.mm-quick-resume-row > .mm-quick-resume';
// The legacy theme-radius rule is the block that applies var(--mm-radius-card)
// to the 4 "new family" themes. It must target the real grid card surface
// selector (div[role="button"]), not the pre-reconcile `* > div` form.
const NEW_FAMILIES = ['modern', 'modern-dark', 'khyber', 'khyber-light'];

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
    assert.equal(open, close, `${name} braces must balance`);
  }
});

test('theme radius mechanism targets the grid card surface (not the stale * > div selector)', () => {
  // The rule that applies --mm-radius-card to home-card-grid descendants for
  // the 4 new families. It must include the actual surface selector.
  const radiusRules = legacyRules.filter(r =>
    r.selector.includes("data-theme='modern'") &&
    r.selector.includes('.home-card-grid') &&
    /border-radius\s*:\s*var\(--mm-radius-card\)\s*!important/.test(r.body)
  );
  assert.ok(radiusRules.length >= 1, 'theme radius rule for the 4 families must exist');
  const sel = radiusRules[0].selector;
  assert.match(sel, /\.home-card-grid\s*>\s*div\[role\]\s*>\s*div/,
    'theme rule must target the real card inner (div[role] > div), matching homescreen surface');
  assert.match(sel, /\.home-card-grid\s*>\s*div\[role\](?:\s*,|$)/,
    'theme rule must target the real card wrapper (div[role])');
  assert.doesNotMatch(sel, /\.home-card-grid\s*>\s*\*\s*>\s*div/,
    'stale * > div selector must not remain (loses specificity to homescreen 16px !important)');
  for (const theme of NEW_FAMILIES) {
    assert.match(sel, new RegExp(`data-theme='${theme}'`), `theme ${theme} must be in the radius rule`);
  }
});

test('theme radius mechanism targets the quick-resume surface', () => {
  const qrRules = legacyRules.filter(r =>
    r.selector.includes("data-theme='modern'") &&
    r.selector.includes('.mm-quick-resume') &&
    /border-radius\s*:\s*var\(--mm-radius-card\)\s*!important/.test(r.body)
  );
  assert.ok(qrRules.length >= 1, 'theme radius rule for .mm-quick-resume must exist');
  const sel = qrRules[0].selector;
  for (const theme of NEW_FAMILIES) {
    assert.match(sel, new RegExp(`data-theme='${theme}'`), `theme ${theme} must be in the quick-resume radius rule`);
  }
});

test('grid card surface base radius is 16px and the theme rule wins for new families', () => {
  const rules = bySelector(homeRules, GRID_SURFACE);
  assert.equal(rules.length, 1, 'grid card surface rule must exist once in homescreen.css');
  const radius = declValue(rules[0].body, 'border-radius');
  assert.ok(radius, 'grid card surface must declare border-radius');
  // Base default is 16px. The theme override reaches it because the legacy
  // theme rule (mm-ui-legacy.css, loads after, higher specificity (0,3,2) vs
  // (0,2,2)) applies var(--mm-radius-card) !important for the 4 new families.
  // Light/dark/surgical-scrub/champion-gold have no radius override and keep
  // this 16px default (by design: "Classic themes keep their existing corner radii").
  const isToken = /var\(--mm-radius-card\s*,\s*16px\)/.test(radius);
  const isBase16 = /^16px\s*!important$/.test(radius);
  assert.ok(isToken || isBase16,
    `grid card surface radius must be 16px default (or token with 16px fallback), got: ${radius}`);
});

test('quick-resume surface base radius is 16px and theme rule wins for new families', () => {
  const rules = bySelector(homeRules, QR_SURFACE);
  assert.equal(rules.length, 1, 'quick-resume surface rule must exist once in homescreen.css');
  const radius = declValue(rules[0].body, 'border-radius');
  assert.ok(radius, 'quick-resume surface must declare border-radius');
  // The theme rule is !important at same specificity (0,2,0) and loads later,
  // so it overrides this base for the 4 new families. Base stays 16px.
  const isToken = /var\(--mm-radius-card\s*,\s*16px\)/.test(radius);
  const isBase16 = /^16px$/.test(radius);
  assert.ok(isToken || isBase16,
    `quick-resume surface radius must be 16px default (or token with 16px fallback), got: ${radius}`);
});

test('every theme that defines --mm-radius-card is covered by the grid + quick-resume theme rules', () => {
  // Enumerate themes that impose a card radius by defining the token.
  const tokenThemes = [...legacyNoComments.matchAll(/\[data-theme='([^']+)'\]\s*\{[^}]*--mm-radius-card\s*:/g)]
    .map(m => m[1]);
  const unique = [...new Set(tokenThemes)];
  // The 4 new families define the token; light/dark do not (classic themes).
  assert.deepEqual(unique.sort(), [...NEW_FAMILIES].sort(),
    'only the 4 new families should define --mm-radius-card (classic themes keep existing radii)');

  const gridRule = legacyRules.find(r =>
    r.selector.includes('.home-card-grid > div[role] > div') &&
    /var\(--mm-radius-card\)/.test(r.body));
  const qrRule = legacyRules.find(r =>
    r.selector.includes('.mm-quick-resume') &&
    /var\(--mm-radius-card\)\s*!important/.test(r.body) &&
    r.selector.includes("data-theme='modern'"));
  assert.ok(gridRule, 'grid card theme radius rule must exist');
  assert.ok(qrRule, 'quick-resume theme radius rule must exist');
  for (const theme of unique) {
    assert.match(gridRule.selector, new RegExp(`data-theme='${theme}'`),
      `grid theme rule must cover ${theme}`);
    assert.match(qrRule.selector, new RegExp(`data-theme='${theme}'`),
      `quick-resume theme rule must cover ${theme}`);
  }
});

test('rest shadow theme rule targets the surface element (specificity parity)', () => {
  // Same break class as radius: `.home-card-grid > * > div` (0,2,1) lost to
  // the homescreen surface (0,2,2). The div[role] form (0,3,2) restores it.
  assert.match(legacyNoComments, /\.home-card-grid > div\[role\] > div\s*\{[^}]*box-shadow:\s*var\(--mm-shadow-1\) !important/);
  assert.doesNotMatch(legacyNoComments, /\.home-card-grid > \* > div\s*\{[^}]*box-shadow:\s*var\(--mm-shadow-1\)/);
});

test('theme token values preserved (modern/modern-dark=6px, khyber/khyber-light=10px)', () => {
  const expected = {
    'modern': ['6px', '6px'],
    'modern-dark': ['6px', '6px'],
    'khyber': ['10px', '9px'],
    'khyber-light': ['10px', '9px'],
  };
  for (const [theme, [card, control]] of Object.entries(expected)) {
    const blockRe = new RegExp(`\\[data-theme='${theme}'\\]\\s*\\{([^}]+)\\}`, 'g');
    const blocks = [...legacyNoComments.matchAll(blockRe)].map(m => m[1]);
    const all = blocks.join('\n');
    const cardM = all.match(/--mm-radius-card\s*:\s*([^;]+);/);
    const controlM = all.match(/--mm-radius-control\s*:\s*([^;]+);/);
    assert.ok(cardM, `${theme} must define --mm-radius-card`);
    assert.ok(controlM, `${theme} must define --mm-radius-control`);
    assert.equal(cardM[1].trim(), card, `${theme} --mm-radius-card`);
    assert.equal(controlM[1].trim(), control, `${theme} --mm-radius-control`);
  }
});
