// App theme registry + palette contract.
//
// Guards the three ways a theme can silently break:
//   1. a theme exists in the registry but has no palette block (or vice versa),
//   2. a palette block misses a token the UI reads,
//   3. the HSL bridge drifts from the hex tokens or the contrast is too low.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const registry = read(path.join('public', 'assets', 'app-themes.js'));
const css = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const settings = read(path.join('public', 'assets', 'UserSettings.js'));
const localMenu = read(path.join('public', 'assets', 'local-menu.js'));
const html = read(path.join('public', 'index.html'));
const qbank = read(path.join('public', 'assets', 'qbank.js'));
const qbankCss = read(path.join('public', 'assets', 'qbank.css'));
const homescreen = read(path.join('public', 'assets', 'homescreen.css'));

// ---- registry parsing -----------------------------------------------------
const themeEntries = [ ...registry.matchAll(/\{\s*id: "([^"]+)",\s*label: "([^"]+)",\s*isDark: (![01]),\s*family: "([^"]+)"[\s\S]*?swatch: \[ ([^\]]+) \]/g) ]
  .map(m => ({
    id: m[1],
    label: m[2],
    isDark: m[3] === '!0',
    family: m[4],
    swatch: m[5].split(',').map(s => s.trim().replace(/^"|"$/g, '').toLowerCase()),
  }));

// ---- css parsing ----------------------------------------------------------
function themeBlock(id) {
  const re = new RegExp(`:root\\[data-theme='${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}'\\]\\s*\\{([\\s\\S]*?)\\n\\s*\\}`);
  const match = css.match(re);
  return match ? match[1].replace(/\/\*[\s\S]*?\*\//g, '') : null;
}

function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/(--[a-z0-9-]+):\s*([^;]+);/gi)) out[m[1]] = m[2].trim();
  return out;
}

function hexToRgb(value) {
  let hex = value.trim().replace('#', '');
  if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
  const n = parseInt(hex, 16);
  return [ (n >> 16) & 255, (n >> 8) & 255, n & 255 ];
}

function parseColor(value, background) {
  const v = value.trim();
  if (v.startsWith('#')) return hexToRgb(v);
  const rgba = v.match(/rgba?\(([^)]+)\)/);
  if (!rgba) return null;
  const [r, g, b, a = '1'] = rgba[1].split(',').map(s => parseFloat(s.trim()));
  if (a >= 1 || !background) return [ r, g, b ];
  return [ r, g, b ].map((c, i) => Math.round(c * a + background[i] * (1 - a)));
}

