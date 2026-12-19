const test = require('node:test');
const assert = require('node:assert/strict');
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
  const mod = await import(pathToFileURL(path.join(ROOT, 'public', 'assets', 'page-themes.js')).href);
  const constants = await import(pathToFileURL(path.join(ROOT, 'public', 'assets', 'constants.js')).href);
  return { mod, LS_KEYS: constants.LS_KEYS };
}

test('the reader settings key lives in the shared vocabulary', async () => {
  const { LS_KEYS } = await load();
  assert.equal(LS_KEYS.READER_SETTINGS, 'MM_reader_settings', 'the stored value must not change');
});

test('swatches are derived from the palette', async () => {
  const { mod } = await load();
  for (const [ id, palette ] of Object.entries(mod.MINGMING_PAGE_THEMES)) {
    const swatch = mod.MINGMING_PAGE_THEME_SWATCHES[id];
    assert.ok(swatch, `${id} has a swatch`);
    if (palette) {
      assert.deepEqual(swatch, [ palette.colors.bg, palette.colors.border ], `${id} uses its own bg/border`);
    } else {
      assert.deepEqual(swatch, [ 'var(--bg-primary)', 'var(--accent-primary)' ]);
    }
  }
  const options = mod.buildPageThemeOptions();
  assert.deepEqual(options.find(o => o.id === 'paper').swatch, mod.MINGMING_PAGE_THEME_SWATCHES.paper);
});

test('reads keep the legacy compatibility sources', async () => {
  const { mod, LS_KEYS } = await load();
  localStorage.setItem(LS_KEYS.PAGE_THEME, 'dark');
  assert.equal(mod.readPageTheme(), 'dark');

  localStorage.clear();
  localStorage.setItem(LS_KEYS.QBANK_QUIZ_SETTINGS, JSON.stringify({ mingmingPageTheme: 'paper' }));
  assert.equal(mod.readPageTheme(), 'paper');

  localStorage.clear();
  localStorage.setItem(LS_KEYS.READER_SETTINGS, JSON.stringify({ pageTheme: 'sepia' }));
  assert.equal(mod.readPageTheme(), 'sepia');
});

test('writes stay canonical and keep the legacy blobs in sync', async () => {
  const { mod, LS_KEYS } = await load();
  localStorage.setItem(LS_KEYS.QBANK_QUIZ_SETTINGS, JSON.stringify({ keep: 1 }));
  localStorage.setItem(LS_KEYS.READER_SETTINGS, JSON.stringify({ fontSize: 16 }));
  assert.equal(mod.writePageTheme('sage'), 'sage');
  assert.equal(localStorage.getItem(LS_KEYS.PAGE_THEME), 'sage');
  assert.deepEqual(JSON.parse(localStorage.getItem(LS_KEYS.QBANK_QUIZ_SETTINGS)), { keep: 1, mingmingPageTheme: 'sage' });
  assert.deepEqual(JSON.parse(localStorage.getItem(LS_KEYS.READER_SETTINGS)), { fontSize: 16, pageTheme: 'sage' });
});
