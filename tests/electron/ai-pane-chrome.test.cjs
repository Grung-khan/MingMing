// ai-pane-chrome.test.cjs -- visual-defect contracts for the qbank AI tab
// toolbar and composer (dark-theme screenshot findings):
//   1. the library grounding toggle rendered as a solid white square with an
//      invisible icon (inline colour was the accent, the CSS fill was the
//      same accent, so the currentColor icon vanished; in modern-dark the
//      accent itself is near-white);
//   2. the prefetch (sparkles) button rendered as a full-height solid white
//      slab unlike its ghost neighbours;
//   3. the entry field had a faint border, an invisible disabled send state,
//      no pinned textarea line-height and no focus-visible ring on the
//      toolbar/composer icon buttons.
// Fix recipe: ONE icon-button treatment for the whole toolbar row (32px box,
// transparent border reserved at rest, shared radius token); engaged state
// is an accent tint + border with a pane-foreground icon, never a solid
// accent fill. Source + postcss contracts only; no DOM harness exists here.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const legacyCss = read('public/assets/mm-ui-legacy.css');
const qbankCss = read('public/assets/qbank.css');
const indexCss = read('public/assets/index.css');
const qbankJs = read('public/assets/qbank.js');
const aiChatUiJs = read('public/assets/ai-chat-ui.js');

let postcss = null;
try { postcss = require('postcss'); } catch { /* optional dep of scripts/prettify-css.cjs */ }

// Flat [{selector, decls: Map}] view of a stylesheet (postcss walk, so
// nested/@layer rules are included). Falls back to a regex scan when
// postcss is unavailable.
function collectRules(css) {
  if (postcss) {
    const rules = [];
    postcss.parse(css).walkRules(rule => {
      const decls = new Map();
      rule.walkDecls(d => decls.set(d.prop.toLowerCase(), d.value.trim()));
      if (decls.size) rules.push({ selector: rule.selector.replace(/\s+/g, ' '), decls });
    });
    return rules;
  }
  const noComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(noComments))) {
    const selector = m[1].trim().replace(/\s+/g, ' ');
    if (!selector || selector.startsWith('@') || selector.startsWith('--')) continue;
    const decls = new Map();
    for (const part of m[2].split(';')) {
      const i = part.indexOf(':');
      if (i > 0) decls.set(part.slice(0, i).trim().toLowerCase(), part.slice(i + 1).trim());
    }
    if (decls.size) rules.push({ selector, decls });
  }
  return rules;
}

const allRules = [...collectRules(legacyCss), ...collectRules(qbankCss)];
const rulesWith = frag => allRules.filter(r => r.selector.includes(frag));
const selectorList = r => r.selector.split(',').map(s => s.trim());
// Combined declarations of every rule whose selector list contains `exact`.
function combinedDecls(exact) {
  const out = new Map();
  for (const r of allRules) if (selectorList(r).includes(exact)) for (const [k, v] of r.decls) out.set(k, v);
  return out;
}

const actionsSlice = qbankJs.slice(
  qbankJs.indexOf('function AiTabActions('),
  qbankJs.indexOf('// ---- Question Display & Chat Panel ----')
);

test('the AI-pane stylesheets parse', () => {
  if (postcss) {
    assert.doesNotThrow(() => postcss.parse(legacyCss), 'mm-ui-legacy.css must parse');
    assert.doesNotThrow(() => postcss.parse(qbankCss), 'qbank.css must parse');
  }
  for (const [name, src] of [['mm-ui-legacy.css', legacyCss], ['qbank.css', qbankCss]]) {
    assert.equal((src.match(/\{/g) || []).length, (src.match(/\}/g) || []).length, `${name} braces balance`);
  }
});