function luminance([ r, g, b ]) {
  const channel = v => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function hslToRgb(triplet) {
  const m = triplet.match(/([\d.]+)\s+([\d.]+)%\s+([\d.]+)%/);
  assert.ok(m, `not an HSL triplet: ${triplet}`);
  const h = parseFloat(m[1]) / 360;
  const s = parseFloat(m[2]) / 100;
  const l = parseFloat(m[3]) / 100;
  const hue = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  if (s === 0) return [ l, l, l ].map(v => Math.round(v * 255));
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [ hue(p, q, h + 1 / 3), hue(p, q, h), hue(p, q, h - 1 / 3) ].map(v => Math.round(v * 255));
}

// ---- contract -------------------------------------------------------------
const CORE_TOKENS = [
  '--bg-primary', '--bg-secondary', '--bg-tertiary', '--nav-bg', '--border-color',
  '--text-primary', '--text-secondary', '--accent-primary', '--accent-primary-hover',
  '--correct', '--incorrect',
];

const FULL_TOKENS = [
  ...CORE_TOKENS,
  '--modal-bg', '--text-tertiary', '--correct-answer-bg', '--wrong-answer-bg',
  '--selected-answer-bg', '--hint-bg', '--hint-border', '--dropdown-bg',
  '--glass-bg', '--glass-border', '--glass-shadow', '--modal-backdrop',
  '--content-link', '--content-link-hover', '--hammer-filter',
  '--hsl-bg', '--hsl-surface', '--hsl-raised', '--hsl-ink', '--hsl-muted',
  '--hsl-accent', '--hsl-accent-ink', '--hsl-accent-soft', '--hsl-border',
  '--hsl-correct', '--hsl-wrong',
  '--background', '--foreground', '--card', '--card-foreground', '--popover',
  '--popover-foreground', '--primary', '--primary-foreground', '--secondary',
  '--secondary-foreground', '--muted', '--muted-foreground', '--accent',
  '--accent-foreground', '--destructive', '--destructive-foreground',
  '--border', '--input', '--ring',
];

const HSL_TO_HEX = {
  '--hsl-bg': '--bg-primary',
  '--hsl-surface': '--bg-secondary',
  '--hsl-raised': '--bg-tertiary',
  '--hsl-ink': '--text-primary',
  '--hsl-muted': '--text-secondary',
  '--hsl-accent': '--accent-primary',
  '--hsl-border': '--border-color',
  '--hsl-correct': '--correct',
  '--hsl-wrong': '--incorrect',
};

test('the registry is well formed and unique', () => {
  assert.ok(themeEntries.length >= 8, `expected at least 8 themes, parsed ${themeEntries.length}`);
  assert.equal(new Set(themeEntries.map(t => t.id)).size, themeEntries.length, 'ids must be unique');
  for (const theme of themeEntries) {
    assert.ok(theme.label, `${theme.id} needs a label`);
    assert.equal(theme.swatch.length, 4, `${theme.id} needs a four-colour swatch`);
  }
});

test('every registry theme has exactly one palette block', () => {
  const cssIds = [ ...css.matchAll(/:root\[data-theme='([a-z0-9-]+)'\]\s*\{/g) ].map(m => m[1]);
  assert.deepEqual([ ...new Set(cssIds) ].sort(), themeEntries.map(t => t.id).sort());
});

test('every palette declares the core tokens', () => {
  for (const theme of themeEntries) {
    const block = themeBlock(theme.id);
    assert.ok(block, `missing block for ${theme.id}`);
    const t = tokens(block);
    for (const token of CORE_TOKENS) assert.ok(t[token], `${theme.id} is missing ${token}`);
  }
});

test('the new families declare the full contract', () => {
  const modern = themeEntries.filter(t => t.family === 'Modern' || t.family === 'Khyber');
  assert.ok(modern.length >= 4, 'expected the four new themes');
  for (const theme of modern) {
    const t = tokens(themeBlock(theme.id));
    for (const token of FULL_TOKENS) assert.ok(t[token], `${theme.id} is missing ${token}`);
    assert.match(t['--background'], /var\(--hsl-bg\)/, `${theme.id} must bridge --background`);
    assert.match(t['--foreground'], /var\(--hsl-ink\)/, `${theme.id} must bridge --foreground`);
  }
});

test('the HSL bridge converts back to the hex tokens', () => {
  for (const theme of themeEntries) {
    const t = tokens(themeBlock(theme.id));
    for (const [ hslToken, hexToken ] of Object.entries(HSL_TO_HEX)) {
      if (!t[hslToken]) continue;
      const expected = hexToRgb(t[hexToken]);
      const actual = hslToRgb(t[hslToken]);
      actual.forEach((channel, i) => {
        assert.ok(Math.abs(channel - expected[i]) <= 2,
          `${theme.id} ${hslToken} -> rgb(${actual}) != ${hexToken} rgb(${expected})`);
      });
    }
  }
});

test('the palette metadata matches the CSS', () => {
  for (const theme of themeEntries) {
    const block = themeBlock(theme.id);
    const t = tokens(block);
    const scheme = (block.match(/color-scheme:\s*([a-z]+)/) || [])[1];
    assert.ok(scheme, `${theme.id} needs color-scheme`);
    assert.equal(scheme, theme.isDark ? 'dark' : 'light', `${theme.id} isDark disagrees with color-scheme`);
    const pairs = [ [ 0, '--bg-primary' ], [ 1, '--bg-secondary' ], [ 2, '--accent-primary' ], [ 3, '--text-primary' ] ];
    for (const [ index, token ] of pairs) {
      // Legacy themes may use translucent surfaces; a swatch cannot show alpha.
      if (!t[token].startsWith('#')) continue;
      assert.equal(theme.swatch[index], t[token].toLowerCase(), `${theme.id} swatch ${token}`);
    }
  }
});

test('text keeps a readable contrast ratio', () => {
  for (const theme of themeEntries) {
    const t = tokens(themeBlock(theme.id));
    const bg = parseColor(t['--bg-primary']);
    const surface = parseColor(t['--bg-secondary'], bg);
    const ink = parseColor(t['--text-primary'], surface);
    const muted = parseColor(t['--text-secondary'], surface);
    assert.ok(contrast(ink, bg) >= 4.5, `${theme.id}: primary text on background`);
    assert.ok(contrast(ink, surface) >= 4.5, `${theme.id}: primary text on surface`);
    assert.ok(contrast(muted, surface) >= 3, `${theme.id}: secondary text on surface`);
  }
});

test('the atmosphere dots drift slowly and respect reduced motion', () => {
  assert.match(css, /animation: mm-sparkle-drift 90s linear infinite;/);
  assert.match(css, /@keyframes mm-sparkle-drift/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  for (const id of [ 'modern', 'modern-dark', 'khyber', 'khyber-light', 'light', 'dark' ]) {
    assert.match(css, new RegExp(`\\[data-theme='${id}'\\] \\{\\s*--mm-dots:`), `${id} needs a dot field`);
  }
});

test('the Modern themes drop the coloured icon tiles on Home', () => {
  assert.match(css, /:is\(\[data-theme='modern'\], \[data-theme='modern-dark'\]\) \.home-card-grid > \* \.bg-gradient-to-br \{\s*background-image: none !important;/);
});

test('the atmosphere can be tuned or switched off', () => {
  assert.match(css, /--mm-atmosphere-opacity/);
  assert.match(css, /opacity: calc\(0\.75 \* var\(--mm-atmosphere-opacity\)\)/);
  assert.match(css, /\[data-atmosphere="off"\]/);
  assert.match(css, /prefers-reduced-transparency/);
});

test('the Modern header reuses the greeting gradient, mirrored', () => {
  const gradient = /linear-gradient\(135deg, var\(--accent-primary\), #FFB74D\)/;
  assert.match(homescreen, gradient, 'greeting gradient');
  assert.match(css, /linear-gradient\(135deg, #FFB74D, var\(--accent-primary\)\)/, 'header gradient');
  assert.match(css, /header button\[aria-label='Home'\] > span > span \{\s*-webkit-text-fill-color: transparent;/);
});

test('theme lists are derived from the registry, never re-typed', () => {
  assert.match(settings, /import \{ APP_THEMES, APP_THEME_FAMILIES \} from "\.\/app-themes\.js";/);
  assert.doesNotMatch(settings, /\["surgical-scrub", "Surgical Scrub"\]/);
  assert.match(localMenu, /APP_THEMES\.map/);
  assert.doesNotMatch(localMenu, /champion-gold/);
  assert.doesNotMatch(html, /themeColors/, 'the boot script must not keep a second colour map');
  assert.doesNotMatch(qbank, /darkThemeValues/);
});

test('every theme id in qbank.css is a registered app theme', () => {
  const registered = new Set(themeEntries.map(t => t.id));
  const ids = [ ...qbankCss.matchAll(/\[data-theme=['"]?([a-z0-9-]+)['"]?\]/g) ].map(m => m[1]);
  assert.ok(ids.length >= 2, 'expected the dark block and the generic session palette');
  for (const id of new Set(ids)) assert.ok(registered.has(id), `qbank.css styles unregistered theme "${id}"`);
  assert.match(qbankCss, /:root\[data-theme\]:not\(\[data-theme='dark'\]\):not\(\[data-theme='light'\]\) \.nbme-quiz/, 'one generic palette should cover every non-classic theme');
});
