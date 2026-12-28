// Reader CSS theme contract (P2 reader-CSS item).
//
// Highlight and reader-accent colours in ArticleMode.css and
// DatabaseReaderAdapter.css must resolve through the app theme tokens
// (palettes in index.css / mm-ui-legacy.css, plus the reader-scoped
// --reader-* aliases those files define themselves), never through raw
// hex/rgb literals pinned in the reader sheets. A raw literal cannot follow
// the registered app themes or a page colour, and the old per-appearance
// override block paired a translucent pale mark background with white text,
// which collapses to ~1:1 when the reader appearance and the app theme
// disagree.
//
// User highlights keep their stored pastel background (set inline by the
// highlight services) with the shared highlight ink token as foreground:
// black ink on a pastel is the documented pairing on every highlight
// surface, so the foreground token is --mm-ai-highlight-fg, not the
// surface text token (which is white on dark themes).
//
// !important counts are pinned exactly: the removals are the declarations
// that had no competitor left (a later theme safety-net rule in
// mm-ui-legacy.css already won at equal specificity, an inline style or the
// universal preflight rule already carried the same value, or no other
// sheet/inline style declares the property for that element). Every
// shielding !important against article-content inline styles is kept.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const articleCss = read(path.join('public', 'assets', 'ArticleMode.css'));
const readerCss = read(path.join('public', 'assets', 'DatabaseReaderAdapter.css'));
const indexCss = read(path.join('public', 'assets', 'index.css'));
const legacyCss = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const registry = read(path.join('public', 'assets', 'app-themes.js'));

// Same parser the repo CSS formatter (scripts/prettify-css.cjs) uses.
const postcss = require('postcss');

// ---- helpers ----------------------------------------------------------------
function blockOf(css, selector) {
  const at = css.indexOf(selector);
  assert.ok(at >= 0, `missing selector ${selector}`);
  const open = css.indexOf('{', at);
  const close = css.indexOf('}', open);
  assert.ok(open >= 0 && close > open, `unclosed block for ${selector}`);
  return css.slice(open + 1, close);
}

function declValue(block, prop) {
  const m = block.match(new RegExp(`${prop}:\\s*([^;]+);`));
  assert.ok(m, `missing declaration ${prop}`);
  return m[1].trim();
}