test('(a) no AI-toolbar button rule uses a hardcoded white or solid-accent fill', () => {
  const toolbar = allRules.filter(r => /mm-ai-tab-action|mm-ai-library-power/.test(r.selector));
  assert.ok(toolbar.length >= 4, 'toolbar rules exist');
  for (const r of toolbar) {
    for (const prop of ['background', 'background-color']) {
      const v = r.decls.get(prop);
      if (!v) continue;
      assert.doesNotMatch(v, /#fff(fff)?\b|white|rgb\(\s*255/i, `${r.selector} ${prop}: hardcoded light fill`);
      assert.notEqual(v, 'var(--mm-exp-accent)', `${r.selector} ${prop}: solid accent fill (blank white square in modern-dark)`);
    }
  }
  // The JS side carried the same defect: prefetch painted a solid accent
  // background inline, grounding painted its icon in the accent colour.
  assert.doesNotMatch(actionsSlice, /background:\s*"var\(--mm-exp-accent\)"/, 'prefetch no longer fills solid accent inline');
  assert.doesNotMatch(actionsSlice, /color:\s*libraryActive \? "var\(--mm-exp-accent\)"/, 'grounding icon is no longer painted in its own fill colour');
});

test('(b) prefetch and grounding share one base rule: 32px box, reserved border, radius token', () => {
  const shared = allRules.find(r => {
    const list = selectorList(r);
    return list.includes('.mm-ai-tab-action') && list.includes('.mm-ai-library-power');
  });
  assert.ok(shared, 'a grouped .mm-ai-tab-action/.mm-ai-library-power rule exists');
  assert.equal(shared.decls.get('background'), 'transparent', 'shared rest fill is ghost/transparent');
  assert.equal(shared.decls.get('border'), '1px solid transparent', 'rest reserves the active border space');
  assert.equal(shared.decls.get('border-radius'), 'var(--mm-radius-control, 8px)', 'shared radius token');
  assert.equal(shared.decls.get('align-self'), 'center', 'buttons never stretch with the flex row');
  assert.equal(shared.decls.get('flex-shrink'), '0');

  const power = combinedDecls('.mm-ai-library-power');
  assert.equal(power.get('width'), '32px', 'grounding box width matches the 32px tab actions');
  assert.equal(power.get('height'), '32px', 'grounding box height matches (no 24px stride)');
  assert.equal(power.get('min-height'), '32px');
  assert.equal(power.get('padding'), '0', 'icon-only padding');

  const tabAction = combinedDecls('.mm-ai-tab-action');
  assert.equal(tabAction.get('min-width'), '32px');
  assert.equal(tabAction.get('min-height'), '32px', 'prefetch keeps its 32px touch target');

  // One engaged recipe, keyed on the state attributes both buttons expose.
  const active = allRules.find(r => {
    const list = selectorList(r);
    return list.includes(".mm-ai-library-power[data-library-active='true']")
      && list.includes(".mm-ai-tab-action[aria-pressed='true']");
  });
  assert.ok(active, 'prefetch [aria-pressed] and grounding [data-library-active] share one engaged rule');
  assert.equal(active.decls.get('background'), 'color-mix(in srgb, var(--mm-exp-accent) 18%, transparent)', 'accent tint, not a solid fill');
  assert.equal(active.decls.get('border-color'), 'color-mix(in srgb, var(--mm-exp-accent) 55%, transparent)', 'accent border carries the state');
  assert.equal(active.decls.get('color'), 'var(--mm-exp-fg)', 'icon colour contrasts the tint in every theme');
});

test('(c) the engaged icon colour token resolves in every theme family', () => {
  const tabs = combinedDecls('.mm-explanation-tabs');
  assert.equal(tabs.get('--mm-expfg') || tabs.get('--mm-exp-fg'), 'var(--nbme-fg, var(--text-primary))',
    '--mm-exp-fg aliases the pane/text tokens');
  // --nbme-fg is defined by the qbank skin (base + dark scopes).
  assert.ok(qbankCss.includes('--nbme-fg:'), 'qbank.css defines --nbme-fg');

  const paletteRules = [...collectRules(legacyCss), ...collectRules(indexCss)];
  for (const theme of ['light', 'dark', 'modern', 'modern-dark']) {
    const needle = `[data-theme='${theme}']`;
    const hit = paletteRules.some(r => r.selector.includes(needle) && r.decls.has('--text-primary'));
    assert.ok(hit, `--text-primary (the --mm-exp-fg fallback) is defined under ${needle}`);
  }
});

test('(d) entry field: token border/background, disabled send chip, pinned line-height, focus ring', () => {
  const field = combinedDecls('.mm-ai-composer-field');
  assert.match(field.get('transition') || '', /border-color/, 'field transition kept');
  const focusWithin = allRules.find(r => selectorList(r).includes('.mm-ai-composer-field:focus-within'));
  assert.ok(focusWithin, 'composer field keeps its :focus-within ring');
  assert.equal(focusWithin.decls.get('border-color'), 'var(--mm-exp-fg)');
  assert.match(focusWithin.decls.get('box-shadow') || '', /color-mix\(in srgb, var\(--mm-exp-fg\)/, 'focus shadow uses the fg token');

  const input = combinedDecls('.mm-ai-composer-input');
  assert.equal(input.get('line-height'), '1.4', 'textarea line-height is pinned, not inherited');

  // Both composers (qbank pane + shared reader composer) paint the field
  // with the strengthened token border on the surface token, and render the
  // disabled send as a visible tint chip instead of the field surface.
  for (const [name, src] of [['qbank.js', qbankJs], ['ai-chat-ui.js', aiChatUiJs]]) {
    assert.match(src, /borderColor:\s*"color-mix\(in srgb, var\(--mm-exp-border\) 55%, var\(--mm-exp-fg\) 45%\)"/, `${name}: field border is the strengthened token mix`);
    assert.match(src, /backgroundColor:\s*"var\(--mm-exp-surface\)"/, `${name}: field background stays the surface token`);
    assert.match(src, /"color-mix\(in srgb, var\(--mm-exp-fg\) 10%, var\(--mm-exp-surface\)\)"/, `${name}: disabled send is a visible chip`);
  }

  const ring = allRules.find(r => /:focus-visible/.test(r.selector) && r.selector.includes('.mm-ai-tab-action:focus-visible'));
  assert.ok(ring, 'toolbar buttons have a focus-visible ring');
  assert.equal(ring.decls.get('outline'), '2px solid var(--mm-exp-fg)', 'shared fg ring recipe');
  for (const cls of ['.mm-ai-library-power:focus-visible', '.mm-ai-composer-action:focus-visible']) {
    assert.ok(ring.selector.includes(cls), `${cls} shares the ring`);
  }
});

test('behaviour contracts are unchanged: handlers, pressed/checked state, labels', () => {
  assert.match(actionsSlice, /"aria-pressed": !!prefetchEnabled/);
  assert.match(actionsSlice, /"aria-checked": !!libraryEnabled/);
  assert.match(actionsSlice, /"aria-pressed": !!libraryEnabled/);
  assert.match(actionsSlice, /"data-library-active": libraryActive/);
  assert.match(actionsSlice, /onClick: onTogglePrefetch/);
  assert.match(actionsSlice, /onClick: onToggleLibrary/);
  assert.match(actionsSlice, /"aria-label": "Always use AI explanation for this bank"/);
  assert.match(actionsSlice, /"aria-label": "Ground AI answers in the selected library"/);
  assert.match(actionsSlice, /"aria-label": "Clear chat"/);
  assert.match(actionsSlice, /disabled: !isAIAvailable/, 'prefetch disabled state unchanged');
  assert.match(actionsSlice, /disabled: isLoading \|\| libraryBusy \|\| \(!libraryEnabled && 0 === libraryOptions\.length\)/, 'grounding disabled state unchanged');
});
