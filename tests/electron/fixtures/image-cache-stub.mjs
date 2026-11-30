// image-cache-stub.mjs — the real ImageCacheService keeps a cleanup
// interval alive, which would stop the test process from exiting. The
// resolution tests do not care about the cache, so it is stubbed.

const cache = new Map();

export const imageCacheService = {
  getCachedImage: (key) => cache.get(key) || null,
  cacheImage: (key, url) => cache.set(key, url),
  removeFromCache: (key) => cache.delete(key),
  clearCache: () => cache.clear(),
  cleanup: () => {},
  getStats: () => ({ size: cache.size, maxSize: 1000 }),
};

export const ImageCacheService = { getInstance: () => imageCacheService };
