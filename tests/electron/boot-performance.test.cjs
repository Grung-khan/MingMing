const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const stat = (p) => fs.statSync(path.join(ROOT, p));

const html = read(path.join('public', 'index.html'));
const constants = read(path.join('public', 'assets', 'constants.js'));
const uiComponents = read(path.join('public', 'assets', 'ui-components.js'));
const logger = read(path.join('public', 'assets', 'logger.js'));
const legacyCss = read(path.join('public', 'assets', 'mm-ui-legacy.css'));
const viteConfig = read('vite.config.js');
const prepareBuild = read(path.join('scripts', 'prepare-tauri-build.cjs'));

test('boot fetches vendor.js once, not twice', () => {
  // index.js imports "./vendor.js"; a modulepreload with "?v=" is a different
  // URL, so the browser downloaded and compiled 1.7 MB twice.
  assert.match(html, /<link rel="modulepreload" crossorigin href="\.\/assets\/vendor\.js">/,
    'the vendor preload must use the exact specifier index.js imports');
  assert.doesNotMatch(html, /modulepreload[^>]*vendor\.js\?/,
    'a query string on the vendor preload duplicates the download');
});

test('the home chunk is preloaded before mount', () => {
  assert.match(html, /<link rel="modulepreload" crossorigin href="\.\/assets\/HomeScreen\.js">/,
    'Home is the default screen; its lazy chunk must not be fetched after mount');
});

test('the boot loader icon stays small', () => {
  const bytes = stat(path.join('public', 'icon.png')).size;
  assert.ok(bytes < 300 * 1024, `public/icon.png is ${bytes} bytes; keep it under 300 KiB (was 1.2 MB)`);
});

test('the app version key lives in LS_KEYS only', () => {
  assert.match(constants, /APP_VERSION: "MM_app_version"/);
  assert.match(uiComponents, /const APP_VERSION_STORAGE_KEY = He\.APP_VERSION;/,
    'ui-components must read the key from the shared table');
  assert.doesNotMatch(uiComponents, /APP_VERSION_STORAGE_KEY = "MM_app_version"/,
    'no second copy of the key literal may live in ui-components.js');
});

test('the version gate uses the injected build version', () => {
  assert.match(uiComponents, /window\.__APP_VERSION__/,
    'the running version must come from the build-time injection');
  assert.doesNotMatch(uiComponents, /APP_VERSION = "0\.12\.3"/,
    'the hardcoded version literal never changed, so the cache-bust branch was dead');
  assert.doesNotMatch(uiComponents, /xe\.getInfo\(\)/,
    'getInfo resolves to the dead Capacitor stub and always throws');
});

test('console logging is a development-only cost', () => {
  assert.match(logger, /window\.__MM_DEV__ === !0/,
    'the logger must key console output off the dev flag');
  assert.match(viteConfig, /window\.__MM_DEV__ = true;/,
    'the vite dev server injects the dev flag');
  assert.doesNotMatch(prepareBuild, /__MM_DEV__/,
    'release builds must never set the dev flag');
});

test('the boot progress bar animates and degrades for reduced motion', () => {
  assert.match(legacyCss, /@keyframes mm-boot-sweep/,
    'the static 64% bar read as a broken progress bar');
  assert.match(legacyCss, /animation: mm-boot-sweep/);
  assert.match(legacyCss, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]{0,400}animation: none !important/,
    'index.css collapses animations to 0.01ms, which would park the bar off-screen');
});

test('boot loader stays up as an overlay until the first screen renders', () => {
  assert.match(html, /<div id="root"><\/div>/,
    'the loader must be a sibling of #root, not inside it, so React cannot remove it on mount');
  assert.match(html, /<div id="mm-boot-loader"/);
  const bootstrap = read(path.join('public', 'assets', 'bootstrap.js'));
  assert.match(bootstrap, /bootLoaderTeardown/,
    'bootstrap must tear the loader down once real content renders');
  assert.match(bootstrap, /MutationObserver/,
    'teardown must react to the first render, not a timer');
  assert.match(legacyCss, /position: fixed;/,
    'the loader must overlay the app while it waits');
});
test('the home screen has a visible Suspense fallback', () => {
  // ui-components.js owns the router that is actually mounted (index.js has a
  // duplicate copy that nothing renders).
  const homeCase = uiComponents.slice(uiComponents.lastIndexOf('default:\n                return a.jsx(s.Suspense'));
  assert.match(homeCase.slice(0, 300), /fallback: a\.jsx\(Pa, \{ text: "Loading Home" \}\)/,
    'the home Suspense boundary must render a loading state, not null');
});
