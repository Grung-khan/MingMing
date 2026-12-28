const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = process.cwd();

function makeStorage() {
  const map = new Map();
  return {
    getItem: k => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: k => map.delete(k),
    clear: () => map.clear(),
  };
}

async function load() {
  global.localStorage = makeStorage();
  const asset = name => pathToFileURL(path.join(ROOT, 'public', 'assets', name)).href;
  const mod = await import(asset('page-themes.js'));
  const constants = await import(asset('constants.js'));
  const appThemes = await import(asset('app-themes.js'));
  return { mod, LS_KEYS: constants.LS_KEYS, appThemes };
}

const idsOf = options => options.map(o => o.id);

function expectedIds(mod, dark) {
  return Object.keys(mod.MINGMING_PAGE_THEMES).filter(id => {
    const palette = mod.MINGMING_PAGE_THEMES[id];
    return !palette || !!palette.isDark === dark;
  });
}

test('picker options follow the app theme category, for every app theme', async () => {
  const { mod, appThemes } = await load();
  for (const theme of appThemes.APP_THEMES) {
    const dark = appThemes.isDarkTheme(theme.id);
    assert.equal(theme.isDark, dark, `${theme.id} registry metadata drives the category`);
    assert.deepEqual(idsOf(mod.buildPageThemeOptions(theme.id)), expectedIds(mod, dark),
      `${theme.id} (${dark ? 'dark' : 'light'}) offers follow-app plus its own category only`);
    assert.deepEqual(idsOf(mod.buildPageThemeOptions(dark)), expectedIds(mod, dark),
      `bare boolean for ${theme.id}`);
    assert.deepEqual(idsOf(mod.buildPageThemeOptions({ isDark: dark })), expectedIds(mod, dark),
      `useTheme-shaped object for ${theme.id}`);
  }
});

test('light app themes never offer a dark page colour, and vice versa', async () => {
  const { mod } = await load();
  for (const id of idsOf(mod.buildPageThemeOptions('light'))) {
    const palette = mod.MINGMING_PAGE_THEMES[id];
    assert.ok(!palette || !palette.isDark, `${id} must not be dark under a light app theme`);
  }
  assert.ok(idsOf(mod.buildPageThemeOptions('light')).includes('paper'));
  assert.ok(!idsOf(mod.buildPageThemeOptions('light')).includes('oled-black'));

  for (const id of idsOf(mod.buildPageThemeOptions('dark'))) {
    const palette = mod.MINGMING_PAGE_THEMES[id];
    assert.ok(!palette || palette.isDark, `${id} must not be light under a dark app theme`);
  }
  assert.ok(idsOf(mod.buildPageThemeOptions('dark')).includes('oled-black'));
  assert.ok(!idsOf(mod.buildPageThemeOptions('dark')).includes('paper'));
  // Category comes from metadata, not the name: khyber-light is light, khyber dark.
  assert.deepEqual(idsOf(mod.buildPageThemeOptions('khyber-light')), expectedIds(mod, false));
  assert.deepEqual(idsOf(mod.buildPageThemeOptions('khyber')), expectedIds(mod, true));
});

test('every page theme is categorized exactly once, follow-app neutral', async () => {
  const { mod } = await load();
  const seen = { light: [], dark: [], neutral: [] };
  for (const [id, palette] of Object.entries(mod.MINGMING_PAGE_THEMES)) {
    const category = mod.getPageThemeCategory(id);
    assert.ok(category in seen, `${id} has a known category`);
    seen[category].push(id);
    if (!palette) assert.equal(category, 'neutral', `${id} (null palette) is neutral`);
    else assert.equal(category, palette.isDark ? 'dark' : 'light', `${id} follows its isDark metadata`);
  }
  assert.deepEqual(seen.neutral, ['theme'], 'only the follow-app entry is neutral');
  const all = [...seen.light, ...seen.dark, ...seen.neutral].sort();
  assert.deepEqual(all, Object.keys(mod.MINGMING_PAGE_THEMES).sort(), 'partition covers every entry once');
  assert.equal(new Set(all).size, all.length, 'no entry is categorized twice');
  assert.equal(mod.getPageThemeCategory('no-such-page-theme'), 'neutral',
    'unknown ids normalize to the neutral follow-app entry');
});

