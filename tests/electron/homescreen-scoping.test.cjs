const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const css = read(path.join('public', 'assets', 'homescreen.css'));
const home = read(path.join('public', 'assets', 'HomeScreen.js'));
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

// Minimal top-level rule extractor (brace counting; the file contains no
// braces inside strings). At-rules and their nested rules are skipped, so
// counts reflect unconditional rules only.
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

const rules = topLevelRules(cssNoComments);
const bySelector = sel => rules.filter(r => r.selector === sel);
const count = (re) => (cssNoComments.match(re) || []).length;

test('homescreen.css parses', () => {
  let postcss = null;
  try { postcss = require('postcss'); } catch { /* optional dep of scripts/prettify-css.cjs */ }
  if (postcss) {
    assert.doesNotThrow(() => postcss.parse(css), 'postcss must parse homescreen.css');
  }
  const open = (cssNoComments.match(/\{/g) || []).length;
  const close = (cssNoComments.match(/\}/g) || []).length;
  assert.equal(open, close, 'brace balance');
  assert.ok(rules.length > 0, 'extractor found top-level rules');
});

test('HomeScreen root carries the scoping class', () => {
  assert.match(home, /className: "mm-home-screen /,
    'outer HomeScreen div must carry mm-home-screen so header rules can scope to it');
});

test('toolbar header selectors are root-scoped, no bare leaks', () => {
  // Bare forms that used to leak into every screen sharing the classes.
  assert.doesNotMatch(cssNoComments, /(^|\n)\s*h1\[class\*="font-black"\]/,
    'bare h1 toolbar selector must be gone');
  assert.doesNotMatch(cssNoComments, /(^|\n)\s*button\[class\*="hover:scale-105"\]/,
    'bare button toolbar selector must be gone');
  // Scoped forms: base rule + two media rules for the h1, base + img for button.
  assert.equal(count(/\.mm-home-screen h1\[class\*="font-black"\]\[class\*="tracking-tighter"\]/g), 3,
    'all three h1 toolbar rules scoped under .mm-home-screen');
  assert.equal(count(/\.mm-home-screen button\[class\*="hover:scale-105"\]/g), 2,
    'both button toolbar rules scoped under .mm-home-screen');
});

test('exactly one unconditional rule-set per collapsed selector', () => {
  for (const sel of ['.home-card-grid', '.home-card-grid > div > div', '.mm-greeting']) {
    assert.equal(bySelector(sel).length, 1, `one unconditional ${sel} rule`);
  }
});

test('merged grid rule keeps the winning values from both former layers', () => {
  const body = bySelector('.home-card-grid')[0].body;
  assert.match(body, /flex:1 1 auto !important/);
  assert.match(body, /align-items:stretch !important/, 'from the deleted second grid rule');
  assert.match(body, /gap:16px !important/, 'from the deleted second grid rule');
  assert.match(body, /width:100% !important/);
  assert.match(body, /max-width:720px !important/);
  assert.match(body, /margin:0 auto !important/);
  assert.match(body, /padding:16px 16px 24px !important/);
  assert.match(body, /overflow-y:auto !important/);
  assert.doesNotMatch(body, /display:\s*flex/,
    'grid container must stay a grid (see homescreen-font-size contract)');
});

test('card inner rule keeps only layout declarations not owned by the later layer', () => {
  const body = bySelector('.home-card-grid > div > div')[0].body;
  const props = [...body.matchAll(/(?:^|;)\s*([a-z-]+)\s*:/g)].map(m => m[1]);
  assert.deepEqual(props.sort(), [
    '-webkit-tap-highlight-color', 'cursor', 'display', 'flex-direction',
    'flex-shrink', 'overflow', 'padding', 'position', 'user-select',
  ], 'surface/fixed-height declarations proven overridden by the later runtime patch are gone');
  assert.match(body, /padding:20px/);
});

test('no fixed card heights remain (content-driven sizing)', () => {
  assert.doesNotMatch(cssNoComments, /min-height:\s*\d/,
    'no fixed min-height anywhere in homescreen.css');
  assert.doesNotMatch(cssNoComments, /height:\s*(160|130)px/,
    'former fixed card heights are gone');
  assert.doesNotMatch(cssNoComments, /max-height:\s*(160|130)px/);
  assert.doesNotMatch(cssNoComments, /mm-card-enter/,
    'enter keyframes were only referenced by the overridden animation declaration');
});

test('greeting rule merged without changing values', () => {
  const body = bySelector('.mm-greeting')[0].body;
  assert.match(body, /font-weight:700/);
  assert.match(body, /padding-top:8px !important/);
  assert.match(body, /margin-bottom:0 !important/);
});

test('grid track cannot overflow a narrow viewport', () => {
  assert.match(home, /gridTemplateColumns:\s*"repeat\(auto-fill,\s*minmax\(min\(280px,\s*100%\),\s*1fr\)\)"/,
    'track must be repeat(auto-fill, minmax(min(280px, 100%), 1fr))');
  assert.doesNotMatch(home, /minmax\(280px,\s*1fr\)/,
    'bare fixed 280px minimum must be gone');
});
