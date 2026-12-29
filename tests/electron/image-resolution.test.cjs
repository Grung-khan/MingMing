// image-resolution.test.cjs — a local image must resolve in ONE request.
//
// The interceptor used to ignore the media folder the src already names
// ("Images/big_x.jpg") and re-derive it by walking a list of folder
// variants ("media", "media-E", "media-e", "Images", ...). Every variant
// before the right one is a request for a file that does not exist - the
// 404s in the console - and the walk costs a round trip per thumbnail.
//
// The article body and the right-hand media panel resolve the same file
// through the same call, so a fix here fixes both.
//
// This test runs the REAL interceptor against the REAL content library,
// with a fetch that emulates the Rust custom-scheme handler (the same path
// resolution, the same 404 for a missing file).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const FIXTURES = path.join(__dirname, 'fixtures');
const ASSETS = path.join(process.cwd(), 'public', 'assets');
const LOCAL_ROOT = path.join(process.env.HOME || '', '.local/share/MingMing/local-databases');

register(pathToFileURL(path.join(FIXTURES, 'image-protocol-hook.mjs')));

// The image the study library article uses. It lives in the "Images"
// folder, which is the 4th entry of the media folder variant list - so the
// old lookup missed three times before it hit.
const ARTICLE_LIBRARY = 'amboss-library';
const IMAGE = 'Images/big_64f87adaa64b21.76956696.jpg';

let requested;

function installBrowser() {
  requested = [];
  globalThis.window = {
    __TAURI__: { core: { invoke: async () => ({}) } },
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => true,
    matchMedia: () => ({ matches: false, addEventListener: () => {}, addListener: () => {} }),
  };
  globalThis.location = { origin: 'test://app', protocol: 'http:', hostname: 'localhost', port: '80', pathname: '/' };
  globalThis.localStorage = { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} };
  globalThis.document = { addEventListener: () => {}, visibilityState: 'visible', body: null, getElementById: () => null, querySelectorAll: () => [] };
  // Emulate the Rust custom-scheme handler: the resource dir is the
  // authority, the rest of the path is relative to the local-databases root.
  globalThis.fetch = async (url) => {
    const u = String(url);
    requested.push(u);
    if (!u.startsWith('mingming-local://')) {
      return new Response(null, { status: 404 });
    }
    const rest = u.slice('mingming-local://'.length);
    const slash = rest.indexOf('/');
    const host = slash >= 0 ? rest.slice(0, slash) : '';
    const relPath = slash >= 0 ? rest.slice(slash + 1) : '';
    for (const candidate of [host ? `${host}/${relPath}` : relPath]) {
      const file = path.join(LOCAL_ROOT, candidate);
      if (fs.existsSync(file) && fs.statSync(file).isFile()) {
        const body = fs.readFileSync(file);
        return new Response(body, { status: 200, headers: { 'content-type': 'image/jpeg' } });
      }
    }
    return new Response(null, { status: 404 });
  };
}

async function loadInterceptor() {
  installBrowser();
  const url = pathToFileURL(path.join(ASSETS, 'imageInterceptor.js')).href;
  const mod = await import(`${url}?t=${Math.random()}`);
  return mod.imageLoader;
}

const installed = fs.existsSync(path.join(LOCAL_ROOT, ARTICLE_LIBRARY, IMAGE));

test('an image whose src names its folder resolves in one request', async (t) => {
  if (!installed) return t.skip(`${ARTICLE_LIBRARY} is not installed`);
  const imageLoader = await loadInterceptor();
  requested = [];

  const blobUrl = await imageLoader.loadImage(`local:${ARTICLE_LIBRARY}`, IMAGE);

  assert.ok(blobUrl, 'the image must resolve to a blob URL');
  assert.ok(blobUrl.startsWith('blob:'), `expected a blob URL, got ${blobUrl}`);
  assert.equal(requested.length, 1, `expected one request, got ${requested.length}: ${requested.join(', ')}`);
  assert.ok(requested[0].endsWith(IMAGE), `the request must name the file: ${requested[0]}`);
});

test('the folder variants are not probed any more', async (t) => {
  if (!installed) return t.skip(`${ARTICLE_LIBRARY} is not installed`);
  const imageLoader = await loadInterceptor();
  requested = [];

  await imageLoader.loadImage(`local:${ARTICLE_LIBRARY}`, IMAGE);

  const misses = requested.filter((u) => !u.endsWith(IMAGE));
  assert.deepEqual(misses, [], `no folder may be probed: ${misses.join(', ')}`);
});

test('a path without a folder still falls back to the variant walk', async (t) => {
  if (!installed) return t.skip(`${ARTICLE_LIBRARY} is not installed`);
  const imageLoader = await loadInterceptor();
  requested = [];

  // "big_x.jpg" names no folder, so the walk is the only way to find it.
  const blobUrl = await imageLoader.loadImage(`local:${ARTICLE_LIBRARY}`, 'big_64f87adaa64b21.76956696.jpg');

  // The file is in "Images", so the walk has to find it there.
  assert.ok(blobUrl, 'the image must still resolve');
  assert.ok(requested.length > 1, 'the variant walk must be used when the path names no folder');
});

test('a file that does not exist resolves to nothing instead of hanging', async () => {
  const imageLoader = await loadInterceptor();
  requested = [];
  const blobUrl = await imageLoader.loadImage(`local:${ARTICLE_LIBRARY}`, 'Images/big_does_not_exist.jpg');
  assert.equal(blobUrl, '', 'a missing image must resolve to an empty string');
});
