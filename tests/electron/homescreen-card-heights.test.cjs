const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const css = read(path.join('public', 'assets', 'homescreen.css'));
const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');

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
const decls = body => [...body.matchAll(/(?:^|;)\s*([a-z-]+)\s*:\s*([^;]+?)\s*(?:;|$)/g)]
  .map(([, prop, value]) => ({ prop, value: value.replace(/\s+/g, ' ').trim() }));

test('homescreen.css parses', () => {
  let postcss = null;
  try { postcss = require('postcss'); } catch { /* optional */ }
  if (postcss) {
    assert.doesNotThrow(() => postcss.parse(css), 'postcss must parse homescreen.css');
  }
  const open = (cssNoComments.match(/\{/g) || []).length;
  const close = (cssNoComments.match(/\}/g) || []).length;
  assert.equal(open, close, 'brace balance');
});

test('wrapper is a stretch container so the inner card fills the grid row height', () => {
  // The grid row height is driven by the tallest card (content-driven). The
  // role=button wrapper is a grid item stretched by .home-card-grid
  // (align-items:stretch). Making the wrapper a grid/flex container makes its
  // single inner card stretch to the wrapper height, equalizing visible card
  // heights within a row without reintroducing a min-height floor.
  const wrap = bySelector('.home-card-grid > div[role="button"]');
  assert.equal(wrap.length, 1, 'one unconditional wrapper rule');
  const props = decls(wrap[0].body);
  const display = props.find(d => d.prop === 'display');
  assert.ok(display, 'wrapper declares display');
  assert.match(display.value, /^(grid|flex)\s*!important$/, 'wrapper is a grid/flex stretch container');
  // Must not become a row that would side-layout the single inner card.
  if (/^flex/.test(display.value)) {
    const dir = props.find(d => d.prop === 'flex-direction');
    assert.ok(!dir || /column/.test(dir.value), 'flex wrapper must be column so inner fills height');
  }
});

test('inner surface card fills the wrapper (no content-only auto height that leaves a gap)', () => {
  const surface = bySelector('.home-card-grid > div[role="button"] > div');
  assert.equal(surface.length, 1, 'one unconditional surface rule');
  const body = surface[0].body;
  // Accept either an explicit fill (height:100% / flex:1) OR grid-item stretch.
  // The grid-wrapper solution relies on grid stretch; in that case height stays
  // auto but the wrapper is the stretch container (asserted above). Either way
  // the card must not be clamped to a fixed px height and must not reintroduce
  // a min-height floor.
  const hasExplicitFill = /height\s*:\s*100%\s*!important/.test(body)
    || /flex\s*:\s*1\b/.test(body)
    || /flex-grow\s*:\s*1\b/.test(body);
  const keepsAutoHeight = /height\s*:\s*auto\s*!important/.test(body);
  assert.ok(hasExplicitFill || keepsAutoHeight,
    'surface card either fills explicitly or remains auto-height under a stretch container');
  // When auto-height, the wrapper stretch mechanism is the proof (previous test).
  if (keepsAutoHeight) {
    const wrap = bySelector('.home-card-grid > div[role="button"]');
    const wrapDisplay = decls(wrap[0].body).find(d => d.prop === 'display');
    assert.ok(wrapDisplay && /^(grid|flex)/.test(wrapDisplay.value),
      'auto-height inner is only safe when wrapper is a stretch container');
  }
});

test('layout-rule prop pin still holds (surface/fixed-height not moved into layout rule)', () => {
  const layout = bySelector('.home-card-grid > div > div');
  assert.equal(layout.length, 1, 'one unconditional layout rule');
  const props = [...layout[0].body.matchAll(/(?:^|;)\s*([a-z-]+)\s*:/g)].map(m => m[1]);
  assert.deepEqual(props.sort(), [
    '-webkit-tap-highlight-color', 'cursor', 'display', 'flex-direction',
    'flex-shrink', 'overflow', 'padding', 'position', 'user-select',
  ], 'layout rule keeps the pinned 9-prop layout-only set');
});

test('no min-height floor reintroduced (equality comes from stretch, not floors)', () => {
  assert.doesNotMatch(cssNoComments, /min-height\s*:\s*\d/,
    'no fixed min-height anywhere in homescreen.css');
  assert.doesNotMatch(cssNoComments, /height\s*:\s*(160|130)px/,
    'former fixed card heights are gone');
});