const RAW_COLOUR = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)/i;
function assertTokenDriven(label, value) {
  assert.match(value, /^(?:var\(|color-mix\(in srgb,\s*var\()/,
    `${label} must resolve through a theme token, got: ${value}`);
  assert.doesNotMatch(value, RAW_COLOUR, `${label} must not pin a raw colour: ${value}`);
}

// ---- CSS parses --------------------------------------------------------------
test('both reader stylesheets parse with the repo CSS tooling parser', () => {
  for (const [name, css] of [['ArticleMode.css', articleCss], ['DatabaseReaderAdapter.css', readerCss]]) {
    const root = postcss.parse(css, { from: name });
    assert.ok(root.nodes.length > 0, `${name} parsed to an empty tree`);
  }
});

// ---- highlight foreground / background ---------------------------------------
test('highlight foregrounds use the shared highlight ink token in both files', () => {
  assertTokenDriven('lexi highlight ink',
    declValue(blockOf(articleCss, '.lexi-drug-content mark[data-highlight]'), 'color'));
  assertTokenDriven('reader highlight ink',
    declValue(blockOf(readerCss, '.article-content-area mark[data-highlight]'), 'color'));
  assertTokenDriven('reader generic mark ink',
    declValue(blockOf(readerCss, '.article-content-area mark {'), 'color'));
});

test('highlight backgrounds keep the per-element colour with a token fallback', () => {
  // --highlight-bg is set inline by the sanitiser hook for stored highlights;
  // where no element sets it, the fallback is the shared highlight token
  // (the token has no palette definition of its own, hence the nested var).
  for (const selector of [
    '.highlighted-text {',
    '.article-content-area mark[data-highlight]:not([style*=background-color]) {',
    '.article-content-area mark:not([style*=background-color]) {',
  ]) {
    const value = declValue(blockOf(readerCss, selector), 'background-color');
    assert.equal(value, 'var(--highlight-bg, var(--mm-ai-highlight-bg))', selector);
  }
  assert.doesNotMatch(readerCss, /#fff59d/, 'the old fixed pale-yellow fallback must not return');
});

// ---- reader accent token definitions -----------------------------------------
test('reader accent tokens derive from app theme tokens, not raw literals', () => {
  const container = blockOf(readerCss, '.article-reader-container {');
  for (const prop of [
    '--reader-callout-border',
    '--reader-callout-bg',
    '--reader-callout-text',
    '--reader-positive',
    '--reader-mark-bg',
    '--reader-mark-text',
  ]) {
    assertTokenDriven(prop, declValue(container, prop));
  }
  // The derived positive tints stay mixes over the tokenised base.
  assert.match(declValue(container, '--reader-positive-soft'), /color-mix\(in srgb, var\(--reader-positive\)/);
});

test('no per-appearance override block re-pins callout or mark colours', () => {
  assert.doesNotMatch(readerCss, /\.article-content-area\.theme-dark \{/,
    'the theme-dark override block must stay deleted; token-derived values follow the surface');
  for (const literal of ['#c7daf8', '#eef5ff', '#325b93', '#60a5fa47', '#1e40af2e', '#dbeafe', '#fff59d4d', '#00897b']) {
    assert.ok(!readerCss.includes(literal), `reader CSS must not pin ${literal}`);
  }
});

// ---- caption / callout accents -------------------------------------------------
test('caption accents resolve through reader tokens with no raw fallback', () => {
  const caption = blockOf(readerCss, '.article-content-area .amboss-image-caption {');
  assertTokenDriven('caption border', declValue(caption, 'border-left').replace(/^3px solid /, ''));
  assertTokenDriven('caption background', declValue(caption, 'background-color'));
  assertTokenDriven('caption text', declValue(caption, 'color'));
  const title = blockOf(readerCss, '.article-content-area .amboss-caption-title {');
  assertTokenDriven('caption title text', declValue(title, 'color'));
  const darkCaption = blockOf(readerCss, '.theme-dark .article-content-area .amboss-image-caption {');
  assertTokenDriven('dark-appearance caption background', declValue(darkCaption, 'background-color'));
  const callout = blockOf(readerCss, '.article-content-area .amboss-callout {');
  assertTokenDriven('callout top shine', declValue(callout, 'box-shadow').replace(/^inset 0 1px /, ''));
});

// ---- every referenced token exists --------------------------------------------
function definedTokens(css) {
  return new Set([ ...css.matchAll(/(--[a-z0-9-]+)\s*:/gi) ].map(m => m[1]));
}

test('tokens referenced by the mapped declarations exist in the palettes or the reader scope', () => {
  const paletteTokens = new Set([ ...definedTokens(indexCss), ...definedTokens(legacyCss) ]);
  const readerScopeTokens = new Set([ ...definedTokens(readerCss), ...definedTokens(articleCss) ]);
  const referenced = [
    '--mm-ai-highlight-bg', '--mm-ai-highlight-fg', // global highlight palette (legacy :root)
    '--accent-primary', '--content-link', '--correct', // per-theme palettes
    '--reader-border-color', '--reader-bg-secondary', '--reader-bg-primary',
    '--reader-accent-primary', '--reader-text-primary', '--reader-text-secondary',
    '--reader-positive',
  ];
  for (const token of referenced) {
    assert.ok(paletteTokens.has(token) || readerScopeTokens.has(token),
      `${token} is referenced by reader CSS but defined nowhere`);
  }
  // The cross-palette tokens must live in the palette sheets specifically,
  // and the highlight pair must sit in an unconditional :root block.
  for (const token of ['--mm-ai-highlight-bg', '--mm-ai-highlight-fg', '--content-link']) {
    assert.ok(definedTokens(legacyCss).has(token), `${token} must be defined in mm-ui-legacy.css`);
  }
});

test('every registered theme palette defines the tokens the reader accents read', () => {
  const themeIds = [ ...registry.matchAll(/\bid:\s*"([a-z0-9-]+)"/g) ].map(m => m[1]);
  assert.ok(themeIds.length >= 8, `expected at least 8 themes, parsed ${themeIds.length}`);
  const rootDefs = new Set();
  for (const m of legacyCss.matchAll(/^:root\s*\{([\s\S]*?)\n\}/gm)) {
    for (const token of definedTokens(m[1])) rootDefs.add(token);
  }
  for (const id of themeIds) {
    const re = new RegExp(`:root\\[data-theme='${id}'\\]\\s*\\{([\\s\\S]*?)\\n\\s*\\}`);
    const block = legacyCss.match(re);
    assert.ok(block, `missing palette block for ${id}`);
    const defs = definedTokens(block[1]);
    for (const token of ['--accent-primary', '--correct']) {
      assert.ok(defs.has(token), `${id} palette does not define ${token} (read by --reader-callout-*/--reader-positive)`);
    }
    assert.ok(defs.has('--content-link') || rootDefs.has('--content-link'),
      `${id} has no effective --content-link (theme block or :root fallback)`);
  }
});

test('the highlight ink/background token pair keeps readable contrast', () => {
  const pair = {};
  for (const m of legacyCss.matchAll(/(--mm-ai-highlight-(?:bg|fg)):(#[0-9a-f]+);/gi)) pair[m[1]] = m[2];
  assert.ok(pair['--mm-ai-highlight-bg'] && pair['--mm-ai-highlight-fg'], 'highlight token pair must be defined');
  const lum = hex => {
    const n = parseInt(hex.replace('#', ''), 16);
    const rgb = [ (n >> 16) & 255, (n >> 8) & 255, n & 255 ].map(v => {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  };
  const l1 = lum(pair['--mm-ai-highlight-bg']), l2 = lum(pair['--mm-ai-highlight-fg']);
  const ratio = (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
  assert.ok(ratio >= 4.5, `highlight ink on highlight background is ${ratio.toFixed(2)}:1`);
});

// ---- !important audit ------------------------------------------------------------
test('!important counts drop exactly at the dead-priority sites', () => {
  // Before: ArticleMode.css 27, DatabaseReaderAdapter.css 70.
  // Removed (6 + 1): reader container background/color, content-area
  // background/max-width/margin/box-sizing, and the small-screen drug
  // content padding. Each removal site is asserted priority-free below.
  assert.equal((articleCss.match(/!important/g) || []).length, 26, 'ArticleMode.css !important count');
  assert.equal((readerCss.match(/!important/g) || []).length, 64, 'DatabaseReaderAdapter.css !important count');
});

test('the removed !important sites carry no priority', () => {
  assert.doesNotMatch(blockOf(readerCss, '.article-reader-container {'), /!important/);
  assert.doesNotMatch(blockOf(readerCss, '.article-content-area {'), /!important/);
  assert.doesNotMatch(articleCss, /padding:0 !important/, 'small-screen drug-content padding must stay priority-free');
});

test('shielding !important against article-content inline styles is kept', () => {
  // Highlight ink must beat source-content colours on the mark itself.
  assert.match(blockOf(articleCss, '.lexi-drug-content mark[data-highlight]'), /color:var\(--mm-ai-highlight-fg\) !important;/);
  // Reader-profile emphasis marks sit on content elements that may carry
  // inline colours; both declarations stay shielded.
  const emphasis = blockOf(readerCss, '.article-content-area .mm-mark-emphasis {');
  assert.match(emphasis, /background-color:var\(--reader-mark-bg\) !important;/);
  assert.match(emphasis, /color:var\(--reader-mark-text\) !important;/);
  // The neutralisers that strip source inline colours (marks excluded).
  assert.match(blockOf(readerCss, '.article-content-area [style*=color]:not(mark[data-highlight]) {'),
    /color:var\(--reader-text-primary\) !important;/);
  assert.match(blockOf(readerCss, '.article-content-area [style*=background]:not(mark[data-highlight]) {'),
    /background-color:transparent !important;/);
  assert.match(blockOf(articleCss, '.lexi-drug-content :where([style*=background]:not(.lexi-badge):not(mark[data-highlight])) {'),
    /background-color:transparent !important;/);
  // The section header button carries an inline background; the hover wash
  // only wins over it with priority.
  assert.match(blockOf(articleCss, '.lexi-section-header:hover {'),
    /background-color:var\(--lexi-bg-secondary\) !important;/);
});
