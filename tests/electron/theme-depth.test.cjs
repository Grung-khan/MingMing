// Theme depth layer: elevation, radius, lift and 3D tilt tokens.
//
// Guards the contract (tokens exist, values stay sane), the transform shape
// (perspective + pointer vars, never a layout property) and the safety rails
// (fine pointers only, reduced motion turns it off).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const read = rel => fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
const css = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const tilt = read(path.join('public', 'assets', 'card-tilt.js'));
const home = read(path.join('public', 'assets', 'HomeScreen.js'));
const index = read(path.join('public', 'assets', 'index.js'));

const depthCss = css.slice(css.indexOf('Depth & motion layer'));
const NEW_THEMES = [ 'modern', 'modern-dark', 'khyber', 'khyber-light' ];

function profile(id) {
  const match = depthCss.match(new RegExp(`\\[data-theme='${id}'\\]\\s*\\{([\\s\\S]*?)\\n      \\}`));
  return match ? match[1] : '';
}

test('the depth tokens have defaults', () => {
  for (const token of [
    '--mm-radius-card', '--mm-radius-control', '--mm-shadow-color',
    '--mm-shadow-1', '--mm-shadow-2', '--mm-shadow-3',
    '--mm-lift', '--mm-press', '--mm-tilt', '--mm-perspective',
    '--mm-duration-fast', '--mm-duration-base', '--mm-ease-out',
  ]) {
    assert.match(depthCss, new RegExp(`${token}:`), `missing ${token}`);
  }
});

test('each new theme has a depth profile inside sane bounds', () => {
  for (const id of NEW_THEMES) {
    const block = profile(id);
    assert.ok(block, `${id} needs a depth profile`);
    for (const token of [ '--mm-tilt', '--mm-lift' ]) assert.match(block, new RegExp(`${token}:`), `${id} missing ${token}`);
    const tiltValue = parseFloat((block.match(/--mm-tilt:\s*(-?[\d.]+)deg/) || [])[1]);
    assert.ok(Number.isFinite(tiltValue) && tiltValue >= 0 && tiltValue <= 8, `${id} tilt ${tiltValue} out of range`);
    const radius = parseFloat((block.match(/--mm-radius-card:\s*([\d.]+)px/) || [])[1]);
    assert.ok(Number.isFinite(radius) && radius <= 14, `${id} radius ${radius} out of range`);
    assert.equal(tiltValue, id === 'modern' ? 0 : tiltValue > 0 ? tiltValue : NaN, `${id} tilt`);
    if (id !== 'modern') assert.ok(tiltValue > 0, `${id} tilt must be visible`);
  }
  const radiusOf = id => parseFloat((profile(id).match(/--mm-radius-card:\s*([\d.]+)px/) || [])[1]);
  assert.equal(radiusOf('modern'), radiusOf('modern-dark'), 'a family shares one radius');
  assert.equal(radiusOf('khyber'), radiusOf('khyber-light'), 'a family shares one radius');
  for (const id of [ 'light', 'dark' ]) {
    assert.match(depthCss, new RegExp(`\\[data-theme='${id}'\\] \\{[\\s\\S]*?--mm-tilt: [1-8]deg`), `${id} opts into the depth layer`);
  }
});

test('shadows are tinted by the theme instead of fixed black', () => {
  assert.match(depthCss, /--mm-shadow-color:/);
  assert.match(depthCss, /box-shadow|--mm-shadow-1:/);
  assert.match(depthCss, /color-mix\(in srgb, var\(--mm-shadow-color\)/);
});

test('the 3D hover is transform-only and reads the pointer vars', () => {
  assert.match(depthCss, /transform: perspective\(var\(--mm-perspective\)\) rotateX\(var\(--tilt-x, 0deg\)\) rotateY\(var\(--tilt-y, 0deg\)\)/);
  const hover = depthCss.slice(depthCss.indexOf(':hover'), depthCss.indexOf(':active'));
  assert.doesNotMatch(hover, /(width|height|margin|padding):/, 'hover must not animate layout');
});

test('reduced motion turns the 3D off', () => {
  const reduce = depthCss.slice(depthCss.indexOf('prefers-reduced-motion'));
  assert.match(reduce, /transform: none;/);
  assert.match(tilt, /prefers-reduced-motion: reduce/);
});

test('tilt only runs for fine pointers', () => {
  assert.match(tilt, /\(pointer: fine\)/);
  assert.match(tilt, /requestAnimationFrame/);
  assert.match(tilt, /data-tilt/);
});

test('no solid accent surface hardcodes white text', () => {
  const offenders = [];
  for (const raw of css.split('}')) {
    const block = raw + '}';
    const brace = block.indexOf('{');
    if (brace < 0) continue;
    const selector = block.slice(0, brace).trim().split('\n').pop().trim();
    const body = block.slice(brace);
    if (!/background(-color)?\s*:\s*var\(--accent-primary\)/.test(body)) continue;
    if (/color\s*:\s*(#fff\b|#ffffff|white|rgba\(255,\s*255,\s*255)/i.test(body)) offenders.push(selector);
  }
  assert.deepEqual(offenders, []);
});

test('the whole app shares one tilt listener', () => {
  assert.match(index, /import \{ attachCardTilt \} from "\.\/card-tilt\.js";/);
  assert.match(index, /attachCardTilt\(document\.body\)/);
  for (const surface of [ '.home-card-grid', '.mm-tab-card', '.mm-nav-item', '.mm-settings-nav-item', '.mm-theme-card', '.mm-card' ]) {
    assert.ok(tilt.includes(surface), `missing tilt surface ${surface}`);
  }
});

test('accent foreground covers stateful and inline accent surfaces', () => {
  assert.match(depthCss, /--mm-accent-ink/);
  assert.match(depthCss, /data-\[state=active\]:bg-\[var\(--accent-primary\)\]/);
  assert.match(depthCss, /\[style\*="background-color: var\(--accent-primary\)"\]/);
  assert.match(depthCss, /\[style\*="gradient"\]\[style\*="--accent-primary"\]/);
  assert.match(depthCss, /switch-thumb/);
});

test('the radius scale reaches the sidebar, header chrome and utilities', () => {
  for (const sel of [ '.mm-app-sidebar', '.mm-nav-group', '.mm-settings-nav', '.mm-tab-header-back', '.mm-tab-header-chip', '.mm-qr-item', '.mm-qr-icon', '.rounded-lg', '.rounded-xl', '.rounded-2xl' ]) {
    assert.ok(depthCss.includes(sel), `radius remap missing ${sel}`);
  }
  assert.doesNotMatch(depthCss, /\.rounded-full/, 'pills and circular icons must stay round');
});

test('the 3D replaces the legacy forced hover transforms', () => {
  assert.match(depthCss, /translateY\(var\(--mm-lift\)\) !important/);
  assert.match(depthCss, /translateY\(var\(--mm-press\)\) !important/);
  assert.match(depthCss, /\.mm-tab-card/);
  assert.match(depthCss, /\.mm-nav-item/);
});
