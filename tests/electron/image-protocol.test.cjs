// image-protocol.test.cjs — the local media path must not base64 the whole
// file over IPC when the app already has a native file server.
//
// On Tauri the renderer used to read every candidate media path with
// read_local_db_file: Rust read the file, base64-encoded it, shipped it over
// IPC, and JS rebuilt the bytes with a per-character loop. A single image
// could cost up to 22 such round trips (11 media folder variants x 2 file
// name variants) before it found the right one.
//
// The mingming-local:// custom scheme serves the same files natively. The
// article reader already uses it (local-resource-resolver.js), so the media
// folders resolve the same way.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const A = (...p) => path.join(process.cwd(), 'public', 'assets', ...p);
const read = f => fs.readFileSync(f, 'utf8');

const interceptor = read(A('imageInterceptor.js'));
const resolver = read(A('local-resource-resolver.js'));

test('the media loader fetches through the custom scheme', () => {
  assert.ok(
    /async fetchProtocolFile\(/.test(interceptor),
    'imageInterceptor.js must have a fetchProtocolFile helper'
  );
  assert.ok(
    /`mingming-local:\/\/\$\{path\}`/.test(interceptor),
    'the helper must build a mingming-local:// URL'
  );
});

test('the Tauri desktop branch uses the scheme before the base64 read', () => {
  const branch = interceptor.slice(interceptor.indexOf('} else if (isTauriDesktop) {'));
  const protocolAt = branch.indexOf('fetchProtocolFile(rel)');
  const base64At = branch.indexOf('readLocalDbFile');
  assert.ok(protocolAt > 0, 'the Tauri desktop branch must call fetchProtocolFile');
  assert.ok(base64At > 0, 'the base64 read must stay as a fallback');
  assert.ok(
    protocolAt < base64At,
    'the scheme must be tried first - it is the cheap path and it is what the article reader uses'
  );
});

test('the base64 read only runs when the scheme is unavailable', () => {
  const branch = interceptor.slice(interceptor.indexOf('} else if (isTauriDesktop) {'));
  const helper = branch.slice(0, branch.indexOf('} else if (isTauriAndroid'));
  assert.ok(
    /null === resp/.test(helper),
    'the fallback must be guarded by "the scheme threw", not by "the file was missing"'
  );
});

test('the scheme is used with the same URL shape as the article reader', () => {
  // local-resource-resolver.js builds mingming-local://<dir>/<file> and the
  // Rust handler resolves the authority as the resource dir. The media loader
  // must not put a "local-databases/" segment in front of it.
  assert.ok(
    /base = `mingming-local:\/\/\$\{encodeURIComponent\(dir\)\}`/.test(resolver),
    'the article reader must build mingming-local://<dir>/<file>'
  );
  const helperStart = interceptor.indexOf('async fetchProtocolFile(');
  const helper = interceptor.slice(helperStart, helperStart + 1200);
  assert.ok(
    !helper.includes('local-databases/'),
    'the media loader must not prefix the scheme URL with a local-databases/ segment'
  );
  assert.ok(
    /split\("\/"\)\.map\(encodeURIComponent\)\.join\("\/"\)/.test(helper),
    'each path segment must be encoded, the separators must not be'
  );
});

test('the custom scheme is rewritten for the runtimes that cannot fetch it', () => {
  // WebView2 cannot fetch a custom scheme. The fetch interceptor owns the
  // rewrite to http://mingming-local.localhost/ - and it must apply to the
  // candidates it builds too, not only to a URL the caller passed in.
  assert.ok(
    /const toFetchable = \(url\) =>/.test(resolver),
    'local-resource-resolver.js must expose a rewrite helper'
  );
  assert.ok(
    /originalFetch\(toFetchable\(candidate\)/.test(resolver),
    'every candidate that goes into a fetch must be rewritten'
  );
  const withoutRewrite = resolver.match(/originalFetch\(candidate/g);
  assert.equal(
    withoutRewrite,
    null,
    'no candidate may reach a fetch without the scheme rewrite'
  );
});

test('the media folder variants are still probed', () => {
  // The scheme resolves the same files, but the folder name differs per
  // resource (media, media-E, Images, ...), so the probe must stay.
  assert.ok(
    /MEDIA_FOLDER_VARIANTS/.test(interceptor),
    'the media folder probe must stay'
  );
  const m = interceptor.match(/const MEDIA_FOLDER_VARIANTS = \[([^\]]+)\]/);
  assert.ok(m, 'MEDIA_FOLDER_VARIANTS must be a literal list');
  const folders = m[1].split(",").length;
  assert.ok(folders >= 8, `expected the full variant list, got ${folders}`);
});

test('the path the src names is tried before the folder variants', () => {
  // The src already names the media folder ("Images/big_x.jpg"). Probing
  // the variant list first costs a request per variant that does not
  // exist - that is where the 404s in the console came from.
  assert.ok(
    /if \(normalizedPath\.includes\("\/"\)\) candidates\.push\(resourceId \+ "\/" \+ normalizedPath\)/.test(interceptor),
    'the path the src names must be the first candidate'
  );
  assert.ok(
    /for \(const rel of candidates\)/.test(interceptor),
    'the lookup must walk the candidate list'
  );
});

test('the media panel reuses the images the article body already loaded', () => {
  // The body resolves every image through the interceptor, which caches
  // the blob. The panel resolved the same files from scratch - one request
  // per thumbnail, on top of the ones the body already made.
  const reader = read(A('DatabaseReaderAdapter.js'));
  assert.ok(
    /imageCacheService as \w+/.test(reader),
    'the reader must import the image cache'
  );
  assert.ok(
    /\.getCachedImage\(/.test(reader),
    'the media panel must look the image up in the cache first'
  );
  assert.ok(
    /\.cacheImage\(/.test(reader),
    'the media panel must cache what it resolves'
  );
});
