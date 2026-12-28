// image-cache-lifecycle.test.cjs — ImageCacheService owns blob URL lifecycle:
// budget eviction (bytes + count), revoke-on-release exactly once, dispose/reset.

const test = require('node:test');
const { afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const { pathToFileURL } = require('node:url');
const { register } = require('node:module');

const ASSETS = path.join(process.cwd(), 'public', 'assets');
const dataUrl = (code) => `data:text/javascript,${encodeURIComponent(code)}`;

const LOGGER_STUB = dataUrl(`
const noop = () => {};
export const logger = { debug: noop, info: noop, warn: noop, error: noop, action: noop, performance: noop };
`);
const VENDOR_STUB = dataUrl(`export const _ = (fn) => fn();`);

const HOOK = dataUrl(`
const map = ${JSON.stringify({
  './logger.js': LOGGER_STUB,
  './vendor.js': VENDOR_STUB,
})};
export async function resolve(specifier, context, next) {
  if (map[specifier]) return { url: map[specifier], shortCircuit: true };
  return next(specifier, context);
}
`);
register(HOOK);

let generation = 0;
const booted = [];
async function boot() {
  generation += 1;
  const mod = await import(pathToFileURL(path.join(ASSETS, 'ImageCacheService.js')).href + `?t=${generation}`);
  booted.push(mod);
  return mod;
}
afterEach(() => {
  for (const mod of booted.splice(0)) {
    try { mod.imageCacheService.dispose(); } catch {}
    try { mod.ImageCacheService.instance?.dispose?.(); } catch {}
  }
});

function installUrlStubs() {
  const created = [];
  const revoked = [];
  let n = 0;
  const origCreate = globalThis.URL.createObjectURL;
  const origRevoke = globalThis.URL.revokeObjectURL;
  globalThis.URL.createObjectURL = (_blob) => {
    n += 1;
    const url = `blob:mock-${n}`;
    created.push(url);
    return url;
  };
  globalThis.URL.revokeObjectURL = (url) => {
    revoked.push(url);
  };
  return {
    created,
    revoked,
    restore() {
      if (origCreate === undefined) delete globalThis.URL.createObjectURL;
      else globalThis.URL.createObjectURL = origCreate;
      if (origRevoke === undefined) delete globalThis.URL.revokeObjectURL;
      else globalThis.URL.revokeObjectURL = origRevoke;
    },
  };
}

test('normal hit path unchanged: cache/store/expire by age', async () => {
  const url = installUrlStubs();
  const realNow = Date.now;
  let now = 1_000_000;
  Date.now = () => now;
  try {
    const mod = await boot();
    const svc = new mod.ImageCacheService();
    svc.cacheImage('a.png', 'blob:a', 10);
    assert.equal(svc.getCachedImage('a.png'), 'blob:a');

    // Age expiry removes and revokes.
    now += svc.maxCacheAge + 1;
    assert.equal(svc.getCachedImage('a.png'), null);
    assert.deepEqual(url.revoked, ['blob:a']);
    assert.equal(svc.getStats().size, 0);

    svc.dispose();
  } finally {
    Date.now = realNow;
    url.restore();
  }
});

test('byte budget evicts oldest-first and revokes evicted URL exactly once', async () => {
  const url = installUrlStubs();
  const realNow = Date.now;
  let now = 1_000;
  Date.now = () => now;
  try {
    const mod = await boot();
    const svc = new mod.ImageCacheService();
    svc.maxCacheBytes = 100;

    svc.cacheImage('k1', 'blob:1', 40); // t=1000
    now += 1;
    svc.cacheImage('k2', 'blob:2', 40); // t=1001
    now += 1;
    svc.cacheImage('k3', 'blob:3', 30); // t=1002, total would be 110 > 100

    // k1 (oldest) evicted to make room.
    assert.equal(svc.getCachedImage('k1'), null);
    assert.equal(svc.getCachedImage('k2'), 'blob:2');
    assert.equal(svc.getCachedImage('k3'), 'blob:3');
    assert.deepEqual(url.revoked, ['blob:1']);
    assert.equal(svc.getStats().totalBytes, 70);
    assert.equal(svc.getStats().size, 2);

    svc.dispose();
  } finally {
    Date.now = realNow;
    url.restore();
  }
});

test('entry-count cap remains a secondary bound (evicts oldest-first)', async () => {
  const url = installUrlStubs();
  const realNow = Date.now;
  let now = 5_000;
  Date.now = () => now;
  try {
    const mod = await boot();
    const svc = new mod.ImageCacheService();
    svc.maxCacheSize = 2;
    svc.maxCacheBytes = 1024 * 1024;

    svc.cacheImage('a', 'blob:a', 1); now += 1;
    svc.cacheImage('b', 'blob:b', 1); now += 1;
    svc.cacheImage('c', 'blob:c', 1); // exceeds count cap

    assert.equal(svc.getCachedImage('a'), null);
    assert.equal(svc.getCachedImage('b'), 'blob:b');
    assert.equal(svc.getCachedImage('c'), 'blob:c');
    assert.deepEqual(url.revoked, ['blob:a']);
    assert.equal(svc.getStats().size, 2);

    svc.dispose();
  } finally {
    Date.now = realNow;
    url.restore();
  }
});

test('replacing an existing key revokes the old URL exactly once and updates bytes', async () => {
  const url = installUrlStubs();
  const realNow = Date.now;
  let now = 10_000;
  Date.now = () => now;
  try {
    const mod = await boot();
    const svc = new mod.ImageCacheService();
    svc.maxCacheBytes = 100;

    svc.cacheImage('k', 'blob:old', 60);
    now += 1;
    svc.cacheImage('k', 'blob:new', 30); // replace

    assert.equal(svc.getCachedImage('k'), 'blob:new');
    assert.deepEqual(url.revoked, ['blob:old']);
    assert.equal(svc.getStats().totalBytes, 30);
    assert.equal(svc.getStats().size, 1);

    // Replacing with same blob URL must NOT revoke the URL we keep.
    now += 1;
    svc.cacheImage('k', 'blob:new', 20);
    assert.equal(svc.getCachedImage('k'), 'blob:new');
    assert.deepEqual(url.revoked, ['blob:old']); // still only old
    assert.equal(svc.getStats().totalBytes, 20);

    svc.dispose();
  } finally {
    Date.now = realNow;
    url.restore();
  }
});

test('dispose revokes every cached URL exactly once, is idempotent, and singleton re-inits cleanly', async () => {
  const url = installUrlStubs();
  try {
    const mod = await boot();
    const svc = mod.ImageCacheService.getInstance();
    svc.cacheImage('x', 'blob:x', 5);
    svc.cacheImage('y', 'blob:y', 7);
    assert.equal(svc.getStats().size, 2);

    svc.dispose();
    assert.deepEqual(url.revoked.slice().sort(), ['blob:x', 'blob:y']);
    assert.equal(svc.getStats().size, 0);
    assert.equal(svc.getStats().totalBytes, 0);
    assert.equal(svc.disposed, true);

    // Idempotent: second dispose does not revoke again or throw.
    svc.dispose();
    assert.deepEqual(url.revoked.slice().sort(), ['blob:x', 'blob:y']);

    // Reusable after dispose: getInstance creates a fresh, working singleton.
    const svc2 = mod.ImageCacheService.getInstance();
    assert.notEqual(svc2, svc);
    assert.equal(svc2.disposed, false);
    svc2.cacheImage('z', 'blob:z', 3);
    assert.equal(svc2.getCachedImage('z'), 'blob:z');
    assert.equal(svc2.getStats().size, 1);
    assert.equal(svc2.getStats().totalBytes, 3);

    svc2.dispose();
    assert.deepEqual(url.revoked.slice().sort(), ['blob:x', 'blob:y', 'blob:z']);
  } finally {
    url.restore();
  }
});

test('removeFromCache revokes once and is safe for missing keys', async () => {
  const url = installUrlStubs();
  try {
    const mod = await boot();
    const svc = new mod.ImageCacheService();
    svc.cacheImage('a', 'blob:a', 9);
    svc.removeFromCache('a');
    svc.removeFromCache('a'); // missing now
    svc.removeFromCache('nope');
    assert.deepEqual(url.revoked, ['blob:a']);
    assert.equal(svc.getStats().totalBytes, 0);
    svc.dispose();
  } finally {
    url.restore();
  }
});