test('clamp: wrong-category stored id resolves to follow-app, storage untouched', async () => {
  const { mod, LS_KEYS } = await load();
  localStorage.setItem(LS_KEYS.PAGE_THEME, 'paper');
  localStorage.setItem(LS_KEYS.QBANK_QUIZ_SETTINGS, JSON.stringify({ mingmingPageTheme: 'paper' }));
  localStorage.setItem(LS_KEYS.READER_SETTINGS, JSON.stringify({ pageTheme: 'paper' }));

  assert.equal(mod.resolveEffectivePageTheme('paper', 'dark'), 'theme');
  assert.equal(mod.resolveEffectivePageTheme('paper', true), 'theme');
  assert.equal(mod.MINGMING_PAGE_THEMES[mod.resolveEffectivePageTheme('paper', true)], null,
    'clamped resolution yields the follow-app (null) palette at render sites');
  // Resolution is read-only: canonical + both legacy blobs keep the stored pick,
  // so switching the app theme back restores it.
  assert.equal(mod.readPageTheme(), 'paper', 'stored preference survives clamping');
  assert.equal(localStorage.getItem(LS_KEYS.PAGE_THEME), 'paper');
  assert.deepEqual(JSON.parse(localStorage.getItem(LS_KEYS.QBANK_QUIZ_SETTINGS)), { mingmingPageTheme: 'paper' });
  assert.deepEqual(JSON.parse(localStorage.getItem(LS_KEYS.READER_SETTINGS)), { pageTheme: 'paper' });

  // And the same stored pick passes through untouched under a light app theme.
  assert.equal(mod.resolveEffectivePageTheme('paper', 'light'), 'paper');
  assert.equal(mod.resolveEffectivePageTheme('paper', { isDark: false }), 'paper');
  assert.equal(mod.resolveEffectivePageTheme('oled-black', 'dark'), 'oled-black');
  assert.equal(mod.resolveEffectivePageTheme('oled-black', 'light'), 'theme');

  // Clamping with empty storage writes nothing either.
  localStorage.clear();
  assert.equal(mod.resolveEffectivePageTheme('dark', 'light'), 'theme');
  assert.equal(localStorage.getItem(LS_KEYS.PAGE_THEME), null, 'resolution never writes storage');
  assert.equal(mod.readPageTheme(), 'theme');
});

test('clamp: follow-app is neutral everywhere, unknown ids keep the normalize fallback', async () => {
  const { mod } = await load();
  for (const appTheme of ['light', 'dark', true, false, { isDark: true }, { theme: 'modern-dark' }]) {
    assert.equal(mod.resolveEffectivePageTheme('theme', appTheme), 'theme');
    assert.equal(mod.resolveEffectivePageTheme('no-such-page-theme', appTheme), 'theme');
    assert.equal(mod.resolveEffectivePageTheme(undefined, appTheme), 'theme');
    assert.equal(mod.resolveEffectivePageTheme(null, appTheme), 'theme');
    assert.equal(mod.resolveEffectivePageTheme('', appTheme), 'theme');
  }
  assert.equal(mod.normalizePageTheme('no-such-page-theme'), 'theme', 'normalizePageTheme behaviour preserved');
});

test('consumer wiring: both qbank skins and the reader pass app-theme-aware options and resolve clamped', () => {
  const read = rel => fs.readFileSync(path.join(ROOT, rel), 'utf8');
  const qbank = read('public/assets/qbank.js');
  const dra = read('public/assets/DatabaseReaderAdapter.js');
  const pageThemes = read('public/assets/page-themes.js');

  assert.match(pageThemes, /import \{ isDarkTheme \} from "\.\/app-themes\.js";/,
    'page-themes resolves app-theme category through the registry, never by id');

  // No unfiltered option building remains in either owned consumer.
  assert.doesNotMatch(qbank, /buildPageThemeOptions\(\)/, 'qbank skins must pass the live app theme');
  assert.doesNotMatch(dra, /buildPageThemeOptions\(\)/, 'reader must pass the live app theme');

  // NBME skin: live isDark from the existing useTheme subscription.
  assert.match(qbank, /const \{isDark: appIsDark\} = pt\(\);/);
  assert.match(qbank, /MINGMING_PAGE_THEMES\[resolveEffectivePageTheme\(uiPreferences\.mingmingPageTheme, appIsDark\)\]/);
  assert.match(qbank, /pageThemeOptions: buildPageThemeOptions\(appIsDark\)/);

  // Mingming skin: both resolution sites (themeTokens + pageThemeColors) clamp on its isDark.
  assert.match(qbank, /pageThemeOptions: buildPageThemeOptions\(isDark\)/);
  assert.equal(qbank.split('MINGMING_PAGE_THEMES[resolveEffectivePageTheme(loadUiPreferences().mingmingPageTheme, isDark)]').length - 1, 2,
    'both Mingming resolution sites clamp');

  // Reader: parent passes live options + clamped prop, modal re-derives from its own Ve().
  assert.match(dra, /const \{isDark: appIsDark\} = Ve\(\);/);
  assert.match(dra, /MINGMING_PAGE_THEMES\[resolveEffectivePageTheme\(readerSettings\.pageTheme, appIsDark\)\]/);
  assert.match(dra, /pageThemeOptions: buildPageThemeOptions\(appIsDark\)/);
  assert.match(dra, /resolveEffectivePageTheme\(pageTheme, appIsDark\)/);
  assert.match(dra, /pageThemeOption && visiblePageThemeOptions\.length > 0/,
    'the shared pageColorBlock (rendered at both modal spots) uses the filtered list');
  assert.equal(dra.split('pageColorBlock').length - 1, 3,
    'one definition feeding both render spots (appearance and non-appearance branches)');
});
